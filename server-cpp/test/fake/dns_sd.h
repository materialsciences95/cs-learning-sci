// A stand-in for Apple's <dns_sd.h>, for test/announce.cpp: only what src/bonjour.hpp uses, with Apple's names,
// types and values. The functions are defined in test/announce.cpp, which plays Bonjour from a script.
#pragma once
#include <cstdint>
#include <sys/socket.h>

typedef struct _DNSServiceRef_t *DNSServiceRef;
typedef struct _DNSRecordRef_t *DNSRecordRef;
typedef uint32_t DNSServiceFlags;
typedef uint32_t DNSServiceProtocol;
typedef int32_t DNSServiceErrorType;

enum { kDNSServiceFlagsAdd = 0x2, kDNSServiceFlagsShared = 0x10, kDNSServiceFlagsUnique = 0x20, kDNSServiceFlagsShareConnection = 0x4000 };
enum { kDNSServiceErr_NoError = 0, kDNSServiceErr_NameConflict = -65548, kDNSServiceErr_ServiceNotRunning = -65563 };
enum { kDNSServiceType_A = 1, kDNSServiceClass_IN = 1, kDNSServiceProtocol_IPv4 = 0x01 };
#define kDNSServiceInterfaceIndexLocalOnly ((uint32_t)-1)

typedef void (*DNSServiceRegisterRecordReply)(DNSServiceRef, DNSRecordRef, DNSServiceFlags, DNSServiceErrorType, void *context);
typedef void (*DNSServiceGetAddrInfoReply)(DNSServiceRef, DNSServiceFlags, uint32_t interfaceIndex, DNSServiceErrorType, const char *hostname,
                                           const struct sockaddr *address, uint32_t ttl, void *context);

DNSServiceErrorType DNSServiceCreateConnection(DNSServiceRef *sdRef);
void DNSServiceRefDeallocate(DNSServiceRef sdRef);
int DNSServiceRefSockFD(DNSServiceRef sdRef);
DNSServiceErrorType DNSServiceProcessResult(DNSServiceRef sdRef);
DNSServiceErrorType DNSServiceRegisterRecord(DNSServiceRef sdRef, DNSRecordRef *RecordRef, DNSServiceFlags flags, uint32_t interfaceIndex, const char *fullname,
                                             uint16_t rrtype, uint16_t rrclass, uint16_t rdlen, const void *rdata, uint32_t ttl,
                                             DNSServiceRegisterRecordReply callBack, void *context);
DNSServiceErrorType DNSServiceGetAddrInfo(DNSServiceRef *sdRef, DNSServiceFlags flags, uint32_t interfaceIndex, DNSServiceProtocol protocol, const char *hostname,
                                          DNSServiceGetAddrInfoReply callBack, void *context);
