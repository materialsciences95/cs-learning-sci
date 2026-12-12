CXX      ?= c++
CC       ?= cc
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -fstack-protector-strong
CFLAGS   ?= -O2 -Wall
LDFLAGS  ?= -pthread
# mbedTLS 3.x: TLS, certificates, hashes and random numbers.
#   macOS: brew install mbedtls      Debian/Ubuntu: apt install libmbedtls-dev
#   Anywhere the system has none, or only 2.x (a container, an old Debian): `make mbedtls` builds 3.6.2 from its source
#   into build/mbedtls (ignored by git), and every make here then finds it there.
MBEDTLS  ?= $(firstword $(wildcard build/mbedtls /opt/homebrew/opt/mbedtls /usr/local/opt/mbedtls))
ifneq ($(MBEDTLS),)
CXXFLAGS += -I$(MBEDTLS)/include
LDFLAGS  += -L$(MBEDTLS)/lib
endif
LDLIBS   ?= -lmbedtls -lmbedx509 -lmbedcrypto
# The document engine's package, installed by npm in hub/ (cd ../hub && npm install; npm start does it): the server
# includes its text anchors in C++ from there (marginalia-anchor.hpp) rather than keeping a copy of its own.
ENGINE   ?= ../hub/node_modules/marginalia-engine/dist
CXXFLAGS += -I$(ENGINE)

# Windows, built in the MSYS2 "UCRT64" shell (see ../WINDOWS.md).
#   - the network, adapter and DNS (multicast name) libraries Windows keeps separate
#   - 64-bit file sizes; one .exe with nothing else to install beside it
#   - a manifest that makes file names UTF-8, so names outside ASCII work
ifeq ($(OS),Windows_NT)
EXE      := .exe
CXXFLAGS += -D_FILE_OFFSET_BITS=64
LDFLAGS  += -static
LDLIBS   += -lws2_32 -liphlpapi -lbcrypt -ldnsapi
EXTRA    := build/hubd-res.o
build/hubd-res.o: windows/hubd.rc windows/hubd.manifest | build
	windres windows/hubd.rc -O coff -o $@
hubd: hubd.exe
endif

# build/hubd-own is a second copy of the server, for building and testing a
# change while the hub itself is running (Windows will not replace a program
# that is running, so "make hubd" fails then):  make test-own
hubd$(EXE) build/hubd-own$(EXE): build/hub.o build/cJSON.o $(EXTRA)
	$(CXX) $(LDFLAGS) -o $@ $^ $(LDLIBS)

build/hub.o: src/hub.cpp src/http.hpp src/fs.hpp src/secure.hpp src/platform.hpp src/bonjour.hpp $(ENGINE)/marginalia-anchor.hpp src/engine.hpp src/zip.hpp src/epub.hpp src/docx.hpp src/links.hpp vendor/cJSON.h | build
	$(CXX) $(CXXFLAGS) -c -o $@ src/hub.cpp

build/cJSON.o: vendor/cJSON.c vendor/cJSON.h | build
	$(CC) $(CFLAGS) -c -o $@ vendor/cJSON.c

build:
	mkdir -p build

# mbedTLS 3.6.2 from its source, for a machine with no 3.x of its own (needs git, cmake and network): built once into
# build/mbedtls, which the MBEDTLS line above then finds. Static libraries only; nothing is installed on the system.
MBEDTLS_TAG ?= v3.6.2
mbedtls: build/mbedtls/lib/libmbedtls.a
build/mbedtls/lib/libmbedtls.a: | build
	rm -rf build/mbedtls-src
	git clone -q --depth 1 --branch $(MBEDTLS_TAG) https://github.com/Mbed-TLS/mbedtls.git build/mbedtls-src
	cd build/mbedtls-src && git submodule update --init --depth 1 -q
	cmake -S build/mbedtls-src -B build/mbedtls-src/b -DENABLE_TESTING=OFF -DENABLE_PROGRAMS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DCMAKE_INSTALL_PREFIX=$(CURDIR)/build/mbedtls > /dev/null
	cmake --build build/mbedtls-src/b -j4 > /dev/null
	cmake --install build/mbedtls-src/b > /dev/null
	@echo "mbedTLS $(MBEDTLS_TAG) is in build/mbedtls; make finds it there from now on."

$(ENGINE)/marginalia-anchor.hpp:
	@echo "No $@: the document engine is not installed (or is older than 0.2.1). Run npm install in hub/ first." >&2; exit 1

# Two checks that need nothing but a compiler (no mbedTLS, no server): the engine's marginalia-anchor.hpp against its
# anchor cases, and which of the engine's files are served (src/engine.hpp), both read from the installed package.
build/anchors$(EXE): test/anchors.cpp $(ENGINE)/marginalia-anchor.hpp build/cJSON.o | build
	$(CXX) $(CXXFLAGS) -o $@ test/anchors.cpp build/cJSON.o
build/engine-files$(EXE): test/engine.cpp src/engine.hpp build/cJSON.o | build
	$(CXX) $(CXXFLAGS) -o $@ test/engine.cpp build/cJSON.o
units: build/anchors$(EXE) build/engine-files$(EXE)
	./build/anchors$(EXE)
	./build/engine-files$(EXE)

# The hub's name on the network, macOS half (src/bonjour.hpp), against a scripted Bonjour (test/fake/dns_sd.h): what
# is said for each thing Bonjour can answer. It needs a compiler and POSIX sockets, nothing else, and takes about 12
# seconds (it waits out rounds); not on Windows, whose half is another.
build/announce: test/announce.cpp test/fake/dns_sd.h src/bonjour.hpp | build
	$(CXX) -std=c++17 -O2 -Wall -Wextra -Wpedantic -Wshadow -Wconversion -Itest/fake -pthread -o $@ test/announce.cpp
announce: build/announce
	./build/announce

# A build that reports memory errors and undefined behaviour as they happen.
check: CXXFLAGS += -g -O1 -fsanitize=address,undefined -fno-omit-frame-pointer
check: CFLAGS += -g -O1 -fsanitize=address,undefined
check: LDFLAGS += -fsanitize=address,undefined
check: clean hubd

# Send the recorded requests and compare the answers with test/expected.txt.
test: hubd units
	./test/contract.sh
	./test/links.sh
	./test/served.sh
# The server's memory on 20,000 files, on every profile, against a ceiling for each (Linux only).
memory: hubd
	./test/memory.sh
test-own: build/hubd-own$(EXE) units
	HUBD=build/hubd-own$(EXE) ./test/contract.sh
	HUBD=build/hubd-own$(EXE) ./test/links.sh
	HUBD=build/hubd-own$(EXE) ./test/served.sh

clean:
	find build -mindepth 1 -maxdepth 1 ! -name 'mbedtls*' -exec rm -rf {} + 2>/dev/null; rm -f hubd hubd.exe   # build/mbedtls, if made, stays

.PHONY: check test test-own units announce memory clean mbedtls
