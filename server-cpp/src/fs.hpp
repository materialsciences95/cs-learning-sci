// What the server asks of the file system, in one place: listing a folder,
// what a path is, the disk's free space, and reading a file past 2 GB. On a
// computer this is readdir, stat and stdio; what differs on Windows comes from
// platform.hpp.
#pragma once

#include "platform.hpp"

#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

namespace fs {

struct Entry {
  const char *name;
  bool dir;          // a folder; otherwise a regular file (anything else is never reported)
  uint64_t size;
  int64_t time;      // when it was last written, in seconds since 1970
};

// Calls fn(const Entry &) for each entry of `dir` but "." and "..". False if
// `dir` cannot be opened. An entry that cannot be described is left out.
template <class Fn>
bool each(const std::string &dir, Fn &&fn) {
  DIR *d = ::opendir(dir.c_str());
  if (!d) return false;
  struct CloseDir { DIR *dir; ~CloseDir() { ::closedir(dir); } } close{d};
  for (;;) {
    errno = 0;
    dirent *de = ::readdir(d);
    if (!de) return errno == 0;
    const char *name = de->d_name;
    if (name[0] == '.' && (name[1] == '\0' || (name[1] == '.' && name[2] == '\0'))) continue;
    struct stat st;
#ifdef _WIN32
    if (::stat((dir + "/" + name).c_str(), &st) != 0) continue;
#else
    if (::fstatat(::dirfd(d), name, &st, 0) != 0) continue; // follows links, as stat() does
#endif
    if (!S_ISDIR(st.st_mode) && !S_ISREG(st.st_mode)) continue;
    Entry e{name, S_ISDIR(st.st_mode), static_cast<uint64_t>(st.st_size), static_cast<int64_t>(st.st_mtime)};
    fn(e);
  }
}

// What `path` is. False if it does not exist (or is neither a file nor a folder).
inline bool info(const std::string &path, bool &dir, uint64_t &size) {
  struct stat st;
  if (::stat(path.c_str(), &st) != 0 || (!S_ISDIR(st.st_mode) && !S_ISREG(st.st_mode))) return false;
  dir = S_ISDIR(st.st_mode);
  size = static_cast<uint64_t>(st.st_size);
  return true;
}
inline bool file_size(const std::string &path, uint64_t &size) { bool dir; return info(path, dir, size) && !dir; }

// When `path` was made on this disk (its creation, or "birth", time), in seconds since 1970; 0 when the system or the
// disk does not keep it. A file the hub wrote (an upload) was made when it arrived, unlike the time it was last written
// (`Entry::time`); but a file written anew in its place (an upload with replace=1, an edited scan, a published piece:
// every write goes to a new file renamed over the old) is a new file on Linux and macOS, made then; Windows may keep
// the old file's time (NTFS carries it over a rename to a name just taken away), so the two can differ there. Linux: statx's STATX_BTIME (glibc 2.28, a disk that keeps it: ext4,
// btrfs, xfs; not tmpfs or some network disks); macOS: st_birthtimespec; Windows: the creation time of the file's
// attributes. Follows links, as stat() does. (22 November 2026: Organize's "Added" column; REVIEW.md 165.)
inline int64_t born(const std::string &path) {
#if defined(_WIN32)
  WIN32_FILE_ATTRIBUTE_DATA d;
  if (!GetFileAttributesExA(path.c_str(), GetFileExInfoStandard, &d)) return 0;
  const uint64_t t = (static_cast<uint64_t>(d.ftCreationTime.dwHighDateTime) << 32) | d.ftCreationTime.dwLowDateTime;
  const uint64_t since1601 = 116444736000000000ULL;   // 100 ns steps from 1601 to 1970
  return t > since1601 ? static_cast<int64_t>((t - since1601) / 10000000ULL) : 0;
#elif defined(__APPLE__)
  struct stat st;
  return ::stat(path.c_str(), &st) == 0 ? static_cast<int64_t>(st.st_birthtimespec.tv_sec) : 0;
#elif defined(__linux__) && defined(STATX_BTIME)
  struct statx sx;
  if (::statx(AT_FDCWD, path.c_str(), AT_STATX_DONT_SYNC, STATX_BTIME, &sx) != 0 || !(sx.stx_mask & STATX_BTIME)) return 0;
  return sx.stx_btime.tv_sec > 0 ? static_cast<int64_t>(sx.stx_btime.tv_sec) : 0;
#else
  (void)path;
  return 0;
#endif
}

// Like lstat(): never follows a link. Windows has no lstat; there sys::is_link
// tells a link apart instead.
inline int lstat(const char *path, struct stat *st) {
#ifdef _WIN32
  return ::stat(path, st);
#else
  return ::lstat(path, st);
#endif
}

// The size of the disk `path` is on, and how much of it is free.
inline bool space(const std::string &path, uint64_t &total, uint64_t &free) {
#ifdef _WIN32
  ULARGE_INTEGER avail, all;
  if (!GetDiskFreeSpaceExA(path.c_str(), &avail, &all, nullptr)) return false;
  total = all.QuadPart;
  free = avail.QuadPart;
  return true;
#else
  struct statvfs v;
  if (::statvfs(path.c_str(), &v) != 0) return false;
  total = static_cast<uint64_t>(v.f_blocks) * static_cast<uint64_t>(v.f_frsize);
  free = static_cast<uint64_t>(v.f_bavail) * static_cast<uint64_t>(v.f_frsize);
  return true;
#endif
}

// A file opened for reading, with positions past 2 GB.
class Reader {
 public:
  Reader() = default;
  Reader(const Reader &) = delete;
  Reader &operator=(const Reader &) = delete;
  ~Reader() { close(); }

  bool open(const std::string &path) {
    close();
    file_ = sys::open_read(path);   // others may rename or delete it meanwhile (Windows: FILE_SHARE_DELETE)
    return file_ != nullptr;
  }
  bool seek(uint64_t at) { return file_ && sys::seek(file_, at); }
  // Up to `len` bytes; 0 at the end or on an error.
  size_t read(void *out, size_t len) { return file_ ? std::fread(out, 1, len, file_) : 0; }
  void close() {
    if (file_) { std::fclose(file_); file_ = nullptr; }
  }

 private:
  FILE *file_ = nullptr;
};

} // namespace fs
