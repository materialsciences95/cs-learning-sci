// What differs between operating systems, in one place. The rest of the
// server is written against the small set of functions in `sys` below, and
// against the POSIX calls that Windows (built with MinGW-w64) also provides
// under the same names: stat, opendir/readdir, unlink, rmdir, fopen.
//
//   POSIX   macOS and Linux (a Raspberry Pi among them). This half is what
//           the tests run against.
//   Windows built with MinGW-w64 from MSYS2 (see ../../WINDOWS.md). Compiled
//           and run there; the same tests pass.
#pragma once

#ifdef _WIN32
#  ifndef WIN32_LEAN_AND_MEAN
#    define WIN32_LEAN_AND_MEAN
#  endif
#  ifndef _WIN32_WINNT
#    define _WIN32_WINNT 0x0A00   // Windows 10: inet_pton, WSAPoll
#  endif
#  include <winsock2.h>
#  include <ws2tcpip.h>
#  include <iphlpapi.h>
#  include <windows.h>
#  include <windns.h>
#  include <winioctl.h>
#  include <cwctype>
#  include <direct.h>
#  include <dirent.h>
#  include <io.h>
#  include <sys/stat.h>
#  include <sys/types.h>
#else
#  include <arpa/inet.h>
#  include <dirent.h>
#  include <fcntl.h>
#  include <netinet/in.h>
#  include <netinet/tcp.h>
#  include <sys/poll.h>
#  include <sys/socket.h>
#  include <sys/stat.h>
#  include <unistd.h>
#  include <ifaddrs.h>
#  include <net/if.h>
#  include <sys/statvfs.h>
#  include <sys/resource.h>
#  include <sys/wait.h>
#  ifdef __APPLE__
#    include <dns_sd.h>
#  endif
#endif

#include <cerrno>
#include <climits>
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <chrono>
#include <ctime>
#include <functional>
#include <string>
#include <thread>
#include <vector>

namespace sys {

// ---- sockets ----------------------------------------------------------------------
// A socket is kept as an int everywhere. On Windows the real type is wider,
// but the values handed out fit, and "invalid" becomes -1 either way.

// Call once before anything else touches the network.
inline bool net_start() {
#ifdef _WIN32
  WSADATA data;
  return WSAStartup(MAKEWORD(2, 2), &data) == 0;
#else
  std::signal(SIGPIPE, SIG_IGN);   // a write to a closed connection is an error to handle, not a reason to stop
  return true;
#endif
}
inline void close_socket(int fd) {
#ifdef _WIN32
  ::closesocket(static_cast<SOCKET>(fd));
#else
  ::close(fd);
#endif
}
inline void nonblocking(int fd) {
#ifdef _WIN32
  u_long on = 1;
  ::ioctlsocket(static_cast<SOCKET>(fd), FIONBIO, &on);
#else
  ::fcntl(fd, F_SETFL, ::fcntl(fd, F_GETFL, 0) | O_NONBLOCK);
#endif
}
inline void set_option(int fd, int level, int name) {
  int yes = 1;
#ifdef _WIN32
  ::setsockopt(static_cast<SOCKET>(fd), level, name, reinterpret_cast<const char *>(&yes), sizeof yes);
#else
  ::setsockopt(fd, level, name, &yes, sizeof yes);
#endif
}
// Why the last receive or send did not move any bytes.
enum class Why { again, interrupted, failed };
inline int socket_error() {
#ifdef _WIN32
  return WSAGetLastError();
#else
  return errno;
#endif
}
inline bool socket_reset(int e) {
#ifdef _WIN32
  return e == WSAECONNRESET;
#else
  return e == ECONNRESET || e == EPIPE;
#endif
}
inline Why why(int e) {
#ifdef _WIN32
  return e == WSAEWOULDBLOCK ? Why::again : e == WSAEINTR ? Why::interrupted : Why::failed;
#else
  return e == EINTR ? Why::interrupted : (e == EAGAIN || e == EWOULDBLOCK) ? Why::again : Why::failed;
#endif
}
inline Why why() { return why(socket_error()); }
// Bytes moved, 0 when the other side has closed (receive), or negative: then ask why().
inline long receive(int fd, void *out, size_t len, bool peek = false) {
#ifdef _WIN32
  return ::recv(static_cast<SOCKET>(fd), static_cast<char *>(out), static_cast<int>(len), peek ? MSG_PEEK : 0);
#else
  return static_cast<long>(::recv(fd, out, len, peek ? MSG_PEEK : 0));
#endif
}
inline long send_some(int fd, const void *data, size_t len) {
#ifdef _WIN32
  return ::send(static_cast<SOCKET>(fd), static_cast<const char *>(data), static_cast<int>(len), 0);
#else
  return static_cast<long>(::send(fd, data, len, 0));
#endif
}
// Wait until the socket can be read (or written), at most `ms`. True if it can.
inline bool wait_ready(int fd, bool to_read, int ms) {
#ifdef _WIN32
  WSAPOLLFD p{static_cast<SOCKET>(fd), static_cast<SHORT>(to_read ? POLLRDNORM : POLLWRNORM), 0};
  return WSAPoll(&p, 1, ms) > 0;
#else
  pollfd p{fd, static_cast<short>(to_read ? POLLIN : POLLOUT), 0};
  int rc;
  do { rc = ::poll(&p, 1, ms); } while (rc < 0 && errno == EINTR);
  return rc > 0;
#endif
}
inline int accept_from(int srv, sockaddr_in &peer) {
  socklen_t len = sizeof peer;
#ifdef _WIN32
  SOCKET s = ::accept(static_cast<SOCKET>(srv), reinterpret_cast<sockaddr *>(&peer), &len);
  return s == INVALID_SOCKET ? -1 : static_cast<int>(s);
#else
  return ::accept(srv, reinterpret_cast<sockaddr *>(&peer), &len);
#endif
}
inline int tcp_socket() {
#ifdef _WIN32
  SOCKET s = ::socket(AF_INET, SOCK_STREAM, 0);
  return s == INVALID_SOCKET ? -1 : static_cast<int>(s);
#else
  return ::socket(AF_INET, SOCK_STREAM, 0);
#endif
}
inline bool bind_and_listen(int srv, const sockaddr_in &addr, int backlog) {
#ifdef _WIN32
  return ::bind(static_cast<SOCKET>(srv), reinterpret_cast<const sockaddr *>(&addr), sizeof addr) == 0 && ::listen(static_cast<SOCKET>(srv), backlog) == 0;
#else
  return ::bind(srv, reinterpret_cast<const sockaddr *>(&addr), sizeof addr) == 0 && ::listen(srv, backlog) == 0;
#endif
}

// ---- time ---------------------------------------------------------------------------
inline void utc(std::time_t t, std::tm &out) {
#ifdef _WIN32
  ::gmtime_s(&out, &t);
#else
  ::gmtime_r(&t, &out);
#endif
}

// ---- files ----------------------------------------------------------------------------
inline void make_dir(const std::string &path) {
#ifdef _WIN32
  ::_mkdir(path.c_str());
#else
  ::mkdir(path.c_str(), 0755);
#endif
}
// Whether a path is a link to somewhere else (a symbolic link; on Windows also
// a junction). A link is removed as itself and never followed.
inline bool is_link(const std::string &path) {
#ifdef _WIN32
  DWORD a = GetFileAttributesA(path.c_str());
  return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_REPARSE_POINT);
#else
  struct stat st;
  return ::lstat(path.c_str(), &st) == 0 && S_ISLNK(st.st_mode);
#endif
}
// Make `link` a link to the folder `target` (a full, real path). On Windows a junction: unlike a symbolic link, any
// user may make one, without Developer Mode; it can lead only to a folder on a disk of this computer (not a share on
// the network), which Windows says by refusing it. The junction's data is written by hand, as `mklink /J` does: a
// reparse point holding the target twice, as Windows reads it ("\??\C:\...") and as it is shown.
inline bool make_link(const std::string &target, const std::string &link) {
#ifdef _WIN32
  const auto wide = [](const std::string &s) {
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    std::wstring w(n > 1 ? static_cast<size_t>(n - 1) : 0, L'\0');
    if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, &w[0], n);
    return w;
  };
  std::wstring to = wide(target);
  for (wchar_t &c : to) if (c == L'/') c = L'\\';
  if (to.size() < 3 || to[1] != L':') return false;   // a drive's path only ("C:\..."), never a share
  const std::wstring read_as = L"\\??\\" + to;
  const size_t read_bytes = read_as.size() * sizeof(wchar_t), shown_bytes = to.size() * sizeof(wchar_t);
  const size_t data_len = 8 + read_bytes + 2 + shown_bytes + 2;   // four offsets and lengths, then both names, each ending in a 0
  if (data_len > 16 * 1024 - 8) return false;
  std::vector<unsigned char> buf(8 + data_len, 0);
  const auto put32 = [&](size_t at, unsigned long v) { for (int i = 0; i < 4; i++) buf[at + static_cast<size_t>(i)] = static_cast<unsigned char>(v >> (8 * i)); };
  const auto put16 = [&](size_t at, size_t v) { buf[at] = static_cast<unsigned char>(v); buf[at + 1] = static_cast<unsigned char>(v >> 8); };
  put32(0, IO_REPARSE_TAG_MOUNT_POINT);
  put16(4, data_len);
  put16(8, 0);                                   // where the name Windows reads begins, in the names
  put16(10, read_bytes);
  put16(12, read_bytes + 2);                     // where the name shown begins
  put16(14, shown_bytes);
  std::memcpy(&buf[16], read_as.data(), read_bytes);
  std::memcpy(&buf[16 + read_bytes + 2], to.data(), shown_bytes);
  const std::wstring at = wide(link);
  if (!CreateDirectoryW(at.c_str(), nullptr)) return false;
  HANDLE h = CreateFileW(at.c_str(), GENERIC_WRITE, 0, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr);
  DWORD got = 0;
  const bool ok = h != INVALID_HANDLE_VALUE && DeviceIoControl(h, FSCTL_SET_REPARSE_POINT, buf.data(), static_cast<DWORD>(buf.size()), nullptr, 0, &got, nullptr);
  if (h != INVALID_HANDLE_VALUE) CloseHandle(h);
  if (!ok) RemoveDirectoryW(at.c_str());
  return ok;
#else
  return ::symlink(target.c_str(), link.c_str()) == 0;
#endif
}
// Remove a link itself (not what it points at).
inline bool remove_link(const std::string &path) {
#ifdef _WIN32
  return RemoveDirectoryA(path.c_str()) != 0 || DeleteFileA(path.c_str()) != 0;   // a link to a folder is removed as a folder
#else
  return ::unlink(path.c_str()) == 0;
#endif
}
// Put `tmp` in place of `path`, replacing it, in one step that cannot be half done.
inline bool replace(const std::string &tmp, const std::string &path) {
#ifdef _WIN32
  return MoveFileExA(tmp.c_str(), path.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) != 0;
#else
  return ::rename(tmp.c_str(), path.c_str()) == 0;
#endif
}
// Move a folder or a file to a new name on the same disk, in one step, never onto something that is there already.
inline bool move(const std::string &from, const std::string &to) {
#ifdef _WIN32
  return MoveFileExA(from.c_str(), to.c_str(), 0) != 0;   // without MOVEFILE_REPLACE_EXISTING: refused if `to` exists
#else
  struct stat st;
  if (::lstat(to.c_str(), &st) == 0) return false;   // rename() would put a folder in place of an empty one
  return ::rename(from.c_str(), to.c_str()) == 0;
#endif
}
// Readable and writable by the owner only (0600, 0700). Windows keeps files
// under the user's profile private to that user already.
inline void owner_only(const std::string &path, int mode) {
#ifdef _WIN32
  (void)path; (void)mode;
#else
  ::chmod(path.c_str(), static_cast<mode_t>(mode));
#endif
}
// The full, real path of something that exists, with "/" between its parts on
// every system. False if it does not exist.
inline bool real_path(const std::string &path, std::string &out) {
#ifdef _WIN32
  char buf[MAX_PATH * 4];
  if (!_fullpath(buf, path.c_str(), sizeof buf) || GetFileAttributesA(buf) == INVALID_FILE_ATTRIBUTES) return false;
  out = buf;
  for (char &c : out) if (c == '\\') c = '/';
  while (out.size() > 3 && out.back() == '/') out.pop_back();
  return true;
#else
  char buf[4096];
  if (!::realpath(path.c_str(), buf)) return false;
  out = buf;
  return true;
#endif
}
// Where something that exists really is, every link and junction on the way followed, with "/" between its parts.
// real_path does that elsewhere, but on Windows only tidies the path. False if it does not exist.
inline bool final_path(const std::string &path, std::string &out) {
#ifdef _WIN32
  HANDLE h = CreateFileA(path.c_str(), 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
  if (h == INVALID_HANDLE_VALUE) return false;
  char buf[MAX_PATH * 4];
  const DWORD n = GetFinalPathNameByHandleA(h, buf, sizeof buf, FILE_NAME_NORMALIZED | VOLUME_NAME_DOS);
  CloseHandle(h);
  if (n == 0 || n >= sizeof buf) return false;
  out.assign(buf, n);
  if (out.rfind("\\\\?\\UNC\\", 0) == 0) out = "//" + out.substr(8);   // \\?\UNC\server\share
  else if (out.rfind("\\\\?\\", 0) == 0) out = out.substr(4);          // \\?\C:\...
  for (char &c : out) if (c == '\\') c = '/';
  return true;
#else
  return real_path(path, out);
#endif
}
// Bytes free on the disk that holds `path`; all ones if it cannot be told.
inline unsigned long long free_bytes(const std::string &path) {
#ifdef _WIN32
  ULARGE_INTEGER avail;
  if (GetDiskFreeSpaceExA(path.c_str(), &avail, nullptr, nullptr)) return avail.QuadPart;
#else
  struct statvfs v;
  if (::statvfs(path.c_str(), &v) == 0) return static_cast<unsigned long long>(v.f_bavail) * static_cast<unsigned long long>(v.f_frsize);
#endif
  return ~0ULL;
}
inline bool seek(FILE *f, unsigned long long offset) {
#ifdef _WIN32
  return ::_fseeki64(f, static_cast<long long>(offset), SEEK_SET) == 0;
#else
  return ::fseeko(f, static_cast<off_t>(offset), SEEK_SET) == 0;
#endif
}

// ---- the machine ------------------------------------------------------------------------
inline unsigned long long memory_mb() {
#ifdef _WIN32
  MEMORYSTATUSEX m;
  m.dwLength = sizeof m;
  return GlobalMemoryStatusEx(&m) ? m.ullTotalPhys >> 20 : 0;
#else
  long pages = ::sysconf(_SC_PHYS_PAGES), page_size = ::sysconf(_SC_PAGESIZE);
  return pages > 0 && page_size > 0 ? static_cast<unsigned long long>(pages) * static_cast<unsigned long long>(page_size) >> 20 : 0;
#endif
}
inline std::string host_name() {
  char name[256] = {0};
  return ::gethostname(name, sizeof name - 1) == 0 ? name : "";
}
// The IPv4 addresses this machine has on its networks.
inline std::vector<std::string> ipv4_addresses() {
  std::vector<std::string> out;
#ifdef _WIN32
  ULONG size = 16 * 1024;
  std::vector<unsigned char> buf(size);
  auto *list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
  if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER, nullptr, list, &size) == ERROR_BUFFER_OVERFLOW) {
    buf.resize(size);
    list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
    if (GetAdaptersAddresses(AF_INET, GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER, nullptr, list, &size) != NO_ERROR) return out;
  }
  for (auto *a = list; a; a = a->Next) {
    for (auto *u = a->FirstUnicastAddress; u; u = u->Next) {
      char text[INET_ADDRSTRLEN];
      if (u->Address.lpSockaddr->sa_family == AF_INET && ::inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in *>(u->Address.lpSockaddr)->sin_addr, text, sizeof text)) out.push_back(text);
    }
  }
#else
  ifaddrs *list = nullptr;
  if (::getifaddrs(&list) == 0) {
    for (ifaddrs *i = list; i; i = i->ifa_next) {
      if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET) continue;
      char text[INET_ADDRSTRLEN];
      if (::inet_ntop(AF_INET, &reinterpret_cast<sockaddr_in *>(i->ifa_addr)->sin_addr, text, sizeof text)) out.push_back(text);
    }
    ::freeifaddrs(list);
  }
#endif
  return out;
}
// ---- the name on the home network ----------------------------------------------------------

// An address another device on the network could reach this machine at: IPv4, on a network interface that is up and
// takes multicast (so not the loopback, and not a VPN's point-to-point tunnel), with the interface's index.
struct LanAddress {
  unsigned index;
  in_addr addr;
  bool operator==(const LanAddress &o) const { return index == o.index && addr.s_addr == o.addr.s_addr; }
};
inline std::vector<LanAddress> lan_addresses() {
  std::vector<LanAddress> out;
#ifdef _WIN32
  ULONG size = 16 * 1024;
  std::vector<unsigned char> buf(size);
  auto *list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
  const ULONG flags = GAA_FLAG_SKIP_ANYCAST | GAA_FLAG_SKIP_MULTICAST | GAA_FLAG_SKIP_DNS_SERVER;
  ULONG rc = GetAdaptersAddresses(AF_INET, flags, nullptr, list, &size);
  if (rc == ERROR_BUFFER_OVERFLOW) {
    buf.resize(size);
    list = reinterpret_cast<IP_ADAPTER_ADDRESSES *>(buf.data());
    rc = GetAdaptersAddresses(AF_INET, flags, nullptr, list, &size);
  }
  if (rc != NO_ERROR) return out;
  for (auto *a = list; a; a = a->Next) {
    if (a->OperStatus != IfOperStatusUp || a->IfType == IF_TYPE_SOFTWARE_LOOPBACK || a->IfType == IF_TYPE_TUNNEL || (a->Flags & IP_ADAPTER_NO_MULTICAST)) continue;
    for (auto *u = a->FirstUnicastAddress; u; u = u->Next)
      if (u->Address.lpSockaddr->sa_family == AF_INET) out.push_back({a->IfIndex, reinterpret_cast<sockaddr_in *>(u->Address.lpSockaddr)->sin_addr});
  }
#else
  ifaddrs *list = nullptr;
  if (::getifaddrs(&list) != 0) return out;
  for (ifaddrs *i = list; i; i = i->ifa_next) {
    const unsigned f = i->ifa_flags;
    if (!i->ifa_addr || i->ifa_addr->sa_family != AF_INET || !(f & IFF_UP) || !(f & IFF_RUNNING) || !(f & IFF_MULTICAST) || (f & IFF_LOOPBACK) || (f & IFF_POINTOPOINT)) continue;
    if (unsigned index = ::if_nametoindex(i->ifa_name)) out.push_back({index, reinterpret_cast<sockaddr_in *>(i->ifa_addr)->sin_addr});
  }
  ::freeifaddrs(list);
#endif
  return out;
}

// Answer to `name` ("learner-servr.local") on the home network, by multicast DNS: the way a printer or a phone is
// found by its name. Each address from lan_addresses() is announced under it, on its own interface, through the
// system's own responder: Bonjour (mDNSResponder) on macOS, the DNS Client service on Windows 10 and later. Nothing
// here listens on the network itself. A thread looks at the addresses every 30 seconds and announces again when they
// change, for as long as the server runs; when the server stops, the system withdraws the name. `say` is told what
// happened, once each: the name announced, or taken by another device (with the addresses that device answers at), or
// that this system cannot announce it from here (then false is returned, and `say` has been told what to do instead).
// On macOS a name another device has is asked for again every 30 seconds, so it is this hub's once that device stops
// answering to it, without a restart.
inline bool announce(const std::string &name, int port, std::function<void(const std::string &)> say) {
  auto listed = [](const std::vector<LanAddress> &now) {
    std::string text;
    for (const LanAddress &a : now) {
      char ip[INET_ADDRSTRLEN] = "";
      ::inet_ntop(AF_INET, &a.addr, ip, sizeof ip);
      text += (text.empty() ? "" : ", ") + std::string(ip);
    }
    return text;
  };
#if defined(__APPLE__)
  (void)port;
  // What Bonjour said about this round's records. Each is answered once Bonjour has checked that nobody else on the
  // network has the name (a second or so), and again if another device claims the name later. A refused record is
  // left to this program to deal with (dns_sd.h, DNSServiceRegisterRecord): it no longer answers, and the name is
  // asked for again at the next round.
  struct State {
    std::string name;
    std::function<void(const std::string &)> say;
    std::vector<LanAddress> mine;                          // the addresses announced this round
    int waiting = 0;                                       // records Bonjour has not answered yet
    bool refused = false;                                  // another device answers to the name
    DNSServiceErrorType failed = kDNSServiceErr_NoError;   // any other refusal
    std::vector<std::string> others;                       // where the name was found answering after a refusal, at most 8
  };
  auto *st = new State{name, std::move(say), {}, 0, false, kDNSServiceErr_NoError, {}};   // lives as long as the thread, which is as long as the server
  std::thread([st, listed] {
    auto reply = [](DNSServiceRef, DNSRecordRef, DNSServiceFlags, DNSServiceErrorType err, void *context) {
      auto *s = static_cast<State *>(context);
      if (s->waiting > 0) --s->waiting;
      if (err == kDNSServiceErr_NameConflict) s->refused = true;
      else if (err != kDNSServiceErr_NoError) s->failed = err;
    };
    // After a refusal: the addresses the name does answer at, this machine's own left out (one may still be
    // announced on another interface).
    auto found = [](DNSServiceRef, DNSServiceFlags flags, uint32_t, DNSServiceErrorType err, const char *, uint16_t, uint16_t,
                    uint16_t rdlen, const void *rdata, uint32_t, void *context) {
      auto *s = static_cast<State *>(context);
      if (err != kDNSServiceErr_NoError || !(flags & kDNSServiceFlagsAdd) || rdlen != sizeof(in_addr) || s->others.size() >= 8) return;
      in_addr a;
      std::memcpy(&a, rdata, sizeof a);
      for (const LanAddress &m : s->mine)
        if (m.addr.s_addr == a.s_addr) return;
      char ip[INET_ADDRSTRLEN] = "";
      ::inet_ntop(AF_INET, &a, ip, sizeof ip);
      for (const std::string &o : s->others)
        if (o == ip) return;
      s->others.push_back(ip);
    };
    const std::string fqdn = st->name + ".", label = st->name.substr(0, st->name.find('.'));
    enum class Said { nothing, announced, refused, failed } said = Said::nothing;   // the last thing said, so each is said once
    DNSServiceRef conn = nullptr, lookup = nullptr;
    bool looking = false;   // a refusal is being looked into: whose the name is
    std::chrono::steady_clock::time_point looked_until;
    std::vector<LanAddress> have;
    // Say what this round has come to, once.
    auto tell = [&] {
      if (looking) {
        if (lookup && std::chrono::steady_clock::now() < looked_until) return;
        if (lookup) { DNSServiceRefDeallocate(lookup); lookup = nullptr; }
        looking = false;
        std::string at;
        for (const std::string &o : st->others) at += (at.empty() ? "" : ", ") + o;
        st->say("another device on this network already answers to " + st->name + (at.empty() ? "" : " (at " + at + ")") +
                ", so other devices may reach it instead of this hub: stop the hub on it, or rename it if that machine is itself named " +
                label + ". This hub asks for the name again every 30 seconds");
        said = Said::refused;
        return;
      }
      if (st->refused) {
        if (said == Said::refused) return;   // told already; asked for again at each round
        looking = true;
        looked_until = std::chrono::steady_clock::now() + std::chrono::seconds(3);
        if (DNSServiceQueryRecord(&lookup, 0, 0, fqdn.c_str(), kDNSServiceType_A, kDNSServiceClass_IN, found, st) != kDNSServiceErr_NoError) lookup = nullptr;
        return;
      }
      if (st->failed != kDNSServiceErr_NoError) {
        if (said != Said::failed) st->say("could not announce " + st->name + " (Bonjour error " + std::to_string(st->failed) + "); trying again every 30 seconds");
        said = Said::failed;
        return;
      }
      if (st->waiting == 0 && said != Said::announced) {
        st->say("announced " + st->name + " at " + listed(st->mine) + (said == Said::refused ? ": no other device answers to it now" : ""));
        said = Said::announced;
      }
    };
    for (;;) {
      std::vector<LanAddress> now = lan_addresses();
      const bool moved = !(now == have);
      // A round: when the addresses change, when Bonjour comes back, and after a refusal, so a name another device had
      // is this hub's again once that device stops answering to it.
      if (moved || !conn || st->refused || st->failed != kDNSServiceErr_NoError) {
        if (lookup) { DNSServiceRefDeallocate(lookup); lookup = nullptr; }
        looking = false;
        if (conn) { DNSServiceRefDeallocate(conn); conn = nullptr; }   // withdraws every record made on it, and frees the refused ones
        have = now;
        if (moved && said == Said::announced) said = Said::nothing;   // the new addresses are told
        st->mine = now;
        st->waiting = 0;
        st->refused = false;
        st->failed = kDNSServiceErr_NoError;
        st->others.clear();
        if (!now.empty() && DNSServiceCreateConnection(&conn) == kDNSServiceErr_NoError) {
          for (const LanAddress &a : now) {
            DNSRecordRef record;
            const DNSServiceErrorType err = DNSServiceRegisterRecord(conn, &record, kDNSServiceFlagsUnique, a.index, fqdn.c_str(), kDNSServiceType_A,
                                                                     kDNSServiceClass_IN, sizeof a.addr, &a.addr, 120, reply, st);
            if (err == kDNSServiceErr_NoError) ++st->waiting;
            else st->failed = err;
          }
        } else if (!now.empty()) {
          conn = nullptr;
          if (said != Said::failed) st->say("could not reach Bonjour to announce " + st->name + "; trying again every 30 seconds");
          said = Said::failed;
        }
      }
      if (!conn) { std::this_thread::sleep_for(std::chrono::seconds(30)); continue; }
      // Bonjour's answers, until it is time to look at the addresses again.
      const auto until = std::chrono::steady_clock::now() + std::chrono::seconds(30);
      for (;;) {
        tell();
        const auto t = std::chrono::steady_clock::now();
        if (t >= until) break;
        const auto next = looking && looked_until < until ? looked_until : until;
        const int left = static_cast<int>(std::chrono::ceil<std::chrono::milliseconds>(next - t).count());
        pollfd p[2] = {{DNSServiceRefSockFD(conn), POLLIN, 0}, {lookup ? DNSServiceRefSockFD(lookup) : -1, POLLIN, 0}};   // -1: not polled
        if (::poll(p, 2, left) <= 0) continue;
        if (p[1].revents && DNSServiceProcessResult(lookup) != kDNSServiceErr_NoError) {
          DNSServiceRefDeallocate(lookup);   // told with what was found so far
          lookup = nullptr;
        }
        if (p[0].revents && DNSServiceProcessResult(conn) != kDNSServiceErr_NoError) {
          if (lookup) { DNSServiceRefDeallocate(lookup); lookup = nullptr; }
          looking = false;
          DNSServiceRefDeallocate(conn);   // Bonjour restarted: everything is announced again
          conn = nullptr;
          break;
        }
      }
    }
  }).detach();
  return true;
#elif defined(_WIN32)
  // Windows announces a host name through a service registered under it: "Learner-servr._https._tcp.local" on
  // `name`, at one address. Written for Windows 10 1809 and later (dnsapi); not yet built or tried there.
  struct State { std::wstring instance, host; int port; std::function<void(const std::string &)> say; std::string name; };
  std::wstring host(name.begin(), name.end()), label(name.begin(), name.begin() + static_cast<std::ptrdiff_t>(name.find('.')));
  if (!label.empty()) label[0] = static_cast<wchar_t>(std::towupper(label[0]));
  auto *st = new State{label + L"._https._tcp.local", host, port, std::move(say), name};
  std::thread([st, listed] {
    static State *current = nullptr;
    current = st;
    auto done = [](DWORD status, PVOID, PDNS_SERVICE_INSTANCE instance) {
      if (instance) DnsServiceFreeInstance(instance);
      if (status != ERROR_SUCCESS && current) current->say("could not announce " + current->name + " (Windows error " + std::to_string(status) + ")");
    };
    DNS_SERVICE_REGISTER_REQUEST request{};
    PDNS_SERVICE_INSTANCE instance = nullptr;
    std::vector<LanAddress> have;
    for (;;) {
      std::vector<LanAddress> now = lan_addresses();
      if (!(now == have)) {
        if (instance) { DnsServiceDeRegister(&request, nullptr); DnsServiceFreeInstance(instance); instance = nullptr; }
        have = now;
        if (!now.empty()) {
          IP4_ADDRESS ip = now[0].addr.s_addr;
          instance = DnsServiceConstructInstance(st->instance.c_str(), st->host.c_str(), &ip, nullptr, static_cast<WORD>(st->port), 0, 0, 0, nullptr, nullptr);
          request = DNS_SERVICE_REGISTER_REQUEST{};
          request.Version = DNS_QUERY_REQUEST_VERSION1;
          request.InterfaceIndex = now[0].index;
          request.pServiceInstance = instance;
          request.pRegisterCompletionCallback = done;
          if (instance && DnsServiceRegister(&request, nullptr) == DNS_REQUEST_PENDING) st->say("announced " + st->name + " at " + listed({now[0]}));
          else st->say("could not announce " + st->name + " (Windows 10 1809 or later is needed)");
        }
      }
      std::this_thread::sleep_for(std::chrono::seconds(30));
    }
  }).detach();
  return true;
#else
  // Linux has no call for this that every system has. A Raspberry Pi's avahi-daemon announces the machine's own name,
  // so the machine is given this one instead.
  (void)port; (void)listed;
  const std::string label = name.substr(0, name.find('.'));
  say(name + " is not announced from Linux. Name this machine " + label + " and avahi announces it: sudo hostnamectl set-hostname " + label);
  return false;
#endif
}

// Where certificates and the list of paired devices are kept unless told otherwise.
inline std::string default_state_dir() {
#ifdef _WIN32
  const char *base = std::getenv("APPDATA");
  std::string dir = std::string(base ? base : ".") + "/hub";
  for (char &c : dir) if (c == '\\') c = '/';
  return dir;
#else
  const char *home = std::getenv("HOME");
  return std::string(home ? home : ".") + "/.config/hub";
#endif
}
// The person's own folder, what "~" stands for in a path typed at this computer, with "/" between its parts. "" if not known.
inline std::string home_folder() {
#ifdef _WIN32
  const char *home = std::getenv("USERPROFILE");
#else
  const char *home = std::getenv("HOME");
#endif
  std::string dir = home ? home : "";
  for (char &c : dir) if (c == '\\') c = '/';
  return dir;
}
// A name Windows treats specially whatever its extension (CON, NUL, COM1...),
// or one it would quietly alter (ending in a dot or a space), or one that
// names a stream or a drive (":"). Such a part is never a file of ours.
inline bool odd_on_windows(const std::string &part) {
  if (part.find(':') != std::string::npos || part.back() == '.' || part.back() == ' ') return true;
  std::string stem = part.substr(0, part.find('.'));
  for (char &c : stem) c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
  static const char *reserved[] = {"CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8", "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9"};
  for (const char *r : reserved) if (stem == r) return true;
  return false;
}
// A path longer than the system will open. Windows stops at 259 characters
// for the whole path (counted in UTF-16 units); elsewhere the limit is on
// each part, 255 bytes, and on the whole, PATH_MAX.
inline bool path_too_long(const std::string &path) {
#ifdef _WIN32
  size_t units = 0;
  for (unsigned char c : path) if ((c & 0xC0) != 0x80) units += c >= 0xF0 ? 2 : 1;
  return units >= MAX_PATH;
#else
  if (path.size() >= PATH_MAX) return true;
  size_t part = 0;
  for (char c : path) { part = c == '/' ? 0 : part + 1; if (part > 255) return true; }
  return false;
#endif
}

// Show a file or a folder of this computer to the person at it, in the system's own file manager: Finder with it
// selected (macOS: `open -R`), File Explorer with it selected (Windows: `explorer /select,`), and elsewhere the folder
// it is in, or the folder itself, opened by whatever opens folders (`xdg-open`; Linux has no one way to select a file).
// `path` is a full, real path. The program is started directly, never through a shell, so nothing in a name is read as
// a command, and it is given none of the server's open files or sockets (a file manager left running would otherwise
// hold the hub's port after the hub stops). HUB_REVEAL_WITH, if set, names a program to start in its place with the
// path as its one argument (the tests: no file manager is opened there). `how` says what was used, for the person.
// False if it could not be started, or said at once that it failed (no desktop to show it on, a Raspberry Pi run as a
// service); a program still running after five seconds is taken to have done it and is left to finish.
inline bool reveal(const std::string &path, bool folder, std::string &how) {
  const char *with = std::getenv("HUB_REVEAL_WITH");
#ifdef _WIN32
  (void)folder;
  const auto wide = [](const std::string &s) {
    const int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, nullptr, 0);
    std::wstring w(n > 1 ? static_cast<size_t>(n - 1) : 0, L'\0');
    if (n > 1) MultiByteToWideChar(CP_UTF8, 0, s.c_str(), -1, &w[0], n);
    return w;
  };
  std::string at = path;
  for (char &c : at) if (c == '/') c = '\\';
  // A name on Windows cannot hold a '"', so the quotes around the path cannot be closed early by it.
  std::wstring line = with && *with ? L"\"" + wide(with) + L"\" \"" + wide(at) + L"\"" : L"explorer.exe /select,\"" + wide(at) + L"\"";
  how = with && *with ? "HUB_REVEAL_WITH" : "File Explorer";
  STARTUPINFOW si{};
  si.cb = sizeof si;
  PROCESS_INFORMATION pi{};
  if (!CreateProcessW(nullptr, &line[0], nullptr, nullptr, FALSE, 0, nullptr, nullptr, &si, &pi)) return false;
  // explorer.exe's exit code says nothing (it is 1 when it worked), so it is not waited for, except a stand-in's.
  if (with && *with) {
    DWORD code = 1;
    if (WaitForSingleObject(pi.hProcess, 5000) == WAIT_OBJECT_0) GetExitCodeProcess(pi.hProcess, &code); else code = 0;
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return code == 0;
  }
  CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
  return true;
#else
  std::vector<std::string> args;
  if (with && *with) { args = {with, path}; how = "HUB_REVEAL_WITH"; }
  else {
#  ifdef __APPLE__
    args = {"/usr/bin/open", "-R", path};
    how = "Finder";
#  else
    std::string where = path;
    if (!folder) { const size_t cut = where.rfind('/'); where = cut == 0 ? "/" : where.substr(0, cut); }
    // Found on PATH here, before the fork: the child does nothing but close files and start it.
    const char *dirs = std::getenv("PATH");
    std::string found, list = dirs ? dirs : "/usr/local/bin:/usr/bin:/bin";
    for (size_t at = 0; at <= list.size() && found.empty();) {
      const size_t end = list.find(':', at);
      const std::string dir = list.substr(at, end == std::string::npos ? std::string::npos : end - at);
      if (!dir.empty() && ::access((dir + "/xdg-open").c_str(), X_OK) == 0) found = dir + "/xdg-open";
      if (end == std::string::npos) break;
      at = end + 1;
    }
    if (found.empty()) return false;
    args = {found, where};
    how = "the file manager";
#  endif
  }
  std::vector<char *> argv;
  for (std::string &a : args) argv.push_back(&a[0]);
  argv.push_back(nullptr);
  struct rlimit rl{};
  const long most = ::getrlimit(RLIMIT_NOFILE, &rl) == 0 && rl.rlim_cur != RLIM_INFINITY && rl.rlim_cur < 65536 ? static_cast<long>(rl.rlim_cur) : 65536;
  const pid_t pid = ::fork();
  if (pid < 0) return false;
  if (pid == 0) {
    for (long fd = 3; fd < most; fd++) ::close(static_cast<int>(fd));
    ::execv(argv[0], argv.data());
    ::_exit(127);
  }
  for (int i = 0; i < 100; i++) {
    int status = 0;
    const pid_t got = ::waitpid(pid, &status, WNOHANG);
    if (got == pid) return WIFEXITED(status) && WEXITSTATUS(status) == 0;
    if (got < 0) return false;
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
  }
  std::thread([pid] { int status = 0; ::waitpid(pid, &status, 0); }).detach();   // still going: reaped when it ends
  return true;
#endif
}

} // namespace sys
