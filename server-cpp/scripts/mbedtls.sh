#!/bin/sh
# Builds mbedTLS 3.6.2 from its source into server-cpp/build/mbedtls (ignored by git), for a machine whose system
# offers only mbedTLS 2.x (Ubuntu 24.04, older Raspberry Pi OS; the cloud sessions' containers). The Makefile uses
# build/mbedtls by itself when it is there, so after this `make` needs nothing more. Run from server-cpp/:
#   sh scripts/mbedtls.sh        (does nothing if it is built already)
set -eu
cd "$(dirname "$0")/.."
out="$PWD/build/mbedtls"
[ -f "$out/lib/libmbedtls.a" ] && { echo "mbedTLS already built in $out"; exit 0; }
src="$PWD/build/mbedtls-src"
rm -rf "$src"
git -c advice.detachedHead=false clone -q --depth 1 -b v3.6.2 https://github.com/Mbed-TLS/mbedtls.git "$src"
(cd "$src" && git submodule update --init --depth 1 -q && make -j"$(nproc 2>/dev/null || echo 2)" lib >/dev/null)
mkdir -p "$out/lib"
cp "$src"/library/*.a "$out/lib/"
cp -r "$src/include" "$out/"
rm -rf "$src"
echo "mbedTLS 3.6.2 built in $out"
