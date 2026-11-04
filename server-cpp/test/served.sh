#!/bin/bash
# Folders served where they are (API.md, "Folders served where they are"): a folder outside the workspace, put on the
# list from this computer (at the terminal or by /api/served), is listed, searched and served through its link, and
# nothing is written, replaced or removed through it; what it holds is not counted towards the quota. Only this
# computer's own page may change the list: not a reader from another hub, not another device. A link out that is not
# on the list is still not followed. Windows makes a junction, not a symbolic link: not tried there yet.
# Also "show on this device" (/api/reveal): from this computer's own page only, with a stand-in for the file manager
# (HUB_REVEAL_WITH) that writes down the path it was given.
#   ./test/served.sh     (from server-cpp/, after `make`; `make test` runs it after links.sh)
set -u
cd "$(dirname "$0")/.."
case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) echo "served: not tried here yet (junctions on Windows)"; exit 0 ;; esac
WORK="$(mktemp -d)"
PORT=4414
HUBD="${HUBD:-./hubd}"
trap 'kill $PID ${NET_PID:-} 2>/dev/null; wait 2>/dev/null; rm -rf "$WORK"' EXIT
mkdir -p "$WORK/ws/notes" "$WORK/music/Album" "$WORK/films" "$WORK/secret" "$WORK/state"
echo '[]' > "$WORK/ws/notes/notes.json"
printf '# Here\n' > "$WORK/ws/FRONTPAGE.md"
printf 'not really sound' > "$WORK/music/Album/one.mp3"
printf '# Liner notes\n\nfindme in the album\n' > "$WORK/music/Album/notes.md"
head -c 300000 /dev/zero > "$WORK/music/big.mp4"
printf 'a film' > "$WORK/films/a.webm"
printf '# Secret\n\nfindme secret\n' > "$WORK/secret/s.md"
ln -s "$WORK/secret" "$WORK/ws/sneak"   # a link out, put in by hand, that is on no list
ln -s "$WORK/secret" "$WORK/music/peek"  # and one inside the folder that will be served
printf 'hidden' > "$WORK/music/.hidden.md"
H=("$HUBD" "$WORK/ws" --state "$WORK/state" --www ../hub)
printf '#!/bin/sh\nprintf "%%s" "$1" > "%s/revealed"\n' "$WORK" > "$WORK/reveal.sh"; chmod +x "$WORK/reveal.sh"
export HUB_REVEAL_WITH="$WORK/reveal.sh"
REAL="$(cd "$WORK" && pwd -P)"   # where the file manager is shown it: every link followed (macOS: /var is /private/var)
"${H[@]}" --port $PORT > "$WORK/log" 2>&1 &
PID=$!
B="http://127.0.0.1:$PORT"
J=(-H 'Content-Type: application/json')
for _ in $(seq 1 50); do curl -s -o /dev/null -m 1 "$B/" && break; sleep 0.2; done
fail=0
check() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected $2, got $3"; fail=1; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
has() { if curl -s "$@" | grep -q "$PATTERN"; then echo yes; else echo no; fi; }
there() { test -e "$1" && echo yes || echo no; }
used() { curl -s "$B/api/storage" | sed 's/.*"used":[ ]*\([0-9]*\).*/\1/'; }
until_listed() { for _ in $(seq 1 30); do curl -s "$B/api/docs" | grep -q "$1" && return 0; sleep 0.2; done; return 1; }

before=$(used)
check "at the terminal"                     0   "$("${H[@]}" --add-folder "$WORK/music" > "$WORK/out" 2>&1; echo $?)"
check "  says it was not copied"            yes "$(grep -q 'Nothing was copied' "$WORK/out" && echo yes || echo no)"
check "  a link, not a copy"                yes "$(test -L "$WORK/ws/music" && echo yes || echo no)"
until_listed 'music/Album/one.mp3'
PATTERN='music/Album/one.mp3';      check "listed, by the running hub"          yes "$(has "$B/api/docs")"
check "served"                              "not really sound" "$(curl -s "$B/raw/music/Album/one.mp3")"
check "a part of it (range)"                206 "$(code -H 'Range: bytes=0-3' "$B/raw/music/Album/one.mp3")"
check "as a document"                       200 "$(code "$B/api/doc?path=music/Album/notes.md")"
check "its SHA-256"                         200 "$(code "$B/api/sha256?path=music/Album/one.mp3")"
PATTERN='findme in the album';      check "found"                               yes "$(has "$B/api/search?q=findme")"
PATTERN='music/Album/one.mp3';      check "the files of a folder in it"         yes "$(has "$B/api/files?path=music/Album")"
check "  not of the link itself (nothing to update)" 404 "$(code "$B/api/files?path=music")"
PATTERN='"served": *\["music"\]';   check "named in the config"                 yes "$(has "$B/api/config")"
check "not counted towards the quota"       yes "$(n=$(used); [ $((n - before)) -lt 100000 ] && echo yes || echo "no ($before -> $n)")"
check "an upload into it"                   400 "$(code -X POST --data-binary x "$B/api/upload?path=music/planted.md")"
check "  nothing written there"             no  "$(there "$WORK/music/planted.md")"
check "replacing a file of it"              400 "$(code -X POST --data-binary x "$B/api/upload?path=music/Album/one.mp3&replace=1")"
check "  the file as it was"                "not really sound" "$(cat "$WORK/music/Album/one.mp3")"
check "removing it as a folder"             400 "$(code -X DELETE "$B/api/folder?path=music")"
check "removing a folder inside it"         400 "$(code -X DELETE "$B/api/folder?path=music/Album")"
check "  nothing removed"                   yes "$(there "$WORK/music/Album/one.mp3")"
check "a front page for it"                 400 "$(code -X PUT "${J[@]}" -d '{"folder":"music","markdown":"# X"}' "$B/api/front")"
check "  nothing written there"             no  "$(there "$WORK/music/FRONTPAGE.md")"
check "a hidden file in it"                  404 "$(code "$B/raw/music/.hidden.md")"
check "a link out, inside it"               404 "$(code "$B/raw/music/peek/s.md")"
check "a link out on no list"               404 "$(code "$B/raw/sneak/s.md")"
PATTERN='secret';                   check "  not found"                         no  "$(has "$B/api/search?q=findme")"

FILMS_BODY="{\"path\":\"$WORK/films\",\"name\":\"Films\"}"
check "from the reader on this computer"    200 "$(code -X POST "${J[@]}" -d "$FILMS_BODY" "$B/api/served")"
PATTERN='"name": *"Films"';         check "  listed with the others"            yes "$(has "$B/api/served")"
check "  served"                            "a film" "$(curl -s "$B/raw/Films/a.webm")"
check "the hub's own folder"                400 "$(code -X POST "${J[@]}" -d "{\"path\":\"$WORK/ws/notes\"}" "$B/api/served")"
check "one that holds it"                   400 "$(code -X POST "${J[@]}" -d "{\"path\":\"$WORK\"}" "$B/api/served")"
check "the state folder"                    400 "$(code -X POST "${J[@]}" -d "{\"path\":\"$WORK/state\"}" "$B/api/served")"
check "a whole disk"                        400 "$(code -X POST "${J[@]}" -d '{"path":"/"}' "$B/api/served")"
check "no such folder"                      400 "$(code -X POST "${J[@]}" -d "{\"path\":\"$WORK/none\"}" "$B/api/served")"
TAKEN_BODY="{\"path\":\"$WORK/secret\",\"name\":\"notes\"}"
PATH_BODY="{\"path\":\"$WORK/secret\",\"name\":\"../x\"}"
check "a name that is taken"                400 "$(code -X POST "${J[@]}" -d "$TAKEN_BODY" "$B/api/served")"
check "a name that is a path"               400 "$(code -X POST "${J[@]}" -d "$PATH_BODY" "$B/api/served")"
shown() { rm -f "$WORK/revealed"; code -X POST "${J[@]}" -d "{\"path\":\"$1\"}" "$B/api/reveal"; }
check "show a file on this computer"        200 "$(shown music/Album/one.mp3)"
check "  where it really is"                "$REAL/music/Album/one.mp3" "$(cat "$WORK/revealed" 2>/dev/null)"
check "show a folder"                       200 "$(shown music)"
check "  where it really is"                "$REAL/music" "$(cat "$WORK/revealed" 2>/dev/null)"
check "show a file of the workspace"        200 "$(shown FRONTPAGE.md)"
check "  where it is"                       "$REAL/ws/FRONTPAGE.md" "$(cat "$WORK/revealed" 2>/dev/null)"
check "show nothing there"                  404 "$(shown music/none.mp3)"
check "show a hidden file"                  404 "$(shown music/.hidden.md)"
check "show through a link out"             404 "$(shown sneak/s.md)"
check "show out of the workspace"           404 "$(shown ../secret/s.md)"
check "  nothing shown"                     no  "$(there "$WORK/revealed")"
check "  none of them made a link"          no  "$(ls "$WORK/ws" | grep -qvE '^(FRONTPAGE.md|notes|music|Films|sneak)$' && echo yes || echo no)"

# A reader loaded from another hub, paired with this one, may read the folders but not change the list.
CODE=$(curl -s -X POST "$B/api/pair/code" | sed 's/.*"code":[ ]*"\([^"]*\)".*/\1/')
TOKEN=$(curl -s -X POST "${J[@]}" -H 'Origin: http://other-hub.local:4321' -H 'Sec-Fetch-Site: cross-site' -d "{\"code\":\"$CODE\",\"name\":\"other hub\"}" "$B/api/pair" | sed 's/.*"token":[ ]*"\([^"]*\)".*/\1/')
O=(-H 'Origin: http://other-hub.local:4321' -H 'Sec-Fetch-Site: cross-site' -H "Authorization: Bearer $TOKEN")
check "another hub's reader: reads it"      200 "$(code "${O[@]}" "$B/raw/music/Album/one.mp3")"
check "  but may not list"                  403 "$(code "${O[@]}" "$B/api/served")"
check "  or add"                            403 "$(code -X POST "${O[@]}" "${J[@]}" -d "{\"path\":\"$WORK/secret\"}" "$B/api/served")"
check "  or stop one"                       403 "$(code -X DELETE "${O[@]}" "$B/api/served?name=music")"
rm -f "$WORK/revealed"
check "  or show a file on this computer"   403 "$(code -X POST "${O[@]}" "${J[@]}" -d '{"path":"music/Album/one.mp3"}' "$B/api/reveal")"
check "  nothing shown"                     no  "$(there "$WORK/revealed")"

# Another device: a paired one, on the network.
IP=$( (hostname -I 2>/dev/null || ipconfig getifaddr en0 2>/dev/null) | awk '{print $1}')
if [ -n "$IP" ] && [ "${IP#127.}" = "$IP" ]; then
  NET=$((PORT + 1))
  "${H[@]}" --port $NET --host 0.0.0.0 --insecure-http > "$WORK/net-log" 2>&1 &
  NET_PID=$!
  N="http://$IP:$NET"
  for _ in $(seq 1 50); do curl -s -o /dev/null -m 1 "$N/" && break; sleep 0.2; done
  CODE=$(curl -s -X POST "http://127.0.0.1:$NET/api/pair/code" | sed 's/.*"code":[ ]*"\([^"]*\)".*/\1/')
  curl -s -c "$WORK/jar" -X POST "${J[@]}" -d "{\"code\":\"$CODE\",\"name\":\"phone\"}" "$N/api/pair" > /dev/null
  check "another device: reads it"          200 "$(code -b "$WORK/jar" "$N/raw/music/Album/one.mp3")"
  check "  but may not list"                403 "$(code -b "$WORK/jar" "$N/api/served")"
  check "  or add"                          403 "$(code -b "$WORK/jar" -X POST "${J[@]}" -d "{\"path\":\"$WORK/secret\"}" "$N/api/served")"
  rm -f "$WORK/revealed"
  check "  or show a file on the hub's computer" 403 "$(code -b "$WORK/jar" -X POST "${J[@]}" -d '{"path":"music/Album/one.mp3"}' "$N/api/reveal")"
  check "  nothing shown"                   no  "$(there "$WORK/revealed")"
else
  echo "skip  another device (this machine has no address on a network)"
fi

cp "$WORK/state/served.json" "$WORK/served.good"; printf '{"folders": [' > "$WORK/state/served.json"
check "a damaged list: nothing added"       400 "$(code -X POST "${J[@]}" -d "{\"path\":\"$WORK/secret\"}" "$B/api/served")"
check "  and it is left as it was"          '{"folders": [' "$(cat "$WORK/state/served.json")"
check "  and nothing is served from it"     404 "$(code "$B/raw/Films/a.webm")"
cp "$WORK/served.good" "$WORK/state/served.json"   # another size: read again
check "stopping one"                        200 "$(code -X DELETE "$B/api/served?name=Films")"
check "  its link gone"                     no  "$(there "$WORK/ws/Films")"
check "  the folder as it was"              "a film" "$(cat "$WORK/films/a.webm")"
check "  no longer served"                  404 "$(code "$B/raw/Films/a.webm")"
check "stopping one not served"             404 "$(code -X DELETE "$B/api/served?name=Films")"
check "at the terminal, stopping"           0   "$("${H[@]}" --remove-folder music > /dev/null 2>&1; echo $?)"
check "  its link gone"                     no  "$(there "$WORK/ws/music")"
check "  the folder as it was"              yes "$(there "$WORK/music/Album/one.mp3")"
check "the secret folder as it was"         yes "$(there "$WORK/secret/s.md")"
[ $fail = 0 ] && echo "PASS: served" || { echo "FAIL: served"; cat "$WORK/log"; }
exit $fail
