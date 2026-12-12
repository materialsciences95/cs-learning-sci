#!/bin/bash
# Sends a fixed list of requests to the server, on a small fixture folder, and
# compares the answers with the ones recorded in test/expected.txt. Those were
# recorded when the C++ server and the Node server it replaced gave identical
# answers, so this holds the server to the contract in API.md.
#   ./test/contract.sh            (from server-cpp/, after `make`)
#   UPDATE=1 ./test/contract.sh   record the answers as the new expected ones,
#                                 after reading the differences and meaning them
#   HUBD=build/hubd-own ./test/contract.sh   test another copy of the server
#                                 than ./hubd ("make test-own" builds and tests that one)
#   HUBD_ARGS="--profile small" ./test/contract.sh   the same server with a Raspberry Pi's limits; the answers
#                                 that should differ are the device's own (/api/device, the storage quota)
set -u
cd "$(dirname "$0")/.."
REPO="$(cd .. && pwd)"
# On Windows the scratch folder is made here, under build/, and not in /tmp: "diff" may be the one that came with Git
# (MSYS2 has none unless diffutils is installed), and that one has a /tmp of its own, so it would not find the answers.
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) mkdir -p build; WORK="$(mktemp -d "$PWD/build/test.XXXXXX")" ;;
  *) WORK="$(mktemp -d)" ;;
esac
CPP_PORT=4412
# The folder's real path as the server reports it. On Windows that is the
# Windows form (C:/...), not the shell's own (/tmp/...).
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*) EXE=.exe; real() { cygpath -m "$(cd "$1" && pwd -P)"; } ;;
  *) EXE=; real() { (cd "$1" && pwd -P); } ;;
esac
# Python: on Windows "python3" can be the Store's placeholder, which runs nothing.
PY=python3; "$PY" -c '' 2>/dev/null || PY=python
export PYTHONUTF8=1   # Windows Python would otherwise read the answers in the system's code page
trap 'kill $CPP_PID 2>/dev/null; wait 2>/dev/null; rm -rf "$WORK"' EXIT

fixture() {
  mkdir -p "$1/a" "$1/b" "$1/notes"
  printf '# Fixture Title\n\nDescription.\n' > "$1/FRONTPAGE.md"
  printf '# First\n\nBody one.\n' > "$1/a/1-doc.md"
  printf '# Tenth\n' > "$1/a/10-doc.md"
  printf '# Same  Words\n\nA *first* paragraph, with a [link](http://example.com/x) &amp; more.\n\n- item one\n- item one\n\n```c\nint x = 1;\n```\n\n| h1 | h2 |\n|----|----|\n| c1 | c2 |\n' > "$1/a/blocks.md"
  printf '<html><head><title>T</title><style>p { color: red }</style></head><body><h1>Same Words</h1><p>A <em>first</em> paragraph, with a <a href="http://example.com/x">link</a> &amp; more.</p><ul><li>item one</li><li>item one</li></ul><pre><code>int x = 1;\n</code></pre><table><tr><th>h1</th><th>h2</th></tr><tr><td>c1</td><td>c2</td></tr></table><script>var hidden = 1;</script><!-- hidden too --></body></html>\n' > "$1/b/blocks.html"
  printf 'no heading here\n' > "$1/a/2-doc.md"
  printf '<html><head><title> A Page </title></head><body><h1>Hi</h1></body></html>\n' > "$1/b/page.html"
  printf 'int main(void) { return 0; }\n' > "$1/code.c"
  # A small book: two pages in reading order, a contents that names them, a picture. One page is written twice over so that it packs.
  "$PY" - "$1/b/book.epub" <<'PYEOF'
import sys, zipfile
page = '<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>%s</title></head><body><h1>%s</h1>%s</body></html>\n'
with zipfile.ZipFile(sys.argv[1], 'w') as z:
    z.writestr('mimetype', 'application/epub+zip', zipfile.ZIP_STORED)
    z.writestr('META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/content.opf', '<package><metadata><dc:title>A Small Book</dc:title></metadata><manifest>'
               '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="two" href="text/ch2.xhtml" media-type="application/xhtml+xml"/>'
               '<item id="one" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="dot" href="img/dot.png" media-type="image/png"/>'
               '</manifest><spine toc="ncx"><itemref idref="one"/><itemref idref="two"/><itemref idref="missing"/></spine></package>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/toc.ncx', '<ncx><docTitle><text>A Small Book</text></docTitle><navMap>'
               '<navPoint><navLabel><text>The  First &amp; Best</text></navLabel><content src="text/ch1.xhtml#top"/></navPoint>'
               '</navMap><pageList><pageTarget><navLabel><text>ii</text></navLabel><content src="text/ch2.xhtml"/></pageTarget></pageList></ncx>', zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/ch1.xhtml', page % ('One', 'Same Words', '<p>A <em>first</em> paragraph, with a <a href="ch2.xhtml">link</a> &amp; more.</p>' + '<p>item one</p>' * 2 + '<p><img src="../img/dot.png" alt=""/></p>'), zipfile.ZIP_DEFLATED)
    z.writestr('OEBPS/text/ch2.xhtml', page % ('Two', 'Second', '<p>Not packed.</p>'), zipfile.ZIP_STORED)
    z.writestr('OEBPS/img/dot.png', b'not really a png either', zipfile.ZIP_STORED)
PYEOF
  # A Word document (docx.hpp): a title, a heading by a style named in another language, bold, a list, a table joined
  # across, a picture, a link, a footnote; a picture inside it is sent, nothing else inside it is.
  mkdir -p "$1/w"
  "$PY" - "$1/w/paper.docx" <<'PYEOF'
import sys, zipfile
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
body = ('<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>A Word Paper</w:t></w:r></w:p>'
        '<w:p><w:r><w:t xml:space="preserve">Same </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>Words</w:t></w:r><w:r><w:t xml:space="preserve"> &amp; more &lt;here&gt;.</w:t></w:r>'
        '<w:r><w:footnoteReference w:id="1"/></w:r></w:p>'
        '<w:p><w:pPr><w:pStyle w:val="Kop1"/></w:pPr><w:r><w:t>Part</w:t></w:r></w:p>'
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>item one</w:t></w:r></w:p>'
        '<w:p><w:pPr><w:numPr><w:ilvl w:val="1"/><w:numId w:val="1"/></w:numPr></w:pPr><w:r><w:t>inside</w:t></w:r></w:p>'
        '<w:tbl><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>across</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>c1</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>c2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
        '<w:p><w:r><w:drawing><wp:docPr xmlns:wp="wp" id="1" name="p" descr="a dot"/><a:blip xmlns:a="a" r:embed="rPic"/></w:drawing></w:r>'
        '<w:hyperlink r:id="rLink"><w:r><w:t>a link</w:t></w:r></w:hyperlink><w:hyperlink r:id="rBad"><w:r><w:t xml:space="preserve"> not a link</w:t></w:r></w:hyperlink></w:p>'
        '<w:p></w:p>')
with zipfile.ZipFile(sys.argv[1], 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('word/document.xml', '<?xml version="1.0"?><w:document %s><w:body>%s</w:body></w:document>' % (W, body))
    z.writestr('word/_rels/document.xml.rels', '<Relationships><Relationship Id="rPic" Target="media/dot.png"/><Relationship Id="rLink" Target="https://example.com/w?a=1&amp;b=2" TargetMode="External"/><Relationship Id="rBad" Target="javascript:alert(1)" TargetMode="External"/></Relationships>')
    z.writestr('word/styles.xml', '<w:styles %s><w:style w:styleId="Kop1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="Title"><w:name w:val="Title"/></w:style></w:styles>' % W)
    z.writestr('word/numbering.xml', '<w:numbering %s><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:numFmt w:val="bullet"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>' % W)
    z.writestr('word/footnotes.xml', '<w:footnotes %s><w:footnote w:type="separator" w:id="0"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:id="1"><w:p><w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> The note.</w:t></w:r></w:p></w:footnote></w:footnotes>' % W)
    z.writestr('word/media/dot.png', b'not really a png', zipfile.ZIP_STORED)
PYEOF
  printf 'not a zip\n' > "$1/w/broken.docx"
  printf '# ignored\n' > "$1/CLAUDE.md"
  printf '# Refs\n' > "$1/references.md"
  printf 'secret\n' > "$1/.hidden.md"
  printf '<html><body><script>document.title = "ran"</script></body></html>\n' > "$1/b/app.html"
  # A page holding a script trusted by its hash (trustedScripts below: what is between its tags, CR LF read as LF), and
  # another that is not: only the first may run, and only that script (csp_player).
  printf '<html><body><SCRIPT type="module">\nplay()</Script><script>other()</script></body></html>\n' > "$1/b/song.html"
  printf '<html><body><script>\nplay();</script></body></html>\n' > "$1/b/notsong.html"
  # A page of the Gauntlet workbook (data-skin on its <html>): listed with "made": "gauntlet" (is_gauntlet).
  printf '<!doctype html>\n<HTML lang="en" Data-Skin="dots"><head><title>Module 1</title></head><body><main data-module="1"></main></body></html>\n' > "$1/b/lesson.html"
  printf '{"items":[{"src":"https:\\/\\/img.example\\/a%%20b.JPG?x=1\\u0026y=2","page":"https://site.example/post/1"},{"src":"https://img.example/a%%20b.JPG?x=1&y=2"}]}\nSee https://v.example/clip.mp4, and (https://pbs.example/media/abc?format=png). Not http://plain.example/x.jpg\n<b>"https://x.example/a"b</b>\n' > "$1/b/saved.json"
  printf 'No addresses in this one.\n' > "$1/b/plain.txt"
  printf 'https://www.youtube.com/watch?feature=x&v=dQw4w9WgXcQ&t=3\nhttps://youtu.be/abcdefghijk?si=1\nhttps://www.youtube.com/shorts/ABCDEFGHIJK\nhttps://vimeo.com/123456\nhttps://www.instagram.com/reel/Cx1/\nhttps://www.youtube.com/watch?v=short\nhttps://www.youtube.com/@channel\nhttps://site.example/article\n' > "$1/b/videos.txt"
  printf '[{"mediaUrl":"https://i.example/thumb.jpg?x=1","postUrl":"https://site.example/search","linkUrl":"https://site.example/watch?v=1&t=2","title":"A <Saved> Video","isVideo":false,"directUrls":["https://cdn.example/videoplayback?itag=401&mime=video%%2Fmp4","https://cdn.example/videoplayback?itag=251&mime=audio%%2Fwebm"]},{"nested":{"mediaUrl":"https://i.example/pic.png","ytDlpUrls":[]}},{"directUrls":["https://c.example/loop.webm"]},{"mediaUrl":"https://t.example/small.webm","isVideo":true,"title":"Clip as thumbnail","linkUrl":"https://site.example/item","directUrls":["https://d.example/full.mp4"]},{"mediaUrl":"https://t.example/only.webm","isVideo":true},{"thumbnailUrl":"https://t.example/new.jpg","sourcePage":"https://site.example/found","mediaPage":"https://site.example/leads","title":"New names","directMedia":["https://d.example/new.mp4"]},{"ThumbnailURL":"https://t.example/case.jpg","directMedia":"https://d.example/one.mp4"},{"postUrl":"https://site.example/untitled"}]\n' > "$1/b/items.json"
  printf '[{"mediaUrl":"https://shop.example/cdn/files/8BEF_a.heic?v=17&width=1400","postUrl":"https://search.example/search?q=hi-res+pictures","isVideo":false,"width":1400,"height":1400,"linkUrl":"https://shop.example/products/macbook-pro-16","source":"gallery","username":null,"title":"MacBook Pro 16\\" (2021) - Pre-Owned"}]\n' > "$1/b/heic.json"
  printf '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<TITLE>Bookmarks</TITLE>\n<DL><p>\n<DT><A HREF="https://v.example/a.mp4" ADD_DATE="1">A clip &amp; more</A>\n<DT><A HREF="https://site.example/page">A page</A>\n<DT><A HREF="http://plain.example/">Not kept</A>\n</DL>\n' > "$1/b/marks.html"
  printf '{\n  "title": "From hub.json",\n  "side": ["references.md"],\n  "ignore": ["CLAUDE.md"],\n  "scripts": ["b/app.html", "page.html"],\n  "trustedScripts": ["sha256-sFM30xwVvDLYZ0ET2YyEEZf9R2MwM/+82ad9UFRa1og=", "sha256-bad"],\n  "groups": [{"tag": "old", "ts": 1, "items": [{"label": "Old", "target": "a/1-doc.md"}]}]\n}\n' > "$1/hub.json"
  echo '[]' > "$1/notes/notes.json"
  printf '0123456789abcdefghij' > "$1/b/clip.mp4"
  printf 'not really a png' > "$1/b/pic.png"
  printf '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>' > "$1/b/drawing.svg"
  # Front matter (read_front): tags in each way YAML writes a list, a title for a file with no heading, a comment that
  # is not a title, a first rule that is not front matter at all, and Windows line ends.
  mkdir -p "$1/fm"
  printf -- '---\nid: q_1\ntags: [linear-algebra, "ch-3:eigen", '"'"'#Quoted Tag'"'"', linear-algebra]\ntitle: Not this one\n---\n# Clip heading\n\nBody.\n' > "$1/fm/clip.md"
  printf -- '---\ntitle: "From the front matter"\ntags:\n  - one\n  - two  words\n- "#three"\nother: x\n---\nNo heading in the body.\n' > "$1/fm/listed.md"
  printf -- '---\n# a comment, not the title\ntags: a, b c\n---\nNo heading either.\n' > "$1/fm/plain.md"
  printf -- '---\n# Ruled\n\ntags: [none]\n' > "$1/fm/rule.md"
  printf -- '---\r\ntags: [win]\r\n---\r\n# Windows\r\n' > "$1/fm/crlf.md"
}
fixture "$WORK/cpp/ws"

# It is told to ask even this machine to pair, so the requests below prove
# that nothing is answered without a paired device's token.
mkdir -p "$WORK/cpp/workspaces"
"${HUBD:-./hubd$EXE}" "$WORK/cpp/ws" --port $CPP_PORT --www "$REPO/hub" --state "$WORK/cpp/state" --workspaces "$WORK/cpp/workspaces" --pair-local --index-settle 0 ${HUBD_ARGS:-} > "$WORK/cpp.log" 2>&1 &
CPP_PID=$!
# wait until it answers (the memory-checked build starts slowly)
for port in $CPP_PORT; do
  for _ in $(seq 1 50); do curl -s -o /dev/null -m 1 "http://127.0.0.1:$port/" && break; sleep 0.2; done
done
code_in() { grep -o 'pairing code: [A-Z0-9-]*' "$1" | tail -1 | awk '{print $3}'; }

# Print "status body" with the parts that legitimately differ (folder path,
# ids, timestamps) replaced, and JSON keys sorted.
norm() {
  "$PY" -c '
import sys, json, re
sys.stdout.reconfigure(newline="\n")   # Windows Python would end lines with CR LF
status, root = sys.argv[1], sys.argv[2]
raw = sys.stdin.read()
def scrub(v):
    if isinstance(v, dict):
        # "added" (when a file was made on this disk, /api/files) is left out: not every disk keeps it, so it would make the
        # answers differ between machines; "files: when each was added" checks it where it is.
        return {k: ("<" + k + ">" if k in ("id", "ts", "code", "created", "seen", "used", "free", "changed", "workspace", "undo", "at") else "<id>" if k == "replyTo" and isinstance(x, str) and len(x) == 12 else scrub(x)) for k, x in v.items() if k != "added"}
    if isinstance(v, list): return [scrub(x) for x in v]
    if isinstance(v, str): return v.replace(root, "<root>")
    return v
try: out = json.dumps(scrub(json.loads(raw)), sort_keys=True)
except Exception: out = raw.replace(root, "<root>")
if sys.argv[3] == "status-only": out = ""
print(status, out)' "$1" "$2" "$3"
}

run() { # run <port> <root> <log>: the request script
  local B="http://127.0.0.1:$1" R="$2" LOG="$3" ID JAR="$WORK/jar.$1"
  anon() { # like req, with no token
    local label="$1" mode="$2"; shift 2
    local out; out="$(curl -s -m 5 -w '\n%{http_code}' "$@")"
    echo "## $label"; printf '%s' "${out%$'\n'*}" | norm "${out##*$'\n'}" "$R" "$mode"
  }
  req() { # req <label> <mode> curl-args...
    local label="$1" mode="$2"; shift 2
    local out; out="$(curl -s -m 5 -b "$JAR" -w '\n%{http_code}' "$@")"
    echo "## $label"; printf '%s' "${out%$'\n'*}" | norm "${out##*$'\n'}" "$R" "$mode"
  }
  hreq() { # like req, but also shows the headers that matter for partial downloads
    local label="$1"; shift
    echo "## $label"
    curl -s -m 5 -b "$JAR" -D - -o "$WORK/body" "$@" | tr -d '\r' | grep -iE '^(HTTP/|content-range|accept-ranges|content-type|content-length|content-security-policy|x-content-type-options|x-frame-options|referrer-policy|permissions-policy|cross-origin-)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/' | tr 'A-Z' 'a-z' | sort | { if [ "$label" = "page headers" ] || [ "$label" = "app headers" ]; then grep -v '^content-length'; else cat; fi; }
    # The page itself changes whenever the reader does: its headers are the contract, not its text.
    if [ "$label" = "page headers" ] || [ "$label" = "app headers" ]; then echo "body: (the page)"; else echo "body: $(cat "$WORK/body")"; fi
  }
  J=(-H 'Content-Type: application/json')
  # Before pairing: the page itself is public, nothing else is.
  anon "page without pairing"     status-only "$B/"
  anon "script without pairing"   status-only "$B/app.js"
  anon "config without pairing"   body "$B/api/config"
  anon "file without pairing"     body "$B/raw/a/1-doc.md"
  anon "note without pairing"     body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","text":"planted"}' "$B/api/notes"
  anon "upload without pairing"   body -X POST --data-binary 'x' "$B/api/upload?path=planted.md"
  anon "session without pairing"  body "$B/api/session"
  anon "made-up token"            body -b 'hub_device=0123456789abcdef.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' "$B/api/config"
  anon "pair with no code"        body -X POST "${J[@]}" -d '{}' "$B/api/pair"
  anon "pair with a wrong code"   body -X POST "${J[@]}" -d '{"code":"AAAA-AAAA","name":"intruder"}' "$B/api/pair"
  anon "pair"                     body -c "$JAR" -X POST "${J[@]}" -d "{\"code\":\"$(code_in "$LOG")\",\"name\":\"  test   device \"}" "$B/api/pair"
  anon "code works once"          body -X POST "${J[@]}" -d "{\"code\":\"$(code_in "$LOG")\"}" "$B/api/pair"
  req "session"               body "$B/api/session"
  req "devices"               body "$B/api/devices"
  req "new pairing code"      body -X POST "$B/api/pair/code"
  req "storage"               body "$B/api/storage"
  req "unknown device"        body -X DELETE "$B/api/devices/nope"
  # A name that is not this machine's: what a DNS-rebinding page would send.
  req "foreign host name"       body -H 'Host: evil.example' "$B/api/config"
  req "foreign host and origin" body -X POST "${J[@]}" -H 'Host: evil.example' -H 'Origin: http://evil.example' -d '{"doc":"a/1-doc.md","text":"planted"}' "$B/api/notes"
  req "other site fetches"      body -H 'Sec-Fetch-Site: cross-site' "$B/api/notes"
  req "other port fetches"      body -H 'Sec-Fetch-Site: same-site' "$B/raw/a/1-doc.md"
  req "own page fetches"        status-only -H 'Sec-Fetch-Site: same-origin' "$B/api/notes"
  hreq "page headers"           "$B/"
  hreq "html file headers"      "$B/raw/b/page.html"
  hreq "page allowed its scripts" "$B/raw/b/app.html"
  hreq "page with a trusted player" "$B/raw/b/song.html"
  hreq "page with no trusted script" "$B/raw/b/notsong.html"
  hreq "svg file headers"       "$B/raw/b/drawing.svg"
  hreq "api headers"            "$B/api/doc?path=a/1-doc.md"
  head -c 1100000 /dev/zero | tr '\0' 'a' > "$WORK/big"
  req "oversized json"          body -X POST "${J[@]}" --data-binary "@$WORK/big" "$B/api/notes"
  req "config"                body "$B/api/config"
  req "docs"                  body "$B/api/docs"
  req "doc"                   body "$B/api/doc?path=a/1-doc.md"
  req "doc missing"           body "$B/api/doc?path=a/nope.md"
  req "doc traversal"         body "$B/api/doc?path=../../etc/passwd"
  req "doc not readable type" body "$B/api/doc?path=hub.json"
  req "raw html"              body "$B/raw/b/page.html"
  req "raw traversal"         body --path-as-is "$B/raw/../../../etc/passwd"
  req "raw encoded traversal" body "$B/raw/%2e%2e/%2e%2e/etc/passwd"
  hreq "media whole"            "$B/raw/b/clip.mp4"
  hreq "media range middle"     -H 'Range: bytes=2-5' "$B/raw/b/clip.mp4"
  hreq "media range open end"   -H 'Range: bytes=15-' "$B/raw/b/clip.mp4"
  hreq "media range last n"     -H 'Range: bytes=-4' "$B/raw/b/clip.mp4"
  hreq "media range past end"   -H 'Range: bytes=10-999' "$B/raw/b/clip.mp4"
  hreq "media range unsatisfiable" -H 'Range: bytes=50-60' "$B/raw/b/clip.mp4"
  hreq "media range nonsense"   -H 'Range: bytes=abc' "$B/raw/b/clip.mp4"
  hreq "text file range"        -H 'Range: bytes=0-6' "$B/raw/a/1-doc.md"
  req "index page"            status-only "$B/"
  req "vendor marked"         status-only "$B/vendor/marked.js"
  req "vendor highlight"      status-only "$B/vendor/highlight.js"
  echo "## vendor pdf, and its worker"; for f in pdf.mjs pdf.worker.mjs; do curl -s -o /dev/null -D - "$B/vendor/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  # The engine's version is read from its manifest, so the answers below are the same whichever version is installed.
  echo "## vendor document engine: its manifest"; curl -s -o /dev/null -D - "$B/vendor/marginalia/manifest.json" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'
  V=$(curl -s "$B/vendor/marginalia/manifest.json" | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -n 1)
  echo "## vendor document engine, at its version: modules, its workers, its WebAssembly, and what is not served"; for f in "$V/index.js" "$V/worker.js" "$V/recolor-worker.js" "$V/ui.css" "$V/wasm/marginalia_wasm_bg.wasm" "$V/html.js" "$V/anchor.js" "$V/direct.js" "$V/wasm-ocr/marginalia_wasm.js" "$V/../package.json" "$V/Index.js" "$V/.js" "$V/ocr-worker.js" "$V/node.js" "$V/manifest.json" "$V/anchor-vectors.json" "0.0.0/index.js" index.js "$V"; do curl -s -o /dev/null --path-as-is -D - "$B/vendor/marginalia/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  # Devbox (the console in the Code section), served the same way: its version from its manifest, its runner under a policy of its own.
  echo "## vendor devbox: its manifest"; curl -s -o /dev/null -D - "$B/vendor/devbox/manifest.json" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'
  DV=$(curl -s "$B/vendor/devbox/manifest.json" | sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' | head -n 1)
  echo "## vendor devbox, at its version: the console, its runner (eval and nothing else), its style, TypeScript, and what is not served"; for f in "$DV/console.js" "$DV/runner.js" "$DV/devbox.css" "$DV/typescript.js" "$DV/../package.json" "$DV/manifest.json" "$DV/build.mjs" "0.0.0/console.js" console.js "$DV"; do curl -s -o /dev/null --path-as-is -D - "$B/vendor/devbox/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  echo "## vendor ocr: text recognition for scanning (its module, its worker, the two WebAssembly builds, the English model), and what is not served"; for f in tesseract.esm.min.js worker.min.js tesseract-core-simd-lstm.wasm.js tesseract-core-lstm.wasm.js eng.traineddata.gz tesseract-core.wasm.js worker.min.js.map ../package.json; do curl -s -o /dev/null --path-as-is -D - "$B/vendor/ocr/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  echo "## vendor heic: the HEIC decoder (its worker, libheif with its WebAssembly, gifenc), and what is not served"; for f in worker.mjs libheif.mjs gifenc.mjs libheif.wasm libheif-bundle.js ../package.json; do curl -s -o /dev/null --path-as-is -D - "$B/vendor/heic/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type|content-security-policy)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  req "sha256 of a file"      body "$B/api/sha256?path=a/1-doc.md"
  req "sha256 again, kept"    body "$B/api/sha256?path=a/1-doc.md"
  req "sha256 of media"       body "$B/api/sha256?path=b/clip.mp4"
  req "sha256 of a book"      body "$B/api/sha256?path=b/book.epub" | sed -E 's/[0-9a-f]{64}/<sha256>/'
  req "sha256 inside a book"  body "$B/api/sha256?path=b/book.epub/OEBPS/text/ch1.xhtml"
  req "sha256 of a folder"    body "$B/api/sha256?path=a"
  req "sha256 no such file"   body "$B/api/sha256?path=a/nope.md"
  req "sha256 hidden"         body "$B/api/sha256?path=.hidden.md"
  req "sha256 escape"         body "$B/api/sha256?path=../x"
  req "sha256 no path"        body "$B/api/sha256"
  req "unknown route"         body "$B/api/nope"
  req "notes empty"           body "$B/api/notes"
  req "note create"           body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","text":"why \"this\"?\nline two","quote":"Body one.","type":"question","heading":"first","headingText":"First"}' "$B/api/notes"
  req "highlight create"      body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","quote":"Body","type":"important"}' "$B/api/notes"
  req "note with own id"      body -X POST "${J[@]}" -d '{"id":"made-on-phone-1","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"written offline"}' "$B/api/notes"
  req "same note again"       body -X POST "${J[@]}" -d '{"id":"made-on-phone-1","doc":"a/1-doc.md","text":"sent twice"}' "$B/api/notes"
  req "own id is usable"      body -X PUT "${J[@]}" -d '{"text":"edited by its own id"}' "$B/api/notes/made-on-phone-1"
  req "note with bad id"      body -X POST "${J[@]}" -d '{"id":"../x","ts":"yesterday","doc":"a/1-doc.md","text":"bad id and time"}' "$B/api/notes"
  req "note bad"              body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md"}' "$B/api/notes"
  req "highlight with anchor" body -X POST "${J[@]}" -d '{"id":"anchored-1","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","quote":"one","anchor":{"block":"00ff00ff00ff00ff","nth":1,"start":4,"before":"Body","after":".","extra":"dropped"}}' "$B/api/notes"
  req "anchor with neighbours" body -X POST "${J[@]}" -d '{"id":"anchored-3","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","quote":"one","anchor":{"block":"00ff00ff00ff00ff","nth":0,"start":4,"before":"Body","after":".","prev":"1a2b3c4d","next":"not hex!"}}' "$B/api/notes"
  req "neighbours note gone"  body -X DELETE "$B/api/notes/anchored-3"
  req "anchor not hex"        body -X POST "${J[@]}" -d '{"id":"anchored-2","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","quote":"one","anchor":{"block":"../x","start":-3}}' "$B/api/notes"
  req "anchor replaced"       body -X PUT "${J[@]}" -d '{"quote":"Body","anchor":{"block":"abc","start":0}}' "$B/api/notes/anchored-1"
  req "quote without anchor"  body -X PUT "${J[@]}" -d '{"quote":"Body one"}' "$B/api/notes/anchored-1"
  req "anchored note gone"    body -X DELETE "$B/api/notes/anchored-1"
  # A highlight's look as markdown (quoteMd, 24 November 2026): kept beside a quote, replaced or dropped with it.
  req "highlight with look"   body -X POST "${J[@]}" -d '{"id":"looked-1","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","quote":"Body one","quoteMd":"**Body** one"}' "$B/api/notes"
  req "look without a quote"  body -X POST "${J[@]}" -d '{"id":"looked-2","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"no words","quoteMd":"**no**"}' "$B/api/notes"
  req "new quote drops look"  body -X PUT "${J[@]}" -d '{"quote":"Body"}' "$B/api/notes/looked-1"
  req "new quote with look"   body -X PUT "${J[@]}" -d '{"quote":"Body one","quoteMd":"# Body one"}' "$B/api/notes/looked-1"
  req "looked note gone"      body -X DELETE "$B/api/notes/looked-1"
  req "looked note 2 gone"    body -X DELETE "$B/api/notes/looked-2"
  req "anchored note 2 gone"  body -X DELETE "$B/api/notes/anchored-2"
  req "note with a stamp"     body -X POST "${J[@]}" -d '{"id":"stamped-1","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"first","quote":"Body","type":"question","at":"0001760000000000-0000-aaa"}' "$B/api/notes"
  req "an older edit is not applied" body -X PUT "${J[@]}" -d '{"text":"older","at":"0001759999999999-0000-bbb"}' "$B/api/notes/stamped-1"
  req "a newer edit is applied" body -X PUT "${J[@]}" -d '{"text":"newer","at":"0001760000000001-0000-bbb"}' "$B/api/notes/stamped-1"
  req "each part goes by its own stamp" body -X PUT "${J[@]}" -d '{"type":"","at":"0001760000000000-0001-ccc"}' "$B/api/notes/stamped-1"
  req "an old edit to the text still loses" body -X PUT "${J[@]}" -d '{"text":"late","at":"0001760000000000-0002-ccc"}' "$B/api/notes/stamped-1"
  req "no stamp: applied as before" body -X PUT "${J[@]}" -d '{"text":"no stamp","at":"yesterday"}' "$B/api/notes/stamped-1"
  req "a reply"                 body -X POST "${J[@]}" -d '{"id":"reply-1","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"and also","replyTo":"stamped-1"}' "$B/api/notes"
  req "a reply to no id"        body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","text":"x","replyTo":"../x"}' "$B/api/notes"
  # A reply written on a sheet's page (ORGANIZATION.md, step 7): "via" names the sheet, an id and nothing else.
  req "a note with via kept"    body -X POST "${J[@]}" -d '{"id":"viaone01","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"on the sheet","via":{"sheet":"s1","doc":"x","more":1}}' "$B/api/notes"
  req "a bad via dropped"       body -X POST "${J[@]}" -d '{"id":"viatwo02","ts":"2026-01-02T03:04:05.678Z","doc":"a/1-doc.md","text":"no via","via":{"sheet":"../x"}}' "$B/api/notes"
  req "via note gone"           status-only -X DELETE "$B/api/notes/viaone01"
  req "bad via note gone"       status-only -X DELETE "$B/api/notes/viatwo02"
  req "stamped note gone"       body -X DELETE "$B/api/notes/stamped-1"
  req "reply gone"              body -X DELETE "$B/api/notes/reply-1"
  echo "## pdf.js character maps and typefaces, and what is not served"; for f in cmaps/78-EUC-H.bcmap standard_fonts/FoxitSerif.pfb standard_fonts/LiberationSans-Regular.ttf standard_fonts/LICENSE_FOXIT cmaps/../../package.json cmaps/x.js; do echo "$f"; curl -s -o /dev/null --path-as-is -D - "$B/vendor/pdfjs/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  echo "## reading typefaces, and what is not served"; for f in atkinson-hyperlegible-latin-400-normal.woff2 atkinson-hyperlegible-latin-ext-700-italic.woff2 opendyslexic-latin-700-normal.woff2 opendyslexic-latin-ext-400-normal.woff2 atkinson-hyperlegible-greek-400-normal.woff2 opendyslexic-latin-400-normal.woff dotgothic16-latin-400-normal.woff2 ballet-latin-ext-400-normal.woff2 space-mono-latin-700-normal.woff2 dotgothic16-japanese-400-normal.woff2 handjet-latin-400-normal.woff2 ../../package.json; do echo "$f"; curl -s -o /dev/null --path-as-is -D - "$B/vendor/fonts/$f" | tr -d '\r' | grep -iE '^(HTTP/|content-type)' | sed 's/^HTTP\/1.1 \([0-9]*\).*/\1/'; done
  req "highlight on a pdf page" body -X POST "${J[@]}" -d '{"id":"engine-1","ts":"2026-01-02T03:04:05.678Z","doc":"b/paper.pdf","quote":"risks","headingText":"page 1","mg":{"doc":"b34531a9d344f4405422a9f1edb6b33fdc50c69fb28f4c723e8deed368a43674","anchor":{"unit":"p1","unitIndex":0,"quote":{"exact":"risks","prefix":"are ","suffix":" associated"},"position":{"start":10,"end":15},"rects":[{"x0":1.5,"x1":2,"y0":3,"y1":4},{"x0":"no"}],"other":1},"other":2}}' "$B/api/notes"
  req "engine anchor not usable" body -X POST "${J[@]}" -d '{"id":"engine-2","ts":"2026-01-02T03:04:05.678Z","doc":"b/paper.pdf","quote":"risks","mg":{"doc":"../x","anchor":{"unit":"p1","quote":{"exact":"risks"}}}}' "$B/api/notes"
  req "engine anchor kept on edit" body -X PUT "${J[@]}" -d '{"type":"question"}' "$B/api/notes/engine-1"
  req "quote without engine anchor" body -X PUT "${J[@]}" -d '{"quote":"risk"}' "$B/api/notes/engine-1"
  req "engine note gone"      body -X DELETE "$B/api/notes/engine-1"
  req "engine note 2 gone"    body -X DELETE "$B/api/notes/engine-2"
  req "highlight over two pdf pages" body -X POST "${J[@]}" -d '{"id":"engine-3","ts":"2026-01-02T03:04:05.678Z","doc":"b/paper.pdf","quote":"risks are ours","headingText":"pages 1\u20132","mg":{"doc":"b34531a9d344f4405422a9f1edb6b33fdc50c69fb28f4c723e8deed368a43674","anchor":{"unit":"p1","unitIndex":0,"quote":{"exact":"risks are","prefix":"the ","suffix":""},"position":{"start":90,"end":99}},"more":[{"unit":"p2","unitIndex":1,"quote":{"exact":"ours","prefix":"","suffix":" alone"},"position":{"start":0,"end":4},"other":1},{"unit":"","quote":{"exact":"dropped"}},7]}}' "$B/api/notes"
  req "pages kept on edit"    body -X PUT "${J[@]}" -d '{"text":"on both pages"}' "$B/api/notes/engine-3"
  req "more not a list"       body -X PUT "${J[@]}" -d '{"mg":{"doc":"b34531a9d344f4405422a9f1edb6b33fdc50c69fb28f4c723e8deed368a43674","anchor":{"unit":"p1","unitIndex":0,"quote":{"exact":"risks"}},"more":{"unit":"p2"}},"headingText":"page 1"}' "$B/api/notes/engine-3"
  req "engine note 3 gone"    body -X DELETE "$B/api/notes/engine-3"
  req "a moment of a video"   body -X POST "${J[@]}" -d '{"id":"timed-1","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","headingText":"12:34","media":{"t":754.20049,"end":790,"other":1},"type":"question"}' "$B/api/notes"
  req "a stretch that ends before it starts" body -X POST "${J[@]}" -d '{"id":"timed-2","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","text":"no end","media":{"t":5,"end":4}}' "$B/api/notes"
  req "a moment not usable"   body -X POST "${J[@]}" -d '{"doc":"b/clip.mp4","media":{"t":-1}}' "$B/api/notes"
  req "a moment as text"      body -X POST "${J[@]}" -d '{"doc":"b/clip.mp4","media":{"t":"12"}}' "$B/api/notes"
  req "a moment kept on edit" body -X PUT "${J[@]}" -d '{"text":"why here?"}' "$B/api/notes/timed-1"
  req "a moment moved"        body -X PUT "${J[@]}" -d '{"media":{"t":60},"headingText":"1:00"}' "$B/api/notes/timed-1"
  req "a moment of a video on the web" body -X POST "${J[@]}" -d '{"id":"timed-3","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","text":"from the extension","media":{"t":12,"src":"https://www.youtube.com/watch?v=dQw4w9WgXcQ"}}' "$B/api/notes"
  req "an address that is not kept" body -X POST "${J[@]}" -d '{"id":"timed-4","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","text":"not https","media":{"t":12,"src":"javascript:alert(1)"}}' "$B/api/notes"
  req "nor one with a space"  body -X PUT "${J[@]}" -d '{"media":{"t":13,"src":"https://x.example/a b"}}' "$B/api/notes/timed-3"
  req "a timestamp: a named point" body -X POST "${J[@]}" -d '{"id":"timed-5","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","text":"Chorus","headingText":"0:42","media":{"t":42,"stamp":true}}' "$B/api/notes"
  req "a timestamp moved stays one" body -X PUT "${J[@]}" -d '{"media":{"t":43,"stamp":true},"headingText":"0:43"}' "$B/api/notes/timed-5"
  req "only true makes a timestamp" body -X POST "${J[@]}" -d '{"id":"timed-6","ts":"2026-01-02T03:04:05.678Z","doc":"b/clip.mp4","media":{"t":44,"stamp":"yes"}}' "$B/api/notes"
  req "timed note 3 gone"     body -X DELETE "$B/api/notes/timed-3"
  req "timed note 4 gone"     body -X DELETE "$B/api/notes/timed-4"
  req "timed note gone"       body -X DELETE "$B/api/notes/timed-1"
  req "timed note 2 gone"     body -X DELETE "$B/api/notes/timed-2"
  req "blocks of markdown"    body "$B/api/blocks?path=a/blocks.md"
  req "blocks of a page"      body "$B/api/blocks?path=b/blocks.html"
  req "blocks of code"        body "$B/api/blocks?path=code.c"
  req "blocks, no such doc"   body "$B/api/blocks?path=a/none.md"
  req "blocks, not a doc"     body "$B/api/blocks?path=b/pic.png"
  req "blocks, traversal"     body "$B/api/blocks?path=../x.md"
  req "links in a file"       body "$B/api/links?path=b/saved.json"
  # The nonce is new each time: it is left out of what is compared.
  hreq "links as a gallery"            "$B/cards/b/saved.json" | sed -E 's/nonce-[0-9a-f]+/nonce-N/; s/nonce="[0-9a-f]+"/nonce="N"/'
  hreq "saved items as a gallery"      "$B/cards/b/items.json?paper=101010&ink=eeeeee&accent=zzzzzz&rule=abc&size=999" | sed -E 's/nonce-[0-9a-f]+/nonce-N/; s/nonce="[0-9a-f]+"/nonce="N"/'
  echo "## cards at an item";         for i in 5 7 99 x; do curl -s -m 5 -b "$JAR" "$B/cards/b/items.json?item=$i" | grep -o '<body[^>]*>'; done; curl -s -m 5 -b "$JAR" "$B/cards/b/marks.html?item=1" | grep -o '<body[^>]*>'
  echo "## video pages as cards";     curl -s -m 5 -b "$JAR" "$B/cards/b/videos.txt" | grep -oE '<div class="card" id="g[0-9]+"|<img [^>]*src="https://i\.ytimg[^"]*"|<i>[A-Za-z]+</i>|<u>[a-z]+</u>|<b>[^<]*</b>|<h5>[^<]*</h5>|class="watch" href="[^"]*"|<tr id="p[0-9]+"><td[^>]*>[^<]*|id="listBtn" aria-pressed="[a-z]+"|classList.add\(.listed.\)'
  req "saved items in a file" body "$B/api/links?path=b/items.json"
  req "saved items, a HEIC picture" body "$B/api/links?path=b/heic.json"
  req "bookmarks"             body "$B/api/links?path=b/marks.html"
  req "links, none in it"     body "$B/api/links?path=b/plain.txt"
  req "links, not that kind"  body "$B/api/links?path=a/1-doc.md"
  req "links, no such file"   body "$B/api/links?path=b/none.txt"
  # The "Order" menu marks the order asked for: the file's by default, last first with rev=1, the others with order=; anything else is the file's.
  echo "## cards' order";      for q in "" "rev=1" "order=name-desc" "order=kind" "order=shuffle" "order=bogus" "rev=1&order=name"; do curl -s -m 5 -b "$JAR" "$B/cards/b/items.json?$q" | grep -o '<option value="[a-z-]*" selected>' | tr -d '\r'; done
  req "cards, hidden"         body "$B/cards/.hidden.txt"
  req "book page"             body "$B/api/doc?path=b/book.epub/OEBPS/text/ch1.xhtml"
  hreq "book page, raw"                "$B/raw/b/book.epub/OEBPS/text/ch1.xhtml"
  req "book page, not packed" body "$B/raw/b/book.epub/OEBPS/text/ch2.xhtml"
  hreq "book picture"                  "$B/raw/b/book.epub/OEBPS/img/dot.png"
  req "book page blocks"      body "$B/api/blocks?path=b/book.epub/OEBPS/text/ch1.xhtml"
  req "book, no such page"    body "$B/api/doc?path=b/book.epub/OEBPS/text/none.xhtml"
  req "book, not a page"      body "$B/api/doc?path=b/book.epub/OEBPS/content.opf"
  req "book, no such file"    body "$B/raw/b/book.epub/OEBPS/none.png"
  req "book, hidden name"     body "$B/raw/b/book.epub/.secret"
  req "word document"         body "$B/api/doc?path=w/paper.docx"
  req "word document blocks"  body "$B/api/blocks?path=w/paper.docx"
  hreq "word picture"                  "$B/raw/w/paper.docx/word/media/dot.png"
  req "word, not a picture"   body "$B/raw/w/paper.docx/word/document.xml"
  req "word, damaged"         body "$B/api/doc?path=w/broken.docx"
  req "word, found by search" body "$B/api/search?q=inside"
  req "not a book"            body "$B/raw/a/1-doc.md/x.xhtml"
  ID="$(curl -s -b "$JAR" "$B/api/notes" | "$PY" -c 'import sys,json; print([n for n in json.load(sys.stdin) if n["status"] == "highlight"][0]["id"])' | tr -d '\r')"
  req "highlight gets text"   body -X PUT "${J[@]}" -d '{"text":"now annotated ünïcode"}' "$B/api/notes/$ID"
  req "note retype"           body -X PUT "${J[@]}" -d '{"type":"unclear","ignored":"x"}' "$B/api/notes/$ID"
  req "notes list"            body "$B/api/notes"
  req "note delete"           body -X DELETE "$B/api/notes/$ID"
  req "note delete missing"   body -X DELETE "$B/api/notes/$ID"
  req "note put missing"      body -X PUT "${J[@]}" -d '{"text":"x"}' "$B/api/notes/nope"
  # Notes carried to another version: the copies have every field, a new id, the other document, the place given, from, placed; a reply follows; the original stands.
  CARRIED="$(curl -s -b "$JAR" "${J[@]}" -d '{"doc":"a/1-doc.md","quote":"first paragraph","text":"carry me","type":"a","heading":"same-words","headingText":"Same Words","id":"carrysrc01","ts":"2026-10-20T10:00:00.000Z","at":"0001760000000000-0001-carrydev"}' "$B/api/notes" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["id"])' | tr -d '\r')"
  curl -s -b "$JAR" "${J[@]}" -d "{\"doc\":\"a/1-doc.md\",\"text\":\"a reply to carry\",\"replyTo\":\"$CARRIED\",\"id\":\"carryrep01\",\"ts\":\"2026-10-20T11:00:00.000Z\"}" "$B/api/notes" > /dev/null
  req "carry notes"           body -X POST "${J[@]}" -d '{"to":"a/2-doc.md","notes":[{"id":"carrysrc01","quote":"first paragraph","placed":"nearby","quoteFrom":"first paragraph","anchor":{"block":"abcdef0123456789","nth":0,"start":2,"before":"A","after":"with"}},{"id":"carryrep01","placed":"wrong"},{"id":"nope"}]}' "$B/api/notes/carry"
  req "carry needs to"        body -X POST "${J[@]}" -d '{"notes":[{"id":"carrysrc01"}]}' "$B/api/notes/carry"
  req "carried and originals" body "$B/api/notes"
  echo "the reply's copy answers the note's copy: $(curl -s -b "$JAR" "$B/api/notes" | "$PY" -c 'import sys,json; n=json.load(sys.stdin); c=[x for x in n if x.get("from")]; note=[x for x in c if x["from"]["id"]=="carrysrc01"][0]; rep=[x for x in c if x["from"]["id"]=="carryrep01"][0]; print("yes" if rep.get("replyTo")==note["id"] and note["id"]!="carrysrc01" else "no")')"
  # Notes moved to an exact copy (Organize's "keep one"): checked by SHA-256, ids kept; then moved back, the copy gone.
  cp "$R/a/1-doc.md" "$R/a/1-twin.md"
  req "move notes, not the same" body -X POST "${J[@]}" -d '{"from":"a/1-doc.md","to":"a/2-doc.md"}' "$B/api/notes/move"
  req "move notes, no such file" body -X POST "${J[@]}" -d '{"from":"a/1-doc.md","to":"a/none.md"}' "$B/api/notes/move"
  req "move notes, one file"   body -X POST "${J[@]}" -d '{"from":"a/1-doc.md","to":"a/1-doc.md"}' "$B/api/notes/move"
  req "move notes"             body -X POST "${J[@]}" -d '{"from":"a/1-doc.md","to":"a/1-twin.md"}' "$B/api/notes/move"
  echo "moved, ids kept: $(curl -s -b "$JAR" "$B/api/notes" | "$PY" -c 'import sys,json; n=json.load(sys.stdin); print(sorted(x["id"] for x in n if x["doc"]=="a/1-twin.md")[:3], sum(1 for x in n if x["doc"]=="a/1-doc.md"))')"
  req "move notes back"        body -X POST "${J[@]}" -d '{"from":"a/1-twin.md","to":"a/1-doc.md"}' "$B/api/notes/move"
  rm -f "$R/a/1-twin.md"
  # Notes moved onto another version (replace the others with this one): differing bytes only with "versions", ids kept,
  # `from` added, a note named in "places" put where its words were found; the version's note then taken out again.
  printf '# Old\n\nThe old words here.\n' > "$R/a/v-old.md"; printf '# New\n\nThe new words here.\n' > "$R/a/v-new.md"
  VID=$(curl -s -b "$JAR" "${J[@]}" -X POST -d '{"doc":"a/v-old.md","quote":"old words","text":"on the old"}' "$B/api/notes" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["id"])')
  req "move versions, refused"  body -X POST "${J[@]}" -d '{"from":"a/v-old.md","to":"a/v-new.md"}' "$B/api/notes/move"
  req "move versions, bad places" body -X POST "${J[@]}" -d '{"from":"a/v-old.md","to":"a/v-new.md","versions":true,"places":"x"}' "$B/api/notes/move"
  req "move versions"           body -X POST "${J[@]}" -d "{\"from\":\"a/v-old.md\",\"to\":\"a/v-new.md\",\"versions\":true,\"places\":[{\"id\":\"$VID\",\"quote\":\"new words\",\"placed\":\"fuzzy\",\"quoteFrom\":\"old words\"}]}" "$B/api/notes/move"
  echo "moved onto the version: $(curl -s -b "$JAR" "$B/api/notes" | "$PY" -c 'import sys,json; n=[x for x in json.load(sys.stdin) if x.get("text")=="on the old"][0]; print(n["id"]=="'"$VID"'", n["doc"], n["quote"], n["placed"], n["quoteFrom"], n["from"]["doc"], n["from"]["id"]=="'"$VID"'")')"
  curl -s -o /dev/null -b "$JAR" -X DELETE "$B/api/notes/$VID"
  rm -f "$R/a/v-old.md" "$R/a/v-new.md"

  req "rename title"          body -X PUT "${J[@]}" -d '{"title":"  Renamed   Title "}' "$B/api/config"
  req "front after rename"    body "$B/api/doc?path=FRONTPAGE.md"
  req "set highlights"        body -X PUT "${J[@]}" -d '{"highlights":[{"id":"a","name":" Alpha ","color":"#AABBCC"},{"id":"b","name":"","color":"#112233"},{"id":"c","name":"bad colour","color":"red"},{"name":"no id","color":"#000000"}]}' "$B/api/config"
  # Tags: cleaned and bounded; sent as "tags", or as "groups" by a page from before 24 October 2026; the file then has "tags" only.
  req "set tags"              body -X PUT "${J[@]}" -d '{"tags":[{"tag":"t1","ts":5,"items":[{"label":"One","target":"a/1-doc.md","ts":7},{"target":"b/","ts":-1},{"label":"no target"}]},{"tag":"","items":[]},{"tag":"bad\u0007","items":[]},{"tag":"noitems"}]}' "$B/api/config"
  req "set tags, old name"    body -X PUT "${J[@]}" -d '{"groups":[{"tag":"older","items":[{"label":"L","target":"a/2-doc.md"}]}]}' "$B/api/config"
  # The guard and the tags a few at a time (21 November 2026; ORGANIZATION.md, step 2). A device says the rev it last saw
  # ("base"); a list or a tag changed on the hub since is refused, 409, with the settings as they are, and nothing written.
  req "tags: base needed"     body -X POST "${J[@]}" -d '{"set":[]}' "$B/api/tags"
  req "tags: one set"         body -X POST "${J[@]}" -d '{"base":1000000,"set":[{"tag":"course:week-one","ts":3,"items":[{"label":"","target":"a/","ts":3}]},{"tag":"bad\u0007","items":[]}],"log":[{"op":"rename","from":"wk1","to":"course:week-one","ts":9},{"op":"rename","from":"wk1","ts":9},{"op":"out","tag":"course","target":"a/1-doc.md","ts":10},{"op":"other","tag":"x","ts":1}]}' "$B/api/tags"
  req "tags: the same log once" status-only -X POST "${J[@]}" -d '{"base":1000000,"log":[{"op":"rename","from":"wk1","to":"course:week-one","ts":9}]}' "$B/api/tags"
  echo "the log has each record once: $(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(len(json.load(sys.stdin)["tagLog"]))')"
  req "tags: a stale change"  body -X POST "${J[@]}" -d '{"base":0,"set":[{"tag":"older","items":[]}]}' "$B/api/tags"
  req "tags: a stale drop"    status-only -X POST "${J[@]}" -d '{"base":0,"drop":["OLDER"]}' "$B/api/tags"
  req "tags: a new one, the tags changed since" status-only -X POST "${J[@]}" -d '{"base":0,"set":[{"tag":"brand-new","items":[]}]}' "$B/api/tags"
  req "settings: stale tags"  status-only -X PUT "${J[@]}" -d '{"base":0,"tags":[]}' "$B/api/config"
  echo "after the refusals, older is still there: $(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(any(t["tag"]=="older" for t in json.load(sys.stdin)["tags"]))')"
  LONG="$("$PY" -c 'print(":".join(["a"*39]*4))')"   # 159 bytes: four levels of 39
  req "tags: a long nested name kept, one too long left out" status-only -X POST "${J[@]}" -d "{\"base\":1000000,\"set\":[{\"tag\":\"$LONG\",\"items\":[]},{\"tag\":\"${LONG}xx\",\"items\":[]}]}" "$B/api/tags"
  echo "names kept: $(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(sorted(len(t["tag"]) for t in json.load(sys.stdin)["tags"]))')"
  # No limit on the tags (24 November 2026, asked): 30,000 items in 15 tags, then 9,998 to make it 40,000 with the two
  # there are, then one more, taken (it was refused, 413, past 40,000). Each piece is under the body's 512 KB. Then a
  # tag of 2500 items, past the 2000 one tag held, set with its first 1500 and added to in a second request ("add"),
  # and an "add" to a tag the hub does not have, refused (409).
  "$PY" -c 'import json; print(json.dumps({"base":1000000,"set":[{"tag":"bulk%d"%i,"items":[{"target":"x"}]*2000} for i in range(15)]}))' > "$WORK/bulk0.json"
  "$PY" -c 'import json; print(json.dumps({"base":1000000,"set":[{"tag":"bulk%d"%i,"items":[{"target":"x"}]*(2000 if i<19 else 1998)} for i in range(15,20)]}))' > "$WORK/bulk1.json"
  "$PY" -c 'import json; print(json.dumps({"base":1000000,"set":[{"tag":"bulk-more","items":[{"target":"x"}]}]}))' > "$WORK/bulk2.json"
  req "tags: 30,000 items"    status-only -X POST "${J[@]}" -d @"$WORK/bulk0.json" "$B/api/tags"
  req "tags: 40,000 in all"   status-only -X POST "${J[@]}" -d @"$WORK/bulk1.json" "$B/api/tags"
  req "tags: one more, past 40,000, taken" status-only -X POST "${J[@]}" -d @"$WORK/bulk2.json" "$B/api/tags"
  echo "tags and items now: $(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; t=json.load(sys.stdin)["tags"]; print(len(t), sum(len(x["items"]) for x in t))')"
  REV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  "$PY" -c 'import json,sys; print(json.dumps({"base":int(sys.argv[1]),"set":[{"tag":"bigtag","items":[{"target":"big/%d.md"%i} for i in range(1500)]}]}))' "$REV" > "$WORK/big0.json"
  req "tags: a large tag, its first part" status-only -X POST "${J[@]}" -d @"$WORK/big0.json" "$B/api/tags"
  REV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  "$PY" -c 'import json,sys; print(json.dumps({"base":int(sys.argv[1]),"add":[{"tag":"BigTag","items":[{"target":"big/%d.md"%i} for i in range(1500,2500)]}]}))' "$REV" > "$WORK/big1.json"
  req "tags: a large tag, the rest added" status-only -X POST "${J[@]}" -d @"$WORK/big1.json" "$B/api/tags"
  echo "the large tag holds: $(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; t=[x for x in json.load(sys.stdin)["tags"] if x["tag"]=="bigtag"][0]["items"]; print(len(t), t[0]["target"], t[-1]["target"])')"
  req "tags: added to a tag not there" status-only -X POST "${J[@]}" -d '{"base":1000000,"add":[{"tag":"nowhere","items":[{"target":"x"}]}]}' "$B/api/tags"
  "$PY" -c 'import json; print(json.dumps({"base":1000000,"drop":["bulk%d"%i for i in range(20)]+["bulk-more","bigtag","course:week-one","'"$LONG"'"],"log":[{"op":"delete","tag":"course:week-one","ts":11}]}))' > "$WORK/bulk3.json"
  req "tags: dropped again"   body -X POST "${J[@]}" -d @"$WORK/bulk3.json" "$B/api/tags"
  # Collections: cleaned and bounded; a parent that is no collection, itself, or a loop becomes none; an id twice keeps the first.
  req "set collections"       body -X PUT "${J[@]}" -d '{"collections":[{"id":"c1","name":" Maths ","ts":3,"items":[{"target":"a/1-doc.md","ts":4},{"target":"b/"},{"target":"#t1"},{"target":"collection:c2"},{"label":"no target"},{"target":"bad\u0007"}]},{"id":"c2","name":"Inside","parent":"c1","items":[]},{"id":"c3","name":"Orphan","parent":"nope","items":[]},{"id":"c4","name":"Self","parent":"c4","items":[]},{"id":"c5","name":"Loop a","parent":"c6","items":[]},{"id":"c6","name":"Loop b","parent":"c5","items":[]},{"id":"bad id!","name":"Bad id","items":[]},{"id":"c1","name":"Twice","items":[]},{"id":"c7","name":"","items":[]},{"id":"c8","name":"No items"}]}' "$B/api/config"
  req "collections kept"      body "$B/api/config"
  req "settings: stale collections" status-only -X PUT "${J[@]}" -d '{"base":0,"collections":[]}' "$B/api/config"
  req "settings: collections, base seen" status-only -X PUT "${J[@]}" -d '{"base":1000000,"sheets":[]}' "$B/api/config"
  # Collections as groups of tags (ORGANIZATION.md, step 3): "v": 2 keeps its tags (each once in lower case, a name up
  # to 160 bytes), its own tag only if among them, a rule and an exclusion cleaned as a rule is (a Kind id, "untagged",
  # tags; a sheet's "types" not), "keep" (each once); never a parent. Then a body from a reader before step 3 (no "v")
  # keeps what the stored group has, and one that says "v": 1 is an old collection again.
  "$PY" -c 'import json; print(json.dumps({"base":1000000,"collections":[{"id":"g1","name":"Distributed","ts":5,"v":2,"parent":"c1","own":"RAFT","tags":["Raft","raft","mit:ds","bad\u0007","x"*161,"#odd"],"rule":{"kinds":["video","Video","x y","music"],"untagged":True,"tags":["paxos","Paxos"],"types":["question"],"words":"consensus","days":7.5,"where":["papers/"]},"except":{"nothing":1},"keep":["a/1-doc.md","a/1-doc.md","bad\u0007"],"items":[{"target":"b.md#note:n1","ts":6}]},{"id":"g2","name":"Own not among","v":2,"own":"elsewhere","tags":["one"],"except":{"kinds":["video"]},"items":[]},{"id":"k1","name":"Inside a group","parent":"g1","items":[]}]}))' > "$WORK/groups.json"
  req "set collection groups"  body -X PUT "${J[@]}" -d @"$WORK/groups.json" "$B/api/config"
  req "groups: an older reader keeps them" body -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"g1","name":"Renamed by an old reader","ts":9,"parent":"g2","items":[{"target":"c.md","ts":9}]},{"id":"g2","name":"Own not among","v":1,"items":[]}]}' "$B/api/config"
  # A group that shows notes (ORGANIZATION.md, step 7: the sheets folded in): "show", a notes rule cleaned as a sheet's
  # ("clips" kept; a Kind id not a note's kind), the layout, and a sheet's hand arrangement; "show" for items alone,
  # a layout by document and an empty notes rule left out. An older reader sending it with no "v" keeps them all.
  req "a group that shows notes" body -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"s1","name":"Questions","v":2,"tags":[],"show":"notes","notes":{"types":["question","bad id!"],"kinds":["note","video"],"clips":true,"days":30,"words":"proof"},"group":"type","curated":true,"order":[{"id":"n1"},{"heading":"First"},{"id":"bad id!"}],"hidden":["n2","n2"],"items":[]},{"id":"s2","name":"Plain","v":2,"tags":["one"],"show":"items","notes":{},"group":"doc","items":[]}]}' "$B/api/config"
  req "notes view: an older reader keeps it" body -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"s1","name":"Renamed by an old reader","items":[]},{"id":"s2","name":"Plain","v":2,"tags":["one"],"items":[]}]}' "$B/api/config"
  # A reader of steps 3 to 6 (X-Hub-Reader under 6) sends the group with "v": 2 and without what step 7 added: kept as
  # stored. From the reader of step 7 on (6), a group sent without them has none.
  req "notes view: a reader before step 7 keeps it" body -X PUT "${J[@]}" -H 'X-Hub-Reader: 5' -d '{"base":1000000,"collections":[{"id":"s1","name":"Renamed by a reader of step 6","v":2,"tags":[],"items":[]}]}' "$B/api/config"
  # Arranged by hand (5 December 2026): a file picked for it ("path"), "fill": false (only what was picked), the layout
  # "hand" and a notes rule's "memos" are kept; a reader before 7, which drops those, keeps a view arranged by hand as stored.
  req "notes view: arranged by hand" body -X PUT "${J[@]}" -H 'X-Hub-Reader: 7' -d '{"base":1000000,"collections":[{"id":"s1","name":"Picked","v":2,"tags":[],"show":"notes","notes":{"memos":true},"group":"hand","curated":true,"fill":false,"order":[{"heading":"First"},{"id":"n1"},{"path":"Voice memos/one.m4a"},{"path":"bad\u0007"},{"path":""}],"hidden":[],"items":[]}]}' "$B/api/config"
  req "notes view: a reader before picks keeps one arranged by hand" body -X PUT "${J[@]}" -H 'X-Hub-Reader: 6' -d '{"base":1000000,"collections":[{"id":"s1","name":"Renamed by a reader of step 7","v":2,"tags":[],"show":"notes","curated":true,"order":[{"id":"n1"}],"hidden":[],"items":[]}]}' "$B/api/config"
  req "notes view: taken off by the reader that knows it" body -X PUT "${J[@]}" -H 'X-Hub-Reader: 7' -d '{"base":1000000,"collections":[{"id":"s1","name":"Items alone","v":2,"tags":[],"items":[]}]}' "$B/api/config"
  # Back to the collections set above, for what follows.
  req "collections as before" status-only -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"c1","name":" Maths ","ts":3,"items":[{"target":"a/1-doc.md","ts":4},{"target":"b/"},{"target":"#t1"},{"target":"collection:c2"}]},{"id":"c2","name":"Inside","parent":"c1","items":[]},{"id":"c3","name":"Orphan","items":[]},{"id":"c4","name":"Self","items":[]},{"id":"c5","name":"Loop a","items":[]},{"id":"c6","name":"Loop b","parent":"c5","items":[]},{"id":"c8","name":"No items"}]}' "$B/api/config"
  # The collections one at a time (the sync dialog, ORGANIZATION.md, Section 10, 6½): each keeps the rev it was last
  # changed at; one set or dropped that changed on the hub since "base" refuses the whole change (409, with the settings);
  # one untouched since may be set; one new while the list changed since is refused (dropped there, perhaps).
  colls() { "$PY" -c 'import sys,json; d=json.load(sys.stdin); print(d.get("rev"), [(c["id"], c["name"], c.get("rev"), c.get("parent")) for c in d.get("collections", [])])'; }
  CREV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  req "collections one at a time: no base" body -X POST "${J[@]}" -d '{"set":[]}' "$B/api/collections"
  echo "## collections one at a time: one set"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$CREV,\"set\":[{\"id\":\"c3\",\"name\":\"Orphan renamed\",\"items\":[]}]}" "$B/api/collections" | colls
  echo "## collections: the same one, from a base before it changed"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$CREV,\"set\":[{\"id\":\"c3\",\"name\":\"Stale\",\"items\":[]}]}" "$B/api/collections"
  echo "## collections: another, untouched since that base"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$CREV,\"set\":[{\"id\":\"c4\",\"name\":\"Self renamed\",\"parent\":\"c4\",\"items\":[{\"target\":\"a/1-doc.md\"}]}]}" "$B/api/collections" | colls
  echo "## collections: dropped from that base, changed since"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$CREV,\"drop\":[\"c4\"]}" "$B/api/collections"
  echo "## collections: new, from that base"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$CREV,\"set\":[{\"id\":\"c9\",\"name\":\"New\",\"items\":[]}]}" "$B/api/collections"
  NREV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  echo "## collections: dropped and new, from the latest base"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$NREV,\"drop\":[\"c8\",\"bad id!\"],\"set\":[{\"id\":\"c9\",\"name\":\"New\",\"parent\":\"c2\",\"items\":[]},{\"id\":\"c9\",\"name\":\"Twice\",\"items\":[]},{\"id\":\"c10\",\"name\":\"\",\"items\":[]}]}" "$B/api/collections" | colls
  NREV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  echo "## collections: nothing changed, nothing written"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"base\":$NREV,\"set\":[{\"id\":\"c9\",\"name\":\"New\",\"parent\":\"c2\",\"items\":[]}]}" "$B/api/collections" | colls
  "$PY" -c 'import json,sys; print(json.dumps({"base":int(sys.argv[1]),"set":[{"id":"m%d"%i,"name":"Many","items":[]} for i in range(500)]}))' "$NREV" > "$WORK/many.json"
  echo "## collections: past 500"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" -X POST "${J[@]}" -d @"$WORK/many.json" "$B/api/collections"
  # A group that shows notes (ORGANIZATION.md, step 7: the sheets folded in): "show", a notes rule cleaned as a sheet's
  # ("clips" kept; a Kind id not a note's kind), the layout, and a sheet's hand arrangement; "show" for items alone,
  # a layout by document and an empty notes rule left out. An older reader sending it with no "v" keeps them all.
  req "a group that shows notes" body -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"s1","name":"Questions","v":2,"tags":[],"show":"notes","notes":{"types":["question","bad id!"],"kinds":["note","video"],"clips":true,"days":30,"words":"proof"},"group":"type","curated":true,"order":[{"id":"n1"},{"heading":"First"},{"id":"bad id!"}],"hidden":["n2","n2"],"items":[]},{"id":"s2","name":"Plain","v":2,"tags":["one"],"show":"items","notes":{},"group":"doc","items":[]}]}' "$B/api/config"
  req "notes view: an older reader keeps it" body -X PUT "${J[@]}" -d '{"base":1000000,"collections":[{"id":"s1","name":"Renamed by an old reader","items":[]},{"id":"s2","name":"Plain","v":2,"tags":["one"],"items":[]}]}' "$B/api/config"
  # Back to the collections set above, for what follows.
  req "collections as before, again" status-only -X PUT "${J[@]}" -d '{"collections":[{"id":"c1","name":" Maths ","ts":3,"items":[{"target":"a/1-doc.md","ts":4},{"target":"b/"},{"target":"#t1"},{"target":"collection:c2"}]},{"id":"c2","name":"Inside","parent":"c1","items":[]},{"id":"c3","name":"Orphan","items":[]},{"id":"c4","name":"Self","items":[]},{"id":"c5","name":"Loop a","items":[]},{"id":"c6","name":"Loop b","parent":"c5","items":[]},{"id":"c8","name":"No items"}]}' "$B/api/config"
  # Alike documents: what the user said ("same" lists, "apart" pairs), cleaned and bounded.
  req "set alike"             body -X PUT "${J[@]}" -d '{"alike":{"same":[["a/1-doc.md","a/2-doc.md"],["only-one.md"],["x.md","bad\u0007"]],"apart":[["a/1-doc.md","b/page.html"]],"other":1}}' "$B/api/config"
  # The front page's pictures: up to five paths, kept in order; anything not plain text left out.
  req "set front pictures"    body -X PUT "${J[@]}" -d '{"frontPics":["p/1.png","p/2.jpg",3,"bad\u0007","p/3.png","p/4.png","p/5.png","p/6.png"]}' "$B/api/config"
  # Thumbnails hidden: cleaned and bounded, the later of a target seen twice kept; an empty list takes the key away.
  req "set thumbs off"        body -X PUT "${J[@]}" -d '{"thumbsOff":[{"target":"a/1-doc.md","ts":5,"off":true},{"target":"b/","ts":2,"off":false},{"target":"a/1-doc.md","ts":3,"off":false},{"target":"bad\u0007","ts":1,"off":true},{"target":"x.mp3","off":"yes"},{"ts":1,"off":true},{"target":"c.md","off":true}]}' "$B/api/config"
  req "clear thumbs off"      body -X PUT "${J[@]}" -d '{"thumbsOff":[]}' "$B/api/config"
  req "own look: set"         body -X PUT "${J[@]}" -d '{"ownLook":[{"k":"colour","v":"ffd6a5","ts":10},{"k":"fav:ffd6a5","v":"1","ts":10},{"k":"Bad Key","v":"x","ts":1},{"k":"fx","v":"a b","ts":1},{"k":"ripple:z","v":"1000","ts":-1}]}' "$B/api/config"
  req "own look: merged"      body -X PUT "${J[@]}" -d '{"ownLook":[{"k":"colour","v":"000000","ts":5},{"k":"fav:ffd6a5","v":"","ts":20},{"k":"fx","v":"pop-h210-r9ix2k","ts":7},{"k":"ripple:9ix2k","v":"1764000000000","ts":7}]}' "$B/api/config"
  req "own look: a tie"       body -X PUT "${J[@]}" -d '{"ownLook":[{"k":"colour","v":"aaaaaa","ts":10},{"k":"fx","v":"none","ts":7}]}' "$B/api/config"
  req "own look: empty sent"  body -X PUT "${J[@]}" -d '{"ownLook":[]}' "$B/api/config"
  # A folder's picture chosen: cleaned and bounded (a folder ends in "/", a pick is "", "*" or a file inside it), the later
  # of a folder seen twice kept; an empty list takes the key away.
  req "set folder pics"       body -X PUT "${J[@]}" -d '{"folderPics":[{"folder":"a/","pick":"a/1-doc.md","ts":5},{"folder":"b/","pick":"*","ts":2},{"folder":"a/","pick":"","ts":3},{"folder":"c/","pick":"d/x.png","ts":1},{"folder":"c","pick":"","ts":1},{"folder":"e/","pick":"e/sub/","ts":1},{"folder":"bad\u0007/","pick":"","ts":1},{"folder":"f/","pick":7},{"folder":"g/","pick":""}]}' "$B/api/config"
  req "clear folder pics"     body -X PUT "${J[@]}" -d '{"folderPics":[]}' "$B/api/config"
  # Auto-download: a tag or a collection only, the later of a target seen twice kept, "before" kept only while on and
  # only as plain text; an empty list takes the key away.
  req "set auto keep"         body -X PUT "${J[@]}" -d '{"autoKeep":[{"target":"#music","on":true,"ts":5,"before":["a/1-doc.md",7,"bad\u0007"]},{"target":"collection:c1","on":true,"ts":2},{"target":"#music","on":false,"ts":3},{"target":"collection:c2","on":false,"ts":4,"before":["x.md"]},{"target":"a/1-doc.md","on":true},{"target":"collection:../x","on":true},{"target":"#","on":true},{"target":"#t1","on":"yes"},{"target":"#t2","on":true}]}' "$B/api/config"
  req "clear auto keep"       body -X PUT "${J[@]}" -d '{"autoKeep":[]}' "$B/api/config"
  req "set sheets"            body -X PUT "${J[@]}" -d '{"sheets":[{"id":"s1","name":"Questions","ts":7,"rule":{"types":["question","bad id!"],"kinds":["highlight","nonsense","note"],"where":["a/","#t1","collection:c1","bad\u0007"],"days":30.7,"since":5,"words":"proof","other":1},"group":"type","items":[{"id":"ignored-when-live"}]},{"id":"s2","name":"Picked","rule":{"since":12,"days":0},"group":"sideways","curated":true,"items":[{"heading":"First"},{"id":"note-1"},{"id":"bad id!"},{"nothing":1}],"hidden":["note-2","bad id!",7]},{"id":"s3","name":"No rule"},{"id":"s1","name":"Twice","rule":{}},{"id":"bad id!","name":"Bad id","rule":{}},{"id":"s4","name":"","rule":{}}]}' "$B/api/config"
  req "sheets kept"           body "$B/api/config"
  req "clear sheets"          body -X PUT "${J[@]}" -d '{"sheets":[]}' "$B/api/config"
  req "edit front"            body -X PUT "${J[@]}" -d '{"markdown":"# Edited\n\nNew text."}' "$B/api/front"
  req "front after edit"      body "$B/api/doc?path=FRONTPAGE.md"
  req "folder front page"     body -X PUT "${J[@]}" -d '{"folder":"a","markdown":"# Folder A\n\nAbout this folder."}' "$B/api/front"
  req "folder front content"  body "$B/api/doc?path=a/FRONTPAGE.md"
  req "folder front missing"  body -X PUT "${J[@]}" -d '{"folder":"nope","markdown":"# X"}' "$B/api/front"
  req "folder front escape"   body -X PUT "${J[@]}" -d '{"folder":"../..","markdown":"# X"}' "$B/api/front"
  req "edit front bad"        body -X PUT "${J[@]}" -d '{"nope":1}' "$B/api/front"
  mkdir -p "$2/gone/deep" && printf '# Gone\n' > "$2/gone/FRONTPAGE.md" && printf 'x\n' > "$2/gone/deep/x.md"
  req "set locks"             body -X PUT "${J[@]}" -d '{"locks":{"gone":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="},"a":{},"b":{"salt":"<bad>","hash":"x"},"../up":{"salt":"c2FsdA==","hash":"aGFzaA=="},"gone/deep":{}}}' "$B/api/config"
  # The server keeps the lock (ORGANIZATION.md, step 5): what is under it is not there for a device that has not unlocked it.
  docs_under() { echo "## $1"; curl -s -b "$JAR" "$B/api/docs" | "$PY" -c 'import sys,json; print([d["path"] for d in json.load(sys.stdin) if d["path"].lower().startswith(sys.argv[1].lower())])' "$2"; }
  req "locked: its file"      body "$B/raw/gone/FRONTPAGE.md"
  req "locked: other case"    body "$B/raw/GONE/FRONTPAGE.md"
  req "locked: as a doc"      body "$B/api/doc?path=gone/deep/x.md"
  req "locked: its blocks"    body "$B/api/blocks?path=gone/deep/x.md"
  req "locked: its sha256"    body "$B/api/sha256?path=gone/deep/x.md"
  req "locked: its files"     body "$B/api/files?path=gone"
  echo "## locked: not among the folders at the top"; curl -s -b "$JAR" "$B/api/files?tops=1" | "$PY" -c 'import sys,json; print("gone" in json.load(sys.stdin)["folders"])'
  docs_under "locked: not in the list" gone/
  req "locked: a note on it"  body -X POST "${J[@]}" -d '{"doc":"gone/deep/x.md","text":"planted"}' "$B/api/notes"
  req "locked: an upload into it" body -X POST --data-binary 'x' "$B/api/upload?path=gone/new.md"
  req "locked: its front page written" body -X PUT "${J[@]}" -d '{"folder":"gone","markdown":"# X"}' "$B/api/front"
  req "locked: not removed"   body -X DELETE "$B/api/folder?path=gone"
  req "locked: not taken away" body -X PUT "${J[@]}" -d '{"locks":{"a":{}}}' "$B/api/config"
  req "locked: another password not taken" body -X PUT "${J[@]}" -d '{"locks":{"gone":{"salt":"b3RoZXJzYWx0","hash":"nwJ7O9LzUa8MVlZmzSGbqEpX3dCEQlDf2YxpFAwjbp8="},"b":{"salt":"b3RoZXJzYWx0","hash":"nwJ7O9LzUa8MVlZmzSGbqEpX3dCEQlDf2YxpFAwjbp8="},"a":{}}}' "$B/api/config"
  req "locked: the same password taken" body -X PUT "${J[@]}" -d '{"locks":{"gone":{},"b":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="},"a":{}}}' "$B/api/config"
  req "unlock, no such lock"  body -X POST "${J[@]}" -d '{"target":"nope","password":"open sesame"}' "$B/api/unlock"
  req "unlock, no password"   body -X POST "${J[@]}" -d '{"target":"gone"}' "$B/api/unlock"
  req "unlock, wrong password" body -X POST "${J[@]}" -d '{"target":"gone","password":"open says me"}' "$B/api/unlock"
  req "unlock"                body -X POST "${J[@]}" -d '{"target":"gone/","password":"open sesame"}' "$B/api/unlock"
  req "unlocked: its file"    body "$B/raw/gone/FRONTPAGE.md"
  docs_under "unlocked: in the list" gone/
  req "unlocked: b is still locked" status-only "$B/raw/b/page.html"
  req "unlocked: lock b again off" body -X POST "${J[@]}" -d '{"target":"b","password":"open sesame"}' "$B/api/unlock"
  req "unlocked: b taken away" body -X PUT "${J[@]}" -d '{"locks":{"gone":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="},"a":{},"gone/deep":{}}}' "$B/api/config"
  req "lock b's grant ended"  body -X POST "${J[@]}" -d '{"target":"b"}' "$B/api/lock"
  req "remove folder"         body -X DELETE "$B/api/folder?path=gone"
  req "locks after removal"   body "$B/api/config"
  req "removed folder docs"   body "$B/api/docs"
  req "remove folder again"   body -X DELETE "$B/api/folder?path=gone"
  req "remove folder escape"  body -X DELETE "$B/api/folder?path=../.."
  req "remove notes folder"   body -X DELETE "$B/api/folder?path=notes"
  req "remove notes folder, other case" body -X DELETE "$B/api/folder?path=Notes"
  req "remove a file"         body -X DELETE "$B/api/folder?path=code.c"
  # A removed folder is kept aside, hidden, and can be put back with its locks; or let go for good.
  req "removed, listed"         body "$B/api/removed"
  UNDO="$(curl -s -b "$JAR" "$B/api/removed" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)[0]["undo"])' | tr -d '\r')"
  echo "## removed folder kept aside"
  (cd "$2" && find .removed -type f | sed "s|$UNDO|<undo>|" | sort)
  req "kept aside, not served"  body "$B/raw/.removed/$UNDO/gone/FRONTPAGE.md"
  mkdir -p "$2/gone"
  req "put back, name taken"    body -X POST "${J[@]}" -d "{\"undo\":\"$UNDO\"}" "$B/api/folder/restore"
  rmdir "$2/gone"
  req "put back, bad name"      body -X POST "${J[@]}" -d '{"undo":"../../x"}' "$B/api/folder/restore"
  req "put back"                body -X POST "${J[@]}" -d "{\"undo\":\"$UNDO\"}" "$B/api/folder/restore"
  req "put back again"          body -X POST "${J[@]}" -d "{\"undo\":\"$UNDO\"}" "$B/api/folder/restore"
  req "locks put back"          body "$B/api/config"
  req "its file is back"        body "$B/api/doc?path=gone/deep/x.md"
  req "remove it again"         body -X DELETE "$B/api/folder?path=gone"
  UNDO="$(curl -s -b "$JAR" "$B/api/removed" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)[0]["undo"])' | tr -d '\r')"
  req "let go now"              body -X DELETE "$B/api/removed?undo=$UNDO"
  req "let go again"            body -X DELETE "$B/api/removed?undo=$UNDO"
  req "nothing removed now"     body "$B/api/removed"
  echo "## nothing kept aside"
  ls -A "$2/.removed" | wc -l | tr -d ' '
  # One file removed as a folder is: moved aside with an undo, listed among the removed (none other is now), put back by
  # the same restore; a folder, a hidden name, a book's page and the settings are refused.
  printf 'twice\n' > "$2/a/twin.md"
  req "remove file"           body -X DELETE "$B/api/file?path=a/twin.md"
  req "removed file listed"   body "$B/api/removed"
  req "remove file, a folder" body -X DELETE "$B/api/file?path=a"
  req "remove file, hidden"   body -X DELETE "$B/api/file?path=.hidden.md"
  req "remove file, in book"  body -X DELETE "$B/api/file?path=b/book.epub/OEBPS/text/ch1.xhtml"
  req "remove file, settings" body -X DELETE "$B/api/file?path=hub.json"
  UNDO="$(curl -s -b "$JAR" "$B/api/removed" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)[0]["undo"])' | tr -d '\r')"
  (cd "$2" && find .removed -type f | sed "s|$UNDO|<undo>|" | sort)
  req "put the file back"     body -X POST "${J[@]}" -d "{\"undo\":\"$UNDO\"}" "$B/api/folder/restore"
  req "the file is back"      body "$B/api/doc?path=a/twin.md"
  # A name too long for this system is shortened, not refused: the same way each time, the files of such a folder kept
  # together, and the name it was given kept for the list and for "update". The shorter name differs from one system to
  # another (and with the folder served), so what is printed is what holds on all of them.
  LONGNAME="$("$PY" -c "print('A very long title of a book that goes on and on ' * 6 + '(2017)')")"
  LONGQ="$("$PY" -c "import urllib.parse,sys; print(urllib.parse.quote(sys.argv[1]))" "$LONGNAME")"
  long_said() { "$PY" -c "
import sys, json, re
r, asked = json.loads(sys.stdin.read()), sys.argv[1]
p = r.get('path', '')
print(json.dumps({'saved': r.get('saved', False), 'skipped': r.get('skipped', False), 'shortened': r.get('shortened', False),
  'kept its start': p.split('/')[-1].startswith(asked.split('/')[-1][:20]) or p.split('/')[-2].startswith(asked.split('/')[-2][:20]),
  'ends': re.sub('[0-9a-f]{6}', '<hex>', p[-12:]), 'shorter': len(p) < len(asked)}, sort_keys=True))" "$1"; }
  echo "## a long name: a book";   curl -s -b "$JAR" -X POST --data-binary 'not really a book' "$B/api/upload?path=long/$LONGQ.epub" | long_said "long/$LONGNAME.epub"
  echo "## the same again";         curl -s -b "$JAR" -X POST --data-binary 'not really a book' "$B/api/upload?path=long/$LONGQ.epub" | long_said "long/$LONGNAME.epub"
  echo "## a long folder: a file";  curl -s -b "$JAR" -X POST --data-binary 'one' "$B/api/upload?path=long/$LONGQ/a.md" | long_said "long/$LONGNAME/a.md"
  curl -s -b "$JAR" -X POST --data-binary 'two' "$B/api/upload?path=long/$LONGQ/b.md" > /dev/null
  echo "## its files together, listed by the names given"
  curl -s -b "$JAR" "$B/api/files?path=long" | "$PY" -c "
import sys, json
fs = json.load(sys.stdin)
print(len(fs), 'files;', len({f['path'].rsplit('/', 1)[0] for f in fs if f['path'].endswith('.md')}), 'folder for the two;', sorted(f['asked'].replace(sys.argv[1], '<long>') for f in fs))" "$LONGNAME"
  echo "## in the list"
  curl -s -b "$JAR" "$B/api/docs" | "$PY" -c "
import sys, json
print(sorted((d['title'].replace(sys.argv[1], '<long>'), d.get('asked', '').replace(sys.argv[1], '<long>')) for d in json.load(sys.stdin) if d['path'].startswith('long/')))" "$LONGNAME"
  req "upload new"            body -X POST --data-binary '# Uploaded' "$B/api/upload?path=up/new%20file.md"
  req "upload again"          body -X POST --data-binary '# Changed' "$B/api/upload?path=up/new%20file.md"
  req "uploaded content"      body "$B/api/doc?path=up/new%20file.md"
  req "upload traversal"      body -X POST --data-binary 'x' "$B/api/upload?path=../evil.md"
  req "upload hidden"         body -X POST --data-binary 'x' "$B/api/upload?path=up/.secret"
  req "upload over the notes"  body -X POST --data-binary '# owned' "$B/api/upload?path=notes/notes.json&replace=1"
  req "upload over the settings" body -X POST --data-binary '# owned' "$B/api/upload?path=hub.json&replace=1"
  req "upload, a line break in the name" body -X POST --data-binary 'x' "$B/api/upload?path=up/a%0D%0Ab.md"
  req "two lengths that differ" status-only -H 'Content-Length: 0' -H 'Content-Length: 3' --data-binary 'abc' "$B/api/docs"
  req "a length and chunks"   status-only -X POST -H 'Transfer-Encoding: chunked' -H 'Content-Length: 3' --data-binary 'abc' "$B/api/notes"
  req "look saved"            body -X PUT "${J[@]}" -d '{"look":{"theme":"lime-dark","fs":20,"roomy":true,"font":"sans","bad key!":"x","script":"<b>","themeSide":""}}' "$B/api/config"
  req "upload replaces"       body -X POST --data-binary '# Newer, and longer' "$B/api/upload?path=up/new%20file.md&replace=1"
  req "replaced content"      body "$B/api/doc?path=up/new%20file.md"
  req "replace, nothing there" body -X POST --data-binary '# Fresh' "$B/api/upload?path=up/fresh.md&replace=1"
  req "files of a folder"     body "$B/api/files?path=up"
  # When each was made on the hub's disk (an upload: when it arrived), where the disk keeps it: a whole number of seconds,
  # never after the time it was last written (give or take a second's rounding), never ahead of now.
  # Whether this disk keeps when a file was made (Windows and macOS do; Linux by `stat -c %W`, 0 or "-" where it does
  # not, as on tmpfs): "added" must then be on every file, and on none where it does not. True either way, so the line is
  # the same on every machine, and the field missing where the disk keeps it fails (the review of pull request 85: it
  # passed with no "added" at all, which proved nothing of the Windows half).
  case "$(uname -s)" in
    MINGW*|MSYS*|CYGWIN*|Darwin) BORN=1 ;;
    *) BF="$(ls "$WORK/cpp/ws/up" | head -1)"; BW="$(stat -c %W "$WORK/cpp/ws/up/$BF" 2>/dev/null)"; case "$BW" in ''|0|-|*[!0-9]*) BORN=0 ;; *) BORN=1 ;; esac ;;
  esac
  echo "## files: when each was added"; curl -s -b "$JAR" "$B/api/files?path=up" | "$PY" -c 'import sys,json,time; L=json.load(sys.stdin); kept=sys.argv[1]=="1"; print(len(L) > 0 and all(type(e["added"]) is int and 0 < e["added"] <= e["changed"] + 1 and e["added"] <= time.time() + 5 for e in L if "added" in e) and (all("added" in e for e in L) if kept else not any("added" in e for e in L)))' "$BORN"
  # The same bytes are one item (ORGANIZATION.md, step 4): an upload that asks to merge is not written again.
  FRESH_SHA=$(printf '# Fresh' | sha256sum | cut -c1-64)
  req "upload the same bytes, merged" body -X POST --data-binary '# Fresh' "$B/api/upload?path=mg/fresh%20copy.md&merge=1"
  req "the merged copy not written"   status-only "$B/raw/mg/fresh%20copy.md"
  req "the same bytes, not merging"   body -X POST --data-binary '# Fresh' "$B/api/upload?path=mg/plain.md"
  req "other bytes, merging"          body -X POST --data-binary '# Other' "$B/api/upload?path=mg/other.md&merge=1&from=old%20drive"
  req "other bytes, a taken name"     body -X POST --data-binary '# Third' "$B/api/upload?path=mg/other.md&merge=1"
  req "have, the same bytes"          body "$B/api/have?sha256=$FRESH_SHA&size=7"
  req "have, another size"            body "$B/api/have?sha256=$FRESH_SHA&size=8"
  req "have, not a hash"              body "$B/api/have?sha256=xyz&size=7"
  echo "## the index of where they came from"; "$PY" -c "
import json, sys
for l in open(sys.argv[1]):
    o = json.loads(l)
    if o['path'].startswith('mg/'): print(o['path'], o['size'], o['sha256'][:12], o.get('from', {}).get('label'), 'device' in o.get('from', {}))" "$WORK/cpp/ws/.hub-index/by-path.jsonl"
  # The pass over what was there before the index (ORGANIZATION.md, step 8): it finds every file, in the background,
  # and the copies are given as sets; where an upload came from is given for its file.
  for i in $(seq 1 120); do curl -s -b "$JAR" "$B/api/index" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); sys.exit(0 if o["whole"] and o["files"] > 0 and o["known"] == o["files"] else 1)' && break; sleep 0.5; done
  echo "## the pass: every file known"; curl -s -b "$JAR" "$B/api/index" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print(sorted(o), o["files"] > 20, o["known"] == o["files"], o["busy"], o["paused"], o["whole"])'
  echo "## the pass: the copies"; curl -s -b "$JAR" "$B/api/same" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print([s for s in o["sets"] if "mg/plain.md" in s], "more" in o)'
  # A page listening, as one is when a file is put there by hand with the reader open: the watcher sees it, and the pass
  # follows (with none, the pass comes round every 15 minutes).
  curl -s -N -m 90 -b "$JAR" "$B/api/events" > /dev/null 2>&1 & EV=$!
  echo "## the pass: a file put there by hand"; printf '# Fresh' > "$R/mg/by hand.md"; for i in $(seq 1 120); do curl -s -b "$JAR" "$B/api/same" | grep -q 'by hand' && break; sleep 0.5; done; curl -s -b "$JAR" "$B/api/same" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print([s for s in o["sets"] if "mg/plain.md" in s])'
  echo "## origin of a file of the pass"; curl -s -b "$JAR" "$B/api/origin?path=mg/by%20hand.md" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print(o["path"], o.get("sha256","")[:12], "at" in o, "from" in o)'
  rm -f "$R/mg/by hand.md"
  kill $EV 2>/dev/null; wait $EV 2>/dev/null
  # A folder another program keeps (API.md, "A folder another program keeps: Apps/JobAppApp/"; 23 November 2026): the job
  # app's companion sends its files as any upload, reads them back, lists them and takes them off; they are never the
  # user's documents: not listed, not searched, in no set of the same bytes, and no upload is merged into one, or out of
  # its folder into the user's.
  CV_SHA=$(printf '# My CV, the same bytes' | sha256sum | cut -c1-64)
  LETTER_SHA=$(printf '# A letter of mine' | sha256sum | cut -c1-64)
  req "another program's file, sent"       body -X POST -H 'Content-Type: application/octet-stream' --data-binary '# My CV, the same bytes' "$B/api/upload?path=Apps/JobAppApp/attachments/$CV_SHA.bin"
  req "its file read back"                 body "$B/raw/Apps/JobAppApp/attachments/$CV_SHA.bin"
  req "its bytes are not 'here already'"   body "$B/api/have?sha256=$CV_SHA&size=23"
  req "my file, merging: written"          body -X POST --data-binary '# My CV, the same bytes' "$B/api/upload?path=mg/cv.md&merge=1"
  req "my file is there"                   status-only "$B/raw/mg/cv.md"
  req "its bytes are here now, as mine"    body "$B/api/have?sha256=$CV_SHA&size=23"
  req "my copy, merging: into mine"        body -X POST --data-binary '# My CV, the same bytes' "$B/api/upload?path=mg/cv%20again.md&merge=1"
  req "my letter"                          body -X POST --data-binary '# A letter of mine' "$B/api/upload?path=mg/letter.md"
  req "its file with my bytes, merging"    body -X POST --data-binary '# A letter of mine' "$B/api/upload?path=Apps/JobAppApp/attachments/$LETTER_SHA.bin&merge=1"
  req "that one is written too"            status-only "$B/raw/Apps/JobAppApp/attachments/$LETTER_SHA.bin"
  req "a page in its folder, sent"         body -X POST --data-binary '# zzkeptword in its folder' "$B/api/upload?path=Apps/JobAppApp/sync/readme.md"
  echo "## its folder, listed as files"; curl -s -b "$JAR" "$B/api/files?path=Apps/JobAppApp/attachments" | "$PY" -c 'import sys,json; L=json.load(sys.stdin); print(sorted((e["path"].split("/")[-1][:8], e["size"]) for e in L))'
  echo "## its folder, never documents"; curl -s -b "$JAR" "$B/api/docs" | "$PY" -c 'import sys,json; print([d["path"] for d in json.load(sys.stdin) if d["path"].lower().startswith("apps/jobappapp")])'
  req "its folder, never searched"         body "$B/api/search?q=zzkeptword"
  echo "## its files, in no set of the same bytes"; curl -s -b "$JAR" "$B/api/same" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print([s for s in o["sets"] if any("JobAppApp" in p for p in s)], [s for s in o["sets"] if "mg/cv.md" in s or "mg/letter.md" in s])'
  # Its folder is not removed as a folder of the user's, nor a folder that holds it; one beside it is, as ever. No
  # details (so no name in the hub) are taken for a file of its.
  req "its folder, removed as a folder: no" body -X DELETE "$B/api/folder?path=Apps/JobAppApp"
  req "nor the folder that holds it"       body -X DELETE "$B/api/folder?path=Apps"
  req "nor a part of it"                   body -X DELETE "$B/api/folder?path=Apps/JobAppApp/sync"
  req "its file is still there"            status-only "$B/raw/Apps/JobAppApp/attachments/$CV_SHA.bin"
  mkdir -p "$R/Apps/Beside"; echo '# beside' > "$R/Apps/Beside/a.md"
  req "a folder beside it is removed"      status-only -X DELETE "$B/api/folder?path=Apps/Beside"
  echo "## details for its file: none taken"; curl -s -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"items\":[{\"path\":\"Apps/JobAppApp/attachments/$CV_SHA.bin\",\"fields\":{\"name\":\"Mine\"},\"at\":\"0001760000000000-0000-test\"}]}" "$B/api/meta" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print(o.get("items"))'; test -e "$R/.hub-meta.jsonl" && echo "an entry was written" || echo "nothing written"
  req "its file taken off by it"           body -X DELETE "$B/api/file?path=Apps/JobAppApp/sync/readme.md"
  req "and gone"                           status-only "$B/raw/Apps/JobAppApp/sync/readme.md"
  rm -rf "$R/Apps/JobAppApp" "$R/mg/cv.md" "$R/mg/letter.md"; rmdir "$R/Apps" 2>/dev/null
  printf 'x' > "$R/mg/.x"
  req "origin, hidden in a folder"    status-only "$B/api/origin?path=mg/.x"
  rm -f "$R/mg/.x"
  echo "## origin of an upload"; curl -s -b "$JAR" "$B/api/origin?path=mg/other.md" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); f=o.get("from",{}); print(o["path"], o.get("sha256","")[:12], bool(o.get("at")), sorted(f), f.get("label"))'
  echo "## origin of a file of the index"; curl -s -b "$JAR" "$B/api/origin?path=up/fresh.md" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); f=o.get("from",{}); print(o["path"], o.get("sha256","")[:12], bool(o.get("at")), sorted(f), f.get("label"))'
  echo "## sha256 from the index"; curl -s -b "$JAR" "$B/api/sha256?path=up/fresh.md" | "$PY" -c "import sys,json; o=json.load(sys.stdin); print(o['path'], o['size'], o['sha256'] == '$FRESH_SHA')"
  req "origin, hidden"                status-only "$B/api/origin?path=.hub-index/same.txt"
  req "origin, no such file"          status-only "$B/api/origin?path=mg/nope.md"
  req "origin, escape"                status-only "$B/api/origin?path=../x"
  echo "## index paused"; curl -s -b "$JAR" -X POST "${J[@]}" -d '{"pause":true}' "$B/api/index" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print(sorted(o), o["paused"])'
  echo "## index going on"; curl -s -b "$JAR" -X POST "${J[@]}" -d '{"pause":false}' "$B/api/index" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print(sorted(o), o["paused"])'
  req "index, a bad pause"            status-only -X POST "${J[@]}" -d '{"pause":"yes"}' "$B/api/index"
  req "files, no such folder" body "$B/api/files?path=nope"
  # Every folder at the top by name, also one with nothing the reader lists in it (Organize asks for the files of each).
  mkdir -p "$R/only-text" "$R/.hidden-top"; printf 'plain\n' > "$R/only-text/readme.txt"
  req "files: the folders at the top" body "$B/api/files?tops=1"
  rm -rf "$R/only-text" "$R/.hidden-top"
  req "files, a file"         body "$B/api/files?path=code.c"
  req "files, escape"         body "$B/api/files?path=../.."
  req "module, none such"     status-only "$B/js/nope.js"
  req "module, odd name"      status-only "$B/js/..%2Fapp.js"
  hreq "app headers"          "$B/apps/yt-shelf.html"
  req "app, none such"        status-only "$B/apps/nope.html"
  req "app, odd name"         status-only "$B/apps/..%2Findex.html"
  req "other site posts a note" body -X POST "${J[@]}" -H 'Origin: http://evil.example' -d '{"doc":"a/1-doc.md","text":"planted"}' "$B/api/notes"
  req "other site uploads"      body -X POST -H 'Origin: https://evil.example' --data-binary 'x' "$B/api/upload?path=planted.md"
  req "sandboxed page posts"    body -X POST "${J[@]}" -H 'Origin: null' -d '{"doc":"a/1-doc.md","text":"planted"}' "$B/api/notes"
  req "own page posts"          body -X POST "${J[@]}" -H "Origin: $B" -d '{"doc":"a/1-doc.md","text":"from the page itself"}' "$B/api/notes"
  req "other site reads"        body -H 'Origin: http://evil.example' "$B/api/config"
  # A reader loaded from another hub: it must send its token itself.
  TOKEN=$(awk '$6 ~ /^hub_device/{print $7}' "$JAR" | tail -1)
  X=(-H 'Origin: https://other.example:4321')
  cors() { curl -s -o /dev/null -D - "$@" | tr -d '\r' | grep -i -E '^(HTTP|access-control|vary)' | sort; }
  echo "## other hub, cookie only";   curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" "${X[@]}" "$B/api/hubs"
  echo "## other hub, no token";      curl -s -o /dev/null -w '%{http_code}\n' "${X[@]}" "$B/api/hubs"
  echo "## other hub, bad token";     curl -s -o /dev/null -w '%{http_code}\n' "${X[@]}" -H 'Authorization: Bearer 0123456789abcdef.AAAA' "$B/api/hubs"
  echo "## other hub, token";         curl -s -o /dev/null -w '%{http_code}\n' "${X[@]}" -H "Authorization: Bearer $TOKEN" "$B/api/hubs"
  echo "## other hub, headers";       cors "${X[@]}" -H "Authorization: Bearer $TOKEN" "$B/api/hubs"
  echo "## other hub, preflight";     cors -X OPTIONS "${X[@]}" -H 'Access-Control-Request-Method: PUT' -H 'Access-Control-Request-Headers: authorization,content-type' "$B/api/config"
  echo "## other hub, odd origin";    curl -s -o /dev/null -w '%{http_code}\n' -H 'Origin: null' -H "Authorization: Bearer $TOKEN" "$B/api/hubs"
  echo "## other hub, pair no code";  curl -s -o /dev/null -w '%{http_code}\n' "${X[@]}" -X POST "${J[@]}" -d '{"code":"AAAA-AAAA","name":"x"}' "$B/api/pair"
  CODE=$(curl -s -b "$JAR" -X POST "$B/api/pair/code" | grep -o '[A-Z0-9]\{4\}-[A-Z0-9]\{4\}')
  # Pairing from another site: only from a page on a home network (as another hub is), and its wrong tries are its own.
  echo "## other hub, pair from a website"; curl -s -w ' %{http_code}\n' "${X[@]}" -X POST "${J[@]}" -d "{\"code\":\"$CODE\",\"name\":\"x\"}" "$B/api/pair"
  H=(-H 'Origin: https://desk.local:4321')
  T2=$(curl -s "${H[@]}" -X POST "${J[@]}" -d "{\"code\":\"$CODE\",\"name\":\"other reader\"}" "$B/api/pair" | grep -o '"token": *"[^"]*"' | sed 's/.*"\([^"]*\)"$/\1/')
  echo "## other hub, pair with code"; [ -n "$T2" ] && echo "given a token"
  for o in http://192.168.1.20:4321 'http://[fd00::5]:4321' http://localhost:4321 https://hub.example.com http://8.8.8.8; do echo "## pairing from $o"; curl -s -w ' %{http_code}\n' -H "Origin: $o" -X POST "${J[@]}" -d '{"code":"AAAA-AAAA"}' "$B/api/pair"; done
  CODE=$(curl -s -b "$JAR" -X POST "$B/api/pair/code" | grep -o '[A-Z0-9]\{4\}-[A-Z0-9]\{4\}')
  echo "## five wrong codes from another hub's page"; for _ in 1 2 3 4 5; do curl -s -o /dev/null -w '%{http_code} ' "${H[@]}" -X POST "${J[@]}" -d '{"code":"AAAA-AAAA"}' "$B/api/pair"; done; echo
  echo "## then the right one from there"; curl -s -w ' %{http_code}\n' "${H[@]}" -X POST "${J[@]}" -d "{\"code\":\"$CODE\"}" "$B/api/pair"
  echo "## the code still works for this hub's own page"; curl -s -o /dev/null -w '%{http_code}\n' -X POST "${J[@]}" -d "{\"code\":\"$CODE\",\"name\":\"own page\"}" "$B/api/pair"
  OWN=$(curl -s -b "$JAR" "$B/api/devices" | "$PY" -c 'import sys,json; print([d["id"] for d in json.load(sys.stdin) if d["name"]=="own page"][0])' | tr -d '\r')
  curl -s -o /dev/null -b "$JAR" -X DELETE "$B/api/devices/$OWN"
  echo "## other hub, new token";     curl -s -o /dev/null -w '%{http_code}\n' "${X[@]}" -H "Authorization: Bearer $T2" "$B/api/session"
  req "set hubs"              body -X PUT "${J[@]}" -d '{"hubs":[{"name":"  Desk   top ","url":"https://Desk.local:4321/some/path"},{"name":"dup","url":"https://desk.local:4321"},{"name":"usual port","url":"https://pi.local:443"},{"name":"","url":"https://x.local"},{"name":"bad","url":"ftp://x.local"},{"name":"bad2","url":"not a url"}]}' "$B/api/hubs"
  req "hubs"                  body "$B/api/hubs"
  echo "## page policy";              curl -s -o /dev/null -D - -b "$JAR" "$B/" | tr -d '\r' | grep -i '^content-security-policy' | grep -o "connect-src[^;]*"
  # Search, hidden files, and the page's files when the browser already has them.
  req "search"                  body "$B/api/search?q=BODY%20one"
  req "search, nothing found"   body "$B/api/search?q=zzzznothing"
  req "search, too short"       body "$B/api/search?q=a"
  req "search skips ignored"    body "$B/api/search?q=ignored"
  req "search, a saved link"    body "$B/api/search?q=D.example/NEW"
  req "search, a saved name"    body "$B/api/search?q=clip%20as"
  req "search, a bookmark"      body "$B/api/search?q=site.example/page"
  req "search skips hidden"     body "$B/api/search?q=secret"
  # Terms between commas (22 November 2026; hub/js/find.js): each found as a string or as keywords; every term, or any.
  req "search: two terms in one document"   body "$B/api/search?q=first,%20body%20one"
  req "search: two terms, never together"   body "$B/api/search?q=tenth,%20body%20one"
  req "search: either term will do"         body "$B/api/search?q=tenth,%20body%20one&any=1"
  req "search: keywords in any order"       body "$B/api/search?q=one%20body"
  req "search: a comma with no space after" body "$B/api/search?q=first,body"
  req "search: nothing but commas"          body "$B/api/search?q=,%20,%20,"
  # The review of pull request 85 (REVIEW.md 167): capitals past ASCII folded (hub/js/find.js the same), a word after a
  # curly quote or a dash, three different lines of a document though a term is three times on one, the length in
  # characters, and with any term a document holding every term not crowded out by those holding one. The files are
  # there only for these requests.
  mkdir -p "$WORK/cpp/ws/srch"
  printf 'ÜBER ALLES und ИСТИНА, Ωμέγα\n' > "$WORK/cpp/ws/srch/uni.md"
  printf 'the \xe2\x80\x9cquorum\xe2\x80\x9d grows\nvote\xe2\x80\x94quorum\n' > "$WORK/cpp/ws/srch/quotes.md"
  printf 'line one\nrepeat repeat repeat\nline three\nline four repeat\nline five\nrepeat at six\n' > "$WORK/cpp/ws/srch/repeat.md"
  for i in $(seq 1 25); do printf 'crowd one\ncrowd two\ncrowd three\n' > "$WORK/cpp/ws/srch/c$i.md"; done
  printf 'crowd here\nand the lone ranger\n' > "$WORK/cpp/ws/srch/zz-both.md"
  req "search: a capital past ASCII"        body "$B/api/search?q=%C3%BCber,%20%D0%B8%D1%81%D1%82%D0%B8%D0%BD%D0%B0,%20%CF%89%CE%BC%CE%AD%CE%B3%CE%B1"
  req "search: a word after a curly quote"  body "$B/api/search?q=grows%20quorum,%20quorum%20vote"
  req "search: three lines, not one"        body "$B/api/search?q=repeat"
  req "search: 70 characters of 3 bytes"    body "$B/api/search?q=$(printf '%%E6%%96%%87%.0s' $(seq 1 70))"
  req "search: 201 characters"              body "$B/api/search?q=$(printf 'a%.0s' $(seq 1 201))"
  echo "## search: any term, every term first"; curl -s -b "$JAR" "$B/api/search?q=crowd,%20lone%20ranger&any=1" | "$PY" -c 'import sys,json; h=json.load(sys.stdin); print(len(h), "srch/zz-both.md" in [x["path"] for x in h], h[0]["path"] if h else None)'
  rm -rf "$WORK/cpp/ws/srch"
  req "raw hidden file"         body "$B/raw/.hidden.md"
  req "doc hidden file"         body "$B/api/doc?path=.hidden.md"
  TAG="$(curl -s -o /dev/null -D - "$B/app.js" | tr -d '\r' | awk -F': ' 'tolower($1)=="etag"{print $2}')"
  echo "## page file has a tag";       [ -n "$TAG" ] && echo yes; curl -s -o /dev/null -D - "$B/app.js" | tr -d '\r' | grep -i '^cache-control'
  echo "## page file, already held";   curl -s -o /dev/null -w '%{http_code} %{size_download}\n' -H "If-None-Match: $TAG" "$B/app.js"
  PTAG="$(curl -s -o /dev/null -D - "$B/" | tr -d '\r' | awk -F': ' 'tolower($1)=="etag"{print $2}')"
  echo "## page, already held, keeps its policy"; curl -s -o /dev/null -D - -H "If-None-Match: $PTAG" "$B/" | tr -d '\r' | grep -i -E '^HTTP|^content-security-policy' | cut -c1-70
  echo "## page file, other tag";      curl -s -o /dev/null -w '%{http_code}\n' -H 'If-None-Match: "0"' "$B/app.js"
  echo "## data is never kept";        curl -s -o /dev/null -D - -b "$JAR" "$B/api/config" | tr -d '\r' | grep -i '^cache-control\|^etag'
  req "hub address, odd characters" body -X PUT "${J[@]}" -d '{"hubs":[{"name":"x","url":"https://x;sandbox"},{"name":"y","url":"https://x,script-src"},{"name":"ok","url":"https://[fe80::1]:4321"}]}' "$B/api/hubs"
  req "hubs emptied"            body -X PUT "${J[@]}" -d '{"hubs":[]}' "$B/api/hubs"
  # A lock on a tag (ORGANIZATION.md, step 5): what the tag holds (a folder item: all in it), the tags under it, and the
  # markdown files whose front matter gives the tag, are not there for a device that has not unlocked it.
  mkdir -p "$R/vault/inner" "$R/open"
  printf '# In the vault\n\nA secretive word.\n' > "$R/vault/inner/v.md"
  printf -- '---\ntags: [Private:Diary]\n---\n# Dear diary\n\nA secretive line.\n' > "$R/open/diary.md"
  printf '# Open\n\nA secretive one, not locked.\n' > "$R/open/plain.md"
  req "a note in the vault"   status-only -X POST "${J[@]}" -d '{"id":"vault-note-1","doc":"vault/inner/v.md","text":"in the vault"}' "$B/api/notes"
  req "tags for the lock"     status-only -X POST "${J[@]}" -d '{"base":1e15,"set":[{"tag":"private","items":[{"label":"vault/","target":"vault/"}]},{"tag":"private:pics","items":[{"label":"page","target":"b/page.html"}]}]}' "$B/api/tags"
  req "lock a tag"            body -X PUT "${J[@]}" -d '{"tagLocks":{"Private":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="},"Mine":{"salt":"b3RoZXJzYWx0","hash":"nwJ7O9LzUa8MVlZmzSGbqEpX3dCEQlDf2YxpFAwjbp8="}}}' "$B/api/config"
  req "lock every grant"      body -X POST "$B/api/lock"
  req "tag locked: its folder item" body "$B/raw/vault/inner/v.md"
  req "tag locked: a tag under it" body "$B/raw/b/page.html"
  req "tag locked: by front matter" body "$B/api/doc?path=open/diary.md"
  req "tag locked: the rest is open" status-only "$B/api/doc?path=open/plain.md"
  docs_under "tag locked: the list" vault/
  docs_under "tag locked: the list, front matter" open/
  req "tag locked: search"    body "$B/api/search?q=secretive"
  echo "## tag locked: its notes left out"; curl -s -b "$JAR" "$B/api/notes" | "$PY" -c 'import sys,json; print([n["id"] for n in json.load(sys.stdin) if n["doc"].startswith("vault/")])'
  echo "## tag locked: the tags shut"; curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print([(t["tag"], len(t["items"]), t.get("locked", False)) for t in c["tags"] if t["tag"].startswith("private")], sorted(c.get("tagLocks", {})))'
  req "tag locked: not dropped" status-only -X POST "${J[@]}" -d '{"base":1e15,"drop":["private"],"set":[{"tag":"private:pics","items":[]}]}' "$B/api/tags"
  req "tag locked: nor sent whole" status-only -X PUT "${J[@]}" -d '{"tags":[]}' "$B/api/config"
  req "tag locked: nor its lock taken away" status-only -X PUT "${J[@]}" -d '{"tagLocks":{}}' "$B/api/config"
  echo "## tag locked: all as it was"; cat "$R/.hub.tags.json" | "$PY" -c 'import sys,json; print([(t["tag"], len(t["items"])) for t in json.load(sys.stdin) if t["tag"].startswith("private")])'; "$PY" -c 'import sys,json; print(sorted(json.load(open(sys.argv[1])).get("tagLocks", {})))' "$R/hub.json"
  req "unlock the tag"        body -X POST "${J[@]}" -d '{"target":"#private","password":"open sesame"}' "$B/api/unlock"
  req "tag unlocked: its folder item" status-only "$B/raw/vault/inner/v.md"
  req "tag unlocked: by front matter" status-only "$B/api/doc?path=open/diary.md"
  docs_under "tag unlocked: the list" vault/
  req "tag unlocked: its lock taken away" status-only -X PUT "${J[@]}" -d '{"tagLocks":{}}' "$B/api/config"
  echo "## tag unlocked: no tag locks now"; "$PY" -c 'import sys,json; print(sorted(json.load(open(sys.argv[1])).get("tagLocks", {})))' "$R/hub.json"
  # A collection locked, as a folder is: what it holds by name, and its tags as locked tags.
  cp "$R/hub.json" "$WORK/hub.colls"   # the collections there, put back after
  req "a collection to lock"  status-only -X PUT "${J[@]}" -d '{"collections":[{"id":"lockc","name":"Locked one","v":2,"tags":["Private:Pics"],"show":"notes","notes":{"words":"secret words"},"curated":true,"order":[{"heading":"A heading of mine"}],"hidden":["n1"],"items":[{"target":"open/plain.md"},{"target":"mg/plain.md"}]}]}' "$B/api/config"
  req "lock the collection"   status-only -X PUT "${J[@]}" -d '{"collLocks":{"lockc":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="}}}' "$B/api/config"
  curl -s -o /dev/null -b "$JAR" -X POST "$B/api/lock"
  req "collection locked: an item" body "$B/raw/open/plain.md"
  req "collection locked: its tag's item" body "$B/raw/b/page.html"
  echo "## collection locked: sent shut"; curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print([(x["id"], x.get("items"), x.get("tags"), x.get("locked"), sorted(x)) for x in c["collections"] if x["id"] == "lockc"], [(t["tag"], len(t["items"]), t.get("locked")) for t in c["tags"] if t["tag"].startswith("private")])'
  echo "## collection locked: its copy left out of the sets"; curl -s -b "$JAR" "$B/api/same" | "$PY" -c 'import sys,json; o=json.load(sys.stdin); print([s for s in o["sets"] if "mg/plain.md" in s or "up/fresh.md" in s])'
  req "collection locked: its origin" status-only "$B/api/origin?path=mg/plain.md"
  req "collection locked: not taken out" status-only -X PUT "${J[@]}" -d '{"collections":[]}' "$B/api/config"
  echo "## collection locked: as stored"; "$PY" -c 'import sys,json; c=json.load(open(sys.argv[1])); print([(x["id"], x["items"], x["tags"]) for x in c["collections"] if x["id"] == "lockc"], sorted(c.get("collLocks", {})))' "$R/hub.json"
  req "unlock the collection" body -X POST "${J[@]}" -d '{"target":"collection:lockc","password":"open sesame"}' "$B/api/unlock"
  req "collection unlocked: an item" status-only "$B/raw/open/plain.md"
  req "collection unlocked: taken out, with its lock" status-only -X PUT "${J[@]}" -d '{"collections":[],"collLocks":{}}' "$B/api/config"
  echo "## collection unlocked: gone"; "$PY" -c 'import sys,json; c=json.load(open(sys.argv[1])); print([x["id"] for x in c["collections"]], sorted(c.get("collLocks", {})))' "$R/hub.json"
  "$PY" -c 'import sys,json; c=json.load(open(sys.argv[1])); c["collections"]=json.load(open(sys.argv[2]))["collections"]; json.dump(c, open(sys.argv[1], "w"), indent=2)' "$R/hub.json" "$WORK/hub.colls"
  req "lock the tag again"    status-only -X PUT "${J[@]}" -d '{"tagLocks":{"Private":{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="}}}' "$B/api/config"
  curl -s -o /dev/null -b "$JAR" -X POST "$B/api/lock"
  for i in 1 2 3 4 5; do curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"#private","password":"wrong"}' "$B/api/unlock"; done
  req "unlock, too many wrong" body -X POST "${J[@]}" -d '{"target":"#private","password":"open sesame"}' "$B/api/unlock"
  "$PY" -c 'import sys,json; f=sys.argv[1]; c=json.load(open(f)); c.pop("tagLocks", None); json.dump(c, open(f, "w"), indent=2)' "$R/hub.json"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"drop":["private","private:pics"]}' "$B/api/tags"
  curl -s -o /dev/null -b "$JAR" -X DELETE "$B/api/notes/vault-note-1"
  rm -rf "$R/vault" "$R/open"
  # A lock on a tag follows the tag when it is renamed (REVIEW.md 177): renamed under a parent by a device that has it
  # open, the lock is kept under the new name, the device's grant with it; locked again, the tag is shut and its file
  # not there, as before the rename. A lock on a tag under it follows too. A record sent again moves nothing.
  mkdir -p "$R/hush"; printf '# Hushed\n\nNot for every device.\n' > "$R/hush/h.md"
  TL='{"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="}'
  lockstate() { curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print(sorted((c.get("tagLocks") or {}).keys()), sorted([t["tag"], bool(t.get("locked")), len(t.get("items") or [])] for t in c.get("tags") or [] if "quiet" in t["tag"]))'; }
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"set":[{"tag":"quiet","ts":1,"items":[{"target":"hush/h.md","label":"h","ts":1}]},{"tag":"quiet:inner","ts":1,"items":[{"target":"a/2-doc.md","label":"2","ts":1}]}],"drop":[],"log":[]}' "$B/api/tags"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d "{\"tagLocks\":{\"quiet\":$TL,\"quiet:inner\":$TL}}" "$B/api/config"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"#quiet","password":"open sesame"}' "$B/api/unlock"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"#quiet:inner","password":"open sesame"}' "$B/api/unlock"
  RENAME='{"base":1e15,"set":[{"tag":"vault:quiet","ts":2,"items":[{"target":"hush/h.md","label":"h","ts":1}]},{"tag":"vault:quiet:inner","ts":2,"items":[{"target":"a/2-doc.md","label":"2","ts":1}]}],"drop":["quiet","quiet:inner"],"log":[{"op":"rename","from":"quiet","to":"vault:quiet","ts":2}]}'
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d "$RENAME" "$B/api/tags"
  echo "## a locked tag renamed: its lock under the new name, still open for the device that renamed it"; lockstate
  req "a locked tag renamed: its file, open" status-only "$B/api/doc?path=hush/h.md"
  curl -s -o /dev/null -b "$JAR" -X POST "$B/api/lock"
  echo "## a locked tag renamed: locked again, shut under the new name"; lockstate
  req "a locked tag renamed: its file, locked" status-only "$B/api/doc?path=hush/h.md"
  req "a locked tag renamed: the old name opens nothing" body -X POST "${J[@]}" -d '{"target":"#quiet","password":"open sesame"}' "$B/api/unlock"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"#vault:quiet","password":"open sesame"}' "$B/api/unlock"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"#vault:quiet:inner","password":"open sesame"}' "$B/api/unlock"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"set":[],"drop":[],"log":[{"op":"rename","from":"quiet","to":"vault:quiet","ts":2}]}' "$B/api/tags"
  echo "## a locked tag renamed: the record sent again moves nothing"; lockstate
  # A new lock set by a device that gave the password lately is open for it (REVIEW.md 179); set with none given, shut.
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"set":[{"tag":"quiet2","ts":1,"items":[{"target":"b/1-doc.md","label":"1","ts":1}]}],"drop":[],"log":[]}' "$B/api/tags"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d "{\"tagLocks\":{\"vault:quiet\":$TL,\"vault:quiet:inner\":$TL,\"quiet2\":$TL}}" "$B/api/config"
  echo "## a new lock, the password given lately: open for the device that set it"; lockstate
  curl -s -o /dev/null -b "$JAR" -X POST "$B/api/lock"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"set":[{"tag":"quiet3","ts":1,"items":[{"target":"b/1-doc.md","label":"1","ts":1}]}],"drop":[],"log":[]}' "$B/api/tags"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d "{\"tagLocks\":{\"quiet3\":$TL}}" "$B/api/config"
  echo "## a new lock, no password given: shut for the device that set it, the others kept"; lockstate
  for T in vault:quiet vault:quiet:inner quiet2 quiet3; do curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d "{\"target\":\"#$T\",\"password\":\"open sesame\"}" "$B/api/unlock"; done
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"tagLocks":{}}' "$B/api/config"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"base":1e15,"set":[],"drop":["vault:quiet","vault:quiet:inner","quiet2","quiet3"],"log":[]}' "$B/api/tags"
  rm -rf "$R/hush"
  # The Move over page's record, a tag's front page and where a tag came from (ORGANIZATION.md, step 5), cleaned.
  echo "## move over record, cleaned"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"moveOver":{"state":"odd","at":5,"by":"phone","copy":"../hub.json","done":["copy","tags",7],"folders":{"Rosen":{"tag":"rosen","inner":["week 1",3],"nested":true},"x\u0001":{"tag":"bad"},"Music":{"skip":true,"tag":7}}},"tagFronts":[{"tag":"rosen","path":"Rosen/FRONTPAGE.md","ts":3},{"tag":"Rosen","path":"Rosen/other.md"},{"tag":"up","path":"../x.md"}],"tagFrom":[{"tag":"rosen","folder":"Rosen"},{"tag":"bad","folder":".hidden"}]}' "$B/api/config" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print(json.dumps([c.get("moveOver"), c.get("tagFronts"), c.get("tagFrom")], sort_keys=True))'
  # A named copy of the settings, and putting it back.
  masked() { "$PY" -c 'import sys,re; print(re.sub(r"\.hub\.(moveover|kept)\.\d{8}T\d{6}-[0-9a-f]{4}\.json", r"<\1 copy>", re.sub(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ", "<at>", sys.stdin.read())))'; }
  echo "## copy settings"; curl -s -b "$JAR" -X POST "$B/api/config/copy" | masked
  COPY="$(curl -s -b "$JAR" "$B/api/config/copies" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)[-1]["copy"])')"
  echo "## the copy is hidden, not served"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" "$B/raw/$COPY"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"moveOver":{"state":"applied","folders":{}},"tagFrom":[]}' "$B/api/config"
  REV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  req "restore a name that is not a copy" body -X POST "${J[@]}" -d "{\"copy\":\"hub.json\",\"base\":$REV}" "$B/api/config/restore"
  req "restore a path"          body -X POST "${J[@]}" -d "{\"copy\":\"../.hub.moveover.20260101T000000-abcd.json\",\"base\":$REV}" "$B/api/config/restore"
  req "restore without base"    body -X POST "${J[@]}" -d "{\"copy\":\"$COPY\"}" "$B/api/config/restore"
  req "restore with a stale base" status-only -X POST "${J[@]}" -d "{\"copy\":\"$COPY\",\"base\":1}" "$B/api/config/restore"
  echo "## restore settings"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"copy\":\"$COPY\",\"base\":$REV}" "$B/api/config/restore" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print(c["moveOver"]["state"], c.get("tagFrom"), c["rev"] > '"$REV"', c["revs"]["tags"] > '"$REV"')'
  for i in 1 2 3; do curl -s -o /dev/null -b "$JAR" -X POST "$B/api/config/copy"; sleep 1; done
  echo "## three copies kept at most"; curl -s -b "$JAR" "$B/api/config/copies" | "$PY" -c 'import sys,json; print(len(json.load(sys.stdin)))'; ls -A "$R" | grep -c '^\.hub\.moveover\..*\.tags\.json$'
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"moveOver":null,"tagFronts":[],"tagFrom":[]}' "$B/api/config"
  rm -f "$R"/.hub.moveover.*
  # A thing's details (ORGANIZATION.md, step 6): what a file says of itself, and the user's edits field by field, the
  # later stamp winning; the file itself never written. Shown without the file's size and time, which differ per run.
  metas() { "$PY" -c 'import sys,json; d=json.load(sys.stdin); print(d["rev"], json.dumps([{k: e.get(k) for k in ("path","rev","read","mine","at")} for e in d["items"]], sort_keys=True))'; }
  SUM0="$(cksum < "$R/a/1-doc.md")"
  echo "## meta: none yet"; curl -s -b "$JAR" "$B/api/meta" | metas
  echo "## meta: read and an edit"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","read":{"title":"From the file","artist":"Someone","track":3,"year":1999,"seconds":183,"codec":"alac","genre":"x\u0001y","odd":"no"},"fields":{"title":"Mine","year":2001,"bpm":120},"at":"0001760000000002-0000-dev1"}]}' "$B/api/meta" | metas
  echo "## meta: an older stamp loses, field by field"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"title":"Older","album":"Newer field"},"at":"0001760000000001-0000-dev2"}]}' "$B/api/meta" | metas
  echo "## meta: an empty value outvotes an older one"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"title":"","track":""},"at":"0001760000000003-0000-dev2"}]}' "$B/api/meta" | metas
  echo "## meta: a name given in the hub (Organize), kept as a detail is"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/2-doc.md","fields":{"name":"Smith - Second (2019).md"},"at":"0001760000000003-0000-dev3"}]}' "$B/api/meta" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["items"][0]["mine"])'
  echo "## meta: the same again changes nothing"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"title":""},"at":"0001760000000003-0000-dev2"}]}' "$B/api/meta" | metas
  echo "## meta: bad values and a bad stamp kept out"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"year":12,"disc":1.5,"artist":7},"at":"0001760000000009-0000-dev2"},{"path":"a/1-doc.md","fields":{"album":"no stamp"},"at":"yesterday"}]}' "$B/api/meta" | metas
  echo "## meta: no file, outside, hidden: left out"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/none.md","read":{"title":"x"}},{"path":"../x","read":{"title":"x"}},{"path":"a","read":{"title":"x"}},{"path":"hub.json","read":{"title":"x"}},{"path":"notes/notes.json","read":{"title":"x"}},{"path":".hub-meta.jsonl","read":{"title":"x"}}]}' "$B/api/meta" | metas
  echo "## meta: an edit alone reads nothing (no read, no size)"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/2-doc.md","fields":{"album":"Edited first"},"at":"0001760000000004-0000-dev1"}]}' "$B/api/meta" | "$PY" -c 'import sys,json; e=json.load(sys.stdin)["items"][0]; print("read" in e, "size" in e, "changed" in e, e["mine"])'
  echo "## meta: a file that says nothing, read"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/2-doc.md","read":{}}]}' "$B/api/meta" | metas
  # The size and time kept are the version read: an edit alone leaves them; the same read of a changed file is written.
  yearof() { "$PY" -c 'import sys,json,datetime; e=json.load(sys.stdin)["items"][0]; print(datetime.datetime.fromtimestamp(e["changed"]/1000, datetime.timezone.utc).year, e["rev"])'; }
  printf 'tune' > "$R/a/tune.mp3"; touch -t 202006150000 "$R/a/tune.mp3"
  echo "## meta: read, its time kept"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/tune.mp3","read":{"title":"Tune"}}]}' "$B/api/meta" | yearof
  touch -t 202106150000 "$R/a/tune.mp3"
  echo "## meta: then changed and edited: the time read kept"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/tune.mp3","fields":{"genre":"Folk"},"at":"0001760000000005-0000-dev1"}]}' "$B/api/meta" | yearof
  echo "## meta: read again, the same: written, its new time"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/tune.mp3","read":{"title":"Tune"}}]}' "$B/api/meta" | yearof
  # What is locked to this device is left out and counted ("held"); once unlocked, it is there from 0.
  heldof() { "$PY" -c 'import sys,json; d=json.load(sys.stdin); print(d.get("held"), sorted({e["path"] for e in d["items"]}))'; }
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"b/pic.png","read":{"title":"Behind a lock"}}]}' "$B/api/meta"
  LOCKED="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; l=json.load(sys.stdin).get("locks") or {}; l["b"]={"salt":"c2FsdHNhbHQ=","hash":"C2XsGnpPFt4dDVbzq0Mr5sL2rxCrW0nBAdq1GYuTles="}; print(json.dumps({"locks":l}))')"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d "$LOCKED" "$B/api/config"
  echo "## meta: locked, held back"; curl -s -b "$JAR" "$B/api/meta" | heldof
  echo "## meta: locked, an edit left out"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"b/pic.png","fields":{"title":"planted"},"at":"0001760000000006-0000-dev1"}]}' "$B/api/meta" | heldof
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"b","password":"open sesame"}' "$B/api/unlock"
  echo "## meta: unlocked, there from 0"; curl -s -b "$JAR" "$B/api/meta" | heldof
  UNLOCKED="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; l=json.load(sys.stdin).get("locks") or {}; l.pop("b",None); print(json.dumps({"locks":l}))')"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d "$UNLOCKED" "$B/api/config"
  curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d '{"target":"b"}' "$B/api/lock"
  # A line left torn (an append cut short) spoils only itself: the next is written on a line of its own.
  printf '{"path":"a/1-doc.md","rev":' >> "$R/.hub-meta.jsonl"
  echo "## meta: after a torn line"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"disc":2},"at":"0001760000000010-0000-dev2"}]}' "$B/api/meta" >/dev/null; curl -s -b "$JAR" "$B/api/meta" | "$PY" -c 'import sys,json; d=json.load(sys.stdin); print(len(d["items"]), [e["mine"].get("disc") for e in d["items"] if e["path"]=="a/1-doc.md"][-1])'
  # Written again, each path's last line only, once it has grown past twice what it was (and past 1 MB); nothing left over.
  "$PY" -c 'import sys,json
p=sys.argv[1]; lines=[l for l in open(p) if l.strip().endswith("}")]
last=[l for l in lines if json.loads(l)["path"]=="a/2-doc.md"][-1]
open(p,"a").write(last*8000)' "$R/.hub-meta.jsonl"
  echo "## meta: written again once it has doubled"; curl -s -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/1-doc.md","fields":{"genre":"Compacted"},"at":"0001760000000011-0000-dev2"}]}' "$B/api/meta" >/dev/null
  wc -l < "$R/.hub-meta.jsonl" | tr -d ' '; ls -A "$R" | grep -c '\.hub-meta\.jsonl\..*\.tmp$'
  curl -s -b "$JAR" "$B/api/meta" | metas
  rm -f "$R/a/tune.mp3"
  echo "## meta: since"; curl -s -b "$JAR" "$B/api/meta?since=1" | metas
  echo "## meta: since now"; curl -s -b "$JAR" "$B/api/meta?since=99" | metas
  req "meta: a bad since"       body "$B/api/meta?since=-1"
  req "meta: no items"          body -X PUT "${J[@]}" -d '{}' "$B/api/meta"
  req "meta: too many at once"  body -X PUT "${J[@]}" -d "{\"items\":[$("$PY" -c 'print(",".join(["{\"path\":\"a/1-doc.md\"}"]*501))')]}" "$B/api/meta"
  echo "## meta: the file is not written"; [ "$(cksum < "$R/a/1-doc.md")" = "$SUM0" ] && echo same
  echo "## meta: not served"; curl -s -o /dev/null -w '%{http_code}\n' -b "$JAR" "$B/raw/.hub-meta.jsonl"
  # A copy kept until let go (MIGRATION-READINESS.md, G4): never let go by the three that roll, the details beside it,
  # and put back with them: what was said of each file since is said again as it was, as new lines with new revs.
  mines() { "$PY" -c 'import sys,json; d=json.load(sys.stdin); print(json.dumps([[e["path"], e.get("mine"), sorted((e.get("at") or {}).keys()), "read" in e] for e in d["items"]], sort_keys=True))'; }
  echo "## kept copy"; curl -s -b "$JAR" -X POST "$B/api/config/copy?keep=1" | masked
  KEPT="$(curl -s -b "$JAR" "$B/api/config/copies" | "$PY" -c 'import sys,json; print([c for c in json.load(sys.stdin) if c["kept"]][-1]["copy"])')"
  echo "## kept copy: its parts hidden, not served"; for e in .json .tags.json .meta.jsonl; do curl -s -o /dev/null -w '%{http_code} ' -b "$JAR" "$B/raw/${KEPT%.json}$e"; done; echo
  MREV="$(curl -s -b "$JAR" "$B/api/meta?since=999999" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"items":[{"path":"a/2-doc.md","fields":{"name":"Renamed in the migration.md","artist":"Added"},"at":"0001760000000020-0000-dev3"},{"path":"b/pic.png","fields":{"title":"New in the migration"},"at":"0001760000000020-0000-dev3"},{"path":"a/1-doc.md","read":{"title":"From the file"}}]}' "$B/api/meta"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"moveOver":{"state":"applied","folders":{}}}' "$B/api/config"
  REV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  for i in 1 2 3 4; do curl -s -o /dev/null -b "$JAR" -X POST "$B/api/config/copy"; done
  echo "## kept copy: not let go by the three that roll"; curl -s -b "$JAR" "$B/api/config/copies" | "$PY" -c 'import sys,json; l=json.load(sys.stdin); print(len(l), sum(c["kept"] for c in l), all(c["details"] for c in l))'; ls -A "$R" | grep -c '^\.hub\.\(moveover\|kept\)\..*\.meta\.jsonl$'
  req "kept copy: an odd part"   body "$B/api/config/copy/file?copy=$KEPT&part=odd"
  echo "## kept copy: its details as a file"; curl -s -b "$JAR" "$B/api/config/copy/file?copy=$KEPT&part=details" | "$PY" -c 'import sys,json; l=[json.loads(x) for x in sys.stdin if x.strip()]; print(sorted(set(e["path"] for e in l)))'
  echo "## kept copy: its settings as a file"; curl -s -b "$JAR" "$B/api/config/copy/file?copy=$KEPT" | "$PY" -c 'import sys,json; print(type(json.load(sys.stdin)).__name__)'
  req "kept copy: no such copy's file" body "$B/api/config/copy/file?copy=.hub.kept.20260101T000000-abcd.json"
  REV="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["rev"])')"
  echo "## kept copy: put back with the details"; curl -s -b "$JAR" -X POST "${J[@]}" -d "{\"copy\":\"$KEPT\",\"base\":$REV,\"details\":true}" "$B/api/config/restore" | "$PY" -c 'import sys,json; c=json.load(sys.stdin); print((c.get("moveOver") or {}).get("state"), c["rev"] > '"$REV"')'
  echo "## kept copy: the details as they were, as new lines"; curl -s -b "$JAR" "$B/api/meta?since=$((MREV + 3))" | mines
  echo "## kept copy: put back twice, nothing more written"; curl -s -o /dev/null -b "$JAR" -X POST "${J[@]}" -d "{\"copy\":\"$KEPT\",\"base\":1e15,\"details\":true}" "$B/api/config/restore"; curl -s -b "$JAR" "$B/api/meta?since=$((MREV + 5))" | mines
  for i in 1 2 3 4; do curl -s -o /dev/null -b "$JAR" -X POST "$B/api/config/copy?keep=1"; done
  req "kept copy: a sixth"      body -X POST "$B/api/config/copy?keep=1"
  rm -f "$R/${KEPT%.json}.meta.jsonl"
  req "kept copy: one made without details" body -X POST "${J[@]}" -d "{\"copy\":\"$KEPT\",\"base\":1e15,\"details\":true}" "$B/api/config/restore"
  echo "## kept copy: let go"; curl -s -b "$JAR" -X DELETE "$B/api/config/copy?copy=$KEPT" | masked; ls -A "$R" | grep -c "^${KEPT%.json}"
  req "kept copy: let go twice" body -X DELETE "$B/api/config/copy?copy=$KEPT"
  req "kept copy: let go a path" body -X DELETE "$B/api/config/copy?copy=../hub.json"
  curl -s -o /dev/null -b "$JAR" -X PUT "${J[@]}" -d '{"moveOver":null}' "$B/api/config"
  rm -f "$R"/.hub.moveover.* "$R"/.hub.kept.*
  rm -f "$R/.hub-meta.jsonl"
  # A damaged notes file is left alone, and says so.
  cp "$R/notes/notes.json" "$WORK/notes.keep"; printf '[{"id":"broken' > "$R/notes/notes.json"
  req "note onto a damaged file" body -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","text":"must not wipe"}' "$B/api/notes"
  req "notes from a damaged file" body "$B/api/notes"
  req "edit on a damaged file"   body -X PUT "${J[@]}" -d '{"text":"x"}' "$B/api/notes/anything"
  echo "## damaged file untouched";    cat "$R/notes/notes.json"; echo
  cp "$WORK/notes.keep" "$R/notes/notes.json"
  cp "$R/hub.json" "$WORK/hub.keep"; printf '{"title": "brok' > "$R/hub.json"
  req "settings from a damaged file" body "$B/api/config"
  req "settings onto a damaged file" body -X PUT "${J[@]}" -d '{"locks":{}}' "$B/api/config"
  cp "$WORK/hub.keep" "$R/hub.json"
  # What notes.json and hub.json held before each write is kept beside them, hidden: the version before, and one a day.
  cp "$R/notes/notes.json" "$WORK/notes.before"
  req "a note, to be kept before"  status-only -X POST "${J[@]}" -d '{"doc":"a/1-doc.md","text":"kept before"}' "$B/api/notes"
  echo "## the copy before is the version before"
  if cmp -s "$WORK/notes.before" "$R/notes/.notes.prev.json"; then echo same; else echo different; fi
  echo "## earlier copies kept"
  (cd "$R" && ls -a notes . | grep -E '^\.(notes|hub)\.' | sed -E 's/[0-9]{4}-[0-9]{2}-[0-9]{2}/<day>/' | sort)
  req "an earlier copy is not served" body "$B/raw/notes/.notes.prev.json"
  req "nor listed"                body "$B/api/files?path=notes"
  # Workspaces: an upload that becomes a workspace of its own, switching to it and back.
  req "upload to own workspace"   body -X POST --data-binary $'# In Own\n\nBody.\n' "$B/api/upload?path=doc.md&workspace=My%20Space"
  req "own workspace, odd name"   body -X POST --data-binary 'x' "$B/api/upload?path=a/b.md&workspace=..%2F..%2Fescape%3F"
  req "own workspace, no name"    body -X POST --data-binary 'x' "$B/api/upload?path=a.md&workspace=..."
  req "own workspace, bad path"   body -X POST --data-binary 'x' "$B/api/upload?path=../x.md&workspace=My%20Space"
  req "own workspace, again"      body -X POST --data-binary 'x' "$B/api/upload?path=doc.md&workspace=My%20Space"
  req "workspaces listed"         body "$B/api/workspaces"
  req "switch to missing"         body -X POST "${J[@]}" -d '{"root":"/nowhere"}' "$B/api/workspace"
  req "switch with no root"       body -X POST "${J[@]}" -d '{}' "$B/api/workspace"
  WSROOT="$(curl -s -b "$JAR" "$B/api/workspaces" | "$PY" -c 'import sys,json; print([w["root"] for w in json.load(sys.stdin) if w["name"]=="My Space"][0])' | tr -d '\r')"
  HOMEWS="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["workspace"])' | tr -d '\r')"
  req "switch to own"             body -X POST "${J[@]}" -d "{\"root\":\"$WSROOT\"}" "$B/api/workspace"
  OWNWS="$(curl -s -b "$JAR" "$B/api/config" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)["workspace"])' | tr -d '\r')"
  # A page left showing home, after own was opened: refused, and told which is open. Reading included.
  req "stale page: a note"        body -X POST "${J[@]}" -H "X-Hub-Workspace: $HOMEWS" -d '{"doc":"doc.md","text":"meant for home"}' "$B/api/notes"
  req "stale page: the config"    body -H "X-Hub-Workspace: $HOMEWS" "$B/api/config"
  req "stale page: a file"        body -H "X-Hub-Workspace: $HOMEWS" "$B/raw/doc.md"
  echo "## stale page: told the open one"
  curl -s -m 5 -b "$JAR" -D - -o /dev/null -H "X-Hub-Workspace: $HOMEWS" "$B/api/notes" | tr -d '\r' | grep -i '^x-hub-workspace:' | awk -v own="$OWNWS" '{print ($2 == own) ? "the open one" : "another: " $2}'
  req "stale page: workspaces"    status-only -H "X-Hub-Workspace: $HOMEWS" "$B/api/workspaces"
  req "current page: a note"      body -X POST "${J[@]}" -H "X-Hub-Workspace: $OWNWS" -d '{"doc":"doc.md","text":"meant for own"}' "$B/api/notes"
  req "config in own"             body "$B/api/config"
  req "docs in own"               body "$B/api/docs"
  req "note in own"               body -X POST "${J[@]}" -d '{"doc":"doc.md","text":"in the other workspace"}' "$B/api/notes"
  req "notes in own"              body "$B/api/notes"
  req "switch home"               body -X POST "${J[@]}" -H "X-Hub-Workspace: $HOMEWS" -d "{\"root\":\"$R\"}" "$B/api/workspace"   # from a stale page too
  req "notes at home"             status-only "$B/api/notes"
  req "config at home"            body "$B/api/config"
  # Sound listed and served as sound since 15 November 2026 (REVIEW.md 143): AIFF, FLAC, AAC, Opus, Ogg as ".oga".
  for f in tone.aiff tone.AIF tone.flac tone.aac tone.opus tone.oga; do curl -s -b "$JAR" -X POST --data-binary 'FORMxxxxAIFF' "$B/api/upload?path=sound/$f" > /dev/null; hreq "sound: $f" -H 'Range: bytes=0-3' "$B/raw/sound/$f"; done
  echo "## sound: listed"; curl -s -b "$JAR" "$B/api/docs" | "$PY" -c 'import sys,json; print(" ".join(sorted(d["path"] for d in json.load(sys.stdin) if d["path"].startswith("sound/"))))' | tr -d '\r'
  # TAATAP's affirmations, shared by the apps of the suite: what is sent is merged in, what is not valid left out, a
  # removed id kept and winning over an old copy of the list that still has it.
  req "affirmations, none yet"      body "$B/api/affirmations"
  req "add affirmations"            body -X POST "${J[@]}" -d '{"items":[{"id":"a1","text":"I am calm","createdAt":"2026-11-01T10:00:00Z"},{"id":"a2","text":"Breathe\nslowly","createdAt":"2026-11-02T10:00:00Z"},{"id":"bad id!","text":"x","createdAt":"2026-11-01T10:00:00Z"},{"id":"a3","text":"   ","createdAt":"2026-11-01T10:00:00Z"},{"id":"a4","text":"ok","createdAt":"yesterday"},{"id":"a5","text":"bell\u0007","createdAt":"2026-11-01T10:00:00Z"}]}' "$B/api/affirmations"
  req "remove an affirmation"       body -X POST "${J[@]}" -d '{"removed":[{"id":"a1","at":"2026-11-03T10:00:00Z"},{"id":"bad id!","at":"2026-11-03T10:00:00Z"}]}' "$B/api/affirmations"
  req "an old copy brings none back" body -X POST "${J[@]}" -d '{"items":[{"id":"a1","text":"I am calm","createdAt":"2026-11-01T10:00:00Z"}]}' "$B/api/affirmations"
  req "affirmations kept"           body "$B/api/affirmations"
  req "affirmations, not an object" body -X POST "${J[@]}" -d '[1]' "$B/api/affirmations"
  # Defined concepts (the reader's glossary): kept whole in .hub.concepts.json, cleaned as the reader cleans them; in
  # /api/config only once the file is there, so a reader that has its own list keeps it until it sends one.
  req "concepts, none yet"          body "$B/api/concepts"
  req "concepts, put"               body -X PUT "${J[@]}" -d '[{"id":"c1","title":"  pointer\n type ","aliases":["ptr",{"text":"*","mode":"literal","syntaxRole":"dereference","language":"C!"},{"text":"PTR"},{"text":"x","mode":"bogus","syntaxRole":"bogus"}],"summary":"an address","relationships":[{"toId":"c2","kind":"broader"},{"toId":"c1"},{"toId":"c2","kind":"broader"},{"toId":"bad id!"}],"suppressed":1,"createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-02T00:00:00Z","extra":true},{"id":"c2","title":"memory","createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z"},{"id":"c1","title":"twice"},{"id":"bad id!","title":"x"},{"id":"c3","title":"   "},7]' "$B/api/concepts"
  req "concepts kept"               body "$B/api/concepts"
  req "concepts in the settings"    body "$B/api/config"
  req "concepts, as an object"      body -X PUT "${J[@]}" -d '{"concepts":[{"id":"c2","title":"memory","createdAt":"2026-12-01T00:00:00Z","updatedAt":"2026-12-01T00:00:00Z"}]}' "$B/api/concepts"
  req "concepts, not a list"        body -X PUT "${J[@]}" -d '{"x":1}' "$B/api/concepts"
  ID="$(curl -s -b "$JAR" "$B/api/devices" | "$PY" -c 'import sys,json; print(json.load(sys.stdin)[0]["id"])' | tr -d '\r')"
  req "unpair"                  body -X DELETE "$B/api/devices/$ID"
  req "after unpairing"         body "$B/api/config"
  req "docs after changes"    body "$B/api/docs"
  req "workspaces"            body "$B/api/workspaces"
}

run $CPP_PORT "$(real "$WORK/cpp/ws")" "$WORK/cpp.log" > "$WORK/cpp.out"
# macOS temp folders are reached through a symlink; the server reports the real path.
# (written to a second file: "sed -i" takes different arguments on macOS and elsewhere)
sed "s|$(real "$WORK/cpp/ws")|<root>|g; s|$(real "$WORK/cpp/workspaces")|<workspaces>|g" "$WORK/cpp.out" > "$WORK/cpp.norm" && mv "$WORK/cpp.norm" "$WORK/cpp.out"

EXPECTED="test/expected.txt"
TOTAL=$(grep -c '^## ' "$WORK/cpp.out")
if [ -n "${UPDATE:-}" ]; then
  cp "$WORK/cpp.out" "$EXPECTED"
  echo "recorded: $TOTAL requests written to $EXPECTED"
elif diff "$EXPECTED" "$WORK/cpp.out" > "$WORK/diff.txt"; then
  echo "PASS: $TOTAL requests, answers as recorded"
else
  echo "DIFFERENCES (< recorded, > now):"
  cat "$WORK/diff.txt"
  echo "--- of $TOTAL requests"
  [ -n "${KEEP:-}" ] && cp "$WORK/cpp.out" "$WORK/cpp.log" "$KEEP/"
  exit 1
fi
