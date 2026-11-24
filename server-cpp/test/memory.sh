#!/bin/bash
# The server's memory on a folder of 20,000 files, on each profile, against a
# ceiling per profile: memory efficiency is kept on every platform, and the
# small profile (a Raspberry Pi) is the tighter one. Fails if any request or
# the server at rest goes over. Linux with glibc only (the heap is counted by test/heapcount.c,
# loaded ahead of the C library); elsewhere it says so and stops.
#   ./test/memory.sh        (from server-cpp/, after `make`; `make memory`)
#   KEEP=1 ./test/memory.sh keep the folder made for it, and print where
#
# Each line: the profile, the step, KB in use after it, the most there was
# during it, and the ceiling for that profile. The ceilings are about a third
# above what was measured on 11 October 2026; a change that holds what these
# profiles were built not to hold (the list in memory, a folder's names all at
# once, a cached file copied for each answer) goes well past them.
set -u
cd "$(dirname "$0")/.."
case "$(uname -s)" in Linux) ;; *) echo "memory: not measured here (needs Linux with glibc)"; exit 0 ;; esac
command -v python3 >/dev/null || { echo "memory: needs python3"; exit 1; }
WORK="$(mktemp -d)"
PORT=4414
B=http://127.0.0.1:$PORT
SRV=
EV=
trap '[ -n "$EV" ] && kill $EV 2>/dev/null; [ -n "$SRV" ] && kill $SRV 2>/dev/null; wait 2>/dev/null; [ -n "${KEEP:-}" ] && echo "kept: $WORK" || rm -rf "$WORK"' EXIT
# Codex (B08, partial): failed work must not masquerade as low memory use.
download() { local output="$1"; shift; curl --fail --silent --show-error --max-time 120 -o "$output" "$@" || { echo "FAIL: request failed: $*"; exit 1; }; }
request() { download /dev/null "$@"; }
mkdir -p build
cc -shared -fPIC -O2 -o build/heapcount.so test/heapcount.c -ldl || { echo "memory: could not build test/heapcount.c"; exit 1; }

# The folder: a camera roll of 15,000 pictures in one folder, 50 courses of 100
# documents, 20 books of 30 pages, 30 files of links and 30 text files without.
# The pictures are elsewhere on the computer, served where they are (a link at the top of the workspace, "photos").
python3 - "$WORK/ws" <<'PYEOF'
import os, sys, zipfile
d = sys.argv[1]
os.makedirs(d + '/notes'); open(d + '/notes/notes.json', 'w').write('[]')
open(d + '/FRONTPAGE.md', 'w').write('# Memory test\n')
os.makedirs(d + '/../elsewhere/photos/camera-roll')
for i in range(15000): open(f'{d}/../elsewhere/photos/camera-roll/IMG_{i:05d}_holiday_picture.jpg', 'wb').write(b'x')
for c in range(50):
    os.makedirs(f'{d}/course-{c:02d}-something-long-enough')
    for k in range(100): open(f'{d}/course-{c:02d}-something-long-enough/{k:03d}-lesson.md', 'w').write(f'# Lesson {k} of course {c}\n\nfindme words ' * 3)
os.makedirs(d + '/books'); os.makedirs(d + '/links')
page = '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>%s</title></head><body><h1>%s</h1><p>%s</p></body></html>\n'
for b in range(20):
    with zipfile.ZipFile(f'{d}/books/book-{b:02d}.epub', 'w') as z:
        z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>', zipfile.ZIP_DEFLATED)
        items = ''.join(f'<item id="c{i}" href="text/ch{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(30))
        spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(30))
        z.writestr('OEBPS/content.opf', f'<package><metadata><dc:title>Book {b}</dc:title></metadata><manifest>{items}</manifest><spine>{spine}</spine></package>', zipfile.ZIP_DEFLATED)
        for i in range(30): z.writestr(f'OEBPS/text/ch{i}.xhtml', page % (f'Chapter {i}', f'Chapter {i}', 'words ' * 2000), zipfile.ZIP_DEFLATED)
for i in range(30):
    open(f'{d}/links/saved-{i:02d}.json', 'w').write('[' + ','.join('{"mediaUrl":"https://i.example/%d.jpg","title":"t%d"}' % (k, k) for k in range(50)) + ']')
    open(f'{d}/links/plain-{i:02d}.txt', 'w').write('no addresses here\n' * 100)
# The tags at their most (ORGANIZATION.md, step 2): 2000 tags holding 40,000 items, in their own file as the server
# writes it (a tag a line), each item the address of a file of a course.
import json
with open(d + '/.hub.tags.json', 'w') as f:
    f.write('[\n')
    for t in range(2000):
        tag = {"tag": f"course-{t // 20:03d}:week-{t % 20:02d}", "ts": 1700000000000, "rev": 1,
               "items": [{"label": "", "target": f"course-{t % 50:02d}-something-long-enough/{k:03d}-lesson.md", "ts": 1700000000000} for k in range(20)]}
        f.write(json.dumps(tag, separators=(',', ':')) + (',\n' if t < 1999 else '\n'))
    f.write(']\n')
# A thing's details (ORGANIZATION.md, step 6): one for each of the 5,000 lessons, as the server writes them (a line each).
with open(d + '/.hub-meta.jsonl', 'w') as f:
    for i in range(5000):
        f.write(json.dumps({"path": f"course-{i // 100:02d}-something-long-enough/{i % 100:03d}-lesson.md", "read": {"title": f"Lesson {i}", "artist": "A teacher of some length", "album": f"Course {i // 100}", "track": i % 100 + 1},
                            "mine": {"genre": "lecture"}, "at": {"genre": "0001760000000000-0000-dev"}, "size": 120, "changed": 1700000000000, "rev": i + 1}, separators=(',', ':')) + '\n')
open(d + '/hub.json', 'w').write('{"rev": 1, "revs": {"tags": 1}}\n')
PYEOF

"${HUBD:-./hubd}" "$WORK/ws" --www ../hub --state "$WORK/state-desktop" --add-folder "$WORK/elsewhere/photos" > /dev/null || { echo "FAIL: could not serve the pictures where they are"; exit 1; }
mkdir -p "$WORK/state-small" && cp "$WORK/state-desktop/served.json" "$WORK/state-small/"

# Ceilings, in KB: the most during any step, and what is in use at rest.
declare -A PEAK=( [desktop]=6144 [small]=6144 )
declare -A RESTKB=( [desktop]=2048 [small]=2048 )
# The page files a profile may keep in memory (its most_held), in KB: the cache may grow by this much, no more.
declare -A CACHEKB=( [desktop]=16384 [small]=4096 )
FAIL=0
for PROFILE in desktop small; do
  OUT="$WORK/heap-$PROFILE.txt"; rm -f "$OUT"; rm -rf "$WORK/ws/.hub-cache" "$WORK/ws/up" "$WORK/ws/.hub-index"
  printf '{"rev": 1000, "revs": {"tags": 1}}\n' > "$WORK/ws/hub.json"   # no locks left from the profile before
  HEAPCOUNT_OUT="$OUT" LD_PRELOAD="$PWD/build/heapcount.so" "${HUBD:-./hubd}" "$WORK/ws" --port $PORT --www ../hub --state "$WORK/state-$PROFILE" --profile $PROFILE --index-settle 0 > "$WORK/log-$PROFILE.txt" 2>&1 &
  SRV=$!
  READY=
  for _ in $(seq 1 100); do curl -fs -o /dev/null -m 1 $B/ && { READY=1; break; }; sleep 0.1; done
  [ -n "$READY" ] || { echo "FAIL: $PROFILE server did not become ready"; exit 1; }
  step() {   # step <name>: the heap now and the most since the last step, against the ceilings
    kill -USR1 $SRV || { echo "FAIL: $PROFILE server exited"; exit 1; }; sleep 0.3
    read -r now most < <(tail -1 "$OUT")
    [[ "$now" =~ ^[0-9]+$ && "$most" =~ ^[0-9]+$ ]] || { echo "FAIL: invalid heap sample"; exit 1; }
    local now_kb=$((now / 1024)) most_kb=$((most / 1024)) mark=ok
    [ $most_kb -gt ${PEAK[$PROFILE]} ] && { mark=OVER; FAIL=1; }
    printf '  %-12s %-28s in use %6d KB, at most %6d KB  (ceiling %d KB)  %s\n' "$PROFILE" "$1" $now_kb $most_kb ${PEAK[$PROFILE]} $mark
  }
  step "start-up"
  request $B/api/docs; step "the list, first"
  request $B/api/docs; step "the list, again"
  request -X POST --data-binary '# x' "$B/api/upload?path=up/a.md"; step "an upload"
  # The small profile's largest upload, hashed as it arrives and asked to merge (ORGANIZATION.md, step 4): one SHA-256
  # state and the pieces, never the file whole. Then the same bytes again, answered from the index.
  [ -f "$WORK/fifty.bin" ] || head -c $((50 * 1024 * 1024 - 1024)) /dev/urandom > "$WORK/fifty.bin"
  request -X POST -H 'Content-Type: application/octet-stream' -T "$WORK/fifty.bin" "$B/api/upload?path=up/fifty.bin&merge=1"; step "50 MB uploaded, hashed"
  [ "$(curl -s -X POST -T "$WORK/fifty.bin" "$B/api/upload?path=up/fifty%20again.bin&merge=1" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("same"))')" = up/fifty.bin ] || { echo "FAIL: the same 50 MB again was not merged"; exit 1; }
  step "the same 50 MB, merged"
  curl -fsS -N -D "$WORK/events.headers" $B/api/events > /dev/null & EV=$!
  sleep 3
  kill -0 "$EV" 2>/dev/null && grep -q '^HTTP/1.1 200' "$WORK/events.headers" || { echo "FAIL: event stream did not stay open"; exit 1; }
  step "3 s with a page open"
  request $B/api/docs; step "the list after the upload"
  request "$B/api/search?q=findme"; step "a search"
  request "$B/api/files?path=photos/camera-roll"; step "a folder's files"
  request $B/api/config; step "settings, 40,000 tagged"
  request -X POST -H 'Content-Type: application/json' --data-binary '{"base":1000000,"set":[{"tag":"course-000:week-00","items":[{"target":"course-00-something-long-enough/000-lesson.md"}]}]}' $B/api/tags; step "one tag changed"
  [ "$(curl -s -o /dev/null -w '%{http_code}' -X POST -H 'Content-Type: application/json' --data-binary '{"base":0,"set":[{"tag":"course-000:week-00","items":[]}]}' $B/api/tags)" = 409 ] || { echo "FAIL: a stale change to a tag was not refused"; exit 1; }
  step "a stale change refused"
  request "$B/api/meta"; step "details of 5,000"
  EDITS="$(python3 -c 'import json; print(json.dumps({"items": [{"path": "course-%02d-something-long-enough/%03d-lesson.md" % (i // 100, i % 100), "fields": {"genre": "talk"}, "at": "0001760000000001-0000-dev"} for i in range(500)]}))')"
  request -X PUT -H 'Content-Type: application/json' --data-binary "$EDITS" "$B/api/meta"; step "500 details edited"
  # The pass over the workspace (ORGANIZATION.md, step 8): every file hashed in the background, a folder at a time, the
  # 15,000 pictures served where they are among them. It began at start-up and gives way to requests; wait for its end.
  DONE=
  for _ in $(seq 1 1200); do
    curl -fs -m 2 $B/api/index | python3 -c 'import json,sys; d=json.load(sys.stdin); sys.exit(0 if d["whole"] and d["known"]>=d["files"]>0 else 1)' && { DONE=1; break; }
    sleep 0.5
  done
  [ -n "$DONE" ] || { echo "FAIL: $PROFILE: the pass over the workspace did not end"; exit 1; }
  step "the pass over 20,000 files"
  request "$B/api/same"; step "the copies"
  request "$B/api/origin?path=up/a.md"; step "where it came from"
  kill $EV 2>/dev/null
  wait "$EV" 2>/dev/null; EV=
  sleep 0.5; step "at rest"
  read -r rest _ < <(tail -1 "$OUT")
  if [ $((rest / 1024)) -gt ${RESTKB[$PROFILE]} ]; then echo "  $PROFILE: $((rest / 1024)) KB in use at rest, over its ceiling of ${RESTKB[$PROFILE]} KB"; FAIL=1; fi
  # Every tag locked (ORGANIZATION.md, step 5): 100 tag locks over the 40,000 items, so the list is written again without
  # them for this device (measured after "at rest": the locks are kept in memory from here on, and the page files' cache is measured from them), and the settings send those tags shut.
  LOCKS="$(python3 -c 'import json; print(json.dumps({"tagLocks": {"course-%03d" % i: {"salt": "c2FsdHNhbHQ=", "hash": "C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="} for i in range(100)}}))')"
  request -X PUT -H 'Content-Type: application/json' --data-binary "$LOCKS" $B/api/config; step "100 tags locked"
  request $B/api/docs; step "the list, 40,000 items locked"
  request $B/api/config; step "settings, their tags shut"
  # What the server keeps of the locks between requests: their 40,000 paths as hashes (8 bytes each, and the folders
  # that hold them), about 400 KB; more than 768 KB is a copy too many.
  read -r locked _ < <(tail -1 "$OUT")
  if [ $(((locked - rest) / 1024)) -gt 768 ]; then echo "  $PROFILE: the locks kept take $(((locked - rest) / 1024)) KB, past 768 KB"; FAIL=1; fi
  rest=$locked
  # The engine's WebAssembly (2.6 MB), twice: kept in memory only within the profile's bound, and never copied for an answer.
  # At the version its manifest names (engine.hpp).
  ENGINE="$B/vendor/marginalia/$(curl -s "$B/vendor/marginalia/manifest.json" | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -n 1)"
  download "$WORK/engine.wasm" "$ENGINE/wasm/marginalia_wasm_bg.wasm"
  python3 - "$WORK/engine.wasm" <<'PYEOF' || exit 1
import pathlib, sys
data = pathlib.Path(sys.argv[1]).read_bytes()
if len(data) <= 1 << 20 or data[:4] != b'\x00asm':
    raise SystemExit('FAIL: expected a real WebAssembly asset larger than 1 MB')
PYEOF
  request "$ENGINE/wasm/marginalia_wasm_bg.wasm"; step "a large page file, twice"
  read -r now most < <(tail -1 "$OUT")
  # (64 KB of slack: a connection's own bookkeeping)
  if [ $(((now - rest) / 1024)) -gt $((CACHEKB[$PROFILE] + 64)) ]; then echo "  $PROFILE: the page-file cache grew by $(((now - rest) / 1024)) KB, past its bound of ${CACHEKB[$PROFILE]} KB"; FAIL=1; fi
  if [ $(((most - now) / 1024)) -gt 512 ]; then echo "  $PROFILE: sending a kept page file took $(((most - now) / 1024)) KB more for a while: a copy for the answer?"; FAIL=1; fi
  kill $SRV; wait $SRV 2>/dev/null; SRV=
done
[ $FAIL = 0 ] && echo "PASS: memory within every profile's ceilings" || { echo "FAIL: over a ceiling (above)"; exit 1; }
