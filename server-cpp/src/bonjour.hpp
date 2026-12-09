// The macOS half of sys::announce (platform.hpp): the hub's name kept on the home network through Bonjour.
// It is a file of its own so that it can be run anywhere against a scripted Bonjour (test/announce.cpp, with
// test/fake/dns_sd.h): nothing here is tried on a Mac by the checks, only its decisions. Include it after
// sys::LanAddress is defined.
#pragma once

#include <dns_sd.h>
#include <poll.h>
#include <sys/socket.h>
#include <netinet/in.h>
#include <arpa/inet.h>

#include <algorithm>
#include <chrono>
#include <functional>
#include <string>
#include <thread>
#include <vector>

namespace sys {

// How long each wait is, in milliseconds: a round (the addresses are looked at again, a refused name asked for again),
// the one short round after a first refusal, and how long Bonjour is given to say who answers to the name. `look` is
// shorter than `soon`, so that who answers is known before the name is asked for again.
struct AnnounceTimes {
  int round = 30000, soon = 3000, look = 2000;
};

// Answer to `name` at each of `addresses()`, on its own interface, for as long as the program runs; `say` is told what
// happened, once each. `own()` is every IPv4 address of this machine, on any interface. Never returns.
//
// A refusal (kDNSServiceErr_NameConflict) does not by itself mean another computer. Bonjour refuses a record for three
// reasons, and only the first is one:
//   1. another device on the network answers to the name (mDNS.c, mDNSCoreReceiveResponse);
//   2. this machine holds the name already under another registration: it is itself named so, or another program on
//      it announces the name. Since macOS 14 that is refused at once, with nothing asked on the network
//      (uds_daemon.c, conflictWithAuthRecordsOrFlush: same name, another type or other data, from another connection).
//      The same rule refuses this hub's own new records when the ones they replace, on the connection just closed,
//      are not gone yet: at a change of address;
//   3. up to macOS 12, this hub's own record for another interface, heard when two interfaces (Wi-Fi and a cable) are
//      on one network (mDNS.c, PacketRRConflict: records made here were not one set before uds_daemon.c gave them
//      `RRSet`, in macOS 13).
// So after a refusal Bonjour is asked who answers to the name, on the network and on this machine alone, and the
// answer decides what is said: every address this machine's own, and the name leads here already (2, 3); an address
// that is not, and it is another computer (1), named by that address. Nobody answering, the name is asked for once
// more after `soon` before anything is said (the records being replaced, in 2), and another computer is said only if
// that is refused too.
inline void bonjour_announce(const std::string &name, std::function<void(const std::string &)> say, std::function<std::vector<LanAddress>()> addresses,
                             std::function<std::vector<in_addr>()> own, AnnounceTimes times = {}) {
  using clock = std::chrono::steady_clock;
  auto text = [](const in_addr &a) {
    char ip[INET_ADDRSTRLEN] = "";
    ::inet_ntop(AF_INET, &a, ip, sizeof ip);
    return std::string(ip);
  };
  auto listed = [&text](const std::vector<LanAddress> &now) {
    std::string out;
    for (const LanAddress &a : now) out += (out.empty() ? "" : ", ") + text(a.addr);
    return out;
  };
  // What Bonjour has said about the records of one round. Each is answered once Bonjour has checked that nobody else
  // on the network has the name (a second or so), and again if another device claims the name later. A refused
  // record is dropped and answers no more (mDNSResponder, uds_daemon.c, regrecord_callback): nothing asks for the
  // name again unless this does, at the next round.
  struct Answers {
    int waiting = 0;                                       // records not answered yet
    DNSServiceErrorType failed = kDNSServiceErr_NoError;   // the last refusal; kDNSServiceErr_NameConflict: the name is held
    std::vector<in_addr> seen;                             // who answers to the name, asked after a refusal
  };
  auto reply = [](DNSServiceRef, DNSRecordRef, DNSServiceFlags, DNSServiceErrorType err, void *context) {
    auto *a = static_cast<Answers *>(context);
    if (a->waiting > 0) --a->waiting;
    if (err != kDNSServiceErr_NoError) a->failed = err;
  };
  auto found = [](DNSServiceRef, DNSServiceFlags flags, uint32_t, DNSServiceErrorType err, const char *, const sockaddr *address, uint32_t, void *context) {
    auto *a = static_cast<Answers *>(context);
    if (err != kDNSServiceErr_NoError || !(flags & kDNSServiceFlagsAdd) || !address || address->sa_family != AF_INET) return;
    const in_addr ip = reinterpret_cast<const sockaddr_in *>(address)->sin_addr;
    for (const in_addr &s : a->seen)
      if (s.s_addr == ip.s_addr) return;
    if (a->seen.size() < 16) a->seen.push_back(ip);
  };
  const std::string fqdn = name + ".", label = name.substr(0, name.find('.'));
  enum class Said { nothing, announced, taken, here, failed } said = Said::nothing;   // the last thing said: each is said once
  Answers got;   // Bonjour is given its address: it lives as long as this thread, which is as long as the server
  DNSServiceRef conn = nullptr;
  std::vector<LanAddress> have;
  int refused = 0;   // rounds refused, one after another, up to the one now
  for (;;) {
    std::vector<LanAddress> now = addresses();
    const bool moved = !(now == have);
    // A round: at a change of address, when Bonjour is back, and after a refusal, so that a name another device had
    // is this hub's again once that device stops answering to it. Asking takes nothing from a device that still
    // answers: Bonjour asks the network first, and whoever has the name keeps it.
    if (moved || !conn || got.failed != kDNSServiceErr_NoError) {
      refused = got.failed == kDNSServiceErr_NameConflict ? refused + 1 : 0;
      if (conn) { DNSServiceRefDeallocate(conn); conn = nullptr; }   // withdraws every record made on it, and ends what was asked on it
      have = now;
      if (moved && said == Said::announced) said = Said::nothing;   // the new addresses are said
      got = Answers{};
      if (!now.empty() && (got.failed = DNSServiceCreateConnection(&conn)) != kDNSServiceErr_NoError) conn = nullptr;
      for (const LanAddress &a : now) {
        if (!conn) break;
        DNSRecordRef record;
        const DNSServiceErrorType err = DNSServiceRegisterRecord(conn, &record, kDNSServiceFlagsUnique, a.index, fqdn.c_str(), kDNSServiceType_A,
                                                                 kDNSServiceClass_IN, sizeof a.addr, &a.addr, 120, reply, &got);
        if (err == kDNSServiceErr_NoError) ++got.waiting;
        else got.failed = err;
      }
    }
    // Bonjour's answers, until it is time to look at the addresses again.
    auto until = clock::now() + std::chrono::milliseconds(times.round);
    auto verdict = until;                   // when who answers is taken as known
    bool asked = false, judged = false;     // of this round's refusal
    for (;;) {
      if (got.failed == kDNSServiceErr_NameConflict && !asked) {
        // Who answers to the name: as any device on the network would ask, and among this machine's own records
        // (which a question put to the network is not always answered from). Both on the connection, so they end
        // with it; a question Bonjour will not take is one answer fewer, not a failure.
        asked = true;
        if (conn) {
          for (const uint32_t where : {uint32_t(0), uint32_t(kDNSServiceInterfaceIndexLocalOnly)}) {
            DNSServiceRef question = conn;
            DNSServiceGetAddrInfo(&question, kDNSServiceFlagsShareConnection, where, kDNSServiceProtocol_IPv4, fqdn.c_str(), found, &got);
          }
        }
        verdict = clock::now() + std::chrono::milliseconds(times.look);
        if (refused == 0) until = std::min(until, clock::now() + std::chrono::milliseconds(times.soon));   // a first refusal is asked again soon
      } else if (got.failed == kDNSServiceErr_NameConflict && !judged && clock::now() >= verdict) {
        judged = true;
        const std::vector<in_addr> mine = own();
        std::string others;   // the addresses that answer and are not this machine's
        for (const in_addr &s : got.seen)
          if (std::none_of(mine.begin(), mine.end(), [&s](const in_addr &m) { return m.s_addr == s.s_addr; })) others += (others.empty() ? "" : ", ") + text(s);
        if (!got.seen.empty() && others.empty()) {
          if (said != Said::here) {
            std::string at;
            for (const in_addr &s : got.seen) at += (at.empty() ? "" : ", ") + text(s);
            say("this computer answers to " + name + " already, at " + at + ": no other computer has the name. If this machine is itself named " + label +
                ", there is nothing to fix. If not, a program here holds the name and other devices may not reach the hub by it: `pgrep -lf dns-sd` " +
                "(a Time and Money that quit can leave its `dns-sd -P` behind, seen 24 November 2026), and stop it. This hub takes the name within 30 seconds of its letting go");
          }
          said = Said::here;
        } else if (!others.empty() || (refused > 0 && said != Said::here)) {   // silence after "here" changes nothing
          if (said != Said::taken)
            say("another computer on this network answers to " + name + ", so phones reach it instead of this hub. To fix it, on that computer: turn off Time and Money's " +
                "wifi sync and update Time and Money (a current one never takes the hub's name); or stop a hub running there; or rename the machine if it is itself named " + label +
                ". Its address: " + (others.empty() ? "dns-sd -G v4 " + name : others) + ". This hub takes the name back within 30 seconds of the other letting go");
          said = Said::taken;
        }
        // Otherwise a first refusal with nobody answering: asked again soon, and nothing said unless that is refused too.
      } else if (got.failed != kDNSServiceErr_NoError && got.failed != kDNSServiceErr_NameConflict) {
        if (said != Said::failed) say("could not announce " + name + " (Bonjour error " + std::to_string(got.failed) + "); trying again every 30 seconds");
        said = Said::failed;
      } else if (got.failed == kDNSServiceErr_NoError && conn && got.waiting == 0 && said != Said::announced) {
        say("announced " + name + " at " + listed(have) + (said == Said::taken ? ": no other device answers to it now" : ""));
        said = Said::announced;
      }
      // Wait for Bonjour until the round ends, or until who answers is to be judged if that comes first. A wait that
      // has run out is never handed to poll (a negative one would wait for ever).
      const bool judging = got.failed == kDNSServiceErr_NameConflict && asked && !judged && verdict < until;
      const auto left = std::chrono::duration_cast<std::chrono::milliseconds>((judging ? verdict : until) - clock::now()).count();
      if (left <= 0) {
        if (judging) continue;
        break;
      }
      if (!conn) { std::this_thread::sleep_for(std::chrono::milliseconds(left)); break; }
      pollfd p{DNSServiceRefSockFD(conn), POLLIN, 0};
      if (::poll(&p, 1, static_cast<int>(left)) > 0 && DNSServiceProcessResult(conn) != kDNSServiceErr_NoError) {
        DNSServiceRefDeallocate(conn);   // Bonjour restarted: everything is announced again
        conn = nullptr;
        break;
      }
    }
  }
}

}   // namespace sys
