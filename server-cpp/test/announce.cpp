// The hub's name on the network, macOS half (src/bonjour.hpp), run against a scripted Bonjour (test/fake/dns_sd.h):
// what is said, and when, for each thing Bonjour can answer. It checks the decisions, on any system with POSIX
// sockets; it does not show what a real Bonjour answers, which only a Mac can.
//
// The script follows mDNSResponder's rules as read in its source (see bonjour.hpp): a record is refused when another
// device answers to the name, when this machine holds the name under another registration, and (for one round) when
// the records being replaced are not gone yet. A question put to the network is answered with what the network
// holds; one put to this machine alone, with this machine's other registrations.
#include <unistd.h>
#include <netinet/in.h>

#include <cstdio>
#include <cstring>
#include <deque>
#include <mutex>

namespace sys {
struct LanAddress {
  unsigned index;
  in_addr addr;
  bool operator==(const LanAddress &o) const { return index == o.index && addr.s_addr == o.addr.s_addr; }
};
}   // namespace sys
#include "../src/bonjour.hpp"

static in_addr ip(const char *text) {
  in_addr a{};
  ::inet_pton(AF_INET, text, &a);
  return a;
}

// One scripted network and machine. Each scenario has its own, used by its own thread.
struct World {
  std::mutex lock;
  std::vector<in_addr> network;   // addresses other answers on the network give for the name
  std::vector<in_addr> machine;   // addresses this machine holds the name at, under another registration
  int stale = 0;                  // connections still to refuse with nobody answering (records not yet gone)
  bool down = false;              // Bonjour is not running
  std::vector<sys::LanAddress> lan{{4, ip("192.168.1.5")}};
  std::vector<in_addr> own{ip("127.0.0.1"), ip("192.168.1.5")};
  int alive = 0, most = 0, connections = 0;
  _DNSServiceRef_t *current = nullptr;
  std::vector<std::string> said;
};
static thread_local World *world = nullptr;

struct Event {
  DNSServiceRegisterRecordReply record = nullptr;
  DNSServiceGetAddrInfoReply address = nullptr;
  DNSServiceErrorType err = kDNSServiceErr_NoError;
  in_addr ip{};
  void *context = nullptr;
};
struct _DNSServiceRef_t {
  int fds[2] = {-1, -1};
  std::deque<Event> events;
  std::vector<Event> records;   // the records that stand, for a conflict that comes later
  bool refuse = false;          // this connection's records are refused with nobody answering
};
static void push(_DNSServiceRef_t *c, const Event &e) {
  c->events.push_back(e);
  const char byte = 1;
  if (::write(c->fds[1], &byte, 1) != 1) std::abort();
}

DNSServiceErrorType DNSServiceCreateConnection(DNSServiceRef *sdRef) {
  std::lock_guard<std::mutex> hold(world->lock);
  if (world->down) return kDNSServiceErr_ServiceNotRunning;
  auto *c = new _DNSServiceRef_t;
  if (::socketpair(AF_UNIX, SOCK_STREAM, 0, c->fds) != 0) std::abort();
  if (world->stale > 0) { --world->stale; c->refuse = true; }
  world->most = std::max(world->most, ++world->alive);
  ++world->connections;
  world->current = c;
  *sdRef = c;
  return kDNSServiceErr_NoError;
}
void DNSServiceRefDeallocate(DNSServiceRef c) {
  std::lock_guard<std::mutex> hold(world->lock);
  ::close(c->fds[0]);
  ::close(c->fds[1]);
  --world->alive;
  if (world->current == c) world->current = nullptr;
  delete c;
}
int DNSServiceRefSockFD(DNSServiceRef c) { return c->fds[0]; }
DNSServiceErrorType DNSServiceProcessResult(DNSServiceRef c) {
  std::deque<Event> events;
  {
    std::lock_guard<std::mutex> hold(world->lock);
    char bytes[64];
    if (::read(c->fds[0], bytes, sizeof bytes) <= 0) return kDNSServiceErr_ServiceNotRunning;
    events.swap(c->events);
  }
  for (const Event &e : events) {
    if (e.record) e.record(c, nullptr, 0, e.err, e.context);
    if (e.address) {
      sockaddr_in sa{};
      sa.sin_family = AF_INET;
      sa.sin_addr = e.ip;
      e.address(c, kDNSServiceFlagsAdd, 4, kDNSServiceErr_NoError, "learner-servr.local.", reinterpret_cast<const sockaddr *>(&sa), 120, e.context);
    }
  }
  return kDNSServiceErr_NoError;
}
DNSServiceErrorType DNSServiceRegisterRecord(DNSServiceRef c, DNSRecordRef *, DNSServiceFlags, uint32_t, const char *, uint16_t, uint16_t, uint16_t, const void *, uint32_t,
                                             DNSServiceRegisterRecordReply callBack, void *context) {
  std::lock_guard<std::mutex> hold(world->lock);
  Event e;
  e.record = callBack;
  e.context = context;
  if (c->refuse || !world->network.empty() || !world->machine.empty()) e.err = kDNSServiceErr_NameConflict;
  else c->records.push_back(e);
  push(c, e);
  return kDNSServiceErr_NoError;
}
DNSServiceErrorType DNSServiceGetAddrInfo(DNSServiceRef *sdRef, DNSServiceFlags flags, uint32_t interfaceIndex, DNSServiceProtocol, const char *,
                                          DNSServiceGetAddrInfoReply callBack, void *context) {
  if (!(flags & kDNSServiceFlagsShareConnection) || !*sdRef) std::abort();   // a question of its own would be a second connection
  std::lock_guard<std::mutex> hold(world->lock);
  for (const in_addr &a : interfaceIndex == kDNSServiceInterfaceIndexLocalOnly ? world->machine : world->network) {
    Event e;
    e.address = callBack;
    e.context = context;
    e.ip = a;
    push(*sdRef, e);
  }
  return kDNSServiceErr_NoError;
}
// Another device claims the name later: Bonjour tells every record that stood.
static void claim(World &w) {
  std::lock_guard<std::mutex> hold(w.lock);
  if (!w.current) return;
  for (Event e : w.current->records) {
    e.err = kDNSServiceErr_NameConflict;
    push(w.current, e);
  }
  w.current->records.clear();
}

static const sys::AnnounceTimes TIMES{400, 80, 40};   // a round, the short round, the look: milliseconds
static World &start() {
  auto *w = new World;   // never freed: its thread runs to the end of the program
  std::thread([w] {
    world = w;
    sys::bonjour_announce(
        "learner-servr.local", [w](const std::string &what) { std::lock_guard<std::mutex> hold(w->lock); w->said.push_back(what); },
        [w] { std::lock_guard<std::mutex> hold(w->lock); return w->lan; }, [w] { std::lock_guard<std::mutex> hold(w->lock); return w->own; }, TIMES);
  }).detach();
  return *w;
}
static void rounds(double n) { std::this_thread::sleep_for(std::chrono::milliseconds(static_cast<int>(n * TIMES.round))); }
static std::vector<std::string> said(World &w) {
  std::lock_guard<std::mutex> hold(w.lock);
  return w.said;
}
template <class F> static void with(World &w, F change) {
  std::lock_guard<std::mutex> hold(w.lock);
  change(w);
}

static int checks = 0, failures = 0;
static void check(bool ok, const char *what, const std::vector<std::string> &heard = {}) {
  ++checks;
  if (ok) return;
  ++failures;
  std::printf("FAILED: %s\n", what);
  for (const std::string &s : heard) std::printf("    said: %s\n", s.c_str());
}
static bool begins(const std::string &s, const char *with_) { return s.rfind(with_, 0) == 0; }
static bool has(const std::string &s, const char *part) { return s.find(part) != std::string::npos; }

int main() {
  const char *ANNOUNCED = "announced learner-servr.local at 192.168.1.5", *HERE = "this computer answers to learner-servr.local already, at ",
             *OTHER = "another computer on this network answers to learner-servr.local";

  {   // Nobody has the name.
    World &w = start();
    rounds(2.5);
    auto s = said(w);
    check(s.size() == 1 && s[0] == ANNOUNCED, "a free name is announced, once", s);
    check(w.connections == 1, "and not asked for again");
  }
  {   // The machine is itself named learner-servr (macOS 14 and later refuse at once): the report of 9 December 2026.
    World &w = start();
    with(w, [](World &x) { x.machine = {ip("192.168.1.5")}; });
    rounds(3.5);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], HERE) && has(s[0], "192.168.1.5") && has(s[0], "nothing to fix") && has(s[0], "pgrep -lf dns-sd"), "the machine's own name is not another computer, said once", s);
    check(w.connections >= 3, "the name is still asked for each round");
    with(w, [](World &x) { x.machine.clear(); });   // renamed, or the other program stopped
    rounds(1.5);
    s = said(w);
    check(s.size() == 2 && s[1] == ANNOUNCED, "and is announced by the hub when the machine lets go, without 'no other device'", s);
  }
  {   // Wi-Fi and a cable on one network, up to macOS 12: what answers on the network is this machine's other address.
    World &w = start();
    with(w, [](World &x) {
      x.lan.push_back({6, ip("192.168.1.6")});
      x.own.push_back(ip("192.168.1.6"));
      x.network = {ip("192.168.1.6")};
    });
    rounds(2.5);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], HERE) && has(s[0], "192.168.1.6"), "this machine's other interface is not another computer", s);
  }
  {   // Another computer has the name, then lets go.
    World &w = start();
    with(w, [](World &x) { x.network = {ip("192.168.1.77")}; });
    rounds(0.6);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], OTHER) && has(s[0], "Its address: 192.168.1.77."), "another computer is said at the first refusal, with its address", s);
    rounds(3);
    s = said(w);
    check(s.size() == 1, "and said once", s);
    with(w, [](World &x) { x.network.clear(); });
    rounds(1.5);
    s = said(w);
    check(s.size() == 2 && s[1] == std::string(ANNOUNCED) + ": no other device answers to it now", "the name is taken back when the other lets go", s);
  }
  {   // Another computer answers, and so does this machine: still another computer.
    World &w = start();
    with(w, [](World &x) { x.network = {ip("192.168.1.5"), ip("192.168.1.77")}; });
    rounds(0.6);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], OTHER) && has(s[0], "Its address: 192.168.1.77."), "one address that is not this machine's is another computer", s);
  }
  {   // A change of address: the new records are refused while the old ones are not gone, with nobody answering.
    World &w = start();
    rounds(0.5);
    with(w, [](World &x) {
      x.lan = {{4, ip("192.168.1.9")}};
      x.own = {ip("127.0.0.1"), ip("192.168.1.9")};
      x.stale = 1;
    });
    rounds(1.6);   // the round that sees the change, the look and the short round
    auto s = said(w);
    check(s.size() == 2 && s[1] == "announced learner-servr.local at 192.168.1.9", "one refusal with nobody answering is asked again soon, and nothing is said of it", s);
  }
  {   // Refused over and over with nobody seen answering: said at the second refusal, as before this change.
    World &w = start();
    with(w, [](World &x) { x.stale = 1000; });
    rounds(0.15);
    check(said(w).empty(), "nothing is said at a first refusal with nobody answering");
    rounds(0.6);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], OTHER) && has(s[0], "Its address: dns-sd -G v4 learner-servr.local."), "a second refusal is another computer, with how to find it", s);
    rounds(2);
    check(said(w).size() == 1, "and said once");
  }
  {   // The name was this hub's; another device claims it later.
    World &w = start();
    rounds(0.5);
    with(w, [](World &x) { x.network = {ip("192.168.1.77")}; });
    claim(w);
    rounds(0.5);
    auto s = said(w);
    check(s.size() == 2 && begins(s[1], OTHER) && has(s[1], "192.168.1.77"), "a later claim is said", s);
  }
  {   // Bonjour is not running, then is.
    World &w = start();
    with(w, [](World &x) { x.down = true; });
    rounds(2.5);
    auto s = said(w);
    check(s.size() == 1 && begins(s[0], "could not announce learner-servr.local (Bonjour error -65563)"), "Bonjour not running is said once", s);
    with(w, [](World &x) { x.down = false; });
    rounds(1.5);
    s = said(w);
    check(s.size() == 2 && s[1] == ANNOUNCED, "and the name announced when it is back", s);
  }
  {   // No address, then one; two interfaces; never two connections.
    World &w = start();
    with(w, [](World &x) { x.lan.clear(); });
    rounds(1.5);
    check(said(w).empty() && w.connections == 0, "with no address nothing is asked or said");
    with(w, [](World &x) { x.lan = {{4, ip("192.168.1.5")}, {6, ip("10.0.0.2")}}; });
    rounds(1.5);
    auto s = said(w);
    check(s.size() == 1 && s[0] == "announced learner-servr.local at 192.168.1.5, 10.0.0.2", "each address is announced", s);
    check(w.most == 1, "never more than one connection");
  }

  std::printf("announce: %d of %d checks passed\n", checks - failures, checks);
  return failures ? 1 : 0;
}
