// The hub's server, in C++: the same HTTP API as hub/server.js (see ../API.md),
// serving the same hub/index.html.
//
//   hubd <folder> [--port 4321] [--host 127.0.0.1] [--www <folder>/hub] [--profile desktop|small]
//        [--state <dir>] [--tls] [--insecure-http] [--pair-local] [--allow-host <name>] [--quota-mb <n>] [--title <name>]
//   hubd --make-cert [--state <dir>] [--allow-host <name>]
//
// Who may use it (see ../API.md, "Security"): requests must name a host this
// machine really has, must not come from another website, and, unless they come
// from this machine itself, must carry the token of a paired device. Beyond
// this machine the server only speaks HTTPS, at one name: learner-servr.local.
//
// File access goes through dirent/stat/stdio, and the few calls that differ
// between systems through platform.hpp and fs.hpp.
#include <algorithm>
#include <atomic>
#include <cctype>
#include <chrono>
#include <cmath>
#include <cstring>
#include <ctime>
#include <fstream>
#include <functional>
#include <map>
#include <mutex>
#include <set>
#include <unordered_map>
#include <unordered_set>
#include <sstream>
#include <string_view>
#include <tuple>
#include <vector>

#include <mbedtls/pkcs5.h>
#include <mbedtls/base64.h>

#include "../vendor/cJSON.h"
#include "marginalia-anchor.hpp"  // the engine's text anchors, from its installed package (Makefile: ENGINE)
#include "engine.hpp"
#include "epub.hpp"
#include "docx.hpp"
#include "http.hpp"
#include "links.hpp"

using std::string;
using Strings = std::vector<string>;

// The folder of documents. It can change while the server runs (another
// workspace is opened), so each thread works on its own copy, taken when its
// request begins: a request sees one folder from start to finish.
static thread_local string ROOT;
static string HOME_DIR;                // the folder the server was started on
static string WORKSPACES;              // where uploads opened as workspaces of their own are kept; "" if this server keeps none
static std::mutex root_lock;
static string open_root;               // the workspace that is open: HOME_DIR, or a folder in WORKSPACES
static string root_now() { std::lock_guard<std::mutex> g(root_lock); return open_root; }
// What a page calls the workspace it shows (`workspace` in /api/config, sent back as X-Hub-Workspace): a hash of its
// folder, so the folder's name, in whatever letters, never has to travel in a header.
static string workspace_id(const string &root) {
  unsigned long long h = 1469598103934665603ULL;
  for (char ch : root) h = (h ^ static_cast<unsigned char>(ch)) * 1099511628211ULL;
  char out[17];
  std::snprintf(out, sizeof out, "%016llx", h);
  return out;
}
static string WWW;                     // where index.html and the vendor scripts live
static string STATE;                   // certificates and the list of paired devices: never inside ROOT
// The one name other devices reach this hub by: announced on the home network (sys::announce), and the one name a new
// authority vouches for. A browser keeps a site's cookie, its installed app and its offline copies under the address the
// site was opened at, so with one name a device stays paired and keeps its reader when the machine's IP address changes.
static const string HUB_NAME = "learner-servr.local";
static string public_origin;   // "https://learner-servr.local:4321", once the certificate is known to cover the name
static bool authority_broad = false;   // the authority is one from before 19 October 2026, that may vouch for more than the name
static const char *FRONT = "FRONTPAGE.md";
static const size_t MAX_JSON = 1 << 20;          // 1 MB for API bodies
// A folder of this computer served where it is (see "folders served where they are"): its real path, the name it has at
// the top of the workspace, and that workspace's folder.
struct Served { string path, name, root; };
static std::vector<Served> served_list();

// What the server allows itself depends on what it is running on. The profile
// is picked once at start-up (see detect_profile) and can be forced with --profile.
// The page and its scripts are kept in memory between requests (within most_held), and the document list in a file
// in the served folder's hidden .hub-cache until something listed changes, with the titles for the next one.
struct Profile {
  const char *name;
  size_t max_upload;   // largest file accepted by /api/upload
  int watch_ms;        // how often the folder is looked over for changes made by other programs
  int max_conns;       // connections served at once (each TLS connection costs tens of KB)
  int max_streams;     // open pages listening for changes
  size_t piece;        // bytes moved at a time when sending or receiving a file
  long keepalive_ms;   // how long an idle connection is kept
  unsigned long long quota_mb; // most the folder may hold in total; 0: whatever the disk has free
  size_t sort_budget;  // most memory spent on names to sort a folder (the list, search, a folder's files); bigger ones take more passes, or go unsorted
  int max_depth;       // folders nested deeper than this are left out: each level is stack
  // The most of one file held in memory at once: a page of a book, a file of links, a document being mapped for
  // anchors, the part of a file searched. Larger ones are answered 413, or searched only this far in.
  size_t most_held;
};
static const Profile PROFILES[] = {
    {"desktop", 200u << 20, 500, 64, 16, 64 * 1024, 5000, 20480, 8u << 20, 64, 16u << 20}, // a computer: plenty of memory, fast disk
    {"small", 50u << 20, 1000, 24, 8, 16 * 1024, 5000, 8192, 2u << 20, 64, 4u << 20},      // a Raspberry Pi class board: under 1 GB of memory
};
static Profile profile = PROFILES[0];
static unsigned device_cores = 1;
static unsigned long long device_memory_mb = 0;
static std::mutex store_lock;                    // one writer at a time to notes and settings

// ---- small helpers ----------------------------------------------------------

static bool ends_with(const string &s, const string &tail) {
  return s.size() >= tail.size() && s.compare(s.size() - tail.size(), tail.size(), tail) == 0;
}
static bool starts_with(const string &s, const string &head) { return s.compare(0, head.size(), head) == 0; }
static string basename_of(const string &p) { size_t i = p.rfind('/'); return i == string::npos ? p : p.substr(i + 1); }
static string dirname_of(const string &p) { size_t i = p.rfind('/'); return i == string::npos ? "" : p.substr(0, i); }
static string ext_of(const string &name) { size_t i = name.rfind('.'); return i == string::npos || i == 0 ? "" : name.substr(i); }
static string lower(string s) { for (char &c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c))); return s; }
// A folder another program keeps in the workspace (server-cpp/API.md, "A folder another program keeps: Apps/JobAppApp/";
// 23 November 2026, decided: the job app stays its own program, and what it shares is kept in the hub). Its files are
// served, listed by GET /api/files, hashed and counted like any other, but they are not the user's documents: never in
// the list of documents or the search, never a member of a set of the same bytes, and never what an upload is merged
// into. The same rule as hub/js/keptby.js (PROGRAMS): change both together. Case is passed over, as a disk may.
static const char *const KEPT_FOLDERS[] = {"apps/jobappapp"};
static bool kept_by_another(const string &rel) {   // asked of every entry a listing walks: nothing is copied
  for (const char *f : KEPT_FOLDERS) {
    const size_t n = std::strlen(f);
    if (rel.size() < n || (rel.size() > n && rel[n] != '/')) continue;
    size_t i = 0;
    while (i < n && std::tolower(static_cast<unsigned char>(rel[i])) == f[i]) i++;
    if (i == n) return true;
  }
  return false;
}
// A folder that is such a folder, or holds one ("Apps" holds "Apps/JobAppApp"): not removed as a folder of the user's
// (DELETE /api/folder), or the other program's files would go with it, uncounted by the reader's dialog.
static bool holds_kept(const string &rel) {
  if (kept_by_another(rel)) return true;
  for (const char *f : KEPT_FOLDERS) {
    const size_t n = rel.size();
    if (std::strlen(f) <= n || f[n] != '/') continue;
    size_t i = 0;
    while (i < n && std::tolower(static_cast<unsigned char>(rel[i])) == f[i]) i++;
    if (i == n) return true;
  }
  return false;
}
static string trim(const string &s) {
  size_t a = s.find_first_not_of(" \t\r\n"), b = s.find_last_not_of(" \t\r\n");
  return a == string::npos ? "" : s.substr(a, b - a + 1);
}

// Trimmed, with every run of whitespace reduced to one space.
static string squeeze(const string &s) {
  string out;
  for (char c : trim(s)) {
    bool space = std::isspace(static_cast<unsigned char>(c)) != 0;
    if (space && !out.empty() && out.back() == ' ') continue;
    out += space ? ' ' : c;
  }
  return out;
}

static bool is_file(const string &p) { struct stat st; return ::stat(p.c_str(), &st) == 0 && S_ISREG(st.st_mode); }
static bool is_dir(const string &p) { struct stat st; return ::stat(p.c_str(), &st) == 0 && S_ISDIR(st.st_mode); }

// A whole file as a string. The size is asked first so the text is held once,
// not grown and copied (the notes file is read on every note saved).
static bool read_file(const string &p, string &out) {
  FILE *f = std::fopen(p.c_str(), "rb");
  if (!f) return false;
  out.clear();
  if (std::fseek(f, 0, SEEK_END) == 0) {
    long n = std::ftell(f);
    if (n > 0) out.reserve(static_cast<size_t>(n));
    std::rewind(f);
  }
  char chunk[1024];
  size_t n;
  while ((n = std::fread(chunk, 1, sizeof chunk, f)) > 0) out.append(chunk, n);
  bool ok = !std::ferror(f);
  std::fclose(f);
  return ok;
}
// The first `max` bytes of a file: enough to tell what kind of file it is without reading a large one whole.
static bool read_start(const string &p, string &out, size_t max) {
  FILE *f = std::fopen(p.c_str(), "rb");
  if (!f) return false;
  out.resize(max);
  out.resize(std::fread(&out[0], 1, max, f));
  std::fclose(f);
  return true;
}
// The folders above a file, those that are missing: usually none, which costs
// one look rather than a mkdir for every folder from the top (each a directory
// search on FAT).
static void make_dirs(const string &dir) {
  if (dir.empty() || is_dir(dir)) return;
  make_dirs(dirname_of(dir));
  sys::make_dir(dir);
}
// Every change this server makes to the folder is reported here: it keeps the
// count of what is stored (see "how much is stored" below).
static void changed(const string &abs, long long delta);

// Write to a temporary file and rename, so a crash or power cut never leaves a
// half-written file behind. `tail` is written after `data`.
static bool write_file(const string &p, const char *data, size_t len, const char *tail = "") {
  make_dirs(dirname_of(p));
  uint64_t before = 0;
  fs::file_size(p, before);
  string tmp = p + ".tmp";
  FILE *f = std::fopen(tmp.c_str(), "wb");
  if (!f) return false;
  const size_t more = std::strlen(tail);
  bool ok = std::fwrite(data, 1, len, f) == len && std::fwrite(tail, 1, more, f) == more;
  ok = std::fclose(f) == 0 && ok;
  if (!ok || !secure::replace(tmp, p)) { ::unlink(tmp.c_str()); return false; }
  changed(p, static_cast<long long>(len + more) - static_cast<long long>(before));
  return true;
}
static bool write_file(const string &p, const string &data) { return write_file(p, data.data(), data.size()); }
// A JSON tree saved as text, the text held once (not also copied into a string).
static bool write_json(const string &p, const cJSON *node) {
  char *text = cJSON_Print(node);
  if (!text) return false;
  bool ok = write_file(p, text, std::strlen(text), "\n");
  cJSON_free(text);
  return ok;
}

// A file removed by this server, taken off the count of what is stored.
static bool remove_file(const string &abs) {
  uint64_t size = 0;
  fs::file_size(abs, size);
  if (::unlink(abs.c_str()) != 0) return false;
  changed(abs, -static_cast<long long>(size));
  return true;
}
// A copy of a file, made a piece at a time (never held whole), under a temporary name until it is complete.
static bool copy_file(const string &from, const string &to) {
  FILE *in = std::fopen(from.c_str(), "rb");
  if (!in) return false;
  uint64_t before = 0;
  fs::file_size(to, before);
  const string tmp = to + ".tmp";
  FILE *out = std::fopen(tmp.c_str(), "wb");
  if (!out) { std::fclose(in); return false; }
  char buf[1024];
  size_t n;
  long long total = 0;
  bool ok = true;
  while (ok && (n = std::fread(buf, 1, sizeof buf, in)) > 0) { ok = std::fwrite(buf, 1, n, out) == n; total += static_cast<long long>(n); }
  ok = !std::ferror(in) && ok;
  std::fclose(in);
  ok = std::fclose(out) == 0 && ok;
  if (!ok || !secure::replace(tmp, to)) { ::unlink(tmp.c_str()); return false; }
  changed(to, total - static_cast<long long>(before));
  return true;
}

// Delete a folder and everything in it. Links are removed, never followed.
// What the removed files held is added to `freed`.
static bool remove_tree(const string &dir, unsigned long long &freed, int depth = 0) {
  if (depth > 64) return false; // a loop, or nothing a person made
  DIR *d = ::opendir(dir.c_str());
  if (!d) return false;
  bool ok = true;
  while (struct dirent *e = ::readdir(d)) {
    string name = e->d_name;
    if (name == "." || name == "..") continue;
    string abs = dir + "/" + name;
    if (sys::is_link(abs)) { ok = sys::remove_link(abs) && ok; continue; }
    struct stat st;
    if (::stat(abs.c_str(), &st) != 0) { ok = false; continue; }
    if (S_ISDIR(st.st_mode)) ok = remove_tree(abs, freed, depth + 1) && ok;
    else if (::unlink(abs.c_str()) == 0) freed += S_ISREG(st.st_mode) ? static_cast<uint64_t>(st.st_size) : 0;
    else ok = false;
  }
  ::closedir(d);
  return ::rmdir(dir.c_str()) == 0 && ok;
}
// The same, with what it held taken off the count of what is stored.
static bool remove_tree(const string &dir) {
  unsigned long long freed = 0;
  const bool ok = remove_tree(dir, freed);
  changed(dir, -static_cast<long long>(freed));
  return ok;
}

// A path sent by a client, split into parts. Rejects anything that could step
// outside the folder ("..", empty or absolute parts) and, when asked, hidden
// files and node_modules.
static bool clean_parts(const string &rel, Strings &parts, bool strict) {
  parts.clear();
  std::stringstream ss(rel);
  string part;
  while (std::getline(ss, part, '/')) {
    if (part.empty() || part == ".") continue;
    if (part == ".." || part.find('\\') != string::npos || part.find('\0') != string::npos) return false;
    if (strict && (part[0] == '.' || lower(part) == "node_modules")) return false;
    // A name with a control character in it (a line break, a tab, an escape) is not written: it breaks every list and
    // tool it reaches (and cannot be made on Windows at all), and nothing a person names a file needs one.
    if (strict && std::any_of(part.begin(), part.end(), [](char c) { return static_cast<unsigned char>(c) < 0x20 || c == 0x7f; })) return false;
#ifdef _WIN32
    if (sys::odd_on_windows(part)) return false;
#endif
    parts.push_back(part);
  }
  return !parts.empty();
}
// How many folders deep a relative path is ("" is the top).
static int depth_of(const string &rel) { return rel.empty() ? 0 : 1 + static_cast<int>(std::count(rel.begin(), rel.end(), '/')); }
static void too_deep(const string &rel) {
  static std::atomic<bool> said{false};
  if (!said.exchange(true)) std::printf("folders nested deeper than %s are left out (the limit keeps a thread's stack from running out)\n", rel.c_str());
}

static string join(const Strings &parts) {
  string out;
  for (const string &p : parts) out += (out.empty() ? "" : "/") + p;
  return out;
}

// Source files, listed and read as text (shown as code). Lower case: an extension is matched as written.
static const Strings CODE_EXT = {".c", ".h", ".cpp", ".hpp", ".cc", ".cxx", ".hh", ".py", ".pyi", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx",
                                 ".rs", ".go", ".java", ".kt", ".kts", ".swift", ".m", ".mm", ".rb", ".php", ".cs", ".fs", ".scala", ".lua",
                                 ".sh", ".bash", ".zsh", ".fish", ".ps1", ".bat", ".sql", ".r", ".pl", ".hs", ".ml", ".mli", ".ex", ".exs",
                                 ".erl", ".clj", ".cljs", ".dart", ".zig", ".nim", ".jl", ".vue", ".svelte", ".astro", ".css", ".scss",
                                 ".sass", ".less", ".yaml", ".yml", ".toml", ".ini", ".cfg", ".cmake", ".gradle", ".proto", ".graphql",
                                 ".tf", ".nix", ".dockerfile", ".asm", ".s", ".v", ".sv", ".vhd", ".glsl", ".wgsl", ".cu"};
static bool is_html(const string &name) { return ends_with(name, ".html") || ends_with(name, ".htm") || ends_with(name, ".xhtml"); }
static bool readable(const string &name) {
  return ends_with(name, ".md") || is_html(name) || name == "Makefile" || name == "Dockerfile" || name == "CMakeLists.txt" ||
         std::find(CODE_EXT.begin(), CODE_EXT.end(), ext_of(name)) != CODE_EXT.end();
}
// Pictures, video, sound and PDFs are listed too; the reader shows them in a viewer.
static bool is_media(const string &name) {
  static const Strings media = {".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".mp4", ".m4v", ".mov", ".webm", ".ogv", ".mp3", ".m4a", ".wav", ".ogg", ".weba",
                                ".aiff", ".aif", ".flac", ".aac", ".opus", ".oga"};   // the last six since 15 November 2026 (REVIEW.md 143)
  return std::find(media.begin(), media.end(), lower(ext_of(name))) != media.end();
}
// Text and JSON files are listed only when they hold web addresses: a file of saved links, shown as media cards.
static bool is_link_file(const string &name) {
  static const Strings kinds = {".txt", ".json", ".jsonl", ".ndjson", ".csv"};
  return std::find(kinds.begin(), kinds.end(), lower(ext_of(name))) != kinds.end();
}
static const size_t MAX_RANGE = 4u << 20; // most bytes sent in answer to one partial request
static const char *mime_of(const string &name) {
  static const std::pair<const char *, const char *> types[] = {
      {".html", "text/html"}, {".htm", "text/html"}, {".css", "text/css"}, {".js", "text/javascript"},
      {".xhtml", "application/xhtml+xml"}, {".otf", "font/otf"}, {".ttf", "font/ttf"}, {".woff", "font/woff"},
      {".mjs", "text/javascript"}, {".json", "application/json"}, {".svg", "image/svg+xml"}, {".png", "image/png"},
      {".jpg", "image/jpeg"}, {".jpeg", "image/jpeg"}, {".gif", "image/gif"}, {".webp", "image/webp"},
      {".pdf", "application/pdf"}, {".wasm", "application/wasm"}, {".woff2", "font/woff2"}, {".mp4", "video/mp4"}, {".m4v", "video/mp4"},
      {".mov", "video/quicktime"}, {".webm", "video/webm"}, {".ogv", "video/ogg"}, {".mp3", "audio/mpeg"},
      {".m4a", "audio/mp4"}, {".wav", "audio/wav"}, {".ogg", "audio/ogg"}, {".weba", "audio/webm"},
      // AIFF plays in WebKit alone (a Mac's Safari, every browser on an iPhone); elsewhere the reader rewraps it as
      // WAV on the device (hub/js/aiff.js). ".opus" is Opus in an Ogg file.
      {".aiff", "audio/aiff"}, {".aif", "audio/aiff"}, {".flac", "audio/flac"}, {".aac", "audio/aac"},
      {".opus", "audio/ogg"}, {".oga", "audio/ogg"}, {".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"}};
  string ext = lower(ext_of(name));
  for (const auto &t : types) if (ext == t.first) return t.second;
  return "text/plain";
}

// Choose a profile from the memory the machine reports.
static void detect_profile(const string &forced) {
  device_cores = std::max(1u, std::thread::hardware_concurrency());
  device_memory_mb = sys::memory_mb();
  profile = device_memory_mb != 0 && device_memory_mb < 1024 ? PROFILES[1] : PROFILES[0];
  for (const Profile &pr : PROFILES) if (forced == pr.name) profile = pr;
}

// ---- JSON (cJSON) ----------------------------------

struct Json { // owns a cJSON tree
  cJSON *p;
  explicit Json(cJSON *node) : p(node) {}
  ~Json() { cJSON_Delete(p); }
  Json(const Json &) = delete;
  Json &operator=(const Json &) = delete;
};
static string dump(const cJSON *node, bool pretty = false) {
  char *text = pretty ? cJSON_Print(node) : cJSON_PrintUnformatted(node);
  string out = text ? text : "null";
  cJSON_free(text);
  return out;
}
static string str_of(const cJSON *obj, const char *key) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive(obj, key);
  return cJSON_IsString(v) && v->valuestring ? v->valuestring : "";
}
static bool has_str(const cJSON *obj, const char *key) { return cJSON_IsString(cJSON_GetObjectItemCaseSensitive(obj, key)); }
static void set_str(cJSON *obj, const char *key, const string &value) {
  cJSON_DeleteItemFromObjectCaseSensitive(obj, key);
  cJSON_AddStringToObject(obj, key, value.c_str());
}
static Strings list_of(const cJSON *obj, const char *key) {
  Strings out;
  const cJSON *item;
  cJSON_ArrayForEach(item, cJSON_GetObjectItemCaseSensitive(obj, key)) if (cJSON_IsString(item)) out.push_back(item->valuestring);
  return out;
}
static http::Response json_response(const cJSON *node, int status = 200) {
  http::Response r;
  r.status = status;
  r.body = dump(node);
  return r;
}

// ---- settings: hub.json and FRONTPAGE.md ---------------------------------------

// The first "# Heading" of a markdown text.
static bool first_h1(const string &md, string &title, size_t *line_start = nullptr, size_t *line_len = nullptr) {
  size_t pos = 0;
  while (pos < md.size()) {
    size_t eol = md.find('\n', pos);
    if (eol == string::npos) eol = md.size();
    if (md[pos] == '#' && pos + 1 < eol && (md[pos + 1] == ' ' || md[pos + 1] == '\t')) {
      string rest = trim(md.substr(pos + 1, eol - pos - 1));
      if (!rest.empty()) {
        title = rest;
        if (line_start) *line_start = pos;
        if (line_len) *line_len = eol - pos;
        return true;
      }
    }
    pos = eol + 1;
  }
  return false;
}

// Titles come from the start of a file only (its first 64 KB), read through a
// small buffer: most titles are in the first line anyway.
static const size_t TITLE_SCAN = 64 * 1024;

// One line of a file, without its line break, of which at most `cap` bytes are kept (the rest is read past); `seen`
// counts what was read, and nothing is read once it reaches `limit`. False at the end.
static bool next_line(FILE *f, string &line, size_t cap, size_t &seen, size_t limit) {
  line.clear();
  char buf[1024];
  bool any = false;
  while (seen < limit && std::fgets(buf, sizeof buf, f)) {
    any = true;
    size_t n = std::strlen(buf);
    seen += n;
    const bool end = n > 0 && buf[n - 1] == '\n';
    if (end) n--;
    if (line.size() < cap) line.append(buf, std::min(n, cap - line.size()));
    if (end) break;
  }
  if (!line.empty() && line.back() == '\r') line.pop_back();
  return any;
}

// Front matter: a markdown file whose first line is "---", up to a line of "---" or "...", is YAML that the reader
// does not show. The hub reads two of its keys, at the start of a line: `tags`, as `tags: [a, "b c"]`, `tags: a, b`
// or a `- a` line each under `tags:`; and `title`, the file's title when it has no "# Heading". A tag is trimmed, any
// '#' before it and quotes round it taken off, its spaces made '-' (so "#name" finds it); one with a control
// character, or longer than 160 bytes (as a tag of hub.json's may be), is left out, as is one seen already, and a file
// gives at most 32. Front matter that does not end in the first 64 KB is none.
static const size_t FRONT_LINE = 4096, TAG_MAX = 160, TAGS_PER_FILE = 32;   // a tag up to 160 bytes: four levels of a nested name (ORGANIZATION.md, step 2)
static string unquote(const string &s) {
  string t = trim(s);
  if (t.size() >= 2 && (t[0] == '"' || t[0] == '\'') && t.back() == t[0]) t = t.substr(1, t.size() - 2);
  return t;
}
static void add_tag(Strings &tags, const string &raw) {
  string t = unquote(raw);
  const size_t start = t.find_first_not_of('#');
  t = start == string::npos ? "" : trim(t.substr(start));
  string out;
  for (char c : t) {
    const unsigned char u = static_cast<unsigned char>(c);
    if (c == ' ' || c == '\t') { if (!out.empty() && out.back() != '-') out += '-'; continue; }
    if (u < 0x20 || u == 0x7f) return;
    out += c;
  }
  if (out.empty() || out.size() > TAG_MAX || tags.size() >= TAGS_PER_FILE) return;
  if (std::find(tags.begin(), tags.end(), out) == tags.end()) tags.push_back(out);
}
// The items of `a, b` or of `[a, "b, c"]`: split at commas outside quotes (and, unbracketed and unquoted, at spaces).
static void add_tags(Strings &tags, string value) {
  value = trim(value);
  const bool flow = !value.empty() && value[0] == '[';
  if (flow) value = value.substr(1, value.size() - (value.size() > 1 && value.back() == ']' ? 2 : 1));
  string item;
  char quote = 0;
  for (char c : value) {
    if (quote) { item += c; if (c == quote) quote = 0; continue; }
    if ((c == '"' || c == '\'') && trim(item).empty()) { quote = c; item += c; continue; }
    if (c == ',' || (!flow && (c == ' ' || c == '\t'))) { if (!trim(item).empty()) add_tag(tags, item); item.clear(); continue; }
    item += c;
  }
  if (!trim(item).empty()) add_tag(tags, item);
}
// The key of a front matter line ("tags" for "tags: …"), lower case, and what follows its colon; empty for a line
// that does not start with `key:`.
static string front_key(const string &line, string &value) {
  const size_t colon = line.find(':');
  if (colon == string::npos || colon == 0) return "";
  for (size_t i = 0; i < colon; i++) if (!std::isalnum(static_cast<unsigned char>(line[i])) && line[i] != '_' && line[i] != '-') return "";
  value = line.substr(colon + 1);
  return lower(line.substr(0, colon));
}
// The front matter at the start of `f`, read as far as its closing line: its `title` and, unless `tags` is null, its
// tags. False, and `f` back at its start, if the file has none.
static bool read_front(FILE *f, size_t &seen, string &title, Strings *tags) {
  string line;
  if (!next_line(f, line, FRONT_LINE, seen, TITLE_SCAN) || trim(line) != "---") { std::rewind(f); seen = 0; return false; }
  Strings found;
  string named;
  bool listing = false;   // under "tags:", reading its "- a" lines
  while (next_line(f, line, FRONT_LINE, seen, TITLE_SCAN)) {
    const string t = trim(line);
    if (t == "---" || t == "...") {
      title = named;
      if (tags) *tags = found;
      return true;
    }
    if (listing) {
      if (!t.empty() && t[0] == '-' && (t.size() == 1 || t[1] == ' ' || t[1] == '\t')) { add_tag(found, t.substr(1)); continue; }
      listing = false;
    }
    string value;
    const string key = front_key(line, value);
    if (key == "tags") { if (trim(value).empty()) listing = true; else add_tags(found, value); }
    else if (key == "title") named = unquote(value).substr(0, 1024);
  }
  std::rewind(f);   // never closed: an ordinary file whose first line is a rule
  seen = 0;
  return false;
}

// The title of a markdown file: the first "# Heading" among the lines that start in the first 64 KB (a line judged by
// its first kilobyte), else its front matter's `title`. With `tags`, also the tags its front matter gives.
static bool md_title(FILE *f, string &title, Strings *tags = nullptr) {
  size_t seen = 0;
  string line, named;
  if (tags) tags->clear();
  read_front(f, seen, named, tags);
  while (next_line(f, line, 1023, seen, TITLE_SCAN))
    if (!line.empty() && line[0] == '#' && first_h1(line, title)) return true;
  for (char &c : named) if (static_cast<unsigned char>(c) < 0x20 || c == 0x7f) c = ' ';
  named = squeeze(named);
  if (named.empty()) return false;
  title = named;
  return true;
}

// <title>…</title> in the first 64 KB, in any case.
static bool html_title(FILE *f, string &title) {
  string window; // the tail of what was read, which may hold the start of the tag; then the tag onwards
  bool open = false;
  char chunk[1024];
  size_t seen = 0, n;
  while (seen < TITLE_SCAN && (n = std::fread(chunk, 1, std::min(sizeof chunk, TITLE_SCAN - seen), f)) > 0) {
    seen += n;
    window.append(chunk, n);
    string low = lower(window);
    if (!open) {
      size_t at = low.find("<title");
      if (at == string::npos) { window.erase(0, window.size() > 5 ? window.size() - 5 : 0); continue; }
      window.erase(0, at);
      low.erase(0, at);
      open = true;
    }
    size_t start = low.find('>');
    size_t end = start == string::npos ? string::npos : low.find("</title>", start);
    if (end != string::npos) { title = trim(window.substr(start + 1, end - start - 1)); return !title.empty(); }
    if (window.size() > 8 * 1024) return false; // that long, it is not a title
  }
  return false;
}

static cJSON *default_highlights() {
  static const char *types[][3] = {{"important", "Important", "#fbeeb0"}, {"definition", "Definition", "#cfe8c6"},
                                   {"question", "Question", "#cfe0f5"}, {"unclear", "Unclear", "#f6d0d6"}};
  cJSON *arr = cJSON_CreateArray();
  for (const auto &t : types) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "id", t[0]);
    cJSON_AddStringToObject(o, "name", t[1]);
    cJSON_AddStringToObject(o, "color", t[2]);
    cJSON_AddItemToArray(arr, o);
  }
  return arr;
}

// hub.json as it is on disk (an empty object if missing or broken).
// A JSON file the server keeps (settings, notes). Missing, or empty, is fine:
// nothing has been saved yet. Present but unreadable is not: a write cut short
// by a power cut, a hand edit gone wrong, or too little memory to parse it. Saving over it would replace everything in it with one change,
// so whatever writes refuses while `intact` is false.
static cJSON *read_kept(const string &path, bool &intact) {
  string text;
  intact = true;
  if (!read_file(path, text)) { intact = !is_file(path); return nullptr; }
  if (text.find_first_not_of(" \t\r\n") == string::npos) return nullptr;
  cJSON *json = cJSON_Parse(text.c_str());
  if (!json) intact = false;
  return json;
}
static cJSON *read_settings_file(bool &intact) {
  cJSON *cfg = read_kept(ROOT + "/hub.json", intact);
  if (cfg && !cJSON_IsObject(cfg)) intact = false;
  if (!cJSON_IsObject(cfg)) { cJSON_Delete(cfg); cfg = cJSON_CreateObject(); }
  return cfg;
}
static cJSON *read_settings_file() { bool intact; return read_settings_file(intact); }

// The name of a workspace that has none of its own (--title); empty: the folder's name.
static string default_title;
// Settings as the page sees them: file contents, defaults filled in, plus
// "front" (the landing page, if there is one) and "root".
// The tags' own file (21 November 2026; ORGANIZATION.md, step 2): beside hub.json, under a hidden name the list, the
// watcher and /raw/ leave alone. See "tags, in a file of their own" below.
static string tags_file() { return ROOT + "/.hub.tags.json"; }
static cJSON *read_config() {
  cJSON *cfg = read_settings_file();
  // Once the tags have their own file, a copy left in hub.json (a write cut off between the two) is not theirs any more.
  if (is_file(tags_file())) { cJSON_DeleteItemFromObjectCaseSensitive(cfg, "tags"); cJSON_DeleteItemFromObjectCaseSensitive(cfg, "groups"); }
  // A file from before 24 October 2026 has the tags under "groups": read as they are, and answered under both names
  // until the file is next written (then only "tags" is in it).
  else if (!cJSON_GetObjectItemCaseSensitive(cfg, "tags")) {
    const cJSON *old = cJSON_GetObjectItemCaseSensitive(cfg, "groups");
    if (cJSON_IsArray(old)) cJSON_AddItemToObject(cfg, "tags", cJSON_Duplicate(old, true));
  }
  if (!has_str(cfg, "title")) set_str(cfg, "title", default_title.empty() ? basename_of(ROOT) : default_title);
  if (!cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(cfg, "side"))) { cJSON_DeleteItemFromObjectCaseSensitive(cfg, "side"); cJSON_AddItemToObject(cfg, "side", cJSON_CreateArray()); }
  if (!cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(cfg, "ignore"))) {
    cJSON_DeleteItemFromObjectCaseSensitive(cfg, "ignore");
    cJSON *ignore = cJSON_AddArrayToObject(cfg, "ignore");
    cJSON_AddItemToArray(ignore, cJSON_CreateString("CLAUDE.md"));
  }
  cJSON *hl = cJSON_GetObjectItemCaseSensitive(cfg, "highlights");
  if (!cJSON_IsArray(hl) || cJSON_GetArraySize(hl) == 0) {
    cJSON_DeleteItemFromObjectCaseSensitive(cfg, "highlights");
    cJSON_AddItemToObject(cfg, "highlights", default_highlights());
  }
  cJSON_DeleteItemFromObjectCaseSensitive(cfg, "front");
  cJSON_DeleteItemFromObjectCaseSensitive(cfg, "root");
  cJSON_DeleteItemFromObjectCaseSensitive(cfg, "workspace");
  cJSON_DeleteItemFromObjectCaseSensitive(cfg, "address");
  cJSON_DeleteItemFromObjectCaseSensitive(cfg, "served");
  string title;
  if (FILE *f = std::fopen((ROOT + "/" + FRONT).c_str(), "rb")) {
    cJSON_AddStringToObject(cfg, "front", FRONT);
    if (md_title(f, title)) set_str(cfg, "title", title);
    std::fclose(f);
  } else {
    cJSON_AddNullToObject(cfg, "front");
  }
  cJSON_AddStringToObject(cfg, "root", ROOT.c_str());
  cJSON_AddStringToObject(cfg, "workspace", workspace_id(ROOT).c_str());
  // The folders at its top that are served where they are: read-only, for the reader to offer no uploads, update or removal on.
  cJSON *served = cJSON_AddArrayToObject(cfg, "served");
  for (const Served &f : served_list()) if (f.root == ROOT) cJSON_AddItemToArray(served, cJSON_CreateString(f.name.c_str()));
  if (!public_origin.empty()) cJSON_AddStringToObject(cfg, "address", public_origin.c_str());   // where other devices open it
  return cfg;
}

// "x" matches a path equal to x, a file named x, or (when x ends in "/") anything under that folder.
static bool matches(const string &rel, const Strings &list) {
  for (const string &x : list) {
    if (rel == x || basename_of(rel) == x) return true;
    if (!x.empty() && x.back() == '/' && starts_with(rel + "/", x)) return true;
  }
  return false;
}

// ---- the document list -----------------------------------------------------------

// Names sort the way a person expects: case-insensitive, digit runs as numbers.
static bool natural_less(std::string_view a, std::string_view b) {
  size_t i = 0, j = 0;
  while (i < a.size() && j < b.size()) {
    if (std::isdigit(static_cast<unsigned char>(a[i])) && std::isdigit(static_cast<unsigned char>(b[j]))) {
      size_t i2 = i, j2 = j;
      while (i2 < a.size() && std::isdigit(static_cast<unsigned char>(a[i2]))) i2++;
      while (j2 < b.size() && std::isdigit(static_cast<unsigned char>(b[j2]))) j2++;
      std::string_view na = a.substr(i, i2 - i), nb = b.substr(j, j2 - j);
      na.remove_prefix(std::min(na.find_first_not_of('0'), na.size() - 1));
      nb.remove_prefix(std::min(nb.find_first_not_of('0'), nb.size() - 1));
      if (na.size() != nb.size()) return na.size() < nb.size();
      if (na != nb) return na < nb;
      i = i2;
      j = j2;
    } else {
      int ca = std::tolower(static_cast<unsigned char>(a[i])), cb = std::tolower(static_cast<unsigned char>(b[j]));
      if (ca != cb) return ca < cb;
      i++;
      j++;
    }
  }
  return a.size() - i < b.size() - j;
}

// The order of the list: natural_less, with names it finds equal ("a01",
// "a1") put in byte order so the order is total and the same on every disk.
static bool name_less(std::string_view a, std::string_view b) { return natural_less(a, b) || (!natural_less(b, a) && a < b); }

// A document's title; for a markdown file, also the tags of its front matter, into `tags` if given.
static string title_of(const string &abs, const string &name, Strings *tags = nullptr) {
  const bool html = is_html(name), md = ends_with(name, ".md");
  if (!html && !md) return name;
  string title;
  if (FILE *f = std::fopen(abs.c_str(), "rb")) {
    bool found = html ? html_title(f, title) : md_title(f, title, tags);
    std::fclose(f);
    if (found) return title;
  }
  return html ? name : name.substr(0, name.size() - 3);
}

// The list is written out as it is made, to memory or to a file, never held as
// a tree of JSON objects: for tens of thousands of documents that tree alone would
// be tens of megabytes.
struct Sink {
  string *mem = nullptr; // either this...
  FILE *file = nullptr;  // ...or this, written a few KB at a time
  string buf;
  bool ok = true;
  void put(const char *s, size_t n) {
    if (mem) { mem->append(s, n); return; }
    buf.append(s, n);
    if (buf.size() >= 4096) flush();
  }
  void put(const char *s) { put(s, std::strlen(s)); }
  void flush() {
    if (file && !buf.empty()) ok = std::fwrite(buf.data(), 1, buf.size(), file) == buf.size() && ok;
    buf.clear();
  }
  // A JSON string, escaped the way cJSON escapes it.
  void str(const string &s) {
    put("\"", 1);
    size_t from = 0;
    for (size_t i = 0; i < s.size(); i++) {
      const unsigned char c = static_cast<unsigned char>(s[i]);
      if (c >= 0x20 && c != '"' && c != '\\') continue;
      put(s.data() + from, i - from);
      from = i + 1;
      switch (c) {
        case '"': put("\\\"", 2); break;
        case '\\': put("\\\\", 2); break;
        case '\b': put("\\b", 2); break;
        case '\f': put("\\f", 2); break;
        case '\n': put("\\n", 2); break;
        case '\r': put("\\r", 2); break;
        case '\t': put("\\t", 2); break;
        default: { char esc[8]; std::snprintf(esc, sizeof esc, "\\u%04x", c); put(esc, 6); }
      }
    }
    put(s.data() + from, s.size() - from);
    put("\"", 1);
  }
};

// ---- books -------------------------------------------------------------------
// An EPUB is listed as a folder of its pages, in reading order:
// "shelf/book.epub/OEBPS/ch1.xhtml". Such a path names a file inside the zip
// and is answered from there, so a page of a book is read, highlighted and
// annotated like any other page, and its pictures and styles are found beside it.

// The most of one file that is held in memory at once: an entry of a book, a document being mapped, a file searched.
static size_t most_in_memory() { return profile.most_held; }
// Whether a path goes into a book; if so, the book's file and the path inside it.
static bool in_book(const Strings &parts, string &book, string &inner) {
  for (size_t i = 0; i + 1 < parts.size(); i++) {
    if (lower(ext_of(parts[i])) != ".epub") continue;
    const auto cut = parts.begin() + static_cast<std::ptrdiff_t>(i) + 1;
    book = ROOT + "/" + join(Strings(parts.begin(), cut));
    if (!is_file(book)) return false;
    inner = join(Strings(cut, parts.end()));
    return true;
  }
  return false;
}
// One file of a book. 0, or the status to answer with.
// A Word document (.docx; 1 December 2026, asked; docx.hpp): listed as a document of its own and read as HTML made from
// it (/api/doc, /api/blocks, search). Its pictures are sent from inside it: "folder/name.docx/word/media/image1.png"
// names that file in the zip (/raw/ only, and only a picture under word/media/), as a book's pictures are named.
static bool is_word(const string &name) { return lower(ext_of(name)) == ".docx"; }
static bool in_word(const Strings &parts, string &file, string &inner) {
  for (size_t i = 0; i + 1 < parts.size(); i++) {
    if (!is_word(parts[i])) continue;
    const auto cut = parts.begin() + static_cast<std::ptrdiff_t>(i) + 1;
    file = ROOT + "/" + join(Strings(parts.begin(), cut));
    inner = join(Strings(cut, parts.end()));
    static const Strings pictures = {".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"};
    return is_file(file) && starts_with(inner, "word/media/") && std::find(pictures.begin(), pictures.end(), lower(ext_of(inner))) != pictures.end();
  }
  return false;
}
// The document as HTML. 0, or the status to answer with: 404 not there, 413 its text is more than is held at once,
// 500 not a Word document this can read (or a damaged one).
static int word_html(const string &abs, string &out) {
  std::vector<zip::Entry> entries;
  if (!is_file(abs)) return 404;
  if (!zip::list(abs, entries, most_in_memory())) return 500;
  const zip::Entry *body = zip::find(entries, "word/document.xml");
  if (!body) return 500;
  if (body->size > most_in_memory()) return 413;
  return docx::to_html(abs, entries, basename_of(abs), out, most_in_memory()) ? 0 : 500;
}
static http::Response word_error(int status) { return http::error(status, status == 413 ? "too large to read" : status == 500 ? "not a Word document that can be read, or a damaged one" : "no such doc"); }
static int book_item(const string &book, const string &inner, string &out) {
  std::vector<zip::Entry> entries;
  if (!zip::list(book, entries, most_in_memory())) return 404;
  const zip::Entry *e = zip::find(entries, inner);
  return e ? zip::read(book, *e, out, most_in_memory()) : 404;
}
static http::Response book_error(int status) { return http::error(status, status == 413 ? "too large to read from the book" : status == 500 ? "the book is damaged, or packed in a way not handled" : "no such file"); }
// What makes a file one of saved links, judged by its beginning so a long file is not read through for the list:
// a browser's export of bookmarks, and a text or JSON file with a web address in it.
static bool is_bookmarks(const string &abs) { string start; return read_start(abs, start, 512) && start.find("NETSCAPE-Bookmark-file") != string::npos; }
// A page of the Gauntlet workbook (klyle-11/gauntlet-html-reader: a module, its site's page or its "Export HTML"): its
// <html> tag carries `data-skin`, in the first 64 KB (the reader's `isGauntlet` looks for the same once it is drawn).
// Listed with "site": "gauntlet", so the reader can put it under its app (24 November 2026; `REVIEW.md` 207).
static bool is_gauntlet(const string &abs) {
  string start;
  if (!read_start(abs, start, 64 * 1024)) return false;
  const string low = lower(start);
  for (size_t at = low.find("<html"); at != string::npos; at = low.find("<html", at + 5)) {
    const char after = at + 5 < low.size() ? low[at + 5] : '\0';
    if (after != '>' && after != ' ' && after != '\t' && after != '\n' && after != '\r') continue;   // not <htmlx
    const size_t end = low.find('>', at);
    if (end == string::npos) return false;
    const size_t skin = low.find("data-skin", at);
    return skin != string::npos && skin < end;
  }
  return false;
}
static bool has_addresses(const string &abs) {
  string start;
  return read_start(abs, start, 64 * 1024) && (start.find("https://") != string::npos || start.find("https:\\/\\/") != string::npos);
}
// Whether a path stays inside `top` (the workspace) once every link on the way is followed. A symbolic link put in the
// workspace by hand (an upload cannot make one) that leads out of it is neither listed, searched, counted nor served,
// and nothing is written through it; a link to elsewhere in the workspace is followed as before. A path that does not
// exist yet is judged by the nearest folder above it that does. Everything that writes asks this (not `inside`).
static bool within(const string &abs, const string &top = ROOT) {
  string at = abs, real, root;
  while (!sys::final_path(at, real)) {
    const string up = dirname_of(at);
    if (up.empty() || up == at || at.size() <= top.size()) return true;   // nothing there, or no links on this system
    at = up;
  }
  if (!sys::final_path(top, root)) return true;
  return real == root || starts_with(real, root + "/");
}

// ---- folders served where they are ------------------------------------------------------------
// A folder elsewhere on this computer (music, videos, books, a codebase) can be shown without being copied in: a link
// to it is put at the top of the workspace, and the folder is written down in served.json in the state folder, with
// the name and the workspace it is shown under. Reading follows such a link (the list, search, files, books, the
// watcher); writing never does (uploads, front pages, removing a folder), and what it holds is not counted towards
// the quota, as the hub does not hold it. The list is kept where nothing that comes over the network can write it:
// only a person at this computer adds to it, at the terminal (hubd --add-folder) or from the reader opened on this
// computer (/api/served, which answers this machine only). A link that leads anywhere else out of the workspace is
// still not followed (finding 14).
static const size_t MOST_SERVED = 64;
static std::mutex served_lock;
static std::vector<Served> served_held;
static long long served_stamp = -2;   // the file's time and size when last read; -2 to read it again
static bool served_damaged = false;   // there, but not readable as the list: nothing is served, and it is never written over
static std::vector<Served> served_list() {
  const string file = STATE + "/served.json";
  struct stat st;
  const long long now = ::stat(file.c_str(), &st) == 0 ? static_cast<long long>(st.st_mtime) * 1000003LL + static_cast<long long>(st.st_size) : -1;
  std::lock_guard<std::mutex> g(served_lock);
  if (now != served_stamp) {
    served_held.clear();
    served_damaged = false;
    string text;
    if (now >= 0 && !read_file(file, text)) served_damaged = true;
    else if (now >= 0) {
      Json list(cJSON_Parse(text.c_str()));
      if (!cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(list.p, "folders"))) served_damaged = true;
      const cJSON *f;
      cJSON_ArrayForEach(f, cJSON_GetObjectItemCaseSensitive(list.p, "folders")) {
        Served one{str_of(f, "path"), str_of(f, "name"), str_of(f, "workspace")};
        if (!one.path.empty() && !one.name.empty() && !one.root.empty() && served_held.size() < MOST_SERVED) served_held.push_back(one);
      }
    }
    served_stamp = now;
  }
  return served_held;
}
static bool save_served(const std::vector<Served> &list) {
  { std::lock_guard<std::mutex> g(served_lock); if (served_damaged) return false; }
  Json out(cJSON_CreateObject());
  cJSON *folders = cJSON_AddArrayToObject(out.p, "folders");
  for (const Served &f : list) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "path", f.path.c_str());
    cJSON_AddStringToObject(o, "name", f.name.c_str());
    cJSON_AddStringToObject(o, "workspace", f.root.c_str());
    cJSON_AddItemToArray(folders, o);
  }
  const bool ok = write_json(STATE + "/served.json", out.p);
  sys::owner_only(STATE + "/served.json", 0600);
  std::lock_guard<std::mutex> g(served_lock);
  served_stamp = -2;   // read again, whatever its time says
  return ok;
}
// Whether a path is in a folder served where it is, every link on the way followed (one that does not exist yet, such
// as a page inside a book, by the nearest folder above it that does).
static bool in_served(const string &abs, const string &root = ROOT) {
  const std::vector<Served> list = served_list();
  if (list.empty()) return false;
  string at = abs, real;
  while (!sys::final_path(at, real)) {
    const string up = dirname_of(at);
    if (up.empty() || up == at) return false;
    at = up;
  }
  for (const Served &f : list) if (f.root == root && (real == f.path || starts_with(real, f.path + "/"))) return true;
  return false;
}
// What may be read: what is in the workspace, and what is in a folder served where it is.
static bool inside(const string &abs) { return within(abs) || in_served(abs); }
static bool link_out(const string &abs) { return sys::is_link(abs) && !inside(abs); }

// Titles of the previous list, read alongside the new one. Both come out in
// the same order, so one pass over the old file finds each title that can be
// reused (its file's size and time unchanged) without opening the file. After
// a change, a new list then costs a look at each folder rather than reading
// the start of every document.
// Each line: stamp, tab, path, tab, kind, tab, title, with \\ \t \n \r escaped;
// then, for a markdown file whose front matter gives tags, a tab and the tags,
// one to a line, escaped likewise (see read_front).
// The kind is what the start of the file said, kept so it is not read again
// either: 'd' a document, 'l' a page of links (a browser's bookmarks, a file of
// saved links), 'n' not listed (a text file with no web address in it); for an
// HTML page, 'D' a page that is not the Gauntlet's and 'g' one that is
// (is_gauntlet; 24 November 2026). An HTML page kept as 'd' was listed before
// that was asked, and is read once more (OldTitles::find).
static string escape_line(const string &s) {
  string out;
  for (char c : s) {
    if (c == '\\') out += "\\\\";
    else if (c == '\t') out += "\\t";
    else if (c == '\n') out += "\\n";
    else if (c == '\r') out += "\\r";
    else out += c;
  }
  return out;
}
static string unescape_line(const char *s, size_t n) {
  string out;
  for (size_t i = 0; i < n; i++) {
    if (s[i] != '\\' || i + 1 == n) { out += s[i]; continue; }
    char c = s[++i];
    out += c == 't' ? '\t' : c == 'n' ? '\n' : c == 'r' ? '\r' : c;
  }
  return out;
}
// The order of the list, for two whole paths: folder by folder, by name_less.
static bool path_less(const string &a, const string &b) {
  size_t i = 0, j = 0;
  for (;;) {
    size_t ei = a.find('/', i), ej = b.find('/', j);
    std::string_view ca(a.data() + i, (ei == string::npos ? a.size() : ei) - i), cb(b.data() + j, (ej == string::npos ? b.size() : ej) - j);
    if (ca != cb) return name_less(ca, cb);
    if (ei == string::npos || ej == string::npos) return ei == string::npos && ej != string::npos;
    i = ei + 1;
    j = ej + 1;
  }
}
struct OldTitles {
  FILE *f = nullptr;
  bool have = false;
  int64_t stamp = 0;
  string path, title;
  Strings tags;
  char kind = 'd';
  void next() {
    have = false;
    char line[4096];
    while (f && std::fgets(line, sizeof line, f)) {
      size_t n = std::strlen(line);
      if (n == 0 || line[n - 1] != '\n') { int c; while ((c = std::fgetc(f)) != EOF && c != '\n') {} continue; } // too long: not kept
      char *tab1 = std::strchr(line, '\t'), *tab2 = tab1 ? std::strchr(tab1 + 1, '\t') : nullptr;
      if (!tab2 || tab2[1] == '\0' || tab2[2] != '\t') continue;
      stamp = std::strtoll(line, nullptr, 16);
      path = unescape_line(tab1 + 1, static_cast<size_t>(tab2 - tab1 - 1));
      kind = tab2[1];
      char *tab3 = std::strchr(tab2 + 3, '\t');
      const char *end = line + n - 1;
      title = unescape_line(tab2 + 3, static_cast<size_t>((tab3 ? tab3 : end) - (tab2 + 3)));
      tags.clear();
      if (tab3) {
        const string all = unescape_line(tab3 + 1, static_cast<size_t>(end - tab3 - 1));
        for (size_t at = 0; at < all.size();) {
          size_t nl = all.find('\n', at);
          if (nl == string::npos) nl = all.size();
          if (nl > at) tags.push_back(all.substr(at, nl - at));
          at = nl + 1;
        }
      }
      have = true;
      return;
    }
  }
  bool find(const string &p, int64_t st, string &out, char &out_kind, Strings &out_tags) {
    while (have && path_less(path, p)) next();
    if (!have || path != p) return false;
    bool same = stamp == st && !(kind == 'd' && is_html(p));   // an HTML page from before 'D' and 'g': read again, once
    if (same) { out = title; out_kind = kind; out_tags = tags; }
    next();
    return same;
  }
};

struct Listing {
  Strings ignore, side;
  Sink *out;
  size_t budget;     // the profile's sort_budget
  size_t held = 0;   // what the folders being walked hold now, outer ones included
  bool first = true;
  OldTitles *old = nullptr; // titles to reuse
  Sink *titles = nullptr;   // where this list's titles are written for the next one
  const cJSON *names = nullptr; // files saved under a shorter name: saved -> asked (see fit_path); null if none
};

static void walk(const string &dir, const string &rel, Listing &ls);

// Whether an entry is in the list (a folder: whether it is walked). A link put
// in the workspace by hand that leads out of it is not.
static bool listed(bool is_dir, const string &name, const string &r, const string &abs, const Listing &ls) {
  if (name[0] == '.' || matches(r, ls.ignore) || link_out(abs) || kept_by_another(r)) return false;   // another program's folder: not documents
  if (is_dir) return name != "node_modules" && name != "notes" && abs != WWW;
  return readable(name) || is_media(name) || lower(ext_of(name)) == ".epub" || is_word(name) || is_link_file(name);
}
// One document of the list. `changed`, in seconds, is left out when negative (a book's pages carry the book file's).
// `tags`, if any, are those its front matter gives (see read_front).
static void put_doc(Listing &ls, const string &path, const string &group, string title, bool side, bool front, bool links, int64_t changed, const string &book_title,
                    const Strings *tags = nullptr, const epub::Book *about = nullptr, const char *made = nullptr) {
  // A file saved under a shorter name, or a page of such a book, says the path it was given ("asked"), and goes by the
  // name it was given where it would have gone by its file's name.
  string asked;
  const cJSON *n;
  if (ls.names) cJSON_ArrayForEach(n, ls.names) {
    const string saved = n->string ? n->string : "";
    if (saved.empty() || !cJSON_IsString(n) || !(path == saved || starts_with(path, saved + "/"))) continue;
    asked = n->valuestring + path.substr(saved.size());
    if (title == basename_of(path)) title = basename_of(asked);
    break;
  }
  Sink &o = *ls.out;
  o.put(ls.first ? "{\"path\":" : ",{\"path\":");
  ls.first = false;
  o.str(path);
  o.put(",\"group\":");
  o.str(group);
  o.put(",\"title\":");
  o.str(title);
  if (made) { o.put(",\"site\":"); o.str(made); }   // which app's site the page is of (list_entry: "gauntlet"); not "made", which the reader reads as a page of its own (24 November 2026: a Gauntlet page could not be kept)
  if (!book_title.empty()) { o.put(",\"bookTitle\":"); o.str(book_title); } // whose page it is, for wherever the page is named away from its book
  if (about && (!about->author.empty() || !about->year.empty() || !about->publisher.empty() || !about->language.empty() || !about->about.empty())) {
    // What the book says of itself, on its first page only (the rest would say it again): `bookInfo` { author, year,
    // publisher, language, about }, each there only when the book says it.
    o.put(",\"bookInfo\":{");
    bool first = true;
    for (const auto &[k, v] : {std::pair<const char *, const string *>{"author", &about->author}, {"year", &about->year}, {"publisher", &about->publisher}, {"language", &about->language}, {"about", &about->about}}) {
      if (v->empty()) continue;
      o.put(first ? "\"" : ",\""); o.put(k); o.put("\":"); o.str(*v);
      first = false;
    }
    o.put("}");
  }
  o.put(side ? ",\"side\":true" : ",\"side\":false");
  o.put(front ? ",\"front\":true" : ",\"front\":false");
  if (changed >= 0) { char num[32]; std::snprintf(num, sizeof num, ",\"changed\":%lld", static_cast<long long>(changed)); o.put(num); }
  if (links) o.put(",\"links\":true");
  if (!asked.empty()) { o.put(",\"asked\":"); o.str(asked); }
  if (tags && !tags->empty()) {
    o.put(",\"tags\":[");
    for (size_t i = 0; i < tags->size(); i++) { if (i) o.put(","); o.str((*tags)[i]); }
    o.put("]");
  }
  o.put("}");
}
// The pages of a book, as documents, in reading order. Each says when the book's file last changed (`time`): a book
// added or replaced is new as a whole.
static void list_book(const string &abs, const string &rel, Listing &ls, int64_t time) {
  epub::Book book;
  {
    std::vector<zip::Entry> entries;
    if (!zip::list(abs, entries, most_in_memory()) || !epub::open(abs, entries, book, most_in_memory())) return;
  }
  const bool side = matches(rel, ls.side);   // a book's pages are on the side when the book is
  bool said = false;   // the book's details go with its first page listed
  for (const epub::Chapter &c : book.chapters) {
    Strings parts;
    const string path = rel + "/" + c.path;
    if (!is_html(c.path) || !clean_parts(path, parts, true) || join(parts) != path) continue;   // not a page, or not a path the reader could ask for
    put_doc(ls, path, rel, c.title, side, false, false, time, book.title, nullptr, said ? nullptr : &book);
    said = true;
  }
}
static void list_entry(const string &dir, const string &rel, const string &name, bool is_dir, int64_t time, uint64_t size, Listing &ls) {
  string r = rel.empty() ? name : rel + "/" + name, abs = dir + "/" + name;
  if (is_dir) { walk(abs, r, ls); return; }
  const bool doc = readable(name) || is_media(name) || is_word(name);
  if (!doc && lower(ext_of(name)) == ".epub") { list_book(abs, r, ls, time); return; }
  // What needs the start of the file read (a title; whether it holds web addresses) comes from the last list
  // when the file is unchanged.
  string title = name;
  Strings tags;
  char kind = 'd';
  if (is_html(name) || ends_with(name, ".md") || !doc) {
    const int64_t stamp = time * 1000003LL + static_cast<int64_t>(size);
    if (!ls.old || !ls.old->find(r, stamp, title, kind, tags)) {
      if (doc) { title = title_of(abs, name, &tags); kind = !is_html(name) ? 'd' : is_bookmarks(abs) ? 'l' : is_gauntlet(abs) ? 'g' : 'D'; }
      else { title = name; kind = has_addresses(abs) ? 'l' : 'n'; }
    }
    if (ls.titles) {
      char head[32];
      std::snprintf(head, sizeof head, "%llx\t", static_cast<unsigned long long>(stamp));
      ls.titles->put(head);
      string line = escape_line(r) + "\t" + kind + "\t" + escape_line(title);
      if (!tags.empty()) {
        string all;
        for (const string &t : tags) all += (all.empty() ? "" : "\n") + t;
        line += "\t" + escape_line(all);
      }
      line += "\n";
      ls.titles->put(line.data(), line.size());
    }
    if (kind == 'n') return;
  }
  put_doc(ls, r, rel, title, matches(r, ls.side), doc && r == FRONT, kind == 'l', time, "", &tags, nullptr, kind == 'g' ? "gauntlet" : nullptr);
}

// Some of one folder's names, held compactly: one buffer of entries ("d" or
// "f", the file's time and size, the name, a 0 byte) and an offset per entry. A vector rather than a
// string because its reserve() allocates exactly what is asked (a string's may
// double), which is what keeps the budget a budget.
struct Names {
  std::vector<char> text;
  std::vector<uint32_t> at;
  static const size_t HEAD = 1 + sizeof(int64_t) + sizeof(uint64_t);
  std::string_view name(size_t i) const { return std::string_view(text.data() + at[i] + HEAD); }
  bool is_dir(size_t i) const { return text[at[i]] == 'd'; }
  int64_t time(size_t i) const { int64_t v; std::memcpy(&v, text.data() + at[i] + 1, sizeof v); return v; }
  uint64_t size(size_t i) const { uint64_t v; std::memcpy(&v, text.data() + at[i] + 1 + sizeof(int64_t), sizeof v); return v; }
  size_t bytes() const { return text.capacity() + at.capacity() * sizeof(uint32_t); }
  // Room for one more name of `len` bytes within `budget` (0: no limit), less
  // what is `held` elsewhere. Two names always fit, so a pass always gets somewhere.
  bool room(size_t len, size_t budget, size_t held) {
    size_t need_t = text.size() + HEAD + len + 1, need_a = at.size() + 1;
    size_t cap_t = text.capacity() >= need_t ? text.capacity() : std::max(need_t, text.capacity() + text.capacity() / 2);
    size_t cap_a = at.capacity() >= need_a ? at.capacity() : std::max(need_a, at.capacity() + at.capacity() / 2);
    if (budget && at.size() >= 2 && held + cap_t + cap_a * sizeof(uint32_t) > budget) return false;
    text.reserve(cap_t);
    at.reserve(cap_a);
    return true;
  }
  void add(bool dir, int64_t time, uint64_t size, const string &name) {
    at.push_back(static_cast<uint32_t>(text.size()));
    text.push_back(dir ? 'd' : 'f');
    const char *raw = reinterpret_cast<const char *>(&time);
    text.insert(text.end(), raw, raw + sizeof time);
    raw = reinterpret_cast<const char *>(&size);
    text.insert(text.end(), raw, raw + sizeof size);
    text.insert(text.end(), name.begin(), name.end());
    text.push_back('\0');
  }
  void sort() { std::sort(at.begin(), at.end(), [&](uint32_t x, uint32_t y) { return name_less(text.data() + x + HEAD, text.data() + y + HEAD); }); }
  // Keep the first `n` (by name, after sort()), moving them down in place.
  void keep_first(size_t n) {
    at.resize(n);
    std::sort(at.begin(), at.end());
    size_t w = 0;
    for (uint32_t &x : at) {
      size_t len = HEAD + std::strlen(text.data() + x + HEAD) + 1;
      std::memmove(text.data() + w, text.data() + x, len);
      x = static_cast<uint32_t>(w);
      w += len;
    }
    text.resize(w);
    sort();
  }
};

// One folder, in name order, each folder inside walked in its place. When the
// folder has more names than the budget leaves room for (tens of thousands of
// pictures), it is read more than once: each pass keeps the lowest names it can
// hold, after those already listed, and lists them.
static void walk(const string &dir, const string &rel, Listing &ls) {
  if (depth_of(rel) > profile.max_depth) { too_deep(rel); return; }
  Names b;
  string after;       // the last name listed by an earlier pass
  bool more = true, first_pass = true;
  while (more) {
    string below;     // names from here on are left to the next pass
    more = false;
    b.text.clear();
    b.at.clear();
    fs::each(dir, [&](const fs::Entry &e) {
      string name = e.name;
      if ((!first_pass && !name_less(after, name)) || (more && !name_less(name, below))) return;
      if (!listed(e.dir, name, rel.empty() ? name : rel + "/" + name, dir + "/" + name, ls)) return;
      while (!b.room(name.size(), ls.budget, ls.held)) {
        // Full: keep the lower half; the rest, from the first name let go, waits for the next pass.
        b.sort();
        size_t keep = b.at.size() / 2;
        below = string(b.name(keep));
        more = true;
        b.keep_first(keep);
        if (!name_less(name, below)) return;
      }
      b.add(e.dir, e.time, e.size, name);
    });
    b.sort();
    const size_t mine = b.bytes();
    ls.held += mine;
    bool let_go = false;
    for (size_t i = 0; i < b.at.size(); i++) {
      string name(b.name(i));
      // A folder inside one that holds most of the budget: let this folder's
      // names go while that one is walked, so it has room of its own, then read
      // on from it.
      if (b.is_dir(i) && ls.budget && mine > ls.budget / 2) {
        ls.held -= mine;
        std::vector<char>().swap(b.text);
        std::vector<uint32_t>().swap(b.at);
        let_go = true;
        list_entry(dir, rel, name, true, 0, 0, ls);
        after = name;
        more = true;
        break;
      }
      list_entry(dir, rel, name, b.is_dir(i), b.time(i), b.size(i), ls);
    }
    if (!let_go) {
      ls.held -= mine;
      if (more) after = string(b.name(b.at.size() - 1));
    }
    first_pass = false;
  }
}

// The entries of a folder, for search and for a folder's file list: in name order when its names fit in the sort budget
// (shared with the folders it is inside, which are held while it is gone through), and otherwise in the order the disk
// keeps them, so that no folder's names are ever all held, however many there are.
template <class Fn>
static void each_entry(const string &dir, Fn &&fn) {
  static thread_local size_t held = 0;   // what the folders being gone through on this thread hold
  struct One { string name; bool dir; uint64_t size; int64_t time; };
  std::vector<One> all;
  size_t names = 0;
  bool fits = true;
  // What the names would take with the list grown once more (a vector may double): counted before each is added.
  auto cost = [&](size_t more) { return held + names + more + 2 * (all.size() + 1) * sizeof(One); };
  fs::each(dir, [&](const fs::Entry &e) {
    if (!fits) return;
    const size_t len = std::strlen(e.name) + 1;
    if (profile.sort_budget && cost(len) > profile.sort_budget) { fits = false; std::vector<One>().swap(all); return; }
    names += len;
    all.push_back({e.name, e.dir, e.size, e.time});
  });
  if (!fits) { fs::each(dir, [&](const fs::Entry &e) { fn(string(e.name), e.dir, e.size, e.time); }); return; }
  std::sort(all.begin(), all.end(), [](const One &x, const One &y) { return natural_less(x.name, y.name); });
  struct Hold { size_t &h; size_t n; ~Hold() { h -= n; } } hold{held, names + all.capacity() * sizeof(One)};
  held += hold.n;
  for (const One &o : all) fn(o.name, o.dir, o.size, o.time);
}

// Every file under a folder, with its size and when it was last changed. A device that
// holds the folder these came from works out from this what it has that is new or
// changed, and sends only that (see "update" in the reader). Hidden names and
// node_modules are left out, as an upload leaves them out. Written out as it is
// found, like the document list, with the name each was given if it was saved under
// a shorter one (`names`, see fit_path).
// `hide`, if given, says which files are left out (what is locked for the device asking).
static void walk_files(const string &dir, const string &rel, const cJSON *names, Sink &out, bool &first, const std::function<bool(const string &)> &hide = {}) {
  if (depth_of(rel) > profile.max_depth) { too_deep(rel); return; }
  each_entry(dir, [&](const string &name, bool is_dir, uint64_t size, int64_t time) {
    if (name[0] == '.' || name == "node_modules") return;
    const string r = rel + "/" + name, abs = dir + "/" + name;
    if (link_out(abs)) return;
    if (is_dir) { if (abs != WWW) walk_files(abs, r, names, out, first, hide); return; }
    if (hide && hide(r)) return;
    out.put(first ? "{\"path\":" : ",{\"path\":");
    first = false;
    out.str(r);
    char num[64];
    std::snprintf(num, sizeof num, ",\"size\":%llu,\"changed\":%lld", static_cast<unsigned long long>(size), static_cast<long long>(time));
    out.put(num);
    // When it was made on this disk (for an upload: when it arrived), where the system keeps it (fs::born).
    if (const int64_t made = fs::born(abs); made > 0) { std::snprintf(num, sizeof num, ",\"added\":%lld", static_cast<long long>(made)); out.put(num); }
    const string asked = str_of(names, r.c_str());
    if (!asked.empty()) { out.put(",\"asked\":"); out.str(asked); }
    out.put("}");
  });
}

// ---- notes --------------------------------------------------------------------------

static cJSON *read_notes(bool &intact) {
  cJSON *notes = read_kept(ROOT + "/notes/notes.json", intact);
  if (notes && !cJSON_IsArray(notes)) intact = false;
  if (!cJSON_IsArray(notes)) { cJSON_Delete(notes); notes = cJSON_CreateArray(); }
  return notes;
}
// Before the notes or the settings are written, what the file held is kept beside it, under a hidden name the list,
// the watcher and /raw/ all leave alone: the version just before this write (".notes.prev.json"), and for the notes,
// the first version of each of the last seven days (".notes.2026-10-09.json"). A change that went wrong (a tool
// writing into the file, a hand edit, a device sending something odd) is undone by copying one of them back.
// The copies are made a piece at a time, never a second whole notes file in memory.
static string now_iso();
static void keep_earlier(const string &file, const string &name, bool daily) {
  if (!is_file(file)) return;
  const string dir = dirname_of(file);
  copy_file(file, dir + "/." + name + ".prev.json");
  if (!daily) return;
  const string day = now_iso().substr(0, 10), copy = dir + "/." + name + "." + day + ".json";
  if (is_file(copy)) return;
  copy_file(file, copy);
  Strings days;
  if (DIR *d = ::opendir(dir.c_str())) {
    while (dirent *e = ::readdir(d)) {
      const string n = e->d_name;
      if (n.size() == name.size() + 17 && starts_with(n, "." + name + ".") && ends_with(n, ".json") && std::isdigit(static_cast<unsigned char>(n[name.size() + 2]))) days.push_back(n);
    }
    ::closedir(d);
  }
  std::sort(days.begin(), days.end());
  for (size_t i = 0; i + 7 < days.size(); i++) remove_file(dir + "/" + days[i]);
}
static bool write_notes(const cJSON *notes) {
  keep_earlier(ROOT + "/notes/notes.json", "notes", true);
  return write_json(ROOT + "/notes/notes.json", notes);
}
static bool move_tags_out(cJSON *settings);
static std::atomic<unsigned long long> settings_gen{0};   // one more at each write of hub.json or of the tags
// Every write of the settings counts one more "rev" (21 November 2026): a device says which it last saw ("base") when it
// sends a list, and a list changed on the hub since then is refused (409) rather than written over (see "revs", below).
static bool write_settings(cJSON *settings) {
  if (!move_tags_out(settings)) return false;
  const cJSON *rev = cJSON_GetObjectItemCaseSensitive(settings, "rev");
  const double next = (cJSON_IsNumber(rev) && rev->valuedouble >= 0 ? std::floor(rev->valuedouble) : 0) + 1;
  cJSON_DeleteItemFromObjectCaseSensitive(settings, "rev");
  cJSON_AddNumberToObject(settings, "rev", next);
  keep_earlier(ROOT + "/hub.json", "hub", false);
  settings_gen++;
  return write_json(ROOT + "/hub.json", settings);
}
// The "rev" the next write of the settings will have.
static double next_rev(const cJSON *settings) {
  const cJSON *rev = cJSON_GetObjectItemCaseSensitive(settings, "rev");
  return (cJSON_IsNumber(rev) && rev->valuedouble >= 0 ? std::floor(rev->valuedouble) : 0) + 1;
}
// The rev at which a list ("tags", "collections", "sheets") was last changed: hub.json's "revs". 0 for one never
// changed since revs were kept.
static double list_rev(const cJSON *settings, const char *list) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive(cJSON_GetObjectItemCaseSensitive(settings, "revs"), list);
  return cJSON_IsNumber(v) && v->valuedouble >= 0 ? v->valuedouble : 0;
}
// The list is written by this write of the settings: its rev is that write's.
static void list_changed(cJSON *settings, const char *list) {
  cJSON *revs = cJSON_GetObjectItemCaseSensitive(settings, "revs");
  if (!cJSON_IsObject(revs)) { cJSON_DeleteItemFromObjectCaseSensitive(settings, "revs"); revs = cJSON_AddObjectToObject(settings, "revs"); }
  cJSON_DeleteItemFromObjectCaseSensitive(revs, list);
  cJSON_AddNumberToObject(revs, list, next_rev(settings));
}

// ---- tags, in a file of their own (21 November 2026; ORGANIZATION.md, step 2) ------------------------------------
// The tags were a list in hub.json, read whole with the rest of the settings for every request that needs any of them
// (the document list among those): 10,000 items under tags took a request past 7 MB, over the Raspberry Pi's ceiling.
// So they are kept in .hub.tags.json beside hub.json, one tag a line inside a JSON array ("[", a tag per line each
// but the last ending in ",", "]"), and read a tag at a time: an answer copies them line by line, a change rewrites the
// file line by line. What a request holds is one tag (at most 2000 items), whatever the number of tags.
// hub.json keeps what says how they changed: "rev", "revs" (above) and "tagLog" (records of renames, removals and
// items taken out, for a device that was out of reach to apply to what it still has; the reader's js/tags.js).
// No limit on how many tags there are or what a tag holds (24 November 2026, asked: "dont want any limits on tags
// especially since theyre folders now"): each is read and written a tag at a time, so what a request holds is one tag;
// a tag larger than a request's body is sent in parts (POST /api/tags' "add"). Only a request's bytes are bounded.
static const int TAG_LOG_MOST = 1000;
static const size_t TAG_NAME_MOST = 160, TAGS_BODY_MOST = 512u << 10;
static bool plain_text(const cJSON *v, size_t most) {
  if (!cJSON_IsString(v) || !v->valuestring) return false;
  const string t = v->valuestring;
  return !t.empty() && t.size() <= most && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; });
}

// ---- rules (a sheet's, and a collection's rule and exclusion) -------------------------------------------------------
// A rule as a page sent it, cleaned (13 November 2026 for sheets; 21 November 2026 for collections, ORGANIZATION.md,
// step 3: one rule language, the reader's js/rules.js). Every part optional, each left out when empty: "where"
// (targets as a collection's items are, up to 1000 bytes), up to 50 of each list; "days" (the last so many, 1 to 36500)
// or "since" (a time); "words" (text, up to 200 bytes). For a sheet ("notes"): "types" (highlight type ids) and "kinds"
// ("note", "highlight") and, since 22 November 2026 (ORGANIZATION.md, step 7), "clips" (true: clips shown as passages). For a collection: "tags" (tag names, text up to 160 bytes, each once in lower case), "kinds"
// (Kind ids: 1 to 20 small letters) and "untagged" (true). Data, never code: the server reads nothing in it beyond this.
// A tag's name as a list of a collection gives it: any "#" before it is not part of it (as the reader's cleanName).
static string unhash(const char *t) { string s = t ? t : ""; size_t at = s.find_first_not_of('#'); return at == string::npos ? "" : s.substr(at); }
static cJSON *clean_rule(const cJSON *rule, bool notes) {
  cJSON *r = cJSON_CreateObject();
  if (!cJSON_IsObject(rule)) return r;
  const auto is_id = [](const cJSON *v) {
    if (!cJSON_IsString(v) || !v->valuestring) return false;
    const string t = v->valuestring;
    return !t.empty() && t.size() <= 40 && std::all_of(t.begin(), t.end(), [](unsigned char ch) { return std::isalnum(ch) || ch == '_' || ch == '-'; });
  };
  const auto kind_id = [](const cJSON *v) {
    if (!cJSON_IsString(v) || !v->valuestring) return false;
    const string t = v->valuestring;
    return !t.empty() && t.size() <= 20 && std::all_of(t.begin(), t.end(), [](unsigned char ch) { return ch >= 'a' && ch <= 'z'; });
  };
  const std::vector<const char *> keys = notes ? std::vector<const char *>{"types", "kinds", "where"} : std::vector<const char *>{"tags", "kinds", "where"};
  for (const char *key : keys) {
    const cJSON *list = cJSON_GetObjectItemCaseSensitive(rule, key), *v;
    if (!cJSON_IsArray(list)) continue;
    cJSON *out = cJSON_CreateArray();
    std::set<string> seen;
    int n = 0;
    cJSON_ArrayForEach(v, list) {
      if (n >= 50) break;
      const string k = key;
      bool ok = k == "types" ? is_id(v)
              : k == "where" ? plain_text(v, 1000)
              : k == "tags" ? plain_text(v, TAG_NAME_MOST)
              : notes ? cJSON_IsString(v) && v->valuestring && (!strcmp(v->valuestring, "note") || !strcmp(v->valuestring, "highlight"))
              : kind_id(v);
      const string value = k == "tags" ? unhash(v->valuestring) : string(v->valuestring);
      if (!ok || value.empty() || !seen.insert(k == "tags" ? lower(value) : value).second) continue;
      cJSON_AddItemToArray(out, cJSON_CreateString(value.c_str()));
      n++;
    }
    if (n) cJSON_AddItemToObject(r, key, out); else cJSON_Delete(out);
  }
  if (!notes && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(rule, "untagged"))) cJSON_AddBoolToObject(r, "untagged", true);
  if (notes && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(rule, "clips"))) cJSON_AddBoolToObject(r, "clips", true);   // Focus Aid's clips shown as passages (step 7)
  if (notes && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(rule, "memos"))) cJSON_AddBoolToObject(r, "memos", true);   // voice memos shown as passages that play (5 December 2026)
  const cJSON *days = cJSON_GetObjectItemCaseSensitive(rule, "days"), *since = cJSON_GetObjectItemCaseSensitive(rule, "since"), *words = cJSON_GetObjectItemCaseSensitive(rule, "words");
  if (cJSON_IsNumber(days) && days->valuedouble >= 1 && days->valuedouble <= 36500) cJSON_AddNumberToObject(r, "days", static_cast<double>(static_cast<long>(days->valuedouble)));
  else if (cJSON_IsNumber(since) && since->valuedouble >= 0) cJSON_AddNumberToObject(r, "since", since->valuedouble);
  if (plain_text(words, 200)) cJSON_AddStringToObject(r, "words", words->valuestring);
  return r;
}

// A tag as a page sent it, cleaned: its name (text without control characters, up to 160 bytes: up to four levels
// joined by ":"), when it was last added to, and its items, each what it is called and the address of what it is, and
// when it was put there; every item it has. Null when it is not a tag.
static cJSON *clean_tag(const cJSON *grp) {
  const cJSON *tag = cJSON_GetObjectItemCaseSensitive(grp, "tag"), *items = cJSON_GetObjectItemCaseSensitive(grp, "items"), *ts = cJSON_GetObjectItemCaseSensitive(grp, "ts");
  if (!plain_text(tag, TAG_NAME_MOST) || !cJSON_IsArray(items)) return nullptr;
  cJSON *o = cJSON_CreateObject(), *list = cJSON_CreateArray();
  cJSON_AddStringToObject(o, "tag", tag->valuestring);
  if (cJSON_IsNumber(ts) && ts->valuedouble >= 0) cJSON_AddNumberToObject(o, "ts", ts->valuedouble);
  int n = 0;
  const cJSON *it;
  cJSON_ArrayForEach(it, items) {
    const cJSON *label = cJSON_GetObjectItemCaseSensitive(it, "label"), *target = cJSON_GetObjectItemCaseSensitive(it, "target"), *its = cJSON_GetObjectItemCaseSensitive(it, "ts");
    if (!plain_text(target, 1000)) continue;
    cJSON *x = cJSON_CreateObject();
    cJSON_AddStringToObject(x, "label", plain_text(label, 200) ? label->valuestring : "");
    cJSON_AddStringToObject(x, "target", target->valuestring);
    // When it was put under the tag (19 November 2026): the reader orders an open tag's marks by it.
    if (cJSON_IsNumber(its) && its->valuedouble >= 0) cJSON_AddNumberToObject(x, "ts", its->valuedouble);
    cJSON_AddItemToArray(list, x);
    n++;
  }
  cJSON_AddItemToObject(o, "items", list);
  return o;
}
// How a tag is matched: its name in lower case (the reader compares so).
static string tag_key(const cJSON *tag) { return lower(str_of(tag, "tag")); }
static double tag_rev(const cJSON *tag) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(tag, "rev"); return cJSON_IsNumber(v) ? v->valuedouble : 0; }
// Each stored tag, one at a time: `each(tag, line)` with the tag parsed and its line as stored (no "," after it), from
// the tags' file or, while there is none, hub.json's "tags" (or "groups"). False if the file cannot be read as tags,
// one line at a time (damaged: it is then never written over), or if `each` said to stop.
static bool each_stored_tag(const cJSON *settings, const std::function<bool(const cJSON *, const string &)> &each, bool *damaged_file = nullptr) {
  if (damaged_file) *damaged_file = false;
  if (!is_file(tags_file())) {
    const cJSON *list = cJSON_GetObjectItemCaseSensitive(settings, "tags");
    if (!cJSON_IsArray(list)) list = cJSON_GetObjectItemCaseSensitive(settings, "groups");
    const cJSON *t;
    cJSON_ArrayForEach(t, list) if (cJSON_IsObject(t) && !each(t, dump(t))) return false;
    return true;
  }
  FILE *f = std::fopen(tags_file().c_str(), "rb");
  if (!f) { if (damaged_file) *damaged_file = true; return false; }
  string line;
  bool ok = true, opened = false, closed = false;
  for (;;) {
    line.clear();
    int c;
    while ((c = std::fgetc(f)) != EOF && c != '\n') line += static_cast<char>(c);
    const bool end = c == EOF;
    string t = trim(line);
    if (!t.empty() && t.back() == ',') { t.pop_back(); t = trim(t); }
    if (t.empty()) { if (end) break; continue; }
    if (!opened) { if (t != "[") { ok = false; break; } opened = true; }
    else if (t == "]") closed = true;
    else if (closed) { ok = false; break; }
    else {
      Json tag(cJSON_Parse(t.c_str()));
      if (!cJSON_IsObject(tag.p)) { ok = false; break; }
      if (!each(tag.p, t)) { std::fclose(f); return false; }
    }
    if (end) break;
  }
  std::fclose(f);
  if (!ok || (opened && !closed)) { if (damaged_file) *damaged_file = true; return false; }
  return true;
}
static bool tags_damaged() {
  if (!is_file(tags_file())) return false;
  bool bad = false;
  each_stored_tag(nullptr, [](const cJSON *, const string &) { return true; }, &bad);
  return bad;
}
// Writing the tags' file: begun beside it under a temporary name, a line per tag, and put in its place by finish().
struct TagWriter {
  string tmp = tags_file() + ".tmp";
  FILE *f = nullptr;
  bool ok = true, first = true;
  int tags = 0, items = 0;
  TagWriter() { make_dirs(dirname_of(tmp)); f = std::fopen(tmp.c_str(), "wb"); ok = f && std::fputs("[\n", f) >= 0; }
  ~TagWriter() { if (f) { std::fclose(f); ::unlink(tmp.c_str()); } }
  void line(const string &text, int n_items) {
    if (!f) return;
    ok = (first || std::fputs(",\n", f) >= 0) && std::fwrite(text.data(), 1, text.size(), f) == text.size() && ok;
    first = false;
    tags++;
    items += n_items;
  }
  bool finish() {
    if (!f) return false;
    ok = std::fputs("\n]\n", f) >= 0 && ok;
    ok = std::fclose(f) == 0 && ok;
    f = nullptr;
    if (!ok) { ::unlink(tmp.c_str()); return false; }
    uint64_t before = 0, after = 0;
    fs::file_size(tags_file(), before);
    fs::file_size(tmp, after);
    keep_earlier(tags_file(), "hub.tags", false);
    settings_gen++;
    if (!secure::replace(tmp, tags_file())) { ::unlink(tmp.c_str()); return false; }
    changed(tags_file(), static_cast<long long>(after) - static_cast<long long>(before));
    return true;
  }
};
// Tags still in hub.json (written before 21 November 2026) go to their own file at the settings' next write, each
// with the rev of that write; a copy left in hub.json beside the file is dropped.
static bool move_tags_out(cJSON *settings) {
  const bool there = cJSON_GetObjectItemCaseSensitive(settings, "tags") || cJSON_GetObjectItemCaseSensitive(settings, "groups");
  if (!there) return true;
  if (!is_file(tags_file())) {
    TagWriter w;
    const double rev = next_rev(settings);
    each_stored_tag(settings, [&](const cJSON *t, const string &) {
      Json clean(clean_tag(t));
      if (!clean.p) return true;
      cJSON_AddNumberToObject(clean.p, "rev", rev);
      w.line(dump(clean.p), cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(clean.p, "items")));
      return true;
    });
    if (!w.finish()) return false;
    list_changed(settings, "tags");
  }
  cJSON_DeleteItemFromObjectCaseSensitive(settings, "tags");
  cJSON_DeleteItemFromObjectCaseSensitive(settings, "groups");
  return true;
}
// A record of what was done to the tags, cleaned: { "op": "rename", "from", "to", "ts" }, { "op": "delete", "tag",
// "ts" } or { "op": "out", "tag", "target", "ts" } (one item taken out from under a tag, a file under a folder the tag
// holds among them). Null when it is none of these.
static cJSON *clean_tag_record(const cJSON *r) {
  const string op = str_of(r, "op");
  const cJSON *ts = cJSON_GetObjectItemCaseSensitive(r, "ts");
  if (!cJSON_IsNumber(ts) || ts->valuedouble < 0) return nullptr;
  cJSON *o = cJSON_CreateObject();
  cJSON_AddStringToObject(o, "op", op.c_str());
  bool ok = false;
  if (op == "rename") {
    const cJSON *from = cJSON_GetObjectItemCaseSensitive(r, "from"), *to = cJSON_GetObjectItemCaseSensitive(r, "to");
    if ((ok = plain_text(from, TAG_NAME_MOST) && plain_text(to, TAG_NAME_MOST))) { cJSON_AddStringToObject(o, "from", from->valuestring); cJSON_AddStringToObject(o, "to", to->valuestring); }
  } else if (op == "delete" || op == "out") {
    const cJSON *tag = cJSON_GetObjectItemCaseSensitive(r, "tag"), *target = cJSON_GetObjectItemCaseSensitive(r, "target");
    if ((ok = plain_text(tag, TAG_NAME_MOST) && (op == "delete" || plain_text(target, 1000)))) {
      cJSON_AddStringToObject(o, "tag", tag->valuestring);
      if (op == "out") cJSON_AddStringToObject(o, "target", target->valuestring);
    }
  }
  if (!ok) { cJSON_Delete(o); return nullptr; }
  cJSON_AddNumberToObject(o, "ts", ts->valuedouble);
  return o;
}
// Records added to hub.json's "tagLog", each once, the oldest dropped past 1000. True if any was new.
static bool add_tag_records(cJSON *settings, const cJSON *records, std::vector<std::pair<string, string>> *renamed = nullptr) {
  if (!cJSON_IsArray(records)) return false;
  cJSON *log = cJSON_GetObjectItemCaseSensitive(settings, "tagLog");
  if (!cJSON_IsArray(log)) { cJSON_DeleteItemFromObjectCaseSensitive(settings, "tagLog"); log = cJSON_AddArrayToObject(settings, "tagLog"); }
  bool added = false;
  int seen = 0;
  const cJSON *r;
  cJSON_ArrayForEach(r, records) {
    if (++seen > TAG_LOG_MOST) break;
    cJSON *clean = clean_tag_record(r);
    if (!clean) continue;
    bool had = false;
    const cJSON *x;
    cJSON_ArrayForEach(x, log) if (cJSON_Compare(x, clean, true)) { had = true; break; }
    if (had) { cJSON_Delete(clean); continue; }
    if (renamed && str_of(clean, "op") == "rename") renamed->push_back({str_of(clean, "from"), str_of(clean, "to")});   // new ones only: a record sent again moves nothing
    cJSON_AddItemToArray(log, clean);
    added = true;
  }
  while (cJSON_GetArraySize(log) > TAG_LOG_MOST) cJSON_DeleteItemFromArray(log, 0);
  return added;
}
// A short sum of a tag's content (its name, ts and items, not its rev), to tell whether a whole list sent changed it.
static unsigned long long tag_sum(const cJSON *tag) {
  Json copy(cJSON_Duplicate(tag, true));
  cJSON_DeleteItemFromObjectCaseSensitive(copy.p, "rev");
  unsigned long long h = 1469598103934665603ULL;
  for (unsigned char ch : dump(copy.p)) h = (h ^ ch) * 1099511628211ULL;
  return h;
}

static string new_id() {
  static const char digits[] = "0123456789abcdefghijklmnopqrstuvwxyz";
  auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::system_clock::now().time_since_epoch()).count();
  string id;
  for (auto v = static_cast<unsigned long long>(ms); v > 0; v /= 36) id.insert(id.begin(), digits[v % 36]);
  unsigned char r[4] = {0};
  secure::random_bytes(r, sizeof r);
  for (unsigned char c : r) id += digits[c % 36];
  return id;
}
static string now_iso() {
  auto now = std::chrono::system_clock::now();
  std::time_t t = std::chrono::system_clock::to_time_t(now);
  auto ms = std::chrono::duration_cast<std::chrono::milliseconds>(now.time_since_epoch()).count() % 1000;
  std::tm tm{};
  sys::utc(t, tm);
  char buf[80]; // room for any int the compiler can imagine in each field (-Wformat-truncation)
  std::snprintf(buf, sizeof buf, "%04d-%02d-%02dT%02d:%02d:%02d.%03dZ", tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec, static_cast<int>(ms));
  return buf;
}

// ---- who is asking: host names, paired devices -----------------------------------------
// See ../API.md, "Security". State lives in STATE/devices.json; only a hash of
// each device's token is kept, so the file alone lets nobody in.

static bool pair_local = false;        // even this machine's own browser must pair
static bool tls_on = false;
static Strings extra_hosts;
static string bind_host = "127.0.0.1";

#ifdef __APPLE__
// The name other devices find this Mac by on the local network (the one in
// System Settings > Sharing), which is often not its host name. Asked for once.
static const string &mac_local_name() {
  static const string name = [] {
    string out;
    if (FILE *f = ::popen("/usr/sbin/scutil --get LocalHostName 2>/dev/null", "r")) {
      char buf[256] = {0};
      if (std::fgets(buf, sizeof buf, f)) out = lower(trim(buf));
      ::pclose(f);
    }
    return !out.empty() && out.find_first_not_of("abcdefghijklmnopqrstuvwxyz0123456789-") == string::npos ? out + ".local" : string();
  }();
  return name;
}
#endif
// Every name this machine answers to. A request naming any other host is
// refused: that is what stops a website from pointing its own name at this
// address and being treated as "the same site" (DNS rebinding).
static Strings host_names() {
  Strings out = {"localhost", "127.0.0.1", HUB_NAME};
  if (string h = lower(sys::host_name()); !h.empty()) {
    out.push_back(h);
    if (!ends_with(h, ".local") && h.find('.') == string::npos) out.push_back(h + ".local");
  }
#ifdef __APPLE__
  if (!mac_local_name().empty()) out.push_back(mac_local_name());
#endif
  for (const string &a : sys::ipv4_addresses()) out.push_back(a);
  if (bind_host != "0.0.0.0") out.push_back(bind_host);
  for (const string &h : extra_hosts) out.push_back(lower(h));
  std::sort(out.begin(), out.end());
  out.erase(std::unique(out.begin(), out.end()), out.end());
  return out;
}
static std::mutex hosts_lock;
static std::set<string> hosts;
static bool known_host(const string &header) {
  string h = lower(header);
  if (!h.empty() && h[0] == '[') h = h.substr(0, h.find(']') + 1);
  else h = h.substr(0, h.rfind(':') == string::npos ? h.size() : h.rfind(':'));
  if (h.empty()) return false;
  if (h == "[::1]") return true;
  std::lock_guard<std::mutex> g(hosts_lock);
  if (hosts.count(h)) return true;
  // The address may have changed since start-up (a new Wi-Fi network): look again.
  Strings now = host_names();
  hosts = std::set<string>(now.begin(), now.end());
  return hosts.count(h) != 0;
}

struct Device { string id, name, hash, created, seen, reader; };   // reader: the X-Hub-Reader it last sent (ORGANIZATION.md, step 5)
static std::mutex auth_lock;
static std::vector<Device> devices;
static string pair_code;                       // the code a new device must type, if one is on offer
static http::Clock::time_point pair_until;
static int pair_fails = 0;
static int pair_fails_away = 0;                 // wrong codes from pages of other sites, counted apart (see /api/pair)

static void load_devices() {
  string text;
  const string path = STATE + "/devices.json";
  const bool readable = secure::slurp(path, text);
  Json file(readable ? cJSON_Parse(text.c_str()) : nullptr);
  const cJSON *d;
  cJSON_ArrayForEach(d, cJSON_GetObjectItemCaseSensitive(file.p, "devices")) {
    Device dev{str_of(d, "id"), str_of(d, "name"), str_of(d, "hash"), str_of(d, "created"), str_of(d, "seen"), str_of(d, "reader")};
    if (!dev.id.empty() && dev.hash.size() == 64) devices.push_back(dev);
  }
}
static bool save_devices() {
  Json file(cJSON_CreateObject());
  cJSON *arr = cJSON_AddArrayToObject(file.p, "devices");
  for (const Device &d : devices) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "id", d.id.c_str());
    cJSON_AddStringToObject(o, "name", d.name.c_str());
    cJSON_AddStringToObject(o, "hash", d.hash.c_str());
    cJSON_AddStringToObject(o, "created", d.created.c_str());
    cJSON_AddStringToObject(o, "seen", d.seen.c_str());
    if (!d.reader.empty()) cJSON_AddStringToObject(o, "reader", d.reader.c_str());
    cJSON_AddItemToArray(arr, o);
  }
  return secure::spit(STATE + "/devices.json", dump(file.p, true) + "\n", 0600);
}
// Offer a new pairing code for ten minutes. Call with auth_lock held.
static string offer_code(bool announce) {
  pair_code = secure::random_code(8);
  if (pair_code.empty()) { pair_until = http::Clock::now(); return ""; }
  pair_until = http::Clock::now() + std::chrono::minutes(10);
  pair_fails = pair_fails_away = 0;
  if (announce) {
    std::printf("pairing code: %s-%s  (type it on the device you want to add; good for 10 minutes)\n", pair_code.substr(0, 4).c_str(), pair_code.substr(4).c_str());
    std::fflush(stdout);
  }
  return pair_code;
}
void hub_pairing_request() {
  std::lock_guard<std::mutex> g(auth_lock);
  offer_code(true);
}
static string cookie_of(const http::Request &req, const string &name) {
  const string &all = req.header("cookie");
  size_t pos = 0;
  while (pos < all.size()) {
    size_t end = all.find(';', pos);
    if (end == string::npos) end = all.size();
    string pair = trim(all.substr(pos, end - pos));
    if (starts_with(pair, name + "=")) return pair.substr(name.size() + 1);
    pos = end + 1;
  }
  return "";
}
// The id of the paired device that sent this request: "local" for this machine
// itself, "" for a stranger.
// Whether a request comes from a page of another site, going by what the
// browser says (Origin, Sec-Fetch-Site).
static bool cross_site(const http::Request &req) {
  const string &origin = req.header("origin"), &site = req.header("sec-fetch-site");
  if (!origin.empty()) {
    size_t scheme = origin.find("://");
    if (scheme == string::npos || origin.substr(scheme + 3) != req.header("host")) return true;
  }
  return !site.empty() && site != "same-origin" && site != "none";
}
// "http(s)://host[:port]" and nothing more.
static bool plain_origin(const string &o) {
  size_t at = starts_with(o, "https://") ? 8 : starts_with(o, "http://") ? 7 : 0;
  if (!at || o.size() == at) return false;
  // Letters, digits, dots, hyphens, colons and brackets only: the address is
  // written into the page's content policy, where ";" or "," would start a new rule.
  return std::all_of(o.begin() + static_cast<long>(at), o.end(), [](unsigned char c) { return std::isalnum(c) || c == '.' || c == '-' || c == ':' || c == '[' || c == ']'; });
}
// Whether a page of another site is one on a home network, as another hub's reader is: its address is `localhost`, a
// name under `.local`, one of the ranges set aside for private networks (IPv4, or IPv6 fc00::/7 and fe80::/10), or a
// name this hub answers to. Only such a page may try a pairing code (26): a website out on the internet cannot.
static bool home_origin(const string &origin) {
  if (!plain_origin(origin)) return false;
  string host = lower(origin.substr(origin.find("://") + 3));
  if (!host.empty() && host[0] == '[') host = host.substr(0, host.find(']') + 1);
  else host = host.substr(0, host.rfind(':') == string::npos ? host.size() : host.rfind(':'));
  if (host == "[::1]" || secure::under(host, "localhost") || secure::under(host, "local") || secure::home_address(host)) return true;
  if (host.size() > 4 && host[0] == '[' && (host[1] == 'f') && (host[2] == 'c' || host[2] == 'd' || (host[2] == 'e' && std::strchr("89ab", host[3])))) return true;
  return known_host(host);
}
static string bearer_of(const http::Request &req) {
  const string &h = req.header("authorization");
  return starts_with(h, "Bearer ") ? trim(h.substr(7)) : "";
}

// A request from this hub's own page proves itself with its cookie. A reader
// that was loaded from another hub (`cross`) proves itself with the token it
// was given when it paired, sent as "Authorization: Bearer"; for it the cookie
// and being on this machine count for nothing, since any website could cause
// such a request.
static thread_local string renew_cookie;   // set when this request's cookie should be sent again with a fresh year
// The cookie is named for the port (set in main): a browser keeps cookies by host name alone, whatever the port, so two
// hubs on one machine (the hub and a scratch one) would otherwise take each other's cookie; and a browser will not let
// a plain-HTTP hub replace a cookie of the same name that an HTTPS one marked Secure, so pairing with it never held.
// The name from before, "hub_device", is still read, so a device paired then stays paired.
static string COOKIE = "hub_device";
static thread_local const char *auth_failure = "none";
static string device_of(const http::Request &req, bool cross) {
  string cookie = bearer_of(req);
  const bool by_cookie = cookie.empty() && !cross;
  if (by_cookie) cookie = cookie_of(req, COOKIE);
  if (by_cookie && cookie.empty()) cookie = cookie_of(req, "hub_device");
  auth_failure = cookie.empty() ? "missing-credential" : "malformed-credential";
  size_t dot = cookie.find('.');
  if (dot != string::npos) {
    auth_failure = "unknown-device";
    string id = cookie.substr(0, dot), hash = secure::sha256_hex(cookie.substr(dot + 1)), today = now_iso().substr(0, 10);
    std::lock_guard<std::mutex> g(auth_lock);
    for (Device &d : devices) {
      if (d.id != id) continue;
      if (!secure::same(d.hash, hash)) { auth_failure = "token-mismatch"; continue; }
      if (d.seen != today) { d.seen = today; save_devices(); if (by_cookie) renew_cookie = cookie; } // one small write a day; the cookie's year starts again
      return d.id;
    }
  }
  return !cross && req.local && !pair_local ? "local" : "";
}

// Other hubs the reader may also connect to: a name and an address each, set
// from the reader. The page is allowed to talk to these and to nothing else.
struct Hub { string name, url; };
static std::vector<Hub> read_hubs() {
  std::vector<Hub> out;
  string text;
  Json file(secure::slurp(STATE + "/hubs.json", text) ? cJSON_Parse(text.c_str()) : nullptr);
  const cJSON *h;
  cJSON_ArrayForEach(h, cJSON_GetObjectItemCaseSensitive(file.p, "hubs")) {
    Hub hub{str_of(h, "name"), str_of(h, "url")};
    if (has_str(h, "name") && plain_origin(hub.url)) out.push_back(hub);
  }
  return out;
}
static cJSON *hubs_json(const std::vector<Hub> &hubs) {
  cJSON *arr = cJSON_CreateArray();
  for (const Hub &h : hubs) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "name", h.name.c_str());
    cJSON_AddStringToObject(o, "url", h.url.c_str());
    cJSON_AddItemToArray(arr, o);
  }
  return arr;
}
// TAATAP's affirmations, one list shared by every app of the suite (the job app's companion, Time and Money's desktop
// app, this reader): kept in the state folder, like the list of hubs, so it is the same whichever workspace is open.
// Only added and removed, never edited. A removed id is kept with the time it was removed and wins for ever, so an
// app that had not yet heard of the removal cannot bring it back; merging is a union of each, in any order, any number
// of times (SUITE.html, "Syncing"). API.md, "Affirmations".
struct Affirmation { string id, text, created; };
static std::mutex affirm_lock;
static const size_t AFFIRM_ITEMS = 2000, AFFIRM_REMOVED = 10000, AFFIRM_TEXT = 2000;
static bool affirm_id(const string &v) {
  return !v.empty() && v.size() <= 100 && std::all_of(v.begin(), v.end(), [](unsigned char c) { return std::isalnum(c) || c == '.' || c == '_' || c == ':' || c == '-'; });
}
static bool affirm_time(const string &v) {
  if (v.size() < 11 || v.size() > 40 || v[4] != '-' || v[7] != '-' || v[10] != 'T') return false;
  for (int i : {0, 1, 2, 3, 5, 6, 8, 9}) if (!std::isdigit(static_cast<unsigned char>(v[i]))) return false;
  return std::all_of(v.begin(), v.end(), [](unsigned char c) { return c > 32 && c < 127; });
}
// Not empty, no control characters but newline and tab, at most 2000 UTF-16 units (as the apps count, in JavaScript).
static bool affirm_text(const string &v) {
  size_t units = 0;
  bool seen = false;
  for (unsigned char c : v) {
    if ((c < 32 && c != '\n' && c != '\t') || c == 127) return false;
    if ((c & 0xC0) != 0x80) units += c >= 0xF0 ? 2 : 1;
    if (!std::isspace(c)) seen = true;
  }
  return seen && units <= AFFIRM_TEXT;
}
// `intact` is false for a file there that cannot be read: it is then neither shown as empty nor written over.
static void read_affirmations(std::map<string, Affirmation> &items, std::map<string, string> &removed, bool &intact) {
  string text;
  intact = true;
  if (!secure::slurp(STATE + "/affirmations.json", text)) return;
  Json file(cJSON_Parse(text.c_str()));
  if (!cJSON_IsObject(file.p)) { intact = false; return; }
  const cJSON *e;
  cJSON_ArrayForEach(e, cJSON_GetObjectItemCaseSensitive(file.p, "removed")) {
    const string id = str_of(e, "id"), at = str_of(e, "at");
    if (affirm_id(id) && affirm_time(at)) removed[id] = at;
  }
  cJSON_ArrayForEach(e, cJSON_GetObjectItemCaseSensitive(file.p, "items")) {
    Affirmation a{str_of(e, "id"), str_of(e, "text"), str_of(e, "createdAt")};
    if (affirm_id(a.id) && affirm_text(a.text) && affirm_time(a.created) && !removed.count(a.id)) items[a.id] = a;
  }
}
// Merges what was sent into what is kept; true if anything changed. Each kind is a union: an id removed is taken out
// of the items; the earliest time it was removed is kept; for one id sent twice with different words (no app does
// that) the earlier, then the smaller, wins, so the order things arrive in never matters.
static bool merge_affirmations(std::map<string, Affirmation> &items, std::map<string, string> &removed, const cJSON *body) {
  bool changed = false;
  const cJSON *e;
  size_t seen = 0;
  cJSON_ArrayForEach(e, cJSON_GetObjectItemCaseSensitive(body, "removed")) {
    if (++seen > AFFIRM_REMOVED) break;
    const string id = str_of(e, "id"), at = str_of(e, "at");
    if (!affirm_id(id) || !affirm_time(at)) continue;
    auto r = removed.find(id);
    if (r == removed.end() || at < r->second) { removed[id] = at; changed = true; }
    if (items.erase(id)) changed = true;
  }
  seen = 0;
  cJSON_ArrayForEach(e, cJSON_GetObjectItemCaseSensitive(body, "items")) {
    if (++seen > AFFIRM_ITEMS) break;
    Affirmation a{str_of(e, "id"), str_of(e, "text"), str_of(e, "createdAt")};
    if (!affirm_id(a.id) || !affirm_text(a.text) || !affirm_time(a.created) || removed.count(a.id)) continue;
    auto have = items.find(a.id);
    if (have == items.end()) { if (items.size() < AFFIRM_ITEMS) { items[a.id] = a; changed = true; } continue; }
    if (std::tie(a.created, a.text) < std::tie(have->second.created, have->second.text)) { have->second = a; changed = true; }
  }
  // Past the limit the removals longest ago are let go of; an app that kept one of those that long is the only loss.
  while (removed.size() > AFFIRM_REMOVED) {
    auto oldest = std::min_element(removed.begin(), removed.end(), [](const auto &x, const auto &y) { return x.second < y.second; });
    removed.erase(oldest);
    changed = true;
  }
  return changed;
}
static cJSON *affirmations_json(const std::map<string, Affirmation> &items, const std::map<string, string> &removed) {
  cJSON *out = cJSON_CreateObject();
  std::vector<const Affirmation *> order;
  for (const auto &i : items) order.push_back(&i.second);
  // Newest first, as the apps list them.
  std::sort(order.begin(), order.end(), [](const Affirmation *x, const Affirmation *y) { return std::tie(y->created, x->id) < std::tie(x->created, y->id); });
  cJSON *arr = cJSON_AddArrayToObject(out, "items");
  for (const Affirmation *a : order) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "id", a->id.c_str());
    cJSON_AddStringToObject(o, "text", a->text.c_str());
    cJSON_AddStringToObject(o, "createdAt", a->created.c_str());
    cJSON_AddItemToArray(arr, o);
  }
  cJSON *gone = cJSON_AddArrayToObject(out, "removed");
  for (const auto &r : removed) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "id", r.first.c_str());
    cJSON_AddStringToObject(o, "at", r.second.c_str());
    cJSON_AddItemToArray(gone, o);
  }
  return out;
}

// What a typed address comes down to: scheme and host in lower case, the
// port unless it is the usual one, and nothing after it. "" if it is no address.
static string origin_of(const string &typed) {
  string u = lower(trim(typed));
  bool tls = starts_with(u, "https://");
  if (!tls && !starts_with(u, "http://")) return "";
  size_t at = tls ? 8 : 7, end = u.find_first_of("/?#", at);
  string host = u.substr(at, end == string::npos ? string::npos : end - at);
  const string usual = tls ? ":443" : ":80";
  if (host.size() > usual.size() && host.compare(host.size() - usual.size(), usual.size(), usual) == 0) host.erase(host.size() - usual.size());
  string out = (tls ? "https://" : "http://") + host;
  return !host.empty() && host.find('@') == string::npos && plain_origin(out) ? out : "";
}
static string device_cookie(const string &value, bool tls, bool clear = false) {
  return "Set-Cookie: " + COOKIE + "=" + value + "; Path=/; HttpOnly; SameSite=Strict; Max-Age=" + (clear ? "0" : "31536000") + (tls ? "; Secure" : "") + "\r\n";
}

// ---- how much is stored ---------------------------------------------------------------------
// The folder is measured by looking it over once; from then on the count
// follows the server's own writes (uploads, notes, settings, removed folders).
// Other programs write to the folder too: every look over it made for another
// reason (the change watcher, the document list) refreshes the count, and one
// older than 3 seconds is redone when it is needed.

static unsigned long long quota_bytes = 0;      // 0: no limit but the disk's free space
static std::mutex usage_lock;
static long long usage_count = 0;
static bool usage_known = false;
static http::Clock::time_point usage_at;
// Moves on whenever something that can change the document list changes.
static std::atomic<unsigned long long> generation{1};

// What one look over the folder finds. `stamp` changes when a file pages care
// about (not hidden, not in node_modules, not a .tmp being written) is added,
// removed, resized or rewritten. It is a sum, so it needs no list of paths and
// does not depend on the order the disk gives them in.
// Every watched file's own stamp, held compactly (the watcher keeps one between looks): the paths in one buffer, each
// ending in a 0 byte, and a (place, stamp) per file in path order. About a third of a map of strings.
struct Stamps {
  std::vector<char> text;
  std::vector<std::pair<uint32_t, long long>> at;
  void add(const string &path, long long stamp) {
    at.push_back({static_cast<uint32_t>(text.size()), stamp});
    text.insert(text.end(), path.begin(), path.end());
    text.push_back('\0');
  }
  const char *path(size_t i) const { return text.data() + at[i].first; }
  long long stamp(size_t i) const { return at[i].second; }
  size_t size() const { return at.size(); }
  void sort() {
    std::sort(at.begin(), at.end(), [this](const std::pair<uint32_t, long long> &x, const std::pair<uint32_t, long long> &y) { return std::strcmp(text.data() + x.first, text.data() + y.first) < 0; });
    text.shrink_to_fit();
    at.shrink_to_fit();
  }
  void swap(Stamps &o) { text.swap(o.text); at.swap(o.at); }
  void clear() { Stamps().swap(*this); }
};
struct Scan {
  unsigned long long bytes = 0, files = 0, stamp = 0;
  Stamps *each = nullptr;                      // when wanted: every such file with its own stamp
  Strings *temporary = nullptr;                // when wanted: .tmp files found (a few at most)
};
static unsigned long long mix(unsigned long long x) { // the last step of splitmix64
  x ^= x >> 30; x *= 0xbf58476d1ce4e5b9ULL;
  x ^= x >> 27; x *= 0x94d049bb133111ebULL;
  return x ^ (x >> 31);
}
// `counted`: false inside a folder served where it is, which is watched but is not what the hub holds.
static void scan(const string &dir, const string &rel, bool watched, Scan &s, bool counted = true) {
  if (depth_of(rel) > profile.max_depth) { too_deep(rel); return; }
  fs::each(dir, [&](const fs::Entry &e) {
    string name = e.name, abs = dir + "/" + name, r = rel.empty() ? name : rel + "/" + name;
    const bool link = sys::is_link(abs), away = link && !within(abs);
    if (away && !in_served(abs)) return;   // a link put in by hand that leads out of the workspace: not counted, not watched
    const bool w = watched && name[0] != '.' && name != "node_modules";
    if (e.dir) { if (abs != WWW) scan(abs, r, w, s, counted && !away); return; }
    if (counted && !away) { s.bytes += e.size; s.files++; }
    if (s.temporary && counted && !away && ends_with(name, ".tmp") && s.temporary->size() < 64) s.temporary->push_back(abs);   // never one of a served folder's own
    if (!w || ends_with(name, ".tmp")) return;
    const long long own = e.time * 1000003LL + static_cast<long long>(e.size);
    unsigned long long h = 1469598103934665603ULL;
    for (char ch : r) h = (h ^ static_cast<unsigned char>(ch)) * 1099511628211ULL;
    s.stamp += mix(h ^ static_cast<unsigned long long>(own));
    if (s.each) s.each->add(r, own);
  });
}
static Scan look_over(Stamps *each = nullptr, Strings *temporary = nullptr) {
  Scan s;
  s.each = each;
  s.temporary = temporary;
  scan(ROOT, "", true, s);
  if (each) each->sort();
  if (ROOT != root_now()) return s;   // this request began before another workspace was opened
  std::lock_guard<std::mutex> g(usage_lock);
  usage_count = static_cast<long long>(s.bytes);
  usage_at = http::Clock::now();
  usage_known = true;
  return s;
}
// What a folder other than the open workspace holds, measured now (a removed folder, another workspace).
static unsigned long long tree_size(const string &dir) {
  Scan s;
  scan(dir, "", false, s);
  return s.bytes;
}
static unsigned long long used_bytes() {
  {
    std::lock_guard<std::mutex> g(usage_lock);
    const bool stale = !usage_known || http::Clock::now() - usage_at > std::chrono::seconds(3);
    if (!stale) return usage_count > 0 ? static_cast<unsigned long long>(usage_count) : 0;
  }
  return look_over().bytes;
}
static void used_more(long long n) { std::lock_guard<std::mutex> g(usage_lock); if (usage_known) usage_count += n; }
// What the disk has free. ~0 if unknown.
static unsigned long long free_bytes(const string &root = ROOT) {
  uint64_t total = 0, free = 0;
  return fs::space(root, total, free) ? free : ~0ULL;
}
// ---- removed folders ------------------------------------------------------------------------
// A folder taken out of the workspace is moved, not deleted: into .removed/ in the workspace, a hidden name, so it is
// neither listed, watched nor served. Each is .removed/<undo>/<its name>, beside .removed/<undo>.json, which says where
// it was, when it was removed, and the locks it had. It can be put back (POST /api/folder/restore) until it is let go:
// seven days after it was removed, or sooner, oldest first, when something being saved needs its room (room_for).
static const string REMOVED = ".removed";
static std::mutex removed_lock;   // taken after store_lock where both are
struct Removed { string undo, from, at; unsigned long long size; bool locked; };
static bool undo_ok(const string &undo) {
  return !undo.empty() && undo.size() <= 40 && std::all_of(undo.begin(), undo.end(), [](unsigned char c) { return std::isdigit(c) || std::islower(c); });
}
static std::vector<Removed> removed_list(const string &root) {
  std::vector<Removed> out;
  const string dir = root + "/" + REMOVED;
  if (DIR *d = ::opendir(dir.c_str())) {
    while (dirent *e = ::readdir(d)) {
      const string n = e->d_name;
      if (!ends_with(n, ".json") || !undo_ok(n.substr(0, n.size() - 5))) continue;
      string text;
      if (!read_file(dir + "/" + n, text)) continue;
      Json info(cJSON_Parse(text.c_str()));
      const string undo = n.substr(0, n.size() - 5);
      const cJSON *locks = cJSON_GetObjectItemCaseSensitive(info.p, "locks");
      out.push_back({undo, str_of(info.p, "from"), str_of(info.p, "at"), tree_size(dir + "/" + undo), cJSON_IsObject(locks) && cJSON_GetArraySize(locks) > 0});
    }
    ::closedir(d);
  }
  std::sort(out.begin(), out.end(), [](const Removed &a, const Removed &b) { return a.at < b.at; });   // oldest first
  return out;
}
static void let_go(const string &root, const string &undo) {
  remove_tree(root + "/" + REMOVED + "/" + undo);   // what it held comes off the count (see changed)
  remove_file(root + "/" + REMOVED + "/" + undo + ".json");
}
// Those removed more than seven days ago. Their time is the server's own, written as it removed them.
static void let_go_old(const string &root) {
  const std::time_t week_ago = std::time(nullptr) - 7 * 24 * 3600;
  std::tm tm{};
  sys::utc(week_ago, tm);
  char cut[40];
  std::snprintf(cut, sizeof cut, "%04d-%02d-%02dT%02d:%02d:%02d", tm.tm_year + 1900, tm.tm_mon + 1, tm.tm_mday, tm.tm_hour, tm.tm_min, tm.tm_sec);
  for (const Removed &r : removed_list(root)) if (r.at < cut) let_go(root, r.undo);
}
// Whether `more` bytes may be added: under the quota, and leaving the disk 16 MB to breathe.
static bool room_for(unsigned long long more) {
  for (;;) {
    if (free_bytes() >= more + (16ULL << 20) && (quota_bytes == 0 || used_bytes() + more <= quota_bytes)) return true;
    // Not enough: what was removed longest ago is let go, one at a time, until there is, or nothing removed is left.
    std::lock_guard<std::mutex> g(removed_lock);
    const std::vector<Removed> list = removed_list(ROOT);
    if (list.empty()) return false;
    let_go(ROOT, list.front().undo);
  }
}
// The same for a folder other than the open workspace, measured as it is now.
static bool room_in(const string &dir, unsigned long long more) {
  if (dir == ROOT) return room_for(more);
  if (free_bytes() < more + (16ULL << 20)) return false;
  return quota_bytes == 0 || tree_size(dir) + more <= quota_bytes;
}

// ---- live reload: tell open pages which file changed --------------------------------
// There is no portable file-watching API, so the folder is looked over every
// watch_ms and compared.

static std::mutex clients_lock;
static std::vector<std::shared_ptr<http::Conn>> clients;

// Send one line to every open page; a page that cannot take it, or has gone, is dropped.
static void tell_clients(const string &line) {
  std::lock_guard<std::mutex> g(clients_lock);
  for (size_t i = 0; i < clients.size();) {
    clients[i]->within(2000);
    if (!clients[i]->gone() && clients[i]->write_all(line)) i++;
    else clients.erase(clients.begin() + static_cast<long>(i));
  }
}
static void announce(const string &rel) {
  Json msg(cJSON_CreateObject());
  cJSON_AddStringToObject(msg.p, "file", rel.c_str());
  tell_clients("data: " + dump(msg.p) + "\n\n");
}
// Whether a change to `rel` is one pages hear about, and whether it can change the list.
static bool watched_path(const string &rel, bool &in_list) {
  in_list = true;
  size_t pos = 0;
  while (pos <= rel.size()) {
    size_t end = rel.find('/', pos);
    if (end == string::npos) end = rel.size();
    std::string_view part(rel.data() + pos, end - pos);
    if (part.empty() || part[0] == '.' || part == "node_modules") return false;
    if (part == "notes") in_list = false; // the notes folder is never listed
    pos = end + 1;
  }
  return !ends_with(rel, ".tmp");
}
static void changed(const string &abs, long long delta) {
  if (!starts_with(abs, ROOT + "/") || ROOT != root_now()) return;   // the count is the open workspace's (not the state folder's, nor another workspace's)
  used_more(delta);
  const string rel = abs.substr(ROOT.size() + 1);
  bool in_list;
  if (!watched_path(rel, in_list)) return;
  if (in_list) generation++;   // the watcher tells open pages
}
// Each turn looks the folder over for its stamp alone (a sum over every file: see Scan), which costs a stat per file and
// holds nothing. Only when that has moved is a list of every file's own stamp made, to say which ones changed.
static void watch_loop() {
  Stamps before;
  unsigned long long stamp = 0;
  bool baseline = true;   // the next list is taken as it is, with nothing announced (at start, after another workspace or a failure)
  string watching;
  auto pinged = http::Clock::now();
  for (;;) {
    try {
      ROOT = root_now();
      if (ROOT != watching) { watching = ROOT; baseline = true; }   // another workspace was opened: start afresh there
      bool listening;
      { std::lock_guard<std::mutex> g(clients_lock); listening = !clients.empty(); }
      // A comment line now and then finds pages that have gone away, freeing their place.
      if (listening && http::Clock::now() - pinged > std::chrono::seconds(20)) { tell_clients(": ping\n\n"); pinged = http::Clock::now(); }
      if (baseline || (listening && look_over().stamp != stamp)) {
        Stamps after;
        after.text.reserve(before.text.size() + 4096);   // about the size it was, rather than grown by doubling
        after.at.reserve(before.size() + 64);
        stamp = look_over(&after).stamp;
        Strings files;
        // Both in path order: one walk down the two finds what was added, removed or changed.
        for (size_t i = 0, j = 0; !baseline && (i < before.size() || j < after.size());) {
          const int c = i == before.size() ? 1 : j == after.size() ? -1 : std::strcmp(before.path(i), after.path(j));
          if (c < 0) files.push_back(before.path(i++));        // gone
          else if (c > 0) files.push_back(after.path(j++));    // new
          else { if (before.stamp(i) != after.stamp(j)) files.push_back(after.path(j)); i++; j++; }
        }
        before.swap(after);
        if (!files.empty() || baseline) generation++;
        baseline = false;
        for (const string &file : files) announce(file);
      }
    } catch (...) { before.clear(); baseline = true; }   // out of memory on a large folder must not end the server: start the comparison again
    std::this_thread::sleep_for(std::chrono::milliseconds(profile.watch_ms));
  }
}

// ---- routes ----------------------------------------------------------------------------

// The page and its scripts, kept in memory and re-read only when the file on disk changes.
// The answers that send one share it (never a copy each), and the cache is bounded: a file over the profile's
// most_held, or one that would take the cache past most_held in all, is sent from disk instead.
struct CachedFile { long long stamp; std::shared_ptr<const string> body; };
static std::mutex cache_lock;
static std::map<string, CachedFile> asset_cache;
static size_t asset_bytes = 0;   // what the cache holds

static long long stamp_of(const string &abs) {
  struct stat st;
  return ::stat(abs.c_str(), &st) == 0 && S_ISREG(st.st_mode) ? static_cast<long long>(st.st_mtime) * 1000003LL + static_cast<long long>(st.st_size) : -1;
}
// A file sent a piece at a time, straight from disk.
static http::Response file_response(const string &abs, const char *type) {
  bool dir;
  uint64_t size;
  if (!fs::info(abs, dir, size) || dir) return http::error(404, "no such file");
  http::Response r;
  r.type = type;
  r.file = abs;
  r.length = size;
  return r;
}
// A package's manifest (engine.hpp) as last read, read again when it changes on disk (an `npm install` of another version). One for
// the document engine, one for Devbox.
struct ManifestCache {
  explicit ManifestCache(const char *package) : name(package) {}
  const char *name;
  std::mutex lock;
  string path;
  long long stamp = -2;
  std::shared_ptr<const engine::Manifest> now = std::make_shared<engine::Manifest>();
};
static ManifestCache engine_cache("marginalia-engine"), devbox_cache("devbox");
static std::shared_ptr<const engine::Manifest> manifest_of(ManifestCache &c, const string &abs) {
  const long long stamp = stamp_of(abs);
  std::lock_guard<std::mutex> g(c.lock);
  if (stamp != c.stamp || abs != c.path) {
    string text;
    c.now = std::make_shared<engine::Manifest>(stamp >= 0 && read_file(abs, text) ? engine::parse(text, c.name) : engine::Manifest{});
    c.stamp = stamp;
    c.path = abs;
  }
  return c.now;
}
static std::shared_ptr<const engine::Manifest> engine_manifest(const string &abs) { return manifest_of(engine_cache, abs); }

static http::Response asset_response(const string &abs, const char *type) {
  long long stamp = stamp_of(abs);
  if (stamp < 0) return http::error(404, "no such file");
  http::Response r;
  r.type = type;
  r.etag = "\"" + std::to_string(stamp) + "\"";
  {
    std::lock_guard<std::mutex> g(cache_lock);
    auto it = asset_cache.find(abs);
    if (it != asset_cache.end() && it->second.stamp == stamp) { r.shared = it->second.body; return r; }
    if (it != asset_cache.end()) { asset_bytes -= it->second.body->size(); asset_cache.erase(it); }   // changed on disk
    uint64_t size = 0;
    const bool sized = fs::file_size(abs, size);
    if (sized && size <= profile.most_held && asset_bytes + size <= profile.most_held) {
      auto body = std::make_shared<string>();
      if (read_file(abs, *body)) {
        asset_bytes += body->size();
        asset_cache[abs] = {stamp, body};
        r.shared = std::move(body);
        return r;
      }
    }
  }
  http::Response from_disk = file_response(abs, type);   // too large to keep, or no room left for it
  from_disk.etag = r.etag;
  return from_disk;
}
// One number that changes whenever a file pages care about is added, removed, resized or rewritten (see look_over),
// worked out at most once per watch interval: a burst of requests for the list costs one look over the folder, not one
// each. A change made through this server (touch_tree) makes the next request look again at once.
static std::mutex stamp_lock;
static unsigned long long stamp_value = 0;
static http::Clock::time_point stamp_at;
static string stamp_root;
static bool stamp_fresh = false;
static void touch_tree() {
  generation++;
  std::lock_guard<std::mutex> g(stamp_lock);
  stamp_fresh = false;
}
static unsigned long long tree_stamp() {
  std::lock_guard<std::mutex> g(stamp_lock);
  if (!stamp_fresh || stamp_root != ROOT || http::Clock::now() - stamp_at > std::chrono::milliseconds(profile.watch_ms)) {
    unsigned long long h = look_over().stamp;
    for (char ch : ROOT) h = (h ^ static_cast<unsigned char>(ch)) * 1099511628211ULL;   // two workspaces never share a list
    stamp_value = h;
    stamp_at = http::Clock::now();
    stamp_root = ROOT;
    stamp_fresh = true;
  }
  return stamp_value;
}

// The document list, kept between requests until something listed changes.
// For a large folder it is megabytes, so it is kept in a file in a hidden
// folder beside the documents (CACHE), not in memory. Each new list is a new file;
// an old one is deleted once the last answer still sending it has finished.
static string CACHE;
// What the cache's files take is part of what the home folder holds: counted while that is the workspace open.
static void cache_counted(long long delta) { if (starts_with(CACHE + "/", ROOT + "/") && ROOT == root_now()) used_more(delta); }
struct ListFile {
  string path, titles;      // the list, and its titles for the next one (see OldTitles)
  uint64_t size = 0, titles_size = 0;
  ~ListFile() {
    if (::unlink(path.c_str()) == 0) cache_counted(-static_cast<long long>(size));
    if (!titles.empty() && ::unlink(titles.c_str()) == 0) cache_counted(-static_cast<long long>(titles_size));
  }
};
static std::mutex listing_lock;  // one list made at a time: two pages asking at once share the work
static std::shared_ptr<const string> listing_mem;   // the list, when it is kept in memory
static std::shared_ptr<ListFile> listing_file;
static unsigned long long listing_gen = 0, listing_stamp = 0, listing_made = 0;
static string listing_root;      // the workspace it is the list of
static bool listing_ok = false;

static cJSON *read_names(const string &base);

static void make_list(Sink &out, OldTitles *old = nullptr, Sink *titles = nullptr) {
  Json cfg(read_config());
  Listing ls{list_of(cfg.p, "ignore"), list_of(cfg.p, "side"), &out, profile.sort_budget};
  ls.old = old;
  ls.titles = titles;
  Json names(read_names(ROOT));
  if (cJSON_GetArraySize(names.p) > 0) ls.names = names.p;
  if (old) old->next();
  out.put("[");
  walk(ROOT, "", ls);
  out.put("]");
  out.flush();
}
// Into a new file in CACHE; null if it could not be written (a full disk).
static std::shared_ptr<ListFile> make_list_file() {
  auto file = std::make_shared<ListFile>();
  const string n = std::to_string(++listing_made);
  file->path = CACHE + "/docs-" + n + ".json";
  file->titles = CACHE + "/titles-" + n + ".tsv";
  make_dirs(CACHE);
  using File = std::unique_ptr<FILE, int (*)(FILE *)>;
  File f(std::fopen(file->path.c_str(), "wb"), std::fclose), t(std::fopen(file->titles.c_str(), "wb"), std::fclose);
  if (!f || !t) return nullptr;
  File before(listing_file ? std::fopen(listing_file->titles.c_str(), "rb") : nullptr, std::fclose);
  OldTitles old;
  old.f = before.get();
  Sink out, titles;
  out.file = f.get();
  titles.file = t.get();
  make_list(out, &old, &titles);
  titles.flush();
  if (std::fclose(f.release()) != 0 || !out.ok || !fs::file_size(file->path, file->size)) return nullptr;
  if (std::fclose(t.release()) != 0 || !titles.ok || !fs::file_size(file->titles, file->titles_size)) file->titles_size = 0;
  cache_counted(static_cast<long long>(file->size + file->titles_size));
  return file;
}

// What each kind of answer is allowed to do once a browser has it.
//
// The reader: its own scripts only, nothing inline, and it may load from and
// talk to this server alone. So a document cannot make it run code, and
// opening a document never contacts the internet.
static const char *CSP_PAGE =
    "Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    "media-src 'self' blob:; font-src 'self'; connect-src 'self'; frame-src 'self'; worker-src 'self'; manifest-src 'self'; "
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'\r\n"
    "X-Frame-Options: DENY\r\nCross-Origin-Opener-Policy: same-origin\r\n";
// A file from the folder: no scripts at all, wherever it is opened (in the
// reader's frame or in a tab of its own), no forms, no leaving the frame, and
// pictures, styles and fonts from this server only. No script is allowed by the
// policy (default-src 'none', and no script-src): that is what keeps a page's own
// from running. The sandbox lets scripts be, for WebKit (an iPhone): it calls the
// listeners the reader puts on a frame only if that frame may run scripts, and the
// reader then gives its frames scripts in their sandbox too (framesHear in
// hub/app.js). Chrome and Firefox keep the reader's frames without them.
static const char *CSP_RAW =
    "Content-Security-Policy: sandbox allow-same-origin allow-scripts; default-src 'none'; img-src 'self' data: blob:; media-src 'self' data: blob:; "
    "style-src 'self' 'unsafe-inline'; font-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'\r\n";
// A page named under "scripts" in hub.json is a small program of the user's
// own, and may run: its own inline scripts, files picked or dropped into it,
// pictures and media from the web. It runs as a stranger, though: the sandbox
// leaves out allow-same-origin, so the page has an origin of its own, with no
// cookie of the reader's, no storage, and no way to ask this server for
// anything (a request from it is one from another site, and is refused).
// A page holding a script the hub trusts (trusted_in): those scripts alone, named by their hashes, as a stranger, with
// no connection to anywhere; pictures, sound and fonts it carries in itself.
static string csp_player(const Strings &hashes) {
  string scripts;
  for (const string &h : hashes) scripts += " '" + h + "'";
  return "Content-Security-Policy: sandbox allow-scripts allow-downloads allow-modals; default-src 'none'; script-src" + scripts + "; "
         "style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'\r\n";
}
static const char *CSP_APP =
    "Content-Security-Policy: sandbox allow-scripts allow-downloads allow-popups allow-modals allow-forms; default-src 'none'; "
    "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src https: data: blob:; media-src https: data: blob:; connect-src https:; "
    "frame-src https:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'\r\n";
// The page of cards made from a file of links: pictures and media from the
// web and nothing else. No script, and no share in the reader's origin. A
// link in it opens in a tab of its own, as an ordinary page.
// The one script in it is the server's own, and the only one allowed: the
// policy names its nonce, made afresh for each answer.
static string csp_cards(const string &nonce) {
  return "Content-Security-Policy: sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox; default-src 'none'; script-src 'nonce-" + nonce + "'; "
         "img-src https: data:; media-src https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'\r\n";
}
static const char *CSP_DATA = "Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'\r\n";
static const char *COMMON_HEADERS = "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: same-origin\r\nX-DNS-Prefetch-Control: off\r\n";
// /api/trust only: the trust page, opened unencrypted, asks the encrypted address whether this device trusts the hub yet
// (trust.js), and http:// and https:// are two origins. It may have the answer, which holds nothing that is not public,
// and which it cannot read anyway (no CORS): only whether the connection could be made.
static const char *COMMON_HEADERS_TRUST = "X-Content-Type-Options: nosniff\r\nReferrer-Policy: no-referrer\r\nCross-Origin-Resource-Policy: cross-origin\r\nX-DNS-Prefetch-Control: off\r\n";

// The files that make up the page. Nothing else in WWW is served.
static const std::pair<const char *, const char *> ASSETS[] = {
    {"/app.js", "app.js"}, {"/local.js", "local.js"}, {"/vault.js", "vault.js"},
    {"/vendor/marked.js", "node_modules/marked/lib/marked.umd.js"},
    {"/vendor/highlight.js", "node_modules/@highlightjs/cdn-assets/highlight.min.js"},
    {"/vendor/purify.js", "node_modules/dompurify/dist/purify.min.js"},
    // PDF.js, which draws a PDF's pages where the browser has no viewer for a frame (a phone). Asked for only when such a PDF is opened.
    {"/vendor/pdf.mjs", "node_modules/pdfjs-dist/legacy/build/pdf.min.mjs"},
    {"/vendor/pdf.worker.mjs", "node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs"}};

// ---- workspaces ----------------------------------------------------------------------------
// The folder the server was started on is "home". A folder uploaded "as its
// own workspace" is kept in WORKSPACES and can be opened in home's place, with
// its own notes and settings; home stays on disk and can be switched back to.

// A name a person typed, made safe to be a folder name: letters, digits, "_",
// spaces, dots and hyphens only; no leading or trailing dots or spaces.
static string clean_name(const string &name) {
  string out;
  bool gap = false;
  for (char ch : name) {
    const unsigned char c = static_cast<unsigned char>(ch);
    if (std::isalnum(c) || c == '_' || c == ' ' || c == '.' || c == '-') { if (gap) out += ' '; gap = false; out += static_cast<char>(c); }
    else gap = true;
  }
  if (gap) out += ' ';
  size_t a = out.find_first_not_of(" ."), b = out.find_last_not_of(" .");
  return a == string::npos ? "" : out.substr(a, b - a + 1).substr(0, 80);
}
struct Workspace { string name, root; bool home; };
static std::vector<Workspace> list_workspaces() {
  std::vector<Workspace> out = {{basename_of(HOME_DIR), HOME_DIR, true}};
  if (WORKSPACES.empty()) return out;
  Strings names;
  if (DIR *d = ::opendir(WORKSPACES.c_str())) {
    while (dirent *e = ::readdir(d)) if (e->d_name[0] != '.' && is_dir(WORKSPACES + "/" + e->d_name)) names.push_back(e->d_name);
    ::closedir(d);
  }
  std::sort(names.begin(), names.end(), natural_less);
  for (const string &n : names) out.push_back({n, WORKSPACES + "/" + n, false});
  return out;
}
static http::Response workspaces_response() {
  Json list(cJSON_CreateArray());
  for (const Workspace &w : list_workspaces()) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "name", w.name.c_str());
    cJSON_AddStringToObject(o, "root", w.root.c_str());
    cJSON_AddBoolToObject(o, "home", w.home);
    cJSON_AddBoolToObject(o, "current", w.root == ROOT);
    cJSON_AddStringToObject(o, "workspace", workspace_id(w.root).c_str());
    cJSON_AddItemToArray(list.p, o);
  }
  return json_response(list.p);
}
// Open a workspace in place of the one that is open, and remember the choice for the next start.
static void open_workspace(const Workspace &w) {
  { std::scoped_lock g(root_lock, usage_lock); open_root = w.root; usage_known = false; }
  ROOT = w.root;
  if (!WORKSPACES.empty()) { make_dirs(WORKSPACES); write_file(WORKSPACES + "/.current", w.home ? "" : w.name); }
  // Every open page is told at once: one still showing the workspace before goes no further with it (see answer).
  Json msg(cJSON_CreateObject());
  cJSON_AddStringToObject(msg.p, "workspace", workspace_id(w.root).c_str());
  tell_clients("data: " + dump(msg.p) + "\n\n");
}

// A highlight's anchor as it will be stored: the known fields only, each
// within bounds. nullptr if there is nothing usable in it.
static cJSON *clean_anchor(const cJSON *in) {
  if (!cJSON_IsObject(in)) return nullptr;
  const string block = str_of(in, "block");
  if (block.empty() || block.size() > 32 || !std::all_of(block.begin(), block.end(), [](unsigned char c) { return std::isxdigit(c); })) return nullptr;
  auto number = [&](const char *key) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(in, key); return cJSON_IsNumber(v) && v->valuedouble >= 0 && v->valuedouble < 1e9 ? static_cast<double>(static_cast<long>(v->valuedouble)) : 0.0; };
  auto words = [&](const char *key) { const string s = str_of(in, key); return s.size() <= 200 ? s : string(); };   // the words on either side: a few dozen characters
  cJSON *a = cJSON_CreateObject();
  cJSON_AddStringToObject(a, "block", block.c_str());
  cJSON_AddNumberToObject(a, "nth", number("nth"));
  cJSON_AddNumberToObject(a, "start", number("start"));
  cJSON_AddStringToObject(a, "before", words("before").c_str());
  cJSON_AddStringToObject(a, "after", words("after").c_str());
  // The neighbouring blocks (the first hex digits of their hashes): what tells copies of one paragraph apart. Kept
  // only when they are hex; an anchor from before them has none.
  for (const char *key : {"prev", "next"}) {
    const string h = str_of(in, key);
    if (!h.empty() && h.size() <= 32 && std::all_of(h.begin(), h.end(), [](unsigned char c) { return std::isxdigit(c); })) cJSON_AddStringToObject(a, key, h.c_str());
  }
  return a;
}

// The same for a highlight on a PDF's page, which the document engine places: { doc, anchor, more }. `doc` is the
// file's SHA-256, and `anchor` what the engine made (its API.md, "Anchor"), handed back to it as it is: the known fields
// only, each within bounds, and nothing of it is read here. A highlight whose words run on over the foot of a page into
// the next ones (22 November 2026) has an anchor for each page: `anchor` the first, `more` the others in order, each
// cleaned the same (at most 500; one that is not usable is left out). nullptr if it is not usable.
static cJSON *clean_engine_anchor(const cJSON *from) {
  const cJSON *quote = cJSON_GetObjectItemCaseSensitive(from, "quote");
  const string unit = str_of(from, "unit"), exact = str_of(quote, "exact");
  if (!cJSON_IsObject(from) || unit.empty() || unit.size() > 200 || exact.empty() || exact.size() > 20000) return nullptr;
  auto number = [](const cJSON *o, const char *key, cJSON *to) {
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(o, key);
    const bool ok = cJSON_IsNumber(v) && v->valuedouble > -1e9 && v->valuedouble < 1e9;
    if (ok) cJSON_AddNumberToObject(to, key, v->valuedouble);
    return ok;
  };
  auto words = [&](const char *key) { const string s = str_of(quote, key); return s.size() <= 2000 ? s : string(); };
  cJSON *a = cJSON_CreateObject(), *q = cJSON_AddObjectToObject(a, "quote");
  cJSON_AddStringToObject(a, "unit", unit.c_str());
  number(from, "unitIndex", a);
  cJSON_AddStringToObject(q, "exact", exact.c_str());
  cJSON_AddStringToObject(q, "prefix", words("prefix").c_str());
  cJSON_AddStringToObject(q, "suffix", words("suffix").c_str());
  if (const cJSON *at = cJSON_GetObjectItemCaseSensitive(from, "position"); cJSON_IsObject(at)) {
    cJSON *to = cJSON_CreateObject();
    if (number(at, "start", to) && number(at, "end", to)) cJSON_AddItemToObject(a, "position", to); else cJSON_Delete(to);
  }
  const string cfi = str_of(from, "cfi");
  if (!cfi.empty() && cfi.size() <= 2000) cJSON_AddStringToObject(a, "cfi", cfi.c_str());
  // One box for each run of the highlight's words: a long one has a few dozen.
  if (const cJSON *rects = cJSON_GetObjectItemCaseSensitive(from, "rects"); cJSON_IsArray(rects) && cJSON_GetArraySize(rects) <= 2000) {
    cJSON *to = cJSON_AddArrayToObject(a, "rects");
    const cJSON *r;
    cJSON_ArrayForEach(r, rects) {
      cJSON *box = cJSON_CreateObject();
      if (number(r, "x0", box) && number(r, "x1", box) && number(r, "y0", box) && number(r, "y1", box)) cJSON_AddItemToArray(to, box); else cJSON_Delete(box);
    }
  }
  return a;
}
// A highlight's words as markdown with their look (`quoteMd`, 24 November 2026; hub/js/lines.js `richQuote`): any text,
// at most 60,000 bytes (three times what a quote is cut to elsewhere: the marks and the links' addresses), not empty.
static bool quote_md_ok(const string &md) { return !md.empty() && md.size() <= 60000; }

static cJSON *clean_mg(const cJSON *in) {
  if (!cJSON_IsObject(in)) return nullptr;
  const string doc = str_of(in, "doc");
  if (doc.size() != 64 || !std::all_of(doc.begin(), doc.end(), [](unsigned char c) { return std::isxdigit(c); })) return nullptr;
  cJSON *a = clean_engine_anchor(cJSON_GetObjectItemCaseSensitive(in, "anchor"));
  if (!a) return nullptr;
  cJSON *mg = cJSON_CreateObject();
  cJSON_AddStringToObject(mg, "doc", lower(doc).c_str());
  cJSON_AddItemToObject(mg, "anchor", a);
  if (const cJSON *more = cJSON_GetObjectItemCaseSensitive(in, "more"); cJSON_IsArray(more) && cJSON_GetArraySize(more) <= 500) {
    cJSON *to = cJSON_CreateArray();
    const cJSON *m;
    cJSON_ArrayForEach(m, more) if (cJSON *b = clean_engine_anchor(m)) cJSON_AddItemToArray(to, b);
    if (cJSON_GetArraySize(to)) cJSON_AddItemToObject(mg, "more", to); else cJSON_Delete(to);
  }
  return mg;
}

// A note on a moment of a sound or video file: { t, end, src }, seconds from its start, to the millisecond. `end` makes
// it a stretch of the file, and is kept only when it comes after `t`. `src` is where the video is on the web, for a note
// made on it there (the browser extension: EXTENSION.md) and brought onto the file here: an https address of at most
// 2,000 visible ASCII characters, kept as text and never fetched. Nothing else is kept. nullptr if it is not usable.
static cJSON *clean_media(const cJSON *in) {
  if (!cJSON_IsObject(in)) return nullptr;
  const double most = 1e7;   // some four months: no recording is that long
  const cJSON *t = cJSON_GetObjectItemCaseSensitive(in, "t"), *end = cJSON_GetObjectItemCaseSensitive(in, "end");
  if (!cJSON_IsNumber(t) || !(t->valuedouble >= 0 && t->valuedouble < most)) return nullptr;
  auto ms = [](double s) { return static_cast<double>(static_cast<long long>(s * 1000 + 0.5)) / 1000; };
  cJSON *m = cJSON_CreateObject();
  cJSON_AddNumberToObject(m, "t", ms(t->valuedouble));
  if (cJSON_IsNumber(end) && end->valuedouble < most && ms(end->valuedouble) > ms(t->valuedouble)) cJSON_AddNumberToObject(m, "end", ms(end->valuedouble));
  const string src = str_of(in, "src");
  if (starts_with(src, "https://") && src.size() > 8 && src.size() <= 2000 && std::all_of(src.begin(), src.end(), [](unsigned char c) { return c > 0x20 && c < 0x7f; }))
    cJSON_AddStringToObject(m, "src", src.c_str());
  if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(in, "stamp"))) cJSON_AddTrueToObject(m, "stamp");   // a timestamp: a named point of the file, its name the note's text (hub/js/stamps.js)
  return m;
}

// ---- when a note was changed ------------------------------------------------------------------
// The page stamps each change to a note with a hybrid logical clock: 16 digits of milliseconds, 4 of a counter, and a
// name for the device ("0001760000000000-0002-k3x9a1"). The device takes the later of its own clock and the latest
// stamp it has seen, so a device whose clock is behind still stamps its changes after the ones it was shown; and the
// fixed widths make stamps compare as text in the order they were made. A note keeps the stamp of the last change to
// each of three parts of it (`stamps`): its text, its type, and its place (the quote, where it is, its anchors). A
// change older than the one a part has already had is not applied to that part: two devices editing one note while
// apart no longer leave whichever reconnects last as the winner, part for part.
static bool stamp_ok(const string &s) {
  if (s.size() < 23 || s.size() > 38 || s[16] != '-' || s[21] != '-') return false;
  for (size_t i = 0; i < 21; i++) if (i != 16 && !std::isdigit(static_cast<unsigned char>(s[i]))) return false;
  return std::all_of(s.begin() + 22, s.end(), [](unsigned char c) { return std::islower(c) || std::isdigit(c); });
}

// ---- a file's SHA-256 ------------------------------------------------------------------------
// What the document engine knows a file by (a note's `mg.doc`). Working it out reads the whole file, so it is done here,
// where the file is, rather than by sending the file to a device; and the answer is kept while the file's size and time
// stay the same (for the 64 files asked about last).
struct FilePrint { unsigned long long size; long long mtime; string hex; };
static std::mutex prints_lock;
static std::map<string, FilePrint> prints;
static string file_sha256(const string &abs, unsigned long long size, long long mtime) {
  {
    std::lock_guard<std::mutex> g(prints_lock);
    auto it = prints.find(abs);
    if (it != prints.end() && it->second.size == size && it->second.mtime == mtime) return it->second.hex;
  }
  FILE *f = std::fopen(abs.c_str(), "rb");
  if (!f) return "";
  mbedtls_sha256_context ctx;
  mbedtls_sha256_init(&ctx);
  mbedtls_sha256_starts(&ctx, 0);
  std::vector<unsigned char> buf(32u << 10);
  size_t n;
  while ((n = std::fread(buf.data(), 1, buf.size(), f)) > 0) mbedtls_sha256_update(&ctx, buf.data(), n);
  const bool bad = std::ferror(f) != 0;
  std::fclose(f);
  unsigned char out[32];
  mbedtls_sha256_finish(&ctx, out);
  mbedtls_sha256_free(&ctx);
  if (bad) return "";
  const string hex = secure::hex(out, sizeof out);
  std::lock_guard<std::mutex> g(prints_lock);
  if (prints.size() >= 64 && !prints.count(abs)) prints.erase(prints.begin());
  prints[abs] = {size, mtime, hex};
  return hex;
}

// The names of the settings' copies (see /api/config/copy): ".hub.moveover.YYYYMMDDTHHMMSS-xxxx.json" (at most three, the
// oldest let go) or ".hub.kept.YYYYMMDDTHHMMSS-xxxx.json" (kept until let go by hand: MIGRATION-READINESS.md, G4), nothing
// else. copy_head is how long the name's beginning is, 0 for a name that is neither.
static size_t copy_head(const string &n) {
  for (const char *h : {".hub.moveover.", ".hub.kept."}) {
    const string head = h;
    if (n.size() != head.size() + 15 + 5 + 5 || n.compare(0, head.size(), head) != 0 || n.compare(n.size() - 5, 5, ".json") != 0) continue;
    const string mid = n.substr(head.size(), 20);   // YYYYMMDDTHHMMSS-xxxx
    bool ok = true;
    for (size_t i = 0; i < mid.size() && ok; i++) {
      const unsigned char c = static_cast<unsigned char>(mid[i]);
      if (i == 8 ? c != 'T' : i == 15 ? c != '-' : i > 15 ? !std::isxdigit(c) || std::isupper(c) : !std::isdigit(c)) ok = false;
    }
    if (ok) return head.size();
  }
  return 0;
}
static bool copy_name_ok(const string &n) { return copy_head(n) != 0; }
static bool copy_kept(const string &n) { return copy_head(n) == 10; }
// When a copy was made, as an ISO time (its name says it).
static string copy_time(const string &n) {
  const string m = n.substr(copy_head(n), 15);
  return m.substr(0, 4) + "-" + m.substr(4, 2) + "-" + m.substr(6, 2) + "T" + m.substr(9, 2) + ":" + m.substr(11, 2) + ":" + m.substr(13, 2) + "Z";
}
// The files beside a copy: its tags and the details as they were (".tags.json", ".meta.jsonl" in place of ".json").
static string copy_beside(const string &n, const char *ending) { return n.substr(0, n.size() - 5) + ending; }

// ---- locks the server keeps (ORGANIZATION.md, step 5; decided 21 November 2026: "lock stops both the device and reader")
// Until then a lock was the reader's alone: it hid a locked folder until its password was typed, and any paired device
// could still fetch the files by /raw/. Now the server works out what is locked from the settings and answers a request
// for it, from a device that has not unlocked it, as if it were not there (404, never 403: the answer does not say that
// something is there). What is locked:
//   "locks"     { "<folder>": { salt, hash, rounds? } }: everything under the folder, as before.
//   "tagLocks"  { "<tag>": { salt, hash, rounds? } }: everything the tag holds (a folder item: all in it; a file item:
//               that file), and the tags under it by the colon, and the markdown files whose front matter gives the tag.
// A device unlocks one by POST /api/unlock with the password (PBKDF2-SHA-256 over the stored salt, as the reader's
// lockHash: 100,000 rounds, or the lock's "rounds"); the grant is that device's and that lock's, held in memory only,
// ended by POST /api/lock, after 30 minutes unused, or by a restart.
// A rule's paths are kept as 64-bit hashes of their lower-case form, sorted: 40,000 of them are 320 KB, where the paths
// themselves were 3 MB, over the small profile's ceiling (make memory). Two paths with one hash would hide one more than
// asked, the safe side. `prefixes`: folders ("a/b/"); `exact`: files (a book's page is under its book); `within`: every
// folder that holds one of them, so a folder holding something locked is known (folder_holds_locked).
using Hashes = std::vector<uint64_t>;
static uint64_t path_hash(const string &s) {
  uint64_t h = 1469598103934665603ULL;
  for (unsigned char c : s) { h ^= static_cast<unsigned char>(std::tolower(c)); h *= 1099511628211ULL; }
  return h;
}
struct LockRule { string key, salt, hash; unsigned rounds = 100000; Hashes prefixes, exact, within; Strings tags; };   // tags: lower case
static void lock_path(LockRule &r, const string &path, bool folder) {
  (folder ? r.prefixes : r.exact).push_back(path_hash(folder ? path + "/" : path));
  for (size_t at = path.find('/'); at != string::npos; at = path.find('/', at + 1)) r.within.push_back(path_hash(path.substr(0, at + 1)));
}
struct LockSet { std::vector<LockRule> rules; bool tags = false; string id; };
static std::mutex lock_set_lock;
static std::shared_ptr<const LockSet> lock_set_now;
static string lock_set_key;
static string stat_key(const string &f) {
  struct stat st;
  return ::stat(f.c_str(), &st) == 0 ? std::to_string(static_cast<long long>(st.st_size)) + ":" + std::to_string(static_cast<long long>(st.st_mtime)) : "-";
}
static bool lock_b64(const string &v, size_t most) {
  return !v.empty() && v.size() <= most && std::all_of(v.begin(), v.end(), [](unsigned char c) { return std::isalnum(c) || c == '+' || c == '/' || c == '='; });
}
// A tag's item as a path of the workspace: its target decoded, a place within it ("#note:…", a heading) let go;
// "" for what is no file (a collection, another tag).
static string target_path(const string &target) {
  if (target.empty() || target[0] == '#' || starts_with(target, "collection:") || target.find(':') < target.find('/')) return "";
  string t = target.substr(0, target.find('#'));
  return http::url_decode(t, false);
}
// What a lock's entry in the settings says: its salt, its verifier and its rounds. False when it has no password yet,
// which the server does not enforce (the reader asks for one before it shows the folder, and nothing could unlock it).
static bool lock_entry(const cJSON *l, LockRule &r) {
  r.salt = str_of(l, "salt");
  r.hash = str_of(l, "hash");
  const cJSON *n = cJSON_GetObjectItemCaseSensitive(l, "rounds");
  if (cJSON_IsNumber(n) && n->valuedouble >= 1000 && n->valuedouble <= 5000000) r.rounds = static_cast<unsigned>(n->valuedouble);
  return lock_b64(r.salt, 64) && lock_b64(r.hash, 128);
}
// The paths a locked tag's or collection's items lead to: every one, as 64-bit hashes (8 bytes a path). Never cut: a
// path left out would be served to a device that has not unlocked it (24 November 2026, when the tags' limits went).
static std::shared_ptr<const LockSet> locks_now() {
  const string key = ROOT + "|" + std::to_string(settings_gen.load()) + "|" + stat_key(ROOT + "/hub.json") + "|" + stat_key(tags_file());
  {
    std::lock_guard<std::mutex> g(lock_set_lock);
    if (lock_set_now && key == lock_set_key) return lock_set_now;
  }
  auto set = std::make_shared<LockSet>();
  set->id = key;
  Json cfg(read_settings_file());
  const cJSON *l;
  cJSON_ArrayForEach(l, cJSON_GetObjectItemCaseSensitive(cfg.p, "locks")) {
    Strings parts;
    LockRule r;
    if (!l->string || !cJSON_IsObject(l) || !clean_parts(l->string, parts, true) || !lock_entry(l, r)) continue;
    r.key = join(parts);
    lock_path(r, r.key, true);
    set->rules.push_back(std::move(r));
  }
  std::vector<std::pair<string, size_t>> tag_rules;   // a locked tag's name (lower case), and its rule
  cJSON_ArrayForEach(l, cJSON_GetObjectItemCaseSensitive(cfg.p, "tagLocks")) {
    LockRule r;
    if (!l->string || !cJSON_IsObject(l) || !*l->string || std::strlen(l->string) > TAG_NAME_MOST || !lock_entry(l, r)) continue;
    r.tags = {lower(l->string)};
    r.key = "#" + r.tags[0];
    tag_rules.push_back({r.tags[0], set->rules.size()});
    set->rules.push_back(std::move(r));
    set->tags = true;
  }
  // A collection locked ("collLocks": { "<id>": { salt, hash } }, asked 21 November 2026: "allow locking tags and
  // collections the way folders are locked now"): what it holds by name (its items and those taken back, "keep"), and
  // its tags and its rule's tags as locked tags (each with what is under it). What only its rule's other parts find (a
  // Kind, words, a time) is hidden by the reader alone: the server does not run rules.
  cJSON_ArrayForEach(l, cJSON_GetObjectItemCaseSensitive(cfg.p, "collLocks")) {
    LockRule r;
    if (!l->string || !cJSON_IsObject(l) || !*l->string || std::strlen(l->string) > 40 || !lock_entry(l, r)) continue;
    r.key = string("collection:") + l->string;
    const cJSON *c = nullptr, *x;
    cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(cfg.p, "collections")) if (str_of(x, "id") == l->string) c = x;
    std::set<string> names;
    auto by_target = [&](const string &target) {
      if (!target.empty() && target[0] == '#') { if (target.size() > 1) names.insert(lower(target.substr(1))); return; }
      const string path = target_path(target);
      Strings parts;
      if (!path.empty() && clean_parts(path, parts, false)) lock_path(r, join(parts), path.back() == '/');
    };
    cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(c, "items")) by_target(str_of(x, "target"));
    cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(c, "keep")) if (cJSON_IsString(x)) by_target(x->valuestring);
    cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(c, "tags")) if (cJSON_IsString(x)) names.insert(lower(x->valuestring));
    cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(cJSON_GetObjectItemCaseSensitive(c, "rule"), "tags")) if (cJSON_IsString(x)) names.insert(lower(x->valuestring));
    for (const string &n : names) { r.tags.push_back(n); tag_rules.push_back({n, set->rules.size()}); }
    if (!names.empty()) set->tags = true;
    set->rules.push_back(std::move(r));
  }
  if (!tag_rules.empty()) each_stored_tag(cfg.p, [&](const cJSON *t, const string &) {
    const string name = lower(str_of(t, "tag"));
    for (const auto &[locked, at] : tag_rules) {
      if (name != locked && !starts_with(name, locked + ":")) continue;
      LockRule &r = set->rules[at];
      const cJSON *it;
      cJSON_ArrayForEach(it, cJSON_GetObjectItemCaseSensitive(t, "items")) {
        const string path = target_path(str_of(it, "target"));
        Strings parts;
        if (path.empty() || !clean_parts(path, parts, false)) continue;
        lock_path(r, join(parts), path.back() == '/');
      }
    }
    return true;
  });
  // Sorted, so a path is looked up by its own name and each folder above it, not compared with every one.
  for (LockRule &r : set->rules) {
    for (Hashes *v : {&r.prefixes, &r.exact, &r.within}) { std::sort(v->begin(), v->end()); v->erase(std::unique(v->begin(), v->end()), v->end()); v->shrink_to_fit(); }
  }
  std::shared_ptr<const LockSet> made = set;
  std::lock_guard<std::mutex> g(lock_set_lock);
  lock_set_now = made;
  lock_set_key = key;
  return made;
}
// Unlocks given (POST /api/unlock): a device's token and a lock's key, and when it was last used. In memory only.
static std::mutex grants_lock;
static std::map<string, std::map<string, http::Clock::time_point>> grants;   // device -> lock key -> when last used
static std::map<string, std::vector<http::Clock::time_point>> lock_tries;    // device|key -> wrong passwords lately
static const auto GRANT_IDLE = std::chrono::minutes(30);
static bool granted(const string &device, const string &key) {
  std::lock_guard<std::mutex> g(grants_lock);
  auto d = grants.find(device);
  if (d == grants.end()) return false;
  auto k = d->second.find(key);
  if (k == d->second.end()) return false;
  const auto now = http::Clock::now();
  if (now - k->second > GRANT_IDLE) { d->second.erase(k); return false; }
  k->second = now;
  return true;
}
// The locks this device has not unlocked, by their place in the set; empty when nothing is locked for it.
static std::vector<size_t> closed_for(const LockSet &set, const string &device) {
  std::vector<size_t> out;
  for (size_t i = 0; i < set.rules.size(); i++) if (!granted(device, set.rules[i].key)) out.push_back(i);
  return out;
}
static bool tag_closed(const LockSet &set, const std::vector<size_t> &closed, const string &key);
// A lock on a tag follows the tag when it is renamed (22 November 2026; REVIEW.md 177: a locked tag renamed, or put
// under a parent, was left with its lock under the old name, and what it held was served to every device). For each
// rename just recorded: the locks on that tag and on the tags under it are kept under their new names, with their salt
// and hash as they are. Only locks this device has open (a rename under a closed one was refused: tag_closed), and
// the device's own grant goes with the lock, so that what it sends next under the new name is still taken; every other
// device unlocks it again. A lock already kept under the new name stays, and the one that came is let go.
static void move_tag_locks(cJSON *settings, const std::vector<std::pair<string, string>> &renamed, const string &device) {
  cJSON *locks = cJSON_GetObjectItemCaseSensitive(settings, "tagLocks");
  if (!cJSON_IsObject(locks) || renamed.empty()) return;
  std::shared_ptr<const LockSet> set = locks_now();
  const std::vector<size_t> closed = closed_for(*set, device);
  for (const auto &[from, to] : renamed) {
    const string lf = lower(from);
    Strings keys;
    const cJSON *l;
    cJSON_ArrayForEach(l, locks) {
      const string k = l->string ? l->string : "", lk = lower(k);
      if ((lk == lf || starts_with(lk, lf + ":")) && !tag_closed(*set, closed, lk)) keys.push_back(k);
    }
    for (const string &k : keys) {
      const string now = to + k.substr(from.size());
      if (now.empty() || now.size() > TAG_NAME_MOST || lower(now) == lower(k)) continue;
      bool there = false;
      cJSON_ArrayForEach(l, locks) if (l->string && lower(l->string) == lower(now)) there = true;
      cJSON *item = cJSON_DetachItemFromObjectCaseSensitive(locks, k.c_str());
      if (there) cJSON_Delete(item); else cJSON_AddItemToObject(locks, now.c_str(), item);
      std::lock_guard<std::mutex> g(grants_lock);
      auto mine = grants.find(device);
      if (mine != grants.end()) if (auto had = mine->second.find("#" + lower(k)); had != mine->second.end()) { mine->second["#" + lower(now)] = had->second; mine->second.erase(had); }
    }
  }
}
// The tags a markdown file's front matter gives, lower case (see read_front); none for anything else.
static Strings front_tags_of(const string &rel) {
  Strings tags;
  if (!ends_with(lower(rel), ".md")) return tags;
  FILE *f = std::fopen((ROOT + "/" + rel).c_str(), "rb");
  if (!f) return tags;
  size_t seen = 0;
  string title;
  read_front(f, seen, title, &tags);
  std::fclose(f);
  return tags;
}
// Whether a rule holds the path: the path itself, or a folder or a file (a book) above it, among its paths; or a tag its
// front matter gives (read from the file when `tags` is null and the rule is a tag's), the tag or one under it.
// Paths are compared in lower case: on a disk that does not tell "Private" from "private" (macOS, Windows) either
// names the same folder, and hiding one more than asked on a disk that does is the safe side.
static bool rule_holds(const LockRule &r, const string &path, const Strings *&tags, Strings &read) {
  const auto has = [](const Hashes &v, const string &x) { return std::binary_search(v.begin(), v.end(), path_hash(x)); };
  if (has(r.exact, path) || has(r.prefixes, path + "/")) return true;
  for (size_t at = path.find('/'); at != string::npos; at = path.find('/', at + 1)) {
    if (has(r.prefixes, path.substr(0, at + 1))) return true;
    if (has(r.exact, path.substr(0, at))) return true;   // a page of a book
  }
  if (r.tags.empty()) return false;
  if (!tags) { read = front_tags_of(path); tags = &read; }
  for (const string &t : *tags) {
    const string lt = lower(t);
    for (const string &rt : r.tags) if (lt == rt || starts_with(lt, rt + ":")) return true;
  }
  return false;
}
static bool locked_in(const LockSet &set, const std::vector<size_t> &closed, const string &rel, const Strings *tags = nullptr) {
  Strings read;
  for (size_t i : closed) if (rule_holds(set.rules[i], rel, tags, read)) return true;
  return false;
}
// The one check every route that takes a path calls: whether this device is to be answered as if it were not there.
static bool hidden_from(const string &device, const string &rel, const Strings *tags = nullptr) {
  std::shared_ptr<const LockSet> set = locks_now();
  if (set->rules.empty()) return false;
  return locked_in(*set, closed_for(*set, device), rel, tags);
}
// Whether a folder holds anything this device has not unlocked (what it is under, or a lock inside it): removing it
// would take that away. Files locked only by the tags their front matter gives are not looked for.
static bool folder_holds_locked(const string &device, const string &folder) {
  std::shared_ptr<const LockSet> set = locks_now();
  if (set->rules.empty()) return false;
  const std::vector<size_t> closed = closed_for(*set, device);
  if (locked_in(*set, closed, folder)) return true;
  const uint64_t in = path_hash(folder + "/");
  for (size_t i : closed) if (std::binary_search(set->rules[i].within.begin(), set->rules[i].within.end(), in)) return true;
  return false;
}
// Whether a tag (its name in lower case) is under a lock on a tag this device has not unlocked: such a tag is changed,
// renamed or dropped only once it is, or a device could take a file out of the lock by taking it out of the tag.
static bool tag_closed(const LockSet &set, const std::vector<size_t> &closed, const string &key) {
  for (size_t i : closed) for (const string &t : set.rules[i].tags) if (key == t || starts_with(key, t + ":")) return true;
  return false;
}
// The locks of one kind ("locks", by folder, or "tagLocks", by tag) as they are to be kept, from what a device sent and
// what is stored. A stored lock with a password stays exactly as it is unless this device has unlocked it: no paired
// device can take a lock away, or change its password, without it. A new lock, or a password given to one waiting for
// it, is taken only with the password the others have (the reader's one password: the same salt and hash), or as the
// first; otherwise it is left out. A lock waiting for its password (no salt and hash) is kept as sent.
// `kind`: 0 folders ("locks"), 1 tags ("tagLocks"), 2 collections by id ("collLocks").
static cJSON *guarded_locks(const cJSON *sent, const cJSON *stored, std::set<std::pair<string, string>> &shared, const string &device, int kind) {
  const bool by_tag = kind == 1;
  auto key_of = [&](const cJSON *l) -> string {
    if (!l->string || !cJSON_IsObject(l)) return "";
    if (by_tag) { const string n = trim(l->string); return n.empty() || n.size() > TAG_NAME_MOST || std::any_of(n.begin(), n.end(), [](unsigned char c) { return c < 0x20 || c == 0x7f; }) ? "" : n; }
    if (kind == 2) { const string id = l->string; return !id.empty() && id.size() <= 40 && std::all_of(id.begin(), id.end(), [](unsigned char c) { return std::isalnum(c) || c == '_' || c == '-'; }) ? id : ""; }
    Strings parts;
    return clean_parts(l->string, parts, true) ? join(parts) : "";
  };
  auto rule_key = [&](const string &k) { return by_tag ? "#" + lower(k) : kind == 2 ? "collection:" + k : k; };
  auto same_key = [&](const string &a, const string &b) { return by_tag ? lower(a) == lower(b) : a == b; };
  auto entry = [](const string &salt, const string &hash, const cJSON *rounds) {
    cJSON *o = cJSON_CreateObject();
    if (lock_b64(salt, 64) && lock_b64(hash, 128)) {
      cJSON_AddStringToObject(o, "salt", salt.c_str());
      cJSON_AddStringToObject(o, "hash", hash.c_str());
      if (cJSON_IsNumber(rounds) && rounds->valuedouble >= 1000 && rounds->valuedouble <= 5000000) cJSON_AddNumberToObject(o, "rounds", static_cast<double>(static_cast<long>(rounds->valuedouble)));
    }
    return o;
  };
  auto stored_of = [&](const string &k) -> const cJSON * {
    const cJSON *l;
    cJSON_ArrayForEach(l, stored) if (l->string && same_key(key_of(l), k)) return l;
    return nullptr;
  };
  auto has_pw = [](const cJSON *l) { return l && lock_b64(str_of(l, "salt"), 64) && lock_b64(str_of(l, "hash"), 128); };
  cJSON *clean = cJSON_CreateObject();
  std::set<string> done;
  const cJSON *l;
  if (cJSON_IsObject(sent)) cJSON_ArrayForEach(l, sent) {
    const string k = key_of(l);
    if (k.empty() || done.count(by_tag ? lower(k) : k)) continue;
    const cJSON *was = stored_of(k);
    const bool open = granted(device, rule_key(k));
    const string salt = str_of(l, "salt"), hash = str_of(l, "hash");
    cJSON *keep = nullptr;
    if (has_pw(was) && !open) keep = cJSON_Duplicate(was, true);                       // locked to this device: as stored
    else if (lock_b64(salt, 64) && lock_b64(hash, 128)) {
      if ((has_pw(was) && open) || shared.empty() || shared.count({salt, hash})) {
        keep = entry(salt, hash, cJSON_GetObjectItemCaseSensitive(l, "rounds"));
        shared.insert({salt, hash});   // the first password of all is the one the rest must have
      }
      else if (was) keep = cJSON_Duplicate(was, true);                                    // another password: not taken
    } else keep = entry("", "", nullptr);                                                 // waiting for its password
    if (!keep) continue;
    done.insert(by_tag ? lower(k) : k);
    cJSON_AddItemToObject(clean, (was && was->string ? key_of(was) : k).c_str(), keep);
  }
  // A stored lock the device left out is kept, unless the device has unlocked it (or it has no password yet).
  if (cJSON_IsObject(stored)) cJSON_ArrayForEach(l, stored) {
    const string k = key_of(l);
    if (k.empty() || done.count(by_tag ? lower(k) : k) || !has_pw(l) || granted(device, rule_key(k))) continue;
    done.insert(by_tag ? lower(k) : k);
    cJSON_AddItemToObject(clean, k.c_str(), cJSON_Duplicate(l, true));
  }
  return clean;
}
// The passwords stored locks have, as salt and hash: what a new lock must match (see guarded_locks).
static std::set<std::pair<string, string>> lock_passwords(const cJSON *settings) {
  std::set<std::pair<string, string>> out;
  for (const char *kind : {"locks", "tagLocks", "collLocks"}) {
    const cJSON *l;
    cJSON_ArrayForEach(l, cJSON_GetObjectItemCaseSensitive(settings, kind)) {
      const string salt = str_of(l, "salt"), hash = str_of(l, "hash");
      if (lock_b64(salt, 64) && lock_b64(hash, 128)) out.insert({salt, hash});
    }
  }
  return out;
}
// The document list as a device that has not unlocked everything sees it: the same list, written again without what is
// locked for it (each entry read on its own, its "path" and its front matter's "tags" looked at). Made from the list
// the server keeps and kept beside it, a few at a time, one for each set of locks still closed (`sig`).
struct ListCut { string sig; std::shared_ptr<ListFile> file; std::shared_ptr<const string> mem; };
static std::vector<ListCut> list_cuts;   // under listing_lock
static bool cut_list(FILE *in, const string *in_mem, Sink &out, const LockSet &set, const std::vector<size_t> &closed) {
  string obj;
  int depth = 0;
  bool quoted = false, escaped = false, first = true;
  size_t at = 0;
  char buf[16384];
  out.put("[");
  for (;;) {
    size_t n;
    const char *d;
    if (in_mem) { if (at >= in_mem->size()) break; n = std::min(sizeof buf, in_mem->size() - at); d = in_mem->data() + at; at += n; }
    else { n = std::fread(buf, 1, sizeof buf, in); if (!n) break; d = buf; }
    for (size_t i = 0; i < n; i++) {
      const char c = d[i];
      if (depth >= 2 || (depth == 1 && c == '{')) obj.push_back(c);
      if (quoted) { if (escaped) escaped = false; else if (c == '\\') escaped = true; else if (c == '"') quoted = false; continue; }
      if (c == '"') { quoted = true; continue; }
      if (c == '[' || c == '{') { depth++; continue; }
      if (c != ']' && c != '}') continue;
      depth--;
      if (depth != 1 || c != '}') continue;
      Json e(cJSON_ParseWithLength(obj.data(), obj.size()));
      Strings tags;
      const cJSON *t;
      cJSON_ArrayForEach(t, cJSON_GetObjectItemCaseSensitive(e.p, "tags")) if (cJSON_IsString(t)) tags.push_back(t->valuestring);
      const string path = str_of(e.p, "path");
      if (e.p && !path.empty() && !locked_in(set, closed, path, &tags)) { if (!first) out.put(","); out.put(obj.data(), obj.size()); first = false; }
      obj.clear();
      if (obj.capacity() > (64u << 10)) obj.shrink_to_fit();
    }
  }
  out.put("]");
  out.flush();
  return out.ok && (in_mem || !std::ferror(in));
}
// PBKDF2-SHA-256 of the password over the lock's salt, as base64: what the reader's lockHash makes.
static string lock_hash(const string &password, const string &salt_b64, unsigned rounds) {
  unsigned char salt[64], out[32];
  size_t n = 0;
  if (mbedtls_base64_decode(salt, sizeof salt, &n, reinterpret_cast<const unsigned char *>(salt_b64.data()), salt_b64.size()) != 0) return "";
  if (mbedtls_pkcs5_pbkdf2_hmac_ext(MBEDTLS_MD_SHA256, reinterpret_cast<const unsigned char *>(password.data()), password.size(), salt, n, rounds, sizeof out, out) != 0) return "";
  unsigned char b64[64];
  size_t m = 0;
  if (mbedtls_base64_encode(b64, sizeof b64, &m, out, sizeof out) != 0) return "";
  return string(reinterpret_cast<char *>(b64), m);
}

// ---- the index of what a workspace holds, by its bytes ---------------------------------------------------------------
// ORGANIZATION.md, step 4 (and step 8, which fills it for the files that were there before it): the same bytes arriving
// again are the same item, so an upload that asks (`merge=1`) is not written a second time when a file with its SHA-256
// and its size is in the workspace already; the answer names that file instead. Kept across restarts, unlike `prints`,
// in the workspace's hidden `.hub-index/` (not listed, watched or served; an upload cannot write a hidden name):
//   by-hash/<first two hex digits>   lines "sha256 TAB size TAB mtime TAB path": "is this here, and where" reads one
//                                    small file and nothing else; a bucket past 64 KB is written again without its
//                                    lines that no longer hold.
//   by-path.jsonl                    a line for each file indexed: { path, size, mtime, sha256, at, from? }, where it
//                                    came from (the paired device, the path as it was sent, the label given at upload).
// A line is believed only while the file at its path has that size and time, as `prints` is; anything else is passed over.
static std::mutex index_lock;
static bool hex64(const string &h) { return h.size() == 64 && std::all_of(h.begin(), h.end(), [](unsigned char c) { return std::isdigit(c) || (c >= 'a' && c <= 'f'); }); }
static string bucket_file(const string &base, const string &hex) { return base + "/.hub-index/by-hash/" + hex.substr(0, 2); }
struct IndexLine { string hex, rel; unsigned long long size = 0; long long mtime = 0; };
static bool index_line(const string &line, IndexLine &l) {
  size_t a = line.find('\t'), b = a == string::npos ? a : line.find('\t', a + 1), c = b == string::npos ? b : line.find('\t', b + 1);
  if (c == string::npos) return false;
  l.hex = line.substr(0, a);
  l.rel = line.substr(c + 1);
  char *end = nullptr;
  const string sz = line.substr(a + 1, b - a - 1), mt = line.substr(b + 1, c - b - 1);
  l.size = std::strtoull(sz.c_str(), &end, 10);
  if (sz.empty() || *end) return false;
  l.mtime = std::strtoll(mt.c_str(), &end, 10);
  if (mt.empty() || *end) return false;
  Strings parts;
  return hex64(l.hex) && clean_parts(l.rel, parts, true) && join(parts) == l.rel;
}
// Whether the line still holds: a plain file at its path, inside the workspace, of its size and time.
// `served`: a file in a folder served where it is counts (the copies, the pass); merging an upload into one does not
// (same_in): the hub would then hold the bytes only in a folder it does not own, which can go at any time.
static bool index_holds(const string &base, const IndexLine &l, bool served = true) {
  const string abs = base + "/" + l.rel;
  struct stat st;
  return ::stat(abs.c_str(), &st) == 0 && S_ISREG(st.st_mode) && static_cast<unsigned long long>(st.st_size) == l.size
    && static_cast<long long>(st.st_mtime) == l.mtime && (within(abs, base) || (served && in_served(abs, base)));   // a folder served where it is: read, never written
}
// A line of a folder served where it is whose drive is away (the link at the top of the workspace leads nowhere now):
// kept when a bucket is written again, so the folder's files are known when it comes back (the pass's by-dir lines,
// which it trusts, are kept likewise until it is gone through again).
static bool index_away(const string &base, const IndexLine &l) {
  const size_t slash = l.rel.find('/');
  const string top = base + "/" + l.rel.substr(0, slash);
  return slash != string::npos && sys::is_link(top) && !is_dir(top);
}
// The path of a file in `base` with these bytes (its SHA-256 and its size), other than `besides`; "" when there is none.
static string same_in(const string &base, const string &hex, unsigned long long size, const string &besides = "") {
  if (!hex64(hex)) return "";
  std::lock_guard<std::mutex> g(index_lock);
  std::ifstream in(bucket_file(base, hex));
  string line, found;
  IndexLine l;
  while (std::getline(in, line)) {
    if (line.compare(0, 64, hex) != 0 || !index_line(line, l) || l.size != size || l.rel == besides || kept_by_another(l.rel)) continue;   // never another program's file
    if (index_holds(base, l, false)) found = l.rel;   // the last line that holds: the one indexed latest (never in a served folder)
  }
  return found;
}
// By folder (step 8): `.hub-index/by-dir/<16 hex digits of the folder's path>`, lines "size TAB mtime TAB sha256 TAB
// path", so "is this file indexed as it is now" reads one small file, and the pass over a folder reads it once.
static uint64_t fnv64(const string &text) {
  uint64_t h = 1469598103934665603ULL;
  for (char ch : text) h = (h ^ static_cast<unsigned char>(ch)) * 1099511628211ULL;
  return h;
}
// A bucket written again with only the lines `keep` says yes to (given each line and its number), streamed from the old
// file into a new one beside it and put in its place: nothing of it is held whole. Returns the new size, or -1.
template <class Keep> static long long rewrite_lines(const string &file, Keep keep) {
  std::ifstream in(file);
  if (!in) return -1;
  const string tmp = file + "." + secure::random_hex(4) + ".tmp";
  FILE *f = std::fopen(tmp.c_str(), "wb");
  if (!f) return -1;
  string line;
  bool ok = true;
  long long size = 0;
  for (size_t n = 0; ok && std::getline(in, line); n++) {
    if (!keep(line, n)) continue;
    line += '\n';
    ok = std::fwrite(line.data(), 1, line.size(), f) == line.size();
    size += static_cast<long long>(line.size());
  }
  in.close();
  if (std::fclose(f) != 0 || !ok) { ::unlink(tmp.c_str()); return -1; }
  if (!sys::replace(tmp, file)) { ::unlink(tmp.c_str()); return -1; }   // on Windows, a file open elsewhere: left as it was
  return size;
}
static string dir_bucket(const string &base, const string &rel) {
  const unsigned long long h = fnv64(dirname_of(rel));
  char name[17];
  std::snprintf(name, sizeof name, "%016llx", h);
  return base + "/.hub-index/by-dir/" + name;
}
static bool dir_line(const string &line, IndexLine &l) {   // the same fields, in the by-folder order
  size_t a = line.find('\t'), b = a == string::npos ? a : line.find('\t', a + 1), c = b == string::npos ? b : line.find('\t', b + 1);
  if (c == string::npos) return false;
  char *end = nullptr;
  const string sz = line.substr(0, a), mt = line.substr(a + 1, b - a - 1);
  l.size = std::strtoull(sz.c_str(), &end, 10);
  if (sz.empty() || *end) return false;
  l.mtime = std::strtoll(mt.c_str(), &end, 10);
  if (mt.empty() || *end) return false;
  l.hex = line.substr(b + 1, c - b - 1);
  l.rel = line.substr(c + 1);
  return hex64(l.hex) && !l.rel.empty();
}
static std::atomic<unsigned long long> index_gen{1};   // moves with every file indexed: what GET /api/same worked out from
// The SHA-256 the index has for this file as it is now (its size and time), or "".
static string indexed_hex(const string &base, const string &rel, unsigned long long size, long long mtime) {
  std::lock_guard<std::mutex> g(index_lock);
  std::ifstream in(dir_bucket(base, rel));
  string line, hex;
  IndexLine l;
  while (std::getline(in, line)) if (dir_line(line, l) && l.rel == rel && l.size == size && l.mtime == mtime) hex = l.hex;
  return hex;
}
// A by-hash line let go by a compaction (below) because its file was not there, while its folder was away (taken out and
// put back, a folder served where it is stopped and served again), would not be written again when the folder came
// back: the pass trusts the folder's by-dir lines, which still say the file is known. So the folders of the lines let go
// are written to `.hub-index/recheck` (a by-dir bucket's name a line), and the pass, at such a folder, puts back the
// by-hash line of each file its by-dir lines know (pass_recheck). At most RECHECK_MOST bytes; past that, or past
// RECHECK_ONCE folders at once, `.hub-index/recheck-all` says every folder is to be looked at once (REVIEW.md 174).
static const size_t RECHECK_ONCE = 256;
static const long long RECHECK_MOST = 64 << 10;
static void recheck_later(const string &base, const std::unordered_set<string> &dirs, bool overflow) {   // index_lock held
  if (dirs.empty() && !overflow) return;
  const string file = base + "/.hub-index/recheck";
  struct stat st;
  if (!overflow && (::stat(file.c_str(), &st) != 0 || st.st_size + static_cast<long long>(dirs.size()) * 17 <= RECHECK_MOST)) {
    if (FILE *f = std::fopen(file.c_str(), "ab")) {
      for (const string &d : dirs) std::fprintf(f, "%s\n", d.c_str());
      if (std::fclose(f) == 0) return;
    }
  }
  if (FILE *f = std::fopen((base + "/.hub-index/recheck-all").c_str(), "wb")) std::fclose(f);
}
static uint64_t hash_compacted[256];   // each by-hash bucket's size after it was last written again (0: not since start-up)
static uint64_t from_compacted = 0;     // by-path.jsonl's size after it was last written again
static string compacted_root;           // the workspace those are of: another one opened starts them again (under index_lock)
static void compacted_for(const string &base) {
  if (compacted_root == base) return;
  compacted_root = base;
  std::fill(std::begin(hash_compacted), std::end(hash_compacted), 0);
  from_compacted = 0;
}
static void index_file(const string &base, const string &rel, const string &hex, unsigned long long size, long long mtime, const string &device, const string &sent, const string &label, bool logged = true) {
  if (!hex64(hex)) return;
  std::lock_guard<std::mutex> g(index_lock);
  index_gen++;
  {
    const string bucket = dir_bucket(base, rel);
    make_dirs(dirname_of(bucket));
    if (FILE *f = std::fopen(bucket.c_str(), "ab")) {
      std::fprintf(f, "%llu\t%lld\t%s\t%s\n", size, mtime, hex.c_str(), rel.c_str());
      std::fclose(f);
    }
  }
  const string bucket = bucket_file(base, hex);
  make_dirs(dirname_of(bucket));
  struct stat st;
  const int slot = std::stoi(hex.substr(0, 2), nullptr, 16);
  compacted_for(base);
  if (::stat(bucket.c_str(), &st) == 0 && st.st_size > (64 << 10) && static_cast<uint64_t>(st.st_size) > 2 * hash_compacted[slot]) {
    // Written again with only the lines that still hold, each path once (its latest line), so a bucket stays small; and
    // only once it has grown to twice what it was the last time, so a bucket of many copies of one file (a folder of
    // 15,000 pictures of one byte) is not written again at every line added. Held meanwhile: a number for each path.
    std::unordered_map<uint64_t, size_t> last;   // FNV of the path -> the number of its latest line that holds
    std::unordered_set<string> dropped;           // the by-dir buckets of the lines let go (at most RECHECK_ONCE)
    bool overflow = false;
    {
      std::ifstream in(bucket);
      string line;
      IndexLine l;
      for (size_t n = 0; std::getline(in, line); n++) {
        if (!index_line(line, l)) continue;
        if (index_holds(base, l) || index_away(base, l)) last[fnv64(l.rel)] = n;
        else if (dropped.size() < RECHECK_ONCE) dropped.insert(basename_of(dir_bucket(base, l.rel)));
        else overflow = true;
      }
    }
    recheck_later(base, dropped, overflow);
    IndexLine l;
    const long long now = rewrite_lines(bucket, [&](const string &line, size_t n) { if (!index_line(line, l)) return false; auto it = last.find(fnv64(l.rel)); return it != last.end() && it->second == n; });
    hash_compacted[slot] = now < 0 ? static_cast<uint64_t>(st.st_size) : static_cast<uint64_t>(now);
  }
  if (FILE *f = std::fopen(bucket.c_str(), "ab")) {
    std::fprintf(f, "%s\t%llu\t%lld\t%s\n", hex.c_str(), size, mtime, rel.c_str());
    std::fclose(f);
  }
  Json line(cJSON_CreateObject());
  cJSON_AddStringToObject(line.p, "path", rel.c_str());
  cJSON_AddNumberToObject(line.p, "size", static_cast<double>(size));
  cJSON_AddNumberToObject(line.p, "mtime", static_cast<double>(mtime));
  cJSON_AddStringToObject(line.p, "sha256", hex.c_str());
  cJSON_AddStringToObject(line.p, "at", now_iso().c_str());
  if (!device.empty() || !sent.empty() || !label.empty()) {
    cJSON *from = cJSON_AddObjectToObject(line.p, "from");
    if (!device.empty()) cJSON_AddStringToObject(from, "device", device.c_str());
    if (!sent.empty() && sent != rel) cJSON_AddStringToObject(from, "rel", sent.c_str());
    if (!label.empty()) cJSON_AddStringToObject(from, "label", label.c_str());
  }
  // Where things came from, written for an upload (not for the pass, which knows nothing of it). The pass writes it again
  // without the lines whose file has gone or changed once it is past 4 MB (compact_from); past 16 MB nothing more is written.
  if (!logged) return;
  const string paths = base + "/.hub-index/by-path.jsonl";
  if (::stat(paths.c_str(), &st) == 0 && st.st_size > (16 << 20)) return;
  if (FILE *f = std::fopen(paths.c_str(), "ab")) {
    const string text = dump(line.p, false) + "\n";
    std::fwrite(text.data(), 1, text.size(), f);
    std::fclose(f);
  }
}

// ---- the pass over what was there before the index (ORGANIZATION.md, step 8) ------------------------------------------
// Uploads are indexed as they arrive (above); the files that were in the workspace before, or were put there by hand, are
// found by this pass: a thread of its own going through the workspace a folder at a time, reading that folder's by-dir
// bucket once for what is indexed already and hashing only the files that are not (or that changed), one at a time, in
// 32 KB pieces, giving way before each piece while a request is being answered, its body sent included (and for 300 ms
// after the last; never more than PASS_YIELD_MS at a time, so a stream of requests slows it but cannot stop it). The file
// is opened so that others may rename or remove it meanwhile (sys::open_read: FILE_SHARE_DELETE on Windows), closed while
// it waits, and opened again where it was, if it is still as it was. It begins again from the top after a restart: what was done is found in the buckets and passed
// over. A folder served where it is is read (hashed), never written: its lines are kept here.
// What it holds at once, whatever the folder: the keys of what the folder's bucket says is indexed (8 bytes a file, up
// to KNOWN_MOST), at most PASS_CHUNK names to hash and PASS_DIRS subfolders' names (a wider folder is gone through again
// for the rest), one bucket line, one 32 KB piece.
static std::atomic<int> serving{0};                 // answers being given now (http::Options::busy; the live line not counted)
static std::atomic<long long> served_at{0};          // when the last one ended, in steady milliseconds
static long long steady_ms() { return std::chrono::duration_cast<std::chrono::milliseconds>(std::chrono::steady_clock::now().time_since_epoch()).count(); }
// How far the pass has got. `seen`, `known`, `hashed`: this pass (or the last, once it ended); `whole`: the last ended
// having been over everything; `root`: the workspace it was over (GET /api/index says nothing of another's).
struct PassNow {
  std::atomic<bool> busy{false}, paused{false}, whole{false};
  std::atomic<unsigned long long> seen{0}, known{0}, hashed{0}, left{0};   // left: passed over for now (too new, changed while read)
  std::atomic<long long> ended{0};
  std::mutex m;
  string root;   // under m
};
static PassNow pass_now;
static string index_dir(const string &base) { return base + "/.hub-index"; }
static bool index_paused(const string &base) { return is_file(index_dir(base) + "/paused"); }
static const long long PASS_YIELD_MS = 2000;
static bool pass_stop(const string &base) { return root_now() != base || pass_now.paused.load(); }
static bool pass_quiet() { return serving.load() == 0 && steady_ms() - served_at.load() > 300; }
// Waits until nothing is being answered (at most PASS_YIELD_MS); false when the pass is to stop (another workspace, or
// paused from the settings).
static bool pass_wait(const string &base) {
  const long long began = steady_ms();
  for (;;) {
    if (pass_stop(base)) return false;
    if (pass_quiet() || steady_ms() - began > PASS_YIELD_MS) return true;
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
  }
}
// A file's SHA-256, read gently (above), as it was listed (`size`, `mtime`); "" when it could not be read through, it
// changed meanwhile, or the pass was told to stop.
static string hash_gently(const string &base, const string &abs, uint64_t size, int64_t mtime) {
  mbedtls_sha256_context ctx;
  mbedtls_sha256_init(&ctx);
  mbedtls_sha256_starts(&ctx, 0);
  std::vector<unsigned char> buf(32u << 10);
  fs::Reader f;
  bool open = false, ok = true;
  uint64_t at = 0;
  const auto same_now = [&]() { struct stat st; return ::stat(abs.c_str(), &st) == 0 && static_cast<uint64_t>(st.st_size) == size && static_cast<int64_t>(st.st_mtime) == mtime; };
  for (;;) {
    if (!pass_quiet()) {
      if (open) { f.close(); open = false; }   // not held open across a wait
      if (!pass_wait(base)) { ok = false; break; }
    }
    if (!open) {
      if (!same_now() || !f.open(abs) || (at && !f.seek(at))) { ok = false; break; }
      open = true;
    }
    const size_t n = f.read(buf.data(), buf.size());
    if (n > 0) mbedtls_sha256_update(&ctx, buf.data(), n);
    at += n;
    if (n < buf.size()) { ok = at == size; break; }
  }
  f.close();
  unsigned char out[32];
  mbedtls_sha256_finish(&ctx, out);
  mbedtls_sha256_free(&ctx);
  return ok && same_now() ? secure::hex(out, sizeof out) : "";
}
// A file as the pass knows it: its name, size and time, as one number (FNV-1a), for the folder's set of what is indexed.
static uint64_t pass_key(const char *name, uint64_t size, int64_t time) {
  uint64_t h = 1469598103934665603ULL;
  for (const char *c = name; *c; c++) h = (h ^ static_cast<unsigned char>(*c)) * 1099511628211ULL;
  for (int i = 0; i < 8; i++) h = (h ^ ((size >> (8 * i)) & 0xff)) * 1099511628211ULL;
  for (int i = 0; i < 8; i++) h = (h ^ ((static_cast<uint64_t>(time) >> (8 * i)) & 0xff)) * 1099511628211ULL;
  return h;
}
// A name the pass passes over: what an upload could not be named (a control character, a backslash), so that a line of
// the index is never broken by one.
static bool pass_name_ok(const string &name) {
  for (unsigned char c : name) if (c < 0x20 || c == 0x7f || c == '\\') return false;
  return true;
}
// Files that changed while they were read (a recording being written, a disk image in use): not read again until they
// have been left alone for ten times --index-settle (ten minutes), so a large file that keeps changing is not read whole
// at every pass. At most 1024 remembered (FNV of the path -> when), the oldest let go.
static std::mutex unsettled_lock;
static std::map<uint64_t, long long> unsettled;
static long long pass_settle_s = 60;   // --index-settle: how long a file is left alone before it is read (the checks use 0)
static bool settled(const string &rel, int64_t mtime) {
  const long long age = static_cast<long long>(std::time(nullptr)) - mtime;
  if (age >= 0 && age < pass_settle_s) return false;   // changed in the last minute: being written, perhaps (a time ahead of the clock is not waited for)
  std::lock_guard<std::mutex> g(unsettled_lock);
  auto it = unsettled.find(fnv64(rel));
  return it == unsettled.end() || steady_ms() - it->second >= pass_settle_s * 10 * 1000;
}
static void unsettle(const string &rel) {
  std::lock_guard<std::mutex> g(unsettled_lock);
  if (unsettled.size() >= 1024) unsettled.erase(std::min_element(unsettled.begin(), unsettled.end(), [](const auto &a, const auto &b) { return a.second < b.second; }));
  unsettled[fnv64(rel)] = steady_ms();
}
// One folder's files to hash, packed: their names in one buffer, each ending in a 0 byte, with their size and time.
struct PassFiles {
  std::vector<char> text;
  struct At { uint32_t name; uint64_t size; int64_t time; };
  std::vector<At> at;
  void add(const char *name, uint64_t size, int64_t time) { at.push_back({static_cast<uint32_t>(text.size()), size, time}); text.insert(text.end(), name, name + std::strlen(name) + 1); }
  const char *name(size_t i) const { return text.data() + at[i].name; }
  void clear() { text.clear(); at.clear(); }
};
static const size_t PASS_CHUNK = 2048, PASS_DIRS = 1024, KNOWN_MOST = 1u << 20;
// The folders this pass is to put by-hash lines back for (recheck_later): read at its start, the FNV of each name.
struct Recheck { std::vector<uint64_t> dirs, done; size_t lines = 0; bool all = false; };
static Recheck recheck;   // the pass's thread alone
static void recheck_begin(const string &base) {
  recheck = Recheck();
  recheck.all = is_file(index_dir(base) + "/recheck-all");
  std::lock_guard<std::mutex> g(index_lock);
  std::ifstream in(index_dir(base) + "/recheck");
  string line;
  while (std::getline(in, line) && recheck.lines * 17 < static_cast<size_t>(RECHECK_MOST) * 2) { recheck.lines++; recheck.dirs.push_back(fnv64(line)); }
  std::sort(recheck.dirs.begin(), recheck.dirs.end());
}
// The lines read at the start whose folder was looked at are let go; those added meanwhile, and the folders still away,
// stay. `recheck-all` goes only after a pass over everything.
static void recheck_end(const string &base, bool whole) {
  std::sort(recheck.done.begin(), recheck.done.end());
  if (recheck.lines) {
    std::lock_guard<std::mutex> g(index_lock);
    rewrite_lines(index_dir(base) + "/recheck", [&](const string &line, size_t n) { return n >= recheck.lines || !std::binary_search(recheck.done.begin(), recheck.done.end(), fnv64(line)); });
  }
  if (recheck.all && whole) ::unlink((index_dir(base) + "/recheck-all").c_str());
  recheck = Recheck();
}
// Puts back the by-hash line of each file of this folder that its by-dir lines know as it is now, where a compaction let
// it go. False when the pass is to stop.
static bool pass_recheck(const string &base, const string &bucket, const string &rel) {
  std::ifstream in(bucket);   // read a line at a time; a rewrite meanwhile is a file put in its place
  string line;
  IndexLine l;
  while (std::getline(in, line)) {
    if (!dir_line(line, l) || dirname_of(l.rel) != rel || !index_holds(base, l)) continue;
    if (!pass_quiet() && !pass_wait(base)) return false;
    std::lock_guard<std::mutex> g(index_lock);
    const string hb = bucket_file(base, l.hex);
    std::ifstream hin(hb);
    string hl;
    IndexLine h;
    bool there = false;
    while (!there && std::getline(hin, hl)) there = hl.compare(0, 64, l.hex) == 0 && index_line(hl, h) && h.rel == l.rel && h.size == l.size && h.mtime == l.mtime;
    hin.close();
    if (there) continue;
    make_dirs(dirname_of(hb));
    if (FILE *f = std::fopen(hb.c_str(), "ab")) {
      std::fprintf(f, "%s\t%llu\t%lld\t%s\n", l.hex.c_str(), l.size, l.mtime, l.rel.c_str());
      std::fclose(f);
      index_gen++;
    }
  }
  return true;
}
// The pass over one folder and what is under it. False when it was told to stop (the rest waits for the next pass).
// `real`: the folder's own path with its links followed, so that a link inside the workspace back to a folder above it
// (data/all -> .) is not gone down again and again.
static bool pass_dir(const string &base, const string &dir, const string &rel, const string &real) {
  if (depth_of(rel) > profile.max_depth) return true;
  if (!pass_quiet() && !pass_wait(base)) return false;   // between folders too, so a pass with nothing to hash gives way, and stops when told
  const auto skip = [&](const fs::Entry &e, const string &name, const string &abs) {
    if (name.empty() || name[0] == '.' || name == "node_modules" || abs == WWW || !pass_name_ok(name)) return true;   // hidden (the hub's own among them), the page
    if (rel.empty() && (name == "notes" || name == "hub.json")) return true;                                        // the hub's own files
    if (sys::is_link(abs) && !within(abs, base) && !in_served(abs)) return true;                                    // a link out that is not served
    return !e.dir && ends_with(name, ".tmp");
  };
  const auto in_set = [](const std::vector<uint64_t> &v, uint64_t k) { return std::binary_search(v.begin(), v.end(), k); };
  // The folder's files first, then its subfolders: what the files took (the bucket's keys, those tried) is let go before
  // going down, so a deep folder's ancestors hold nothing of theirs but the names of their subfolders still to go.
  {
    const string bucket = dir_bucket(base, rel.empty() ? "x" : rel + "/x");
    // What the bucket says is indexed in this folder, read once: a key for each line (name, size, time), sorted.
    std::vector<uint64_t> known;
    size_t lines = 0, files = 0;
    bool partial = false;   // a folder past KNOWN_MOST files: the rest are looked up in the bucket, a chunk at a time
    {
      std::lock_guard<std::mutex> g(index_lock);
      std::ifstream in(bucket);
      string line;
      IndexLine l;
      while (std::getline(in, line)) {
        lines++;
        if (!dir_line(line, l) || dirname_of(l.rel) != rel) continue;
        if (known.size() >= KNOWN_MOST) { partial = true; continue; }
        known.push_back(pass_key(basename_of(l.rel).c_str(), l.size, l.mtime));
      }
    }
    std::sort(known.begin(), known.end());
    const uint64_t me = fnv64(basename_of(bucket));
    const bool listed = std::binary_search(recheck.dirs.begin(), recheck.dirs.end(), me);
    if (!known.empty() && (recheck.all || listed) && !pass_recheck(base, bucket, rel)) return false;
    if (listed) recheck.done.push_back(me);   // a folder that is here was looked at; one still away stays listed
    std::vector<uint64_t> tried;   // keys hashed (or tried) in this pass, sorted as they are added in batches
    PassFiles todo;
    for (int round = 0;; round++) {
      // Gone through again for each further PASS_CHUNK files to hash; counted the first time.
      todo.clear();
      bool more = false;
      fs::each(dir, [&](const fs::Entry &e) {
        const string name = e.name, abs = dir + "/" + name;
        if (e.dir || skip(e, name, abs)) return;
        const uint64_t k = pass_key(name.c_str(), e.size, e.time);
        if (round == 0) { files++; pass_now.seen++; }
        if (in_set(known, k)) { if (round == 0) pass_now.known++; return; }
        if (in_set(tried, k)) return;
        if (todo.at.size() < PASS_CHUNK) todo.add(name.c_str(), e.size, e.time); else more = true;
      });
      // A folder past KNOWN_MOST: what is to hash is looked up in the bucket once more (this chunk's names only).
      if (partial && !todo.at.empty()) {
        std::unordered_map<uint64_t, size_t> here;
        for (size_t i = 0; i < todo.at.size(); i++) here.emplace(pass_key(todo.name(i), todo.at[i].size, todo.at[i].time), i);
        std::vector<bool> has(todo.at.size(), false);
        {
          std::lock_guard<std::mutex> g(index_lock);
          std::ifstream in(bucket);
          string line;
          IndexLine l;
          while (std::getline(in, line)) {
            if (!dir_line(line, l) || dirname_of(l.rel) != rel) continue;
            auto it = here.find(pass_key(basename_of(l.rel).c_str(), l.size, l.mtime));
            if (it != here.end()) has[it->second] = true;
          }
        }
        PassFiles left;
        for (size_t i = 0; i < todo.at.size(); i++) {
          if (has[i]) { pass_now.known++; tried.push_back(pass_key(todo.name(i), todo.at[i].size, todo.at[i].time)); }
          else left.add(todo.name(i), todo.at[i].size, todo.at[i].time);
        }
        todo = std::move(left);
      }
      const size_t was = tried.size();
      for (size_t i = 0; i < todo.at.size(); i++) {
        tried.push_back(pass_key(todo.name(i), todo.at[i].size, todo.at[i].time));
        const string r = rel.empty() ? todo.name(i) : rel + "/" + todo.name(i), abs = dir + "/" + todo.name(i);
        if (!settled(r, todo.at[i].time)) { pass_now.left++; continue; }   // left for a later pass
        const string hex = hash_gently(base, abs, todo.at[i].size, todo.at[i].time);
        if (hex.empty()) { if (pass_stop(base)) return false; pass_now.left++; unsettle(r); continue; }   // unreadable, or changed while read
        index_file(base, r, hex, todo.at[i].size, todo.at[i].time, "", "", "", false);
        pass_now.known++;
        pass_now.hashed++;
      }
      std::sort(tried.begin() + static_cast<std::ptrdiff_t>(was), tried.end());
      std::inplace_merge(tried.begin(), tried.begin() + static_cast<std::ptrdiff_t>(was), tried.end());
      if (more && tried.size() >= KNOWN_MOST) { pass_now.left++; break; }   // 8 bytes a file tried, at most KNOWN_MOST: the rest at a later pass
      if (!more) break;
    }
    // The bucket written again with only the lines that still hold, once it has gathered more than a quarter over what
    // the folder holds (files changed, taken out, or indexed twice).
    if (lines > files + files / 4 + 16) {
      known = std::vector<uint64_t>();
      tried = std::vector<uint64_t>();
      std::lock_guard<std::mutex> g(index_lock);
      IndexLine l;
      std::unordered_set<uint64_t> seen_lines;   // FNV of each line kept: a line indexed twice is kept once
      // At most KNOWN_MOST lines remembered (about 32 bytes each); past that a line twice is kept twice, which costs only room.
      rewrite_lines(bucket, [&](const string &line, size_t) { return dir_line(line, l) && index_holds(base, l) && (seen_lines.size() >= KNOWN_MOST || seen_lines.insert(fnv64(line)).second); });
    }
  }
  // Then the subfolders, PASS_DIRS at a time (a wider folder is gone through again for the rest).
  std::vector<uint64_t> dirs_done;
  for (;;) {
    Strings folders, reals;
    bool more = false;
    fs::each(dir, [&](const fs::Entry &e) {
      const string name = e.name, abs = dir + "/" + name;
      if (!e.dir || skip(e, name, abs) || in_set(dirs_done, fnv64(name))) return;
      if (folders.size() >= PASS_DIRS) { more = true; return; }
      string to = real + "/" + name;
      if (sys::is_link(abs)) {
        if (!sys::real_path(abs, to)) return;
        if (to == real || starts_with(real, to + "/") || to == base || starts_with(base, to + "/")) return;   // back to a folder above: gone down already
      }
      folders.push_back(name);
      reals.push_back(to);
    });
    for (size_t i = 0; i < folders.size(); i++) {
      dirs_done.push_back(fnv64(folders[i]));
      if (!pass_dir(base, dir + "/" + folders[i], rel.empty() ? folders[i] : rel + "/" + folders[i], reals[i])) return false;
    }
    std::sort(dirs_done.begin(), dirs_done.end());
    if (more && dirs_done.size() >= KNOWN_MOST) { pass_now.left++; break; }   // 8 bytes a subfolder done, at most KNOWN_MOST
    if (!more) break;
  }
  return true;
}
// Where things came from (by-path.jsonl, written for uploads) written again without the lines whose file has gone or
// changed, once it has passed 4 MB and doubled since it was last written so (while its lines hold, it is not written
// again at every pass), or once it is near the 16 MB past which nothing more is written to it (index_file), so that it
// can never stop there for good.
static void compact_from(const string &base) {
  const string paths = index_dir(base) + "/by-path.jsonl";
  struct stat st;
  if (::stat(paths.c_str(), &st) != 0 || st.st_size <= (4 << 20)) return;
  std::lock_guard<std::mutex> g(index_lock);
  compacted_for(base);
  const uint64_t grown = static_cast<uint64_t>(st.st_size);
  if (grown <= 2 * from_compacted && !(grown >= (15u << 20) && grown > from_compacted + (1u << 20))) return;   // near the cap: once it has grown 1 MB
  const long long now = rewrite_lines(paths, [&](const string &line, size_t) {
    Json j(cJSON_Parse(line.c_str()));
    if (!j.p) return false;
    IndexLine l;
    l.rel = str_of(j.p, "path");
    const cJSON *size = cJSON_GetObjectItemCaseSensitive(j.p, "size"), *mtime = cJSON_GetObjectItemCaseSensitive(j.p, "mtime");
    if (l.rel.empty() || !cJSON_IsNumber(size) || !cJSON_IsNumber(mtime)) return false;
    l.size = static_cast<unsigned long long>(size->valuedouble);
    l.mtime = static_cast<long long>(mtime->valuedouble);
    return index_holds(base, l);
  });
  from_compacted = now < 0 ? static_cast<uint64_t>(st.st_size) : static_cast<uint64_t>(now);
}
// The thread: a pass a few seconds after start and after another workspace is opened, then again once the workspace has
// changed and at least 30 seconds have gone by since the last ended (one that failed included: it is not begun again at
// once), and every PASS_EVERY_MS whatever happened (the watcher sees a change made by hand only while a page is open,
// and a file held back as it changed while read is read again then). One that passed over files too new is begun again
// a little after they would have settled, at most three times running with nothing else changed. Paused from the
// settings (POST /api/index), it waits.
static const long long PASS_EVERY_MS = 15 * 60 * 1000;
static void index_loop() {
  unsigned long long done_gen = 0;
  string done_root;
  unsigned long long last_g = 0;   // the generation the last pass began at
  int again = 0;                    // passes begun again in a row for files passed over, nothing else changed
  long long wait_ms = 30000;
  for (;;) {
    std::this_thread::sleep_for(std::chrono::milliseconds(std::max(2000, profile.watch_ms * 4)));
    try {
      const string base = root_now();
      ROOT = base;   // what within() and in_served() go by, on this thread
      pass_now.paused = index_paused(base);
      if (pass_now.paused.load() || !is_dir(base)) continue;
      const unsigned long long g = generation.load();
      // Once in a while whatever happened, for what was put there by hand while no page was open (the watcher looks only
      // while one is) and for what was held back as it changed while read.
      const long long since = steady_ms() - pass_now.ended.load();
      if (base == done_root && ((g == done_gen && since < PASS_EVERY_MS) || since < wait_ms)) continue;
      { std::lock_guard<std::mutex> l(pass_now.m); pass_now.root = base; }
      pass_now.seen = 0;
      pass_now.known = 0;
      pass_now.hashed = 0;
      pass_now.left = 0;
      pass_now.whole = false;
      pass_now.busy = true;
      bool whole = false;
      string real = base;
      sys::real_path(base, real);
      try {
        recheck_begin(base);
        whole = pass_dir(base, base, "", real);
        recheck_end(base, whole);
      } catch (...) {}   // out of memory on a huge folder must not end the server
      if (whole) compact_from(base);
      pass_now.whole = whole;
      done_root = base;   // a pass that stopped, or failed, waits as one that ended does (paused or another workspace: begun again then)
      if (g != last_g) again = 0;   // the workspace changed since: the count begins again
      last_g = g;
      if (whole && pass_now.left.load() > 0 && again < 3) { done_gen = g - 1; again++; wait_ms = std::max(30000LL, pass_settle_s * 1000 + 5000); }
      else { done_gen = whole ? g : g - 1; again = 0; wait_ms = 30000; }
      pass_now.busy = false;
      pass_now.ended = steady_ms();
      if (pass_now.hashed.load() > 0) tell_clients("event: index\ndata: {}\n\n");   // pages ask for the copies again (GET /api/same)
    } catch (...) { pass_now.busy = false; pass_now.ended = steady_ms(); }
  }
}
// The sets of paths with the same bytes (GET /api/same), worked out from the by-hash buckets once the index has moved,
// a bucket at a time (each holds about a 256th of the files), into `.hub-index/same.txt`: a line a set, each of its
// paths as "size TAB mtime TAB path", separated by tabs, so that GET /api/same gives a path only while its file is still
// as it was indexed (a file changed or taken out since is left out without working the sets out again). Empty files are
// not sets (every empty file has the one SHA-256). Only the sets: a file alone is not written.
static std::mutex same_lock;
static unsigned long long same_gen = 0;
static string same_root;
static const size_t SAME_SORTED = 256, SAME_SET_MOST = 1000, SAME_FRONTS = 2000;
static bool same_sets_locked(const string &base) {   // with same_lock held
  const string file = index_dir(base) + "/same.txt";
  const unsigned long long gen = index_gen.load();   // a file indexed; one gone or changed is left out when served
  if (gen == same_gen && base == same_root && is_file(file)) return true;
  make_dirs(index_dir(base));
  const string tmp = file + "." + secure::random_hex(4) + ".tmp";
  FILE *out = std::fopen(tmp.c_str(), "wb");
  if (!out) return false;
  bool ok = true;
  static const char *HEX = "0123456789abcdef";
  for (int b = 0; b < 256 && ok; b++) {
    const string name = string(1, HEX[b >> 4]) + HEX[b & 15];
    const string bucket = base + "/.hub-index/by-hash/" + name;
    // Read twice, never more: first a key for each line that holds (its SHA-256's first 16 digits, its path's FNV, its
    // number), so that the lines of a SHA-256 held by two paths or more are known; then those lines' paths, grouped by
    // their whole SHA-256, at most SAME_SET_MOST of a set.
    struct Key { uint64_t hex, rel; uint32_t n; };
    std::vector<Key> keys;
    std::lock_guard<std::mutex> gi(index_lock);
    {
      std::ifstream in(bucket);
      string line;
      IndexLine l;
      for (uint32_t n = 0; std::getline(in, line); n++) {
        if (!index_line(line, l) || l.size == 0 || !index_holds(base, l)) continue;
        keys.push_back({std::strtoull(l.hex.substr(0, 16).c_str(), nullptr, 16), fnv64(l.rel), n});
      }
    }
    std::sort(keys.begin(), keys.end(), [](const Key &x, const Key &y) { return x.hex != y.hex ? x.hex < y.hex : x.rel != y.rel ? x.rel < y.rel : x.n > y.n; });
    std::vector<uint32_t> wanted;   // the numbers of the lines to give: one a path (its latest), of a SHA-256 two paths or more hold
    for (size_t i = 0; i < keys.size();) {
      size_t j = i, paths = 0;
      const size_t from = wanted.size();
      for (; j < keys.size() && keys[j].hex == keys[i].hex; j++) if (j == i || keys[j].rel != keys[j - 1].rel) { paths++; if (paths <= SAME_SET_MOST) wanted.push_back(keys[j].n); }
      if (paths < 2) wanted.resize(from);
      i = j;
    }
    std::vector<Key>().swap(keys);
    if (wanted.empty()) continue;
    std::sort(wanted.begin(), wanted.end());
    std::map<string, Strings> rows;   // SHA-256 -> its entries
    {
      std::ifstream in(bucket);
      string line;
      IndexLine l;
      for (uint32_t n = 0; std::getline(in, line); n++) {
        if (!std::binary_search(wanted.begin(), wanted.end(), n) || !index_line(line, l)) continue;
        rows[l.hex].push_back(std::to_string(l.size) + "\t" + std::to_string(l.mtime) + "\t" + l.rel);
      }
    }
    for (auto &kv : rows) {
      if (kv.second.size() < 2) continue;
      if (kv.second.size() <= SAME_SORTED) std::sort(kv.second.begin(), kv.second.end(), [](const string &x, const string &y) { return x.substr(x.find('\t', x.find('\t') + 1) + 1) < y.substr(y.find('\t', y.find('\t') + 1) + 1); });
      string row;
      for (const string &e : kv.second) row += (row.empty() ? "" : "\t") + e;
      row += "\n";
      ok = std::fwrite(row.data(), 1, row.size(), out) == row.size();
    }
  }
  if (std::fclose(out) != 0 || !ok || !sys::replace(tmp, file)) { ::unlink(tmp.c_str()); return false; }
  same_gen = gen;
  same_root = base;
  return true;
}

// ---- a thing's details (ORGANIZATION.md, step 6; decision 6: "Metadata starts from the file, your edits win, the file
// is never changed") ---------------------------------------------------------------------------------------------------
// What a file says of itself ("read": its title, artist, album artist, album, track, disc, year, genre) and what the user
// said instead ("mine", field by field, each with the stamp of its last change in "at": the notes' hybrid clock), kept in
// `.hub-meta.jsonl` at the top of the workspace (a hidden name: not listed, watched or served, and no upload can write
// one), a line an entry: { rev, path, size, changed, read, mine, at }. A change appends the entry as it now is with the
// next rev; a device asks for what changed since the rev it has (GET /api/meta?since=) and applies the lines in order, so
// a later line for a path stands for it. Never parsed whole: read a line at a time; written again, each path's last line
// only, once it has grown to twice what it was after the last time. The file is never written by any of this.
static std::mutex meta_lock;
static long long meta_rev = -1;            // the last rev written, worked out once per workspace (meta_root)
static string meta_root;
static uint64_t meta_compacted = 0;        // the file's size after it was last written again
static const size_t META_FIELD_MOST = 300, META_BODY_MOST = 512u << 10;
static const int META_ITEMS_MOST = 500;
// "name" (22 November 2026): the name the hub shows for the file, given in the reader (Organize, by pattern or by hand);
// the file on the disk keeps its own. Text like the others.
// "codec" (29 November 2026): what an .m4a holds, "aac" or "alac" (Apple Lossless), read from its stsd by the reader
// (meta.js mp4Codec), so ALAC is the larger tier of a song in two formats (formats.js). Text like the others.
static const char *META_TEXT[] = {"title", "artist", "albumArtist", "album", "genre", "name", "codec"};
// "seconds" (29 November 2026): a track's length in whole seconds, read from its header by the reader (meta.js
// audioLength), so songs in two formats are paired only when their lengths agree (formats.js). A number like the others.
static const char *META_NUMBERS[] = {"track", "disc", "year", "seconds"};
static string meta_file() { return ROOT + "/.hub-meta.jsonl"; }
// Each line of the file, parsed (each a few hundred bytes), in order; `fn` returns false to stop.
static void each_meta(const std::function<bool(const cJSON *, const string &)> &fn) {
  std::ifstream in(meta_file());
  string line;
  while (std::getline(in, line)) {
    if (line.empty()) continue;
    Json e(cJSON_Parse(line.c_str()));
    if (!cJSON_IsObject(e.p) || !cJSON_IsString(cJSON_GetObjectItemCaseSensitive(e.p, "path"))) continue;
    if (!fn(e.p, line)) break;
  }
}
static long long meta_rev_now() {
  if (meta_rev >= 0 && meta_root == ROOT) return meta_rev;
  meta_root = ROOT;
  meta_rev = 0;
  meta_compacted = 0;
  each_meta([](const cJSON *e, const string &) { const cJSON *r = cJSON_GetObjectItemCaseSensitive(e, "rev"); if (cJSON_IsNumber(r) && r->valuedouble > static_cast<double>(meta_rev)) meta_rev = static_cast<long long>(r->valuedouble); return true; });
  uint64_t size = 0;
  if (fs::file_size(meta_file(), size)) meta_compacted = size;
  return meta_rev;
}
// The details of one kind ("read" or "mine") as they may be kept: the known fields only; text without control
// characters, at most 300 bytes; a number a whole one (a year of four digits). `empty`: an empty value kept ("mine":
// it means "none", and must outvote an older value), else left out ("read": nothing is not a value).
static cJSON *meta_fields(const cJSON *sent, bool empty) {
  cJSON *out = cJSON_CreateObject();
  if (!cJSON_IsObject(sent)) return out;
  for (const char *f : META_TEXT) {
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(sent, f);
    if (plain_text(v, META_FIELD_MOST)) cJSON_AddStringToObject(out, f, v->valuestring);
    else if (empty && cJSON_IsString(v) && !*v->valuestring) cJSON_AddStringToObject(out, f, "");
  }
  for (const char *f : META_NUMBERS) {
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(sent, f);
    const bool year = !strcmp(f, "year");
    if (cJSON_IsNumber(v) && v->valuedouble == std::floor(v->valuedouble) && v->valuedouble > 0 && v->valuedouble < 1e6 && (!year || (v->valuedouble >= 1000 && v->valuedouble <= 9999)))
      cJSON_AddNumberToObject(out, f, v->valuedouble);
    else if (empty && cJSON_IsString(v) && !*v->valuestring) cJSON_AddStringToObject(out, f, "");
  }
  return out;
}
static double meta_num(const cJSON *e, const char *k) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(e, k); return cJSON_IsNumber(v) ? v->valuedouble : -1; }
static bool meta_field(const char *name) {
  for (const char *f : META_TEXT) if (!strcmp(f, name)) return true;
  for (const char *f : META_NUMBERS) if (!strcmp(f, name)) return true;
  return false;
}
// Written again with each path's last line only (the lines kept in order), under a temporary name put in place. Holds
// a hash and a line number per line read: 16 bytes each.
static void compact_meta() {
  std::vector<std::pair<uint64_t, size_t>> last;   // path's hash, its last line
  {
    std::ifstream in(meta_file());
    if (!in.is_open()) return;
    string line;
    size_t n = 0;
    while (std::getline(in, line)) {
      Json e(cJSON_Parse(line.c_str()));
      const cJSON *p = cJSON_GetObjectItemCaseSensitive(e.p, "path");
      if (cJSON_IsString(p)) {   // its path's hash, as written (two names in other cases are two files)
        uint64_t h = 1469598103934665603ULL;
        for (const char *c = p->valuestring; *c; c++) { h ^= static_cast<unsigned char>(*c); h *= 1099511628211ULL; }
        last.push_back({h, n});
      }
      n++;
    }
    if (in.bad() || !in.eof()) return;   // not read to its end: never written over
  }
  std::stable_sort(last.begin(), last.end(), [](const auto &a, const auto &b) { return a.first < b.first; });
  std::vector<size_t> keep;
  for (size_t i = 0; i < last.size(); i++) if (i + 1 == last.size() || last[i + 1].first != last[i].first) keep.push_back(last[i].second);
  std::sort(keep.begin(), keep.end());
  last.clear(); last.shrink_to_fit();
  const string tmp = meta_file() + "." + secure::random_hex(4) + ".tmp";
  FILE *f = std::fopen(tmp.c_str(), "wb");
  if (!f) return;
  bool ok = true;
  {
    std::ifstream in(meta_file());   // closed before the file is put in place (Windows will not replace a file held open)
    ok = in.is_open();
    string line;
    size_t n = 0, k = 0;
    while (ok && std::getline(in, line)) {
      if (k < keep.size() && keep[k] == n) { ok = std::fwrite(line.data(), 1, line.size(), f) == line.size() && std::fputc('\n', f) != EOF; k++; }
      n++;
    }
    ok = ok && !in.bad() && in.eof() && k == keep.size();   // read to its end, every line kept written
  }
  if (std::fclose(f) == 0 && ok && sys::replace(tmp, meta_file())) fs::file_size(meta_file(), meta_compacted);
  else ::unlink(tmp.c_str());   // left as it was; tried again at the next write
}

// Lines added at the end of the details' file. A line left torn by an append that failed before (the disk full, the
// power gone) is ended first, so it spoils only itself.
static bool meta_append(const string &lines) {
  FILE *f = std::fopen(meta_file().c_str(), "a+b");
  if (!f) return false;
  bool ok = true;
  if (std::fseek(f, -1, SEEK_END) == 0) { const int last = std::fgetc(f); if (last != EOF && last != '\n') { std::fseek(f, 0, SEEK_END); ok = std::fputc('\n', f) != EOF; } }
  std::fseek(f, 0, SEEK_END);
  ok = ok && std::fwrite(lines.data(), 1, lines.size(), f) == lines.size();
  return std::fclose(f) == 0 && ok;
}
// What the user said of the files ("mine", with its stamps) put back as a copy of the details' file has it
// (/api/config/restore with "details": MIGRATION-READINESS.md, G4). Never the file put in place of the present one: a
// device asks for what changed since the rev it has, so each path whose "mine" differs from the copy's is written again
// as a new line with the next rev (its "read", size and time left as they are now: they are the file's, not the
// user's), and one the copy does not have is written with nothing said. Neither file is held whole: a hash of each
// path and of what it says (24 bytes a line), then the lines that differ, a thousand at a time. Returns how many were
// written, -1 when either file could not be read to its end or the lines not written (nothing torn: whole lines, each
// right by itself). Call with meta_lock held.
static uint64_t meta_hash(const string &text) {
  uint64_t h = 1469598103934665603ULL;
  for (char c : text) { h ^= static_cast<unsigned char>(c); h *= 1099511628211ULL; }
  return h;
}
static string meta_said(const cJSON *e) {
  Json mine(meta_fields(cJSON_GetObjectItemCaseSensitive(e, "mine"), true));
  cJSON *at = cJSON_CreateObject();
  const cJSON *v;
  cJSON_ArrayForEach(v, mine.p) { const string st = str_of(cJSON_GetObjectItemCaseSensitive(e, "at"), v->string); if (stamp_ok(st)) cJSON_AddStringToObject(at, v->string, st.c_str()); }
  Json stamps(at);
  return dump(mine.p) + "\n" + dump(stamps.p);
}
struct MetaSeen { uint64_t path, said; size_t line; };
static bool meta_index(const string &file, std::vector<MetaSeen> &out) {
  std::ifstream in(file);
  if (!in.is_open()) return false;
  string line;
  size_t n = 0;
  while (std::getline(in, line)) {
    n++;
    if (line.empty()) continue;
    Json e(cJSON_Parse(line.c_str()));
    const cJSON *p = cJSON_GetObjectItemCaseSensitive(e.p, "path");
    if (cJSON_IsObject(e.p) && cJSON_IsString(p)) out.push_back({meta_hash(p->valuestring), meta_hash(meta_said(e.p)), n});
  }
  if (in.bad() || !in.eof()) return false;
  // Each path's last line only, in the order of the hashes.
  std::sort(out.begin(), out.end(), [](const MetaSeen &a, const MetaSeen &b) { return a.path != b.path ? a.path < b.path : a.line < b.line; });
  size_t k = 0;
  for (size_t i = 0; i < out.size(); i++) if (i + 1 == out.size() || out[i + 1].path != out[i].path) out[k++] = out[i];
  out.resize(k);
  return true;
}
static long long restore_meta(const string &copy) {
  std::vector<MetaSeen> was, now;
  if (!meta_index(copy, was)) return -1;
  if (is_file(meta_file()) && !meta_index(meta_file(), now)) return -1;
  static const uint64_t nothing = meta_hash("{}\n{}");
  std::vector<uint64_t> differ;   // in the order of the hashes, as `now` is
  for (const MetaSeen &e : now) {
    auto at = std::lower_bound(was.begin(), was.end(), e.path, [](const MetaSeen &a, uint64_t h) { return a.path < h; });
    const bool there = at != was.end() && at->path == e.path;
    if (there ? at->said != e.said : e.said != nothing) differ.push_back(e.path);
  }
  was.clear(); was.shrink_to_fit();
  now.clear(); now.shrink_to_fit();
  long long rev = meta_rev_now(), written = 0;
  for (size_t from = 0; from < differ.size(); from += 1000) {
    const auto first = differ.begin() + static_cast<std::ptrdiff_t>(from), last = differ.begin() + static_cast<std::ptrdiff_t>(std::min(differ.size(), from + 1000));
    const auto wanted = [&](const cJSON *e) { return std::binary_search(first, last, meta_hash(str_of(e, "path"))); };
    std::map<string, string> said, present;   // path → the copy's line; path → the present line
    for (int pass = 0; pass < 2; pass++) {
      std::ifstream in(pass ? meta_file() : copy);
      string line;
      while (std::getline(in, line)) {
        if (line.empty()) continue;
        Json e(cJSON_Parse(line.c_str()));
        if (cJSON_IsObject(e.p) && cJSON_IsString(cJSON_GetObjectItemCaseSensitive(e.p, "path")) && wanted(e.p)) (pass ? present : said)[str_of(e.p, "path")] = line;
      }
      if (in.bad() || !in.eof()) return -1;
    }
    string lines;
    for (const auto &[path, line] : present) {
      Json e(cJSON_Parse(line.c_str()));
      auto old = said.find(path);
      Json before(old == said.end() ? nullptr : cJSON_Parse(old->second.c_str()));
      cJSON *mine = meta_fields(before.p ? cJSON_GetObjectItemCaseSensitive(before.p, "mine") : nullptr, true), *at = cJSON_CreateObject();
      const cJSON *v;
      cJSON_ArrayForEach(v, mine) { const string st = str_of(cJSON_GetObjectItemCaseSensitive(before.p, "at"), v->string); if (stamp_ok(st)) cJSON_AddStringToObject(at, v->string, st.c_str()); }
      for (const char *k : {"mine", "at", "rev"}) cJSON_DeleteItemFromObjectCaseSensitive(e.p, k);
      cJSON_AddItemToObject(e.p, "mine", mine);
      cJSON_AddItemToObject(e.p, "at", at);
      cJSON_AddNumberToObject(e.p, "rev", static_cast<double>(++rev));
      lines += dump(e.p) + "\n";
      written++;
    }
    if (lines.empty()) continue;
    if (!room_for(lines.size() + 1) || !meta_append(lines)) { meta_rev = -1; return -1; }
    meta_rev = rev;
  }
  uint64_t size = 0;
  if (written && fs::file_size(meta_file(), size) && size > std::max<uint64_t>(1u << 20, 2 * meta_compacted)) compact_meta();
  return written;
}

// ---- pages whose own player script is trusted -------------------------------------------------
// An HTML file's own scripts never run (CSP_RAW), except in a page that holds, inline, a script the hub knows by its
// SHA-256: the player that draws a song exported from Chordbook (the user's own app, which writes the song as JSON in
// the page and the player beside it), and any named under "trustedScripts" in hub.json ("sha256-<base64>", as a
// content policy writes it: a new version of the player has a new one). Such a page is sent with CSP_PLAYER: only the
// trusted scripts it holds may run (the policy names them by hash, so nothing else in the file can, whatever it is), and
// as a stranger (a sandbox without allow-same-origin), with no connection to anywhere. So a file made to look like an
// export gains nothing: the only code that can run in it is the player.
static const char *TRUSTED_SCRIPTS[] = {
    "sha256-QX+Ezk7OGR7nQdlkj8uLj8cGbx1iBrtSxkVTOhLMXxw=",   // Chordbook's song player, as exported on 25 October 2026
};
static const unsigned long long PLAYER_SCAN = 8ull << 20;   // a page larger than this is not looked through
static bool hash_source_ok(const string &h) {
  if (h.size() != 51 || h.compare(0, 7, "sha256-") != 0 || h.back() != '=') return false;
  return std::all_of(h.begin() + 7, h.end() - 1, [](unsigned char c) { return std::isalnum(c) || c == '+' || c == '/'; });
}
static Strings trusted_scripts() {
  Strings out(std::begin(TRUSTED_SCRIPTS), std::end(TRUSTED_SCRIPTS));
  Json cfg(read_config());
  for (const string &h : list_of(cfg.p, "trustedScripts")) if (hash_source_ok(h)) out.push_back(h);
  return out;
}
// The hashes, as a content policy writes them, of the inline scripts in the file at `abs`: each the SHA-256 of what is
// between <script …> and </script>, its line ends read as a browser reads them (CR LF and CR as LF). Read a piece at a
// time; kept, like file_sha256, while the file's size and time stay the same (for the 64 pages asked about last).
struct PagePrints { unsigned long long size; long long mtime; Strings hashes; };
static std::mutex page_prints_lock;
static std::map<string, PagePrints> page_prints;
static Strings script_hashes(const string &abs, unsigned long long size, long long mtime) {
  {
    std::lock_guard<std::mutex> g(page_prints_lock);
    auto it = page_prints.find(abs);
    if (it != page_prints.end() && it->second.size == size && it->second.mtime == mtime) return it->second.hashes;
  }
  Strings hashes;
  if (size > PLAYER_SCAN) return hashes;
  FILE *f = std::fopen(abs.c_str(), "rb");
  if (!f) return hashes;
  static const char OPEN[] = "<script", CLOSE[] = "</script";
  enum { OUTSIDE, IN_TAG, IN_BODY } at = OUTSIDE;   // not OUT: windows.h defines OUT and IN as nothing
  size_t matched = 0;            // how much of OPEN (outside) or CLOSE (in a script) the last bytes were
  bool after_cr = false, open_seen = false;
  std::vector<unsigned char> buf(32u << 10), held;   // held: bytes of a script not yet hashed
  string partial;                                      // in a script, the bytes that may be the start of its end
  mbedtls_sha256_context ctx;
  mbedtls_sha256_init(&ctx);
  auto finish = [&]() {
    unsigned char out[32], b64[64];
    size_t n = 0;
    mbedtls_sha256_finish(&ctx, out);
    if (mbedtls_base64_encode(b64, sizeof b64, &n, out, sizeof out) == 0) hashes.push_back("sha256-" + string(reinterpret_cast<char *>(b64), n));
  };
  size_t n;
  while ((n = std::fread(buf.data(), 1, buf.size(), f)) > 0) {
    for (size_t i = 0; i < n; i++) {
      const unsigned char c = buf[i], lc = static_cast<unsigned char>(std::tolower(c));
      if (at == OUTSIDE) {
        if (open_seen) {   // "<script" then a space, "/" or ">": a script's tag; anything else ("<scripts") is not
          open_seen = false;
          if (c == '>') { at = IN_BODY; mbedtls_sha256_starts(&ctx, 0); after_cr = false; matched = 0; continue; }
          if (std::isspace(c) || c == '/') { at = IN_TAG; continue; }
        }
        if (lc == static_cast<unsigned char>(OPEN[matched])) { if (++matched == sizeof OPEN - 1) { matched = 0; open_seen = true; } }
        else matched = lc == '<' ? 1 : 0;
      } else if (at == IN_TAG) {
        if (c == '>') { at = IN_BODY; mbedtls_sha256_starts(&ctx, 0); after_cr = false; matched = 0; }
      } else {
        if (lc == static_cast<unsigned char>(CLOSE[matched])) {
          partial += static_cast<char>(c);
          if (++matched == sizeof CLOSE - 1) {
            mbedtls_sha256_update(&ctx, held.data(), held.size());
            held.clear();
            partial.clear();
            finish();
            at = OUTSIDE;
            matched = 0;
          }
          continue;
        }
        // Not the end after all: what was taken for its start is the script's.
        if (!partial.empty()) { held.insert(held.end(), partial.begin(), partial.end()); partial.clear(); after_cr = false; }
        matched = 0;
        if (lc == '<') { matched = 1; partial = "<"; continue; }
        if (c == '\r') { held.push_back('\n'); after_cr = true; }
        else if (c == '\n' && after_cr) after_cr = false;
        else { held.push_back(c); after_cr = false; }
        if (held.size() >= 16384) { mbedtls_sha256_update(&ctx, held.data(), held.size()); held.clear(); }
      }
    }
  }
  std::fclose(f);
  mbedtls_sha256_free(&ctx);
  std::lock_guard<std::mutex> g(page_prints_lock);
  if (page_prints.size() >= 64 && !page_prints.count(abs)) page_prints.erase(page_prints.begin());
  page_prints[abs] = {size, mtime, hashes};
  return hashes;
}
// The trusted scripts the page at `abs` holds, if any.
static Strings trusted_in(const string &abs, unsigned long long size, long long mtime) {
  const Strings mine = script_hashes(abs, size, mtime), known = trusted_scripts();
  Strings out;
  for (const string &h : mine) if (std::find(known.begin(), known.end(), h) != known.end() && std::find(out.begin(), out.end(), h) == out.end()) out.push_back(h);
  return out;
}

// A file that is there but cannot be read as what it should be. Writing would
// replace everything in it with what little this request knows, so writes are
// refused until it is repaired by hand.
static bool damaged(const string &path, bool want_array) {
  string text;
  if (!read_file(path, text) || trim(text).empty()) return false;
  Json parsed(cJSON_Parse(text.c_str()));
  return want_array ? !cJSON_IsArray(parsed.p) : !cJSON_IsObject(parsed.p);
}
static http::Response damaged_error(const char *what) { return http::error(500, string(what) + " is damaged and was left as it is; repair or remove it"); }
// Whether a path is the page's own folder or inside it: nothing there may be changed through the API.
static bool in_page_folder(const string &abs) { return abs == WWW || starts_with(abs, WWW + "/"); }

// ---- the search's terms (22 November 2026; hub/js/find.js holds the same rules: keep the two the same) ----------------
// What was asked is cut into terms at each comma followed by a space ("raft, leader election"); a comma with no space
// after it is part of a term ("1,000"). A term is found in a text as a string (as typed, anywhere) or as keywords (each
// of its words of two characters or more at the start of a word, in any order); a string ranks above keywords. A
// document (or a saved link) is found when every term is, or, with `any`, when one is. Terms of fewer than two
// characters are left out; at most eight.
// Letter case (since the review of pull request 85, 22 November 2026; REVIEW.md 167): the text and the terms are folded
// for ASCII, Latin-1, Latin Extended-A, Greek and Cyrillic, each letter to a small letter of as many bytes (fold_utf8),
// so a place found in the folded text is the same place in the text; "İ" (U+0130) is left as it is. find.js's `fold`
// is the same table. A word starts after anything that is not a letter or a digit (word_before): past ASCII, Latin-1's
// punctuation and signs, general punctuation (dashes, curly quotes, the thin and no-break spaces), arrows, CJK and
// full-width punctuation are not letters.
struct SearchTerm { string text; Strings words; };
static const size_t SEARCH_TERMS_MOST = 8, SEARCH_QUERY_MOST = 200;   // terms; characters asked
static size_t chars_of(const string &s) { size_t n = 0; for (unsigned char c : s) n += (c & 0xC0) != 0x80; return n; }
static uint32_t fold_cp(uint32_t c) {
  if (c >= 0x41 && c <= 0x5a) return c + 0x20;
  if (c >= 0xc0 && c <= 0xde && c != 0xd7) return c + 0x20;
  if (c >= 0x100 && c <= 0x137 && c % 2 == 0 && c != 0x130) return c + 1;
  if (c >= 0x139 && c <= 0x148 && c % 2 == 1) return c + 1;
  if (c >= 0x14a && c <= 0x177 && c % 2 == 0) return c + 1;
  if (c == 0x178) return 0xff;
  if (c >= 0x179 && c <= 0x17e && c % 2 == 1) return c + 1;
  if (c == 0x386) return 0x3ac;
  if (c >= 0x388 && c <= 0x38a) return c + 0x25;
  if (c == 0x38c) return 0x3cc;
  if (c == 0x38e || c == 0x38f) return c + 0x3f;
  if (c >= 0x391 && c <= 0x3ab && c != 0x3a2) return c + 0x20;
  if (c >= 0x400 && c <= 0x40f) return c + 0x50;
  if (c >= 0x410 && c <= 0x42f) return c + 0x20;
  return c;
}
// In place: every letter of the table above made small. A two-byte letter stays two bytes (each one the table folds is
// between U+0080 and U+07FF, and so is what it becomes), so nothing moves.
static void fold_utf8(string &s) {
  for (size_t i = 0; i < s.size(); i++) {
    const unsigned char c = static_cast<unsigned char>(s[i]);
    if (c < 0x80) { if (c >= 'A' && c <= 'Z') s[i] = static_cast<char>(c + 0x20); continue; }
    if ((c & 0xE0) != 0xC0 || i + 1 >= s.size() || (static_cast<unsigned char>(s[i + 1]) & 0xC0) != 0x80) continue;
    const uint32_t cp = ((c & 0x1Fu) << 6) | (static_cast<unsigned char>(s[i + 1]) & 0x3Fu), to = fold_cp(cp);
    if (to != cp) { s[i] = static_cast<char>(0xC0 | (to >> 6)); s[i + 1] = static_cast<char>(0x80 | (to & 0x3F)); }
    i++;
  }
}
static string folded(string s) { fold_utf8(s); return s; }
static bool not_word(uint32_t c) {
  return (c >= 0xa0 && c <= 0xbf) || c == 0xd7 || c == 0xf7 || (c >= 0x2000 && c <= 0x206f) || (c >= 0x2190 && c <= 0x21ff) || (c >= 0x3000 && c <= 0x303f) || (c >= 0xff01 && c <= 0xff0f);
}
// Whether the character that ends just before `at` is a letter or a digit (so `at` is not the start of a word).
static bool word_before(const string &hay, size_t at) {
  if (at == 0) return false;
  const unsigned char last = static_cast<unsigned char>(hay[at - 1]);
  if (last < 0x80) return std::isalnum(last) != 0;
  size_t k = at - 1;
  while (k > 0 && at - k < 4 && (static_cast<unsigned char>(hay[k]) & 0xC0) == 0x80) k--;
  const unsigned char lead = static_cast<unsigned char>(hay[k]);
  const int extra = (lead & 0xE0) == 0xC0 ? 1 : (lead & 0xF0) == 0xE0 ? 2 : (lead & 0xF8) == 0xF0 ? 3 : -1;
  if (extra < 0 || k + extra != at - 1) return true;   // not a whole character: taken for a letter, as before
  uint32_t cp = lead & (extra == 1 ? 0x1Fu : extra == 2 ? 0x0Fu : 0x07u);
  for (size_t j = k + 1; j < at; j++) cp = (cp << 6) | (static_cast<unsigned char>(hay[j]) & 0x3Fu);
  return !not_word(cp);
}
static std::vector<SearchTerm> search_terms(const string &q) {
  std::vector<SearchTerm> out;
  size_t at = 0;
  for (;;) {
    size_t cut = at;
    for (;;) { cut = q.find(',', cut); if (cut == string::npos || (cut + 1 < q.size() && std::isspace(static_cast<unsigned char>(q[cut + 1])))) break; cut++; }
    string t = q.substr(at, cut == string::npos ? string::npos : cut - at);
    while (!t.empty() && (t.back() == ',' || std::isspace(static_cast<unsigned char>(t.back())))) t.pop_back();
    size_t lead = 0;
    while (lead < t.size() && std::isspace(static_cast<unsigned char>(t[lead]))) lead++;
    t.erase(0, lead);
    bool seen = false;
    for (const SearchTerm &x : out) seen = seen || x.text == t;
    if (chars_of(t) >= 2 && !seen) {
      SearchTerm term{t, {}};
      size_t w = 0;
      while (w < t.size()) {
        size_t e = t.find(' ', w);
        const string word = t.substr(w, e == string::npos ? string::npos : e - w);
        if (chars_of(word) >= 2 && std::find(term.words.begin(), term.words.end(), word) == term.words.end()) term.words.push_back(word);
        if (e == string::npos) break;
        w = e + 1;
      }
      out.push_back(term);
      if (out.size() >= SEARCH_TERMS_MOST) break;
    }
    if (cut == string::npos) break;
    at = cut + 1;
  }
  return out;
}
// Where `word` starts a word in `hay`, from `from`, or npos.
static size_t word_at(const string &hay, const string &word, size_t from = 0) {
  for (size_t at = hay.find(word, from); at != string::npos; at = hay.find(word, at + 1))
    if (!word_before(hay, at)) return at;
  return string::npos;
}
// 2: the term as a string; 1: as keywords; 0: not there.
static int term_in(const SearchTerm &t, const string &hay) {
  if (hay.find(t.text) != string::npos) return 2;
  if (t.words.empty()) return 0;
  for (const string &w : t.words) if (word_at(hay, w) == string::npos) return 0;
  return 1;
}
// 0: not found (every term, or with `any` one, is wanted); 1: found, some term only as keywords or (with `any`) not
// at all; 2: found, every term as a string (the closer finds, put first). With `any`, a document holding one term as
// typed is not a closer find than one holding them all: it was, and 60 of them could crowd that one out (the review of
// pull request 85).
static int terms_found(const std::vector<SearchTerm> &terms, const string &hay, bool any) {
  bool one = false, strings = true;
  for (const SearchTerm &t : terms) {
    const int in = term_in(t, hay);
    if (!in && !any) return 0;
    one = one || in > 0;
    strings = strings && in == 2;
  }
  return one ? (strings ? 2 : 1) : 0;
}
// What a search found so far: the closer finds (every term found as a string) and the rest, each up to 60; the walk
// stops once there are 60 of the first, and the answer is the first then the rest, 60 in all. So keyword finds early
// in the walk never crowd out a document further on that has the very words.
struct SearchHits {
  cJSON *close = cJSON_CreateArray(), *rest = cJSON_CreateArray();
  int close_n = 0, rest_n = 0;
  static const int MOST = 60;
  bool full() const { return close_n >= MOST; }
  bool room(int strength) const { return strength == 2 ? close_n < MOST : rest_n < MOST; }
  void add(cJSON *hit, int strength) { if (strength == 2) { cJSON_AddItemToArray(close, hit); close_n++; } else { cJSON_AddItemToArray(rest, hit); rest_n++; } }
  cJSON *answer() {   // gives up both arrays
    cJSON *out = close;
    int n = close_n;
    for (cJSON *x = rest->child; x && n < MOST;) { cJSON *next = x->next; cJSON_AddItemToArray(out, cJSON_DetachItemViaPointer(rest, x)); n++; x = next; }
    cJSON_Delete(rest);
    close = rest = nullptr;
    return out;
  }
  ~SearchHits() { cJSON_Delete(close); cJSON_Delete(rest); }
};
// An HTML page's text as it is searched (22 November 2026): each tag, each comment, and what is inside <script> and
// <style> made spaces where it stands, its line breaks kept, so that a keyword never finds the page's own markup
// ("body", "title", "table") and every line keeps its number. Done in place: no second copy of the page is held.
// hub/js/find.js has the same (markupAway), for the copies a device searches with the hub out of reach.
static size_t find_ci(const string &t, const char *needle, size_t from) {
  const size_t n = std::strlen(needle);
  for (size_t i = from; i + n <= t.size(); i++) {
    size_t k = 0;
    while (k < n && std::tolower(static_cast<unsigned char>(t[i + k])) == needle[k]) k++;
    if (k == n) return i;
  }
  return string::npos;
}
static void markup_away(string &t) {
  const auto blank = [&t](size_t a, size_t b) { for (size_t k = a; k < b && k < t.size(); k++) if (t[k] != '\n') t[k] = ' '; };
  size_t i = 0;
  while ((i = t.find('<', i)) != string::npos) {
    if (t.compare(i, 4, "<!--") == 0) { size_t e = t.find("-->", i + 4); e = e == string::npos ? t.size() : e + 3; blank(i, e); i = e; continue; }
    const size_t e = t.find('>', i);
    if (e == string::npos) { blank(i, t.size()); break; }
    string name;
    for (size_t k = i + 1; k < e && std::isalnum(static_cast<unsigned char>(t[k])); k++) name += static_cast<char>(std::tolower(static_cast<unsigned char>(t[k])));
    blank(i, e + 1);
    i = e + 1;
    if (name == "script" || name == "style") {
      size_t c = find_ci(t, name == "script" ? "</script" : "</style", i);
      if (c == string::npos) c = t.size();
      blank(i, c);
      i = c;
    }
  }
}
// The first term found in `hay` as a string, else the first of a term's words: where and how long.
static bool term_where(const std::vector<SearchTerm> &terms, const string &hay, size_t &at, size_t &len) {
  for (const SearchTerm &t : terms) if ((at = hay.find(t.text)) != string::npos) { len = t.text.size(); return true; }
  for (const SearchTerm &t : terms) for (const string &w : t.words) if ((at = word_at(hay, w)) != string::npos) { len = w.size(); return true; }
  return false;
}

// ---- search --------------------------------------------------------------------------------
// Lines that contain the words asked for, in the documents that can be read
// as text. Upper and lower case count as the same (for plain letters).
// The part of a line around what was found, not the whole line: a line can be very long.
// The line is from `a` to `b`; the words are at `at`, `len` long.
static string around(const string &text, size_t a, size_t b, size_t at, size_t len) {
  size_t from = at > a + 60 ? at - 60 : a, to = std::min(b, at + len + 100);
  while (from < to && (static_cast<unsigned char>(text[from]) & 0xC0) == 0x80) from++;   // not in the middle of a character
  while (to > from && to < b && (static_cast<unsigned char>(text[to]) & 0xC0) == 0x80) to--;
  return squeeze(text.substr(from, to - from));
}
// A file of saved links is searched as it is shown (see links.hpp): by its
// items, their names and addresses, not by its lines. A hit has `item`, the
// item's place in the file, where a line's has `line`: the page of cards is
// asked to open at that item (/cards/<file>?item=).
static void search_links(const string &abs, const string &name, const string &rel, const std::vector<SearchTerm> &terms, bool any, SearchHits &out) {
  struct stat st;
  if (::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode) || static_cast<unsigned long long>(st.st_size) > most_in_memory()) return;
  string text;
  if (!read_file(abs, text)) return;
  // Most files do not have the words at all, and are not read through for their items: the words are looked for
  // in the text as it stands first. That is sound only for words a file cannot have written another way (JSON
  // and HTML may write a quote, an "&" or a letter outside ASCII as an escape; JSON's "\/" is allowed for here).
  bool plain = true;
  for (const SearchTerm &t : terms) for (unsigned char c : t.text) plain = plain && c != 0 && (std::isalnum(c) || c == ' ' || std::strchr("/.-_:=?%~,", c) != nullptr);
  if (plain) {
    string hay;
    hay.reserve(text.size());
    for (size_t i = 0; i < text.size(); i++) {
      if (text[i] == '\\' && i + 1 < text.size() && text[i + 1] == '/') continue;
      hay += text[i];
    }
    fold_utf8(hay);
    if (!terms_found(terms, hay, any)) return;
  }
  bool more = false;
  const std::vector<links::Item> list = links::find(name, text, static_cast<size_t>(-1), more);
  int in_file = 0;
  for (size_t k = 0; k < list.size() && in_file < 3 && !out.full(); k++) {
    const links::Item &it = list[k];
    // Its name first, then each of its addresses.
    std::vector<const string *> where = {&it.title};
    for (const links::Part &p : it.all) where.push_back(&p.url);
    where.push_back(&it.thumb);
    where.push_back(&it.preview);
    where.push_back(&it.page);
    for (const links::Link &l : it.media) where.push_back(&l.url);
    string all;   // the item as one text: found when every term (or one) is in it
    for (const string *s : where) { all += folded(*s); all += '\n'; }
    const int strength = terms_found(terms, all, any);
    if (!strength || !out.room(strength)) continue;
    for (const string *s : where) {
      size_t at = 0, len = 0;
      if (!term_where(terms, folded(*s), at, len)) continue;
      cJSON *hit = cJSON_CreateObject();
      cJSON_AddStringToObject(hit, "path", rel.c_str());
      cJSON_AddNumberToObject(hit, "item", static_cast<double>(k));
      cJSON_AddStringToObject(hit, "text", ((s == &it.title || it.title.empty() ? "" : it.title + " \xC2\xB7 ") + around(*s, 0, s->size(), at, len)).c_str());
      out.add(hit, strength);
      in_file++;
      break;
    }
  }
}
// Each file is searched in its first 2 MB, or only as far as most_held if that is less.
static void search_tree(const string &dir, const string &rel, const Strings &ignore, const std::vector<SearchTerm> &terms, bool any, SearchHits &out) {
  if (depth_of(rel) > profile.max_depth) return;
  each_entry(dir, [&](const string &name, bool is_dir, uint64_t size, int64_t) {
    if (out.full()) return;
    string r = rel.empty() ? name : rel + "/" + name, abs = dir + "/" + name;
    if (name[0] == '.' || matches(r, ignore) || link_out(abs) || kept_by_another(r)) return;   // as `listed`
    if (is_dir) {
      if (name == "node_modules" || name == "notes" || abs == WWW) return;
      search_tree(abs, r, ignore, terms, any, out);
      return;
    }
    if (is_link_file(name) ? has_addresses(abs) : is_html(name) && is_bookmarks(abs)) { search_links(abs, name, r, terms, any, out); return; }
    if (!readable(name) && !is_word(name)) return;
    string text;
    if (is_word(name)) {   // a Word document by the HTML made from it, its first 2 MB as any document's
      if (word_html(abs, text)) return;
      if (text.size() > (2u << 20)) text.resize(2u << 20);
    } else if (!read_start(abs, text, static_cast<size_t>(std::min<uint64_t>(size, std::min<size_t>(2u << 20, most_in_memory()))))) return;
    if (is_html(name) || is_word(name)) markup_away(text);   // its words, not its markup
    const string low = folded(text);
    const int strength = terms_found(terms, low, any);   // the document as a whole: every term (or one) somewhere in it
    if (!strength || !out.room(strength)) return;
    // Its lines that hold a term as a string or a word of one, in their order, three at most: the first few places of
    // each, put in order, one hit a line.
    std::vector<std::pair<size_t, size_t>> places;   // where, how long
    // Each term's (and each word's) first places on three different lines: three on one line hid the lines after it.
    const auto next_line = [&low](size_t a) { const size_t e = low.find('\n', a); return e == string::npos ? low.size() : e + 1; };
    for (const SearchTerm &t : terms) {
      for (size_t a = low.find(t.text), k = 0; a != string::npos && k < 3; a = low.find(t.text, next_line(a)), k++) places.push_back({a, t.text.size()});
      for (const string &w : t.words) for (size_t a = word_at(low, w), k = 0; a != string::npos && k < 3; a = word_at(low, w, next_line(a)), k++) places.push_back({a, w.size()});
    }
    std::sort(places.begin(), places.end());
    int line = 1, in_file = 0;
    size_t counted = 0, line_end = 0;
    bool any_line = false;
    for (const auto &pl : places) {
      if (in_file >= 3 || !out.room(strength)) break;
      const size_t at = pl.first;
      if (any_line && at < line_end) continue;   // this line has a hit already
      for (; counted < at; counted++) if (text[counted] == '\n') line++;
      size_t a = text.rfind('\n', at), b = text.find('\n', at);
      a = a == string::npos ? 0 : a + 1;
      if (b == string::npos) b = text.size();
      cJSON *hit = cJSON_CreateObject();
      cJSON_AddStringToObject(hit, "path", r.c_str());
      cJSON_AddNumberToObject(hit, "line", line);
      cJSON_AddStringToObject(hit, "text", around(text, a, b, at, pl.second).c_str());
      out.add(hit, strength);
      in_file++;
      line_end = b + 1;
      any_line = true;
    }
  });
}

// ---- collections, cleaned (PUT /api/config, POST /api/collections) ------------------------------------------------
// Each an id (1 to 40 letters, digits, _ or -), a name (text without control characters, up to 100 bytes), the id of the
// collection it is in or none, when it was last added to, its items (each the address of what it is: a file, a folder
// ending in "/", "#tag", "collection:<id>"; up to 1000 bytes; and when it was put there), and since 22 November 2026
// (the sync dialog, ORGANIZATION.md, Section 10, 6½) "rev": the write of the settings that last changed it, kept by the
// server alone (what a device sends of it is not read). Up to 500 collections and 20,000 items in all.
static const int COLLS_MOST = 500, COLL_ITEMS_ALL = 20000;
static bool coll_plain(const cJSON *v, size_t most) {
  if (!cJSON_IsString(v) || !v->valuestring) return false;
  const string t = v->valuestring;
  return !t.empty() && t.size() <= most && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; });
}
static bool coll_id(const cJSON *v) {
  if (!cJSON_IsString(v) || !v->valuestring) return false;
  const string t = v->valuestring;
  return !t.empty() && t.size() <= 40 && std::all_of(t.begin(), t.end(), [](unsigned char ch) { return std::isalnum(ch) || ch == '_' || ch == '-'; });
}
static bool coll_is_group(const cJSON *x) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(x, "v"); return cJSON_IsNumber(v) && v->valuedouble == 2; }
// The stored collections that are groups of tags, by id (for a reader from before step 3: see clean_collection).
static std::map<string, const cJSON *> stored_groups_of(const cJSON *stored) {
  std::map<string, const cJSON *> out;
  const cJSON *x;
  cJSON_ArrayForEach(x, stored) if (coll_is_group(x) && !str_of(x, "id").empty()) out[str_of(x, "id")] = x;
  return out;
}
// One collection as it may be kept, or null. A group of tags (21 November 2026; ORGANIZATION.md, step 3) has "v": 2
// and also "tags" (tag names, up to 50, each once in lower case), "own" (one of them), "rule" and "except" (clean_rule;
// each kept only when it says something) and "keep" (targets, up to 500, counted with the items); it has no parent
// (collections do not nest). One sent with no "v" whose stored one is a group (a reader from before step 3) keeps the
// stored group's fields: an older reader cannot turn a group back into a folder by not knowing of it. `all_items`
// counts the items of every collection cleaned so far.
// `reader`: the X-Hub-Reader the request carried (0 for none). A reader before 6 (steps 3 to 6) knows groups but not
// what step 7 added to them, and drops those fields when it writes a group back: for it, they are kept as stored.
static int reader_of(const http::Request &req) {
  const string rv = req.header("x-hub-reader");
  if (rv.empty() || rv.size() > 6 || !std::all_of(rv.begin(), rv.end(), [](unsigned char ch) { return std::isdigit(ch); })) return 0;
  return std::stoi(rv);
}
static constexpr int READER_NOTES = 6;   // the first reader that writes a group's notes view (ORGANIZATION.md, step 7)
static constexpr int READER_PICKS = 7;   // the first that arranges one by hand: files in its "order", "fill", the layout "hand" (5 December 2026)
static cJSON *clean_collection(const cJSON *c, const std::map<string, const cJSON *> &stored_groups, int &all_items, int reader = READER_NOTES) {
  const cJSON *id = cJSON_GetObjectItemCaseSensitive(c, "id"), *name = cJSON_GetObjectItemCaseSensitive(c, "name"), *parent = cJSON_GetObjectItemCaseSensitive(c, "parent");
  const cJSON *ts = cJSON_GetObjectItemCaseSensitive(c, "ts"), *items = cJSON_GetObjectItemCaseSensitive(c, "items");
  if (!coll_id(id) || !coll_plain(name, 100)) return nullptr;
  const cJSON *gv = cJSON_GetObjectItemCaseSensitive(c, "v");
  const auto sg = stored_groups.find(id->valuestring);
  const cJSON *from = coll_is_group(c) ? c : !gv && sg != stored_groups.end() ? sg->second : nullptr;
  cJSON *o = cJSON_CreateObject(), *list = cJSON_CreateArray();
  cJSON_AddStringToObject(o, "id", id->valuestring);
  cJSON_AddStringToObject(o, "name", name->valuestring);
  if (coll_id(parent) && !from) cJSON_AddStringToObject(o, "parent", parent->valuestring);
  if (cJSON_IsNumber(ts) && ts->valuedouble >= 0) cJSON_AddNumberToObject(o, "ts", ts->valuedouble);
  if (from) {
    cJSON_AddNumberToObject(o, "v", 2);
    cJSON *tags = cJSON_CreateArray();
    std::set<string> seen_tags;
    string own;
    const string want = lower(unhash(str_of(from, "own").c_str()));
    const cJSON *t;
    cJSON_ArrayForEach(t, cJSON_GetObjectItemCaseSensitive(from, "tags")) {
      const string tag = plain_text(t, TAG_NAME_MOST) ? unhash(t->valuestring) : "";
      if (seen_tags.size() >= 50 || tag.empty() || !seen_tags.insert(lower(tag)).second) continue;
      cJSON_AddItemToArray(tags, cJSON_CreateString(tag.c_str()));
      if (own.empty() && !want.empty() && lower(tag) == want) own = tag;
    }
    if (!own.empty()) cJSON_AddStringToObject(o, "own", own.c_str());
    cJSON_AddItemToObject(o, "tags", tags);
    for (const char *key : {"rule", "except"}) {
      cJSON *r = clean_rule(cJSON_GetObjectItemCaseSensitive(from, key), false);
      if (cJSON_GetArraySize(r)) cJSON_AddItemToObject(o, key, r); else cJSON_Delete(r);
    }
    cJSON *keep = cJSON_CreateArray();
    std::set<string> seen_keep;
    int nk = 0;
    cJSON_ArrayForEach(t, cJSON_GetObjectItemCaseSensitive(from, "keep")) {
      if (nk >= 500 || all_items >= COLL_ITEMS_ALL || !coll_plain(t, 1000) || !seen_keep.insert(t->valuestring).second) continue;
      cJSON_AddItemToArray(keep, cJSON_CreateString(t->valuestring));
      nk++;
      all_items++;
    }
    if (nk) cJSON_AddItemToObject(o, "keep", keep); else cJSON_Delete(keep);
    // A group that shows notes as well as, or in place of, its items (22 November 2026; ORGANIZATION.md, step 7: the
    // sheets folded in): "show" ("notes" or "both"; left out for items alone), "notes" (a sheet's rule: clean_rule with
    // notes), "group" ("type" or "date"; left out for by document), and a sheet's hand arrangement, "curated" with
    // "order" ([{ "id" } | { "heading" }]) and "hidden" (note ids), counted with the items.
    // From a reader that does not know them (before 6), as the hub has them for this group, if it has it.
    // From a reader before 7, a view the hub has as arranged by hand is kept as stored too: that reader drops the files
    // picked for it, "fill" and the layout "hand" when it writes the group back (5 December 2026).
    const bool has_stored = sg != stored_groups.end() && from == c;
    const bool by_hand = has_stored && cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(sg->second, "curated"));
    const cJSON *nv = has_stored && (reader < READER_NOTES || (reader < READER_PICKS && by_hand)) ? sg->second : from;
    const string show = str_of(nv, "show"), lay = str_of(nv, "group");
    if (show == "notes" || show == "both") cJSON_AddStringToObject(o, "show", show.c_str());
    cJSON *nr = clean_rule(cJSON_GetObjectItemCaseSensitive(nv, "notes"), true);
    if (cJSON_GetArraySize(nr)) cJSON_AddItemToObject(o, "notes", nr); else cJSON_Delete(nr);
    if (lay == "type" || lay == "date" || lay == "hand") cJSON_AddStringToObject(o, "group", lay.c_str());
    if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(nv, "curated"))) {
      cJSON_AddBoolToObject(o, "curated", true);
      cJSON *order = cJSON_CreateArray(), *hidden = cJSON_CreateArray();
      const cJSON *x;
      cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(nv, "order")) {
        // A note's id, a file's path (a clip or a voice memo picked for it: text, never opened or checked here), or a
        // group's heading: the first of them it has.
        const cJSON *nid = cJSON_GetObjectItemCaseSensitive(x, "id"), *path = cJSON_GetObjectItemCaseSensitive(x, "path"), *head = cJSON_GetObjectItemCaseSensitive(x, "heading");
        if (all_items >= COLL_ITEMS_ALL || (!coll_id(nid) && !coll_plain(path, 1000) && !coll_plain(head, 200))) continue;
        cJSON *y = cJSON_CreateObject();
        if (coll_id(nid)) cJSON_AddStringToObject(y, "id", nid->valuestring);
        else if (coll_plain(path, 1000)) cJSON_AddStringToObject(y, "path", path->valuestring);
        else cJSON_AddStringToObject(y, "heading", head->valuestring);
        cJSON_AddItemToArray(order, y);
        all_items++;
      }
      std::set<string> seen_hidden;
      cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(nv, "hidden")) {
        if (all_items >= COLL_ITEMS_ALL || !coll_id(x) || !seen_hidden.insert(x->valuestring).second) continue;
        cJSON_AddItemToArray(hidden, cJSON_CreateString(x->valuestring));
        all_items++;
      }
      cJSON_AddItemToObject(o, "order", order);
      cJSON_AddItemToObject(o, "hidden", hidden);
      if (cJSON_IsFalse(cJSON_GetObjectItemCaseSensitive(nv, "fill"))) cJSON_AddBoolToObject(o, "fill", false);   // only what was picked
    }
  }
  const cJSON *it;
  if (cJSON_IsArray(items)) cJSON_ArrayForEach(it, items) {
    const cJSON *target = cJSON_GetObjectItemCaseSensitive(it, "target"), *its = cJSON_GetObjectItemCaseSensitive(it, "ts");
    if (all_items >= COLL_ITEMS_ALL || !coll_plain(target, 1000)) continue;
    cJSON *x = cJSON_CreateObject();
    cJSON_AddStringToObject(x, "target", target->valuestring);
    if (cJSON_IsNumber(its) && its->valuedouble >= 0) cJSON_AddNumberToObject(x, "ts", its->valuedouble);
    cJSON_AddItemToArray(list, x);
    all_items++;
  }
  cJSON_AddItemToObject(o, "items", list);
  return o;
}
// A parent must be a kept collection other than itself and not a group, and following parents up must not come back:
// otherwise none.
static void fix_coll_parents(cJSON *clean) {
  std::map<string, string> parent_of;
  std::set<string> group_ids;
  cJSON *o;
  cJSON_ArrayForEach(o, clean) { parent_of[str_of(o, "id")] = str_of(o, "parent"); if (coll_is_group(o)) group_ids.insert(str_of(o, "id")); }
  cJSON_ArrayForEach(o, clean) {
    const string id = str_of(o, "id"), par = parent_of[id];
    if (par.empty()) continue;
    bool ok = par != id && parent_of.count(par) > 0 && !group_ids.count(par);
    for (string at = par; ok && !at.empty(); at = parent_of[at]) if (at == id) ok = false;
    if (!ok) { cJSON_DeleteItemFromObjectCaseSensitive(o, "parent"); parent_of[id] = ""; }
  }
}
// A collection locked (collLocks) that this device has not unlocked stays as stored: changed, emptied or taken out, it
// would let out what it held.
static void keep_locked_colls(const cJSON *stored, cJSON *clean, const string &device) {
  std::shared_ptr<const LockSet> lockset = locks_now();
  if (lockset->rules.empty()) return;
  for (size_t i : closed_for(*lockset, device)) {
    const string &k = lockset->rules[i].key;
    if (!starts_with(k, "collection:")) continue;
    const string cid = k.substr(11);
    const cJSON *was = nullptr, *x;
    cJSON_ArrayForEach(x, stored) if (str_of(x, "id") == cid) was = x;
    if (!was) continue;
    int at = 0, found = -1;
    cJSON_ArrayForEach(x, clean) { if (str_of(x, "id") == cid) found = at; at++; }
    if (found >= 0) cJSON_ReplaceItemInArray(clean, found, cJSON_Duplicate(was, true));
    else cJSON_AddItemToArray(clean, cJSON_Duplicate(was, true));
  }
}
static double coll_rev(const cJSON *c) { const cJSON *v = cJSON_GetObjectItemCaseSensitive(c, "rev"); return cJSON_IsNumber(v) && v->valuedouble >= 0 ? v->valuedouble : 0; }
// Each collection's rev: the stored one's where it is as stored (its rev aside), else `rev`, this write's.
static void coll_revs(const cJSON *stored, cJSON *clean, double rev) {
  std::map<string, const cJSON *> by_id;
  const cJSON *x;
  cJSON_ArrayForEach(x, stored) by_id[str_of(x, "id")] = x;
  cJSON *o;
  cJSON_ArrayForEach(o, clean) {
    double r = rev;
    if (auto at = by_id.find(str_of(o, "id")); at != by_id.end()) {
      Json a(cJSON_Duplicate(at->second, true)), b(cJSON_Duplicate(o, true));
      cJSON_DeleteItemFromObjectCaseSensitive(a.p, "rev");
      cJSON_DeleteItemFromObjectCaseSensitive(b.p, "rev");
      if (cJSON_Compare(a.p, b.p, true)) r = coll_rev(at->second);
    }
    cJSON_DeleteItemFromObjectCaseSensitive(o, "rev");
    cJSON_AddNumberToObject(o, "rev", r);
  }
}

// Defined concepts (the reader's glossary: a concept, its aliases and how it relates to others), kept whole in
// .hub.concepts.json beside hub.json, the file before in .hub.concepts.prev.json. Every list is cleaned the same as the
// reader's validConcepts: known fields only, each within bounds, at most 2000 concepts (40 aliases, 80 relationships each),
// so the file stays under about 4 MB at worst and is read whole only on GET /api/config and /api/concepts.
static string concepts_file() { return ROOT + "/.hub.concepts.json"; }
// A term as typed: control characters made spaces, runs of space made one, trimmed, at most 200 characters.
// The start of a UTF-8 text cut to at most `chars` characters or `bytes` bytes, never inside a character.
static string utf8_head(const string &s, size_t chars, size_t bytes) {
  size_t n = 0, i = 0;
  for (; i < s.size() && i < bytes; i++) if ((static_cast<unsigned char>(s[i]) & 0xC0) != 0x80 && n++ == chars) break;
  if (i >= s.size()) return s;
  while (i > 0 && (static_cast<unsigned char>(s[i]) & 0xC0) == 0x80) i--;
  return s.substr(0, i);
}
static string concept_term(const cJSON *v) {
  if (!cJSON_IsString(v)) return "";
  string out;
  bool gap = false;
  for (const char *s = v->valuestring; *s; s++) {
    const unsigned char c = static_cast<unsigned char>(*s);
    if (c < 0x20 || c == 0x7f || c == ' ') { gap = true; continue; }
    if (gap && !out.empty()) out += ' ';
    gap = false;
    out += static_cast<char>(c);
  }
  out = utf8_head(out, 200, 800);
  while (!out.empty() && out.back() == ' ') out.pop_back();
  return out;
}
static string concept_id(const cJSON *v) {
  if (!cJSON_IsString(v)) return "";
  const string s = trim(v->valuestring);
  if (s.empty() || s.size() > 40) return "";
  for (char ch : s) if (!std::isalnum(static_cast<unsigned char>(ch)) && ch != '_' && ch != '-') return "";
  return s;
}
static bool one_of(const string &s, std::initializer_list<const char *> list) {
  for (const char *x : list) if (s == x) return true;
  return false;
}
static cJSON *clean_concepts(const cJSON *list) {
  cJSON *out = cJSON_CreateArray();
  if (!cJSON_IsArray(list)) return out;
  std::set<string> seen;
  int count = 0;
  const string now = now_iso();
  const cJSON *raw;
  cJSON_ArrayForEach(raw, list) {
    if (!cJSON_IsObject(raw)) continue;
    const string id = concept_id(cJSON_GetObjectItemCaseSensitive(raw, "id"));
    const string title = concept_term(cJSON_GetObjectItemCaseSensitive(raw, "title"));
    if (id.empty() || title.empty() || !seen.insert(id).second) continue;
    cJSON *c = cJSON_CreateObject();
    cJSON_AddStringToObject(c, "id", id.c_str());
    cJSON_AddStringToObject(c, "title", title.c_str());
    cJSON *aliases = cJSON_AddArrayToObject(c, "aliases");
    std::set<string> aseen;
    int an = 0;
    const cJSON *a;
    cJSON_ArrayForEach(a, cJSON_GetObjectItemCaseSensitive(raw, "aliases")) {
      if (an >= 40) break;
      const bool obj = cJSON_IsObject(a);
      const string text = concept_term(obj ? cJSON_GetObjectItemCaseSensitive(a, "text") : a);
      if (text.empty()) continue;
      string mode = obj ? str_of(a, "mode") : "";
      if (!one_of(mode, {"whole-term", "literal", "contextual"})) mode = "whole-term";
      const cJSON *cs = obj ? cJSON_GetObjectItemCaseSensitive(a, "caseSensitive") : nullptr;
      const bool sensitive = cs && !cJSON_IsNull(cs) ? cJSON_IsTrue(cs) || (cJSON_IsNumber(cs) && cs->valuedouble != 0) || (cJSON_IsString(cs) && *cs->valuestring) || cJSON_IsObject(cs) || cJSON_IsArray(cs) : mode != "whole-term";
      string language;
      for (char ch : obj ? str_of(a, "language") : string()) {
        const char l = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
        if (std::isalnum(static_cast<unsigned char>(l)) || l == '_' || l == '+' || l == '#' || l == '-') language += l;
      }
      if (language.size() > 24) language.resize(24);
      string role = obj ? str_of(a, "syntaxRole") : "";
      if (!one_of(role, {"", "address-of", "reference-declarator", "bitwise-and", "pointer-declarator", "dereference", "multiply"})) role = "";
      string folded = text;
      if (!sensitive) for (char &ch : folded) ch = static_cast<char>(std::tolower(static_cast<unsigned char>(ch)));
      if (!aseen.insert(mode + "|" + folded + "|" + role + "|" + language).second) continue;
      cJSON *x = cJSON_CreateObject();
      cJSON_AddStringToObject(x, "text", text.c_str());
      cJSON_AddStringToObject(x, "mode", mode.c_str());
      cJSON_AddBoolToObject(x, "caseSensitive", sensitive);
      cJSON_AddStringToObject(x, "language", language.c_str());
      cJSON_AddStringToObject(x, "syntaxRole", role.c_str());
      cJSON_AddItemToArray(aliases, x);
      an++;
    }
    if (!an) {
      cJSON *x = cJSON_CreateObject();
      cJSON_AddStringToObject(x, "text", title.c_str());
      cJSON_AddStringToObject(x, "mode", "whole-term");
      cJSON_AddBoolToObject(x, "caseSensitive", false);
      cJSON_AddStringToObject(x, "language", "");
      cJSON_AddStringToObject(x, "syntaxRole", "");
      cJSON_AddItemToArray(aliases, x);
    }
    const string summary = utf8_head(str_of(raw, "summary"), 20000, 80000);
    cJSON_AddStringToObject(c, "summary", summary.c_str());
    cJSON *rels = cJSON_AddArrayToObject(c, "relationships");
    std::set<string> rseen;
    int rn = 0;
    const cJSON *r;
    cJSON_ArrayForEach(r, cJSON_GetObjectItemCaseSensitive(raw, "relationships")) {
      if (rn >= 80) break;
      if (!cJSON_IsObject(r)) continue;
      const string to = concept_id(cJSON_GetObjectItemCaseSensitive(r, "toId"));
      string kind = str_of(r, "kind");
      if (!one_of(kind, {"related", "contrasts", "broader", "narrower"})) kind = "related";
      if (to.empty() || to == id || !rseen.insert(to + "|" + kind).second) continue;
      cJSON *x = cJSON_CreateObject();
      cJSON_AddStringToObject(x, "toId", to.c_str());
      cJSON_AddStringToObject(x, "kind", kind.c_str());
      cJSON_AddItemToArray(rels, x);
      rn++;
    }
    const cJSON *sup = cJSON_GetObjectItemCaseSensitive(raw, "suppressed");   // as the reader's !!value
    cJSON_AddBoolToObject(c, "suppressed", cJSON_IsTrue(sup) || (cJSON_IsNumber(sup) && sup->valuedouble != 0) || (cJSON_IsString(sup) && *sup->valuestring) || cJSON_IsObject(sup) || cJSON_IsArray(sup));
    for (const char *k : {"createdAt", "updatedAt"}) {
      string t = str_of(raw, k);
      if (t.size() > 40) t.resize(40);
      for (char &ch : t) if (static_cast<unsigned char>(ch) < 0x20 || static_cast<unsigned char>(ch) >= 0x7f) ch = '?';
      cJSON_AddStringToObject(c, k, t.empty() ? now.c_str() : t.c_str());
    }
    cJSON_AddItemToArray(out, c);
    if (++count >= 2000) break;
  }
  return out;
}
// The concepts kept, or nullptr when there is no file yet (a reader then keeps its own list: see config_response).
// `intact` is false when the file is there and cannot be read as a list: it is left as it is, never written over.
static cJSON *read_concepts(bool &intact) {
  intact = true;
  if (!is_file(concepts_file())) return nullptr;
  string text;
  Json parsed(read_file(concepts_file(), text) ? cJSON_Parse(text.c_str()) : nullptr);
  if (!cJSON_IsArray(parsed.p)) { intact = false; return nullptr; }
  return clean_concepts(parsed.p);
}
static std::mutex concepts_lock;

// The body of a JSON request, or the status to refuse it with.
static int json_body(http::Request &req, string &body) { return req.read_body(body, MAX_JSON); }
// The settings as the page sees them (read_config), with the tags from their own file copied in a line at a time
// (each read to be sure it is a tag: a damaged file is said to be, not sent on). A small answer is made in memory; a
// large one is written to a file of the cache and sent from there, as the document list is, never held whole.
// For `device`: a tag under a lock it has not unlocked is sent with its name and no items ("locked": true), so the reader
// shows it locked and nothing in it is named.
static http::Response config_response(const string &device, int status = 200) {
  Json cfg(read_config());
  // The concepts go only once the file is there: a reader with none from the hub keeps the list it has on the device.
  { bool intact; if (cJSON *c = read_concepts(intact)) cJSON_AddItemToObject(cfg.p, "concepts", c); }
  // A collection locked for this device goes with its name and nothing it holds, as a locked tag does.
  if (std::shared_ptr<const LockSet> lockset = locks_now(); !lockset->rules.empty()) {
    for (size_t i : closed_for(*lockset, device)) {
      const string &k = lockset->rules[i].key;
      if (!starts_with(k, "collection:")) continue;
      cJSON *x;
      cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(cfg.p, "collections")) {
        if (str_of(x, "id") != k.substr(11)) continue;
        // What may be said of it: its name and shape, never anything it holds or shows (an allowlist, so a field added
        // later is shut too: since step 7 a group's notes rule, its order of notes and headings, its hidden notes; its "show" stays).
        for (cJSON *f = x->child; f;) {
          cJSON *next = f->next;
          const string field = f->string ? f->string : "";
          // "show" only says what kind of page it is (one of notes): the reader needs it to know a moved sheet's collection.
          if (field != "id" && field != "name" && field != "v" && field != "ts" && field != "rev" && field != "parent" && field != "show") cJSON_Delete(cJSON_DetachItemViaPointer(x, f));
          f = next;
        }
        cJSON_AddItemToObject(x, "items", cJSON_CreateArray());
        cJSON_AddBoolToObject(x, "locked", true);
      }
    }
  }
  if (!is_file(tags_file())) return json_response(cfg.p, status);
  if (tags_damaged()) return damaged_error("the tags' file (.hub.tags.json)");
  string head = dump(cfg.p);
  head.pop_back();   // its closing "}": the tags go before it
  head += head.size() > 1 ? ",\"tags\":[" : "\"tags\":[";
  uint64_t size = 0;
  fs::file_size(tags_file(), size);
  http::Response r;
  r.status = status;
  Sink out;
  std::shared_ptr<ListFile> file;
  FILE *f = nullptr;
  if (size > (256u << 10)) {
    file = std::make_shared<ListFile>();
    static std::atomic<unsigned long long> made{0};
    file->path = CACHE + "/config-" + std::to_string(++made) + ".json";
    make_dirs(CACHE);
    if (!(f = std::fopen(file->path.c_str(), "wb"))) file.reset();
  }
  if (f) out.file = f; else out.mem = &r.body;
  out.put(head.data(), head.size());
  bool first = true;
  std::shared_ptr<const LockSet> lockset = locks_now();
  const std::vector<size_t> closed = lockset->tags ? closed_for(*lockset, device) : std::vector<size_t>{};
  each_stored_tag(nullptr, [&](const cJSON *t, const string &line) {
    if (!first) out.put(",", 1);
    first = false;
    if (!closed.empty() && tag_closed(*lockset, closed, tag_key(t))) {
      Json shut(cJSON_CreateObject());
      cJSON_AddStringToObject(shut.p, "tag", str_of(t, "tag").c_str());
      cJSON_AddItemToObject(shut.p, "items", cJSON_CreateArray());
      cJSON_AddBoolToObject(shut.p, "locked", true);
      cJSON_AddNumberToObject(shut.p, "rev", tag_rev(t));
      const string text = dump(shut.p);
      out.put(text.data(), text.size());
      return true;
    }
    out.put(line.data(), line.size());
    return true;
  });
  out.put("]}", 2);
  out.flush();
  if (!file) return r;
  if (std::fclose(f) != 0 || !out.ok || !fs::file_size(file->path, file->size)) return http::error(507, "storage is full");
  cache_counted(static_cast<long long>(file->size));
  http::Response sent = file_response(file->path, "application/json");
  sent.status = status;
  sent.keep = file;
  return sent;
}
static http::Response body_error(int status) { return http::error(status, status == 413 ? "body too large" : "body not received"); }

// `here`: the request comes from this computer itself, from its own page: it may serve folders where they are.
static http::Response session_json(const string &device, bool here) {
  Json out(cJSON_CreateObject());
  cJSON *d = cJSON_AddObjectToObject(out.p, "device");
  cJSON_AddStringToObject(d, "id", device.c_str());
  string name = "this computer";
  if (device != "local") { std::lock_guard<std::mutex> g(auth_lock); for (const Device &x : devices) if (x.id == device) name = x.name; }
  cJSON_AddStringToObject(d, "name", name.c_str());
  cJSON_AddBoolToObject(out.p, "local", device == "local");
  cJSON_AddBoolToObject(out.p, "here", here);
  cJSON_AddBoolToObject(out.p, "tls", tls_on);
  return json_response(out.p);
}

// What a file saved under a shorter name (fit_path) was called when it came: its path as saved -> as asked, kept in
// .names.json at the top of its workspace (a hidden name: neither listed nor served). The list shows a file by the name
// it was given, and "update…" on a folder matches its files by it. A plain map of names; cJSON objects, returned owned.
static cJSON *read_names(const string &base) {
  string text;
  cJSON *names = read_file(base + "/.names.json", text) ? cJSON_Parse(text.c_str()) : nullptr;
  if (cJSON_IsObject(names)) return names;
  cJSON_Delete(names);
  return cJSON_CreateObject();
}
static void remember_name(const string &base, const string &saved, const string &asked) {
  Json names(read_names(base));
  cJSON_DeleteItemFromObjectCaseSensitive(names.p, saved.c_str());
  cJSON_AddStringToObject(names.p, saved.c_str(), asked.c_str());
  write_file(base + "/.names.json", dump(names.p, true) + "\n");
}
// Shorten a path that is too long for this system to save under `base`, rather than refuse it: the longest part first,
// to its beginning, "~", six hex digits made from its whole name, and its extension (".epub" stays ".epub"), as many
// times as it takes. The same name always shortens the same way, so the files of a folder whose name is too long stay
// together in one folder, and a second upload of a file finds the first. False if even that does not fit.
static bool fit_path(const string &base, Strings &parts) {
  const auto too_long = [&]() { return sys::path_too_long(base + "/" + join(parts) + ".00000000.tmp"); };   // with the temporary name's ending
  const Strings was = parts;
  std::vector<size_t> keep(parts.size());
  for (size_t i = 0; i < parts.size(); i++) keep[i] = parts[i].size();
  for (int round = 0; round < 200 && too_long(); round++) {
    size_t at = 0;
    for (size_t i = 1; i < parts.size(); i++) if (parts[i].size() > parts[at].size()) at = i;
    const string &whole = was[at];
    const size_t dot = at + 1 == parts.size() ? whole.rfind('.') : string::npos;
    const string ext = dot != string::npos && dot > 0 && whole.size() - dot <= 10 ? whole.substr(dot) : "";
    const size_t stem = whole.size() - ext.size();
    if (keep[at] > stem) keep[at] = stem;
    if (keep[at] <= 8) return false;   // as short as it goes
    keep[at] = std::max<size_t>(8, keep[at] - std::max<size_t>(4, keep[at] / 8));
    size_t cut = keep[at];
    while (cut > 0 && (static_cast<unsigned char>(whole[cut]) & 0xC0) == 0x80) cut--;   // not in the middle of a letter
    string start = whole.substr(0, cut);
    while (!start.empty() && (start.back() == ' ' || start.back() == '.')) start.pop_back();
    unsigned long long h = 1469598103934665603ULL;
    for (char ch : whole) h = (h ^ static_cast<unsigned char>(ch)) * 1099511628211ULL;
    char tag[8];
    std::snprintf(tag, sizeof tag, "~%06llx", h & 0xFFFFFFULL);
    parts[at] = start + tag + ext;
  }
  return !too_long();
}

// ---- serving a folder where it is (see "folders served where they are", above) ---------------------------------------
// The folders the open workspace shows so, and whether each is there now: one that was moved, or is on a disk that is
// not plugged in, is not, and is simply missing from the list until it is back (its notes are kept).
static std::vector<Served> served_here() {
  std::vector<Served> out;
  for (const Served &f : served_list()) if (f.root == ROOT) out.push_back(f);
  return out;
}
static bool served_found(const Served &f) {
  string real;
  return sys::is_link(ROOT + "/" + f.name) && sys::final_path(ROOT + "/" + f.name, real) && real == f.path && is_dir(real);
}
// Serve the folder at `typed` (a path on this computer; "~" stands for the person's own folder) where it is, at the top
// of the open workspace, under `name` (the folder's own name if empty). "" when done, with `made` what was added (or
// what was there already for that folder); otherwise what is wrong, said for a person.
static string served_unreadable() {
  served_list();
  std::lock_guard<std::mutex> g(served_lock);
  return served_damaged ? STATE + "/served.json is damaged and was left as it is: repair or remove it" : "";
}
static string serve_folder(string typed, string name, Served &made) {
  if (string why = served_unreadable(); !why.empty()) return why;
  typed = trim(typed);
  for (char &c : typed) if (c == '\\') c = '/';
  if (typed == "~" || starts_with(typed, "~/")) {
    const string home = sys::home_folder();
    if (home.empty()) return "\"~\" is not known here: type the folder's whole path";
    typed = home + typed.substr(1);
  }
  string real;
  if (typed.empty() || !sys::final_path(typed, real) || !is_dir(real)) return "there is no folder at " + (typed.empty() ? string("that path") : typed) + " on this computer";
  while (real.size() > 1 && real.back() == '/') real.pop_back();
  const bool share_root = starts_with(real, "//") && std::count(real.begin() + 2, real.end(), '/') <= 1;
  if (real == "/" || (real.size() <= 3 && real.size() >= 2 && real[1] == ':') || share_root) return "a whole disk cannot be served: choose a folder on it";
  // Not the hub's own folders, nor one that holds them (the folder of documents, the page, the state folder with its keys).
  for (const string &own : {ROOT, HOME_DIR, WORKSPACES, STATE, WWW}) {
    string o;
    if (own.empty()) continue;
    if (!sys::final_path(own, o)) o = own;
    if (o == real || starts_with(real, o + "/")) return "that folder is one of the hub's own, or inside one: " + o;
    if (starts_with(o, real + "/")) return "that folder holds the hub's own files (" + o + "): choose a folder inside it instead";
  }
  for (const Served &f : served_here()) if (f.path == real) { made = f; return ""; }   // served already: nothing to do
  std::vector<Served> list = served_list();
  if (list.size() >= MOST_SERVED) return "at most " + std::to_string(MOST_SERVED) + " folders can be served: stop serving one first";
  // Its name in the workspace: one part, as a path in the workspace may have, and not one that is taken.
  const bool given = !trim(name).empty();
  name = given ? trim(name) : basename_of(real);
  Strings parts;
  if (!clean_parts(name, parts, true) || parts.size() != 1 || parts[0] != name || lower(name) == "notes" || name.size() > 120) return "\"" + name + "\" cannot be the name of a folder here: give it another name";
  struct stat st;
  const auto taken = [&](const string &n) { return fs::lstat((ROOT + "/" + n).c_str(), &st) == 0; };
  if (taken(name)) {
    if (given) return "there is already something called \"" + name + "\" in the workspace: give it another name";
    const string base = name;
    int i = 2;
    while (i < 100 && taken(name = base + " " + std::to_string(i))) i++;
    if (i == 100) return "there is already something called \"" + base + "\" in the workspace: give it another name";
  }
  const string link = ROOT + "/" + name;
  if (!sys::make_link(real, link)) {
#ifdef _WIN32
    return "the link to it could not be made in the workspace (Windows links only to a folder on a disk of this computer, not one on the network)";
#else
    return "the link to it could not be made in the workspace";
#endif
  }
  list.push_back({real, name, ROOT});
  if (!save_served(list)) { sys::remove_link(link); return "the list of served folders could not be saved in " + STATE; }
  changed(link, 0);   // the list is made again, with it
  touch_tree();
  made = list.back();
  return "";
}
// Stop serving one: only the link in the workspace goes, never what it leads to (and never a folder that has taken its
// name since). The notes on what was in it are kept.
static string unserve_folder(const string &name) {
  if (string why = served_unreadable(); !why.empty()) return why;
  std::vector<Served> list = served_list();
  auto it = std::find_if(list.begin(), list.end(), [&](const Served &f) { return f.root == ROOT && f.name == name; });
  if (it == list.end()) return "nothing is served as \"" + name + "\" in this workspace";
  const string link = ROOT + "/" + name;
  if (sys::is_link(link) && !sys::remove_link(link)) return "the link " + link + " could not be removed";
  list.erase(it);
  if (!save_served(list)) return "the list of served folders could not be saved in " + STATE;
  changed(link, 0);
  touch_tree();
  return "";
}
static http::Response served_response() {
  Json out(cJSON_CreateObject());
  cJSON *folders = cJSON_AddArrayToObject(out.p, "folders");
  for (const Served &f : served_here()) {
    cJSON *o = cJSON_CreateObject();
    cJSON_AddStringToObject(o, "name", f.name.c_str());
    cJSON_AddStringToObject(o, "path", f.path.c_str());
    cJSON_AddBoolToObject(o, "found", served_found(f));
    cJSON_AddItemToArray(folders, o);
  }
  cJSON_AddStringToObject(out.p, "home", sys::home_folder().c_str());
  return json_response(out.p);
}

static http::Response answer(http::Request &req) {
  const string &p = req.path, &m = req.method;

  if (!known_host(req.header("host"))) return http::error(403, "unknown host name");

  // The authority's certificate is public: a device needs it before it can trust the connection.
  if (p == "/hub-ca.crt" && m == "GET" && tls_on) return file_response(STATE + "/ca.pem", "application/x-x509-ca-cert");
  if (p == "/trust" && m == "GET" && tls_on) return asset_response(WWW + "/trust.html", "text/html");
  if (p == "/trust.js" && m == "GET" && tls_on) return asset_response(WWW + "/trust.js", "text/javascript");
  if (p == "/api/trust" && m == "GET" && tls_on) {
    string pem;
    secure::slurp(STATE + "/ca.pem", pem);
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "fingerprint", secure::fingerprint(pem).c_str());
    cJSON_AddBoolToObject(out.p, "encrypted", req.tls);
    if (!public_origin.empty()) cJSON_AddStringToObject(out.p, "address", public_origin.c_str());
    cJSON_AddStringToObject(out.p, "scope", authority_broad ? "broad" : "name");
    return json_response(out.p);
  }
  // Someone typed http:// at a port that speaks HTTPS: send them to the trust page, or on to https://.
  // Not this machine's own browser, though: a connection from the machine to
  // itself never crosses the network, so there is nothing for encryption to
  // protect, and browsers count http://localhost as secure. So the computer
  // the hub runs on never needs the hub's certificate authority installed.
  if (req.plain_on_tls && !req.local) {
    http::Response r;
    r.status = 308;
    r.type = "text/plain";
    r.extra = "Location: " + string(p == "/" ? "/trust" : (public_origin.empty() ? "https://" + req.header("host") : public_origin) + req.target) + "\r\n";
    r.body = "This hub only speaks HTTPS.\n";
    r.close = true;
    return r;
  }

  if (m == "GET") {
    if (p == "/") return asset_response(WWW + "/index.html", "text/html");
    // What lets the page be installed and opened without the server. The
    // worker gets a content policy of its own: the one for data would stop
    // it asking the server for anything.
    if (p == "/sw.js") {
      http::Response r = asset_response(WWW + "/sw.js", "text/javascript");
      r.extra += "Content-Security-Policy: default-src 'none'; connect-src 'self'\r\n";
      return r;
    }
    if (p == "/manifest.webmanifest") return asset_response(WWW + p, "application/manifest+json");
    if (p == "/icon-192.png" || p == "/icon-512.png" || p == "/apple-touch-icon.png") return asset_response(WWW + p, "image/png");
    // The hub's own apps (hub/apps/<name>.html, 21 November 2026: YouTube Shelf first): pages of their own that the
    // reader frames, by plain names only. Each runs as a stranger, as a page named under "scripts" does (CSP_APP: a
    // sandbox without allow-same-origin, so no cookie, storage or request of the reader's); what it keeps on the hub
    // it hands to the reader, which writes it as any file (`showHubApp` in hub/app.js).
    if (starts_with(p, "/apps/") && p.size() > 11 && p.compare(p.size() - 5, 5, ".html") == 0 &&
        std::all_of(p.begin() + 6, p.end() - 5, [](unsigned char c) { return std::islower(c) || std::isdigit(c) || c == '-'; })) {
      http::Response r = asset_response(WWW + p, "text/html");
      if (r.status < 400) r.extra += CSP_APP;
      return r;
    }
    // The reader's own modules: hub/js/<name>.js, by plain names only.
    if (starts_with(p, "/js/") && p.size() > 7 && p.compare(p.size() - 3, 3, ".js") == 0 &&
        std::all_of(p.begin() + 4, p.end() - 3, [](unsigned char c) { return std::islower(c) || std::isdigit(c) || c == '-'; })) {
      return asset_response(WWW + p, "text/javascript");
    }
    for (const auto &a : ASSETS) {
      if (p != a.first) continue;
      // Scripts sit beside the page, or in node_modules.
      string name = a.first + 1;
      http::Response r = asset_response(is_file(WWW + "/" + name) ? WWW + "/" + name : WWW + "/" + a.second, "text/javascript");
      // A worker runs under the policy its own file is sent with: the one for data would not let it run at all. It may run itself, and nothing more.
      if (p == "/vendor/pdf.worker.mjs") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'self'\r\n";
      return r;
    }
    // What PDF.js needs for some PDFs, fetched by the page only for such a PDF: the character maps (a PDF in Chinese,
    // Japanese or Korean, or one that names its characters by an old encoding) and the fourteen standard typefaces a
    // PDF may use without including them. From pdfjs-dist, or beside the page. Plain names only, with the
    // types those folders hold, and nothing else of the package.
    if (starts_with(p, "/vendor/pdfjs/cmaps/") || starts_with(p, "/vendor/pdfjs/standard_fonts/")) {
      const bool cmap = starts_with(p, "/vendor/pdfjs/cmaps/");
      const string name = p.substr(cmap ? 20 : 29);
      const size_t dot = name.rfind('.');
      const string ext = dot == string::npos ? "" : lower(name.substr(dot));
      const char *type = cmap ? (ext == ".bcmap" ? "application/octet-stream" : nullptr)
                              : ext == ".pfb" ? "application/octet-stream" : ext == ".ttf" ? "font/ttf" : nullptr;
      if (!type || dot == 0 || name.size() > 80 || !std::all_of(name.begin(), name.begin() + static_cast<std::ptrdiff_t>(dot), [](unsigned char c) { return std::isalnum(c) || c == '-' || c == '_'; }))
        return http::error(404, "no such file");
      const string folder = cmap ? "cmaps/" : "standard_fonts/";
      return asset_response(is_file(WWW + p) ? WWW + p : WWW + "/node_modules/pdfjs-dist/" + folder + name, type);
    }
    // Two typefaces made for reading, offered beside the reader's serif and sans: Atkinson Hyperlegible and OpenDyslexic;
    // and, since 25 October 2026, the faces of the panel themes: seven for the reader's controls and headings
    // (DotGothic16, Jersey 10, Handjet, Space Grotesk, DM Mono, Space Mono, Syne Mono) and Ballet, the script of those
    // themes' titles, and Pinyon Script, the script of TAATAP over the page (the affirmations; 22 November 2026)
    // (all under the SIL Open Font License, from @fontsource in node_modules, or beside the page). A
    // browser fetches one only when it is chosen. Their files by the names @fontsource gives them, and nothing else:
    // for each family its Latin cuts (and Latin Extended where named), the reading faces in four, the others regular.
    if (starts_with(p, "/vendor/fonts/")) {
      const string name = p.substr(14);
      struct Face { const char *family; bool ext; bool four; };
      static const Face FACES[] = {
        {"atkinson-hyperlegible", true, true}, {"opendyslexic", false, true},
        {"dotgothic16", true, false}, {"jersey-10", true, false}, {"handjet", true, false}, {"space-grotesk", true, false},
        {"dm-mono", true, false}, {"space-mono", true, false}, {"syne-mono", true, false}, {"ballet", true, false},
        {"pinyon-script", true, false},   // TAATAP, the affirmations' word (22 November 2026)
      };
      static const std::set<string> CUTS = {"400-normal.woff2", "400-italic.woff2", "700-normal.woff2", "700-italic.woff2"};
      for (const Face &f : FACES) {
        const string head = string(f.family) + "-latin-";
        if (!starts_with(name, head)) continue;
        string rest = name.substr(head.size());
        const bool ext = starts_with(rest, "ext-");
        if (ext) rest = rest.substr(4);
        if ((ext && !f.ext) || !(f.four ? CUTS.count(rest) > 0 : rest == "400-normal.woff2")) break;
        return asset_response(is_file(WWW + p) ? WWW + p : WWW + "/node_modules/@fontsource/" + f.family + "/files/" + name, "font/woff2");
      }
      return http::error(404, "no such file");
    }
    // The document engine (marginalia-engine): what reads the text of a PDF or a book and where each character is, for
    // selecting and highlighting on its pages, and the text anchors and highlights of every document. Its manifest says
    // which version is installed and which files a browser loads (engine.hpp); they are served under a path that names
    // the version, and nothing else of the package is (its OCR, its Node entry, its type declarations, its docs).
    // From node_modules, or from a copy beside the page (its dist/ folder as vendor/marginalia/), never a mixture.
    if (starts_with(p, "/vendor/marginalia/")) {
      const string dir = is_file(WWW + "/vendor/marginalia/manifest.json") ? WWW + "/vendor/marginalia" : WWW + "/node_modules/marginalia-engine/dist";
      if (p == "/vendor/marginalia/manifest.json") return asset_response(dir + "/manifest.json", "application/json");
      const std::shared_ptr<const engine::Manifest> manifest = engine_manifest(dir + "/manifest.json");
      const string name = engine::file_for(*manifest, p.substr(19));
      if (name.empty()) return http::error(404, "no such file");
      http::Response r = asset_response(dir + "/" + name, engine::type_of(name));
      // Its workers, like PDF.js's, run under the policy their own file is sent with. The engine's fetches its
      // WebAssembly from here and compiles it, and reads a file on this server by range requests (engine.open({ url })),
      // and may do nothing else; the one that recolours pages only runs.
      if (name == "worker.js") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'\r\n";
      else if (name == "recolor-worker.js") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'self'\r\n";
      return r;
    }
    // Devbox (klyle-11/devbox): the console in the Code section, for small programs typed and run on the device. Served
    // as the engine is, by its manifest and under a path that names the version, from node_modules or from a copy beside
    // the page (its dist/ folder as vendor/devbox/). Its runner is the one file that runs what is typed: it is sent with
    // eval and nothing else, so nothing can be fetched, imported or connected to from it (REVIEW.md 106).
    if (starts_with(p, "/vendor/devbox/")) {
      const string dir = is_file(WWW + "/vendor/devbox/manifest.json") ? WWW + "/vendor/devbox" : WWW + "/node_modules/devbox/dist";
      if (p == "/vendor/devbox/manifest.json") return asset_response(dir + "/manifest.json", "application/json");
      const std::shared_ptr<const engine::Manifest> manifest = manifest_of(devbox_cache, dir + "/manifest.json");
      const string name = engine::file_for(*manifest, p.substr(15));
      if (name.empty() || name.find('/') != string::npos) return http::error(404, "no such file");
      http::Response r = asset_response(dir + "/" + name, engine::type_of(name));
      if (name == "runner.js") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'unsafe-eval'\r\n";
      return r;
    }
    // Text recognition for scanning photos of pages into a PDF (hub/js/scan.js): Tesseract (tesseract.js, Apache-2.0),
    // which runs on the device, and its English model. These six files by name and nothing else of the packages: the
    // page's module, its worker, the two builds of the WebAssembly (with SIMD and without; a device fetches one), and
    // the model, gzipped as published (the worker unzips it itself, so it is sent as plain bytes). From node_modules,
    // or from a copy beside the page (vendor/ocr/). The worker runs under the policy its own file is sent with: it
    // loads the WebAssembly build from here and compiles it, fetches the model from here, and does nothing else.
    if (starts_with(p, "/vendor/ocr/")) {
      static const std::pair<const char *, const char *> OCR[] = {
          {"tesseract.esm.min.js", "node_modules/tesseract.js/dist/tesseract.esm.min.js"},
          {"worker.min.js", "node_modules/tesseract.js/dist/worker.min.js"},
          {"tesseract-core-simd-lstm.wasm.js", "node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js"},
          {"tesseract-core-lstm.wasm.js", "node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js"},
          {"eng.traineddata.gz", "node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"}};
      const string name = p.substr(12);
      for (const auto &f : OCR) {
        if (name != f.first) continue;
        const string beside = WWW + "/vendor/ocr/" + name;
        const bool model = name == "eng.traineddata.gz";
        http::Response r = asset_response(is_file(beside) ? beside : WWW + "/" + f.second, model ? "application/octet-stream" : "text/javascript");
        if (name == "worker.min.js") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'\r\n";
        return r;
      }
      return http::error(404, "no such file");
    }
    // HEIC pictures made into a JPEG or a looping GIF on the device as they are added (hub/js/heic.js; 2 December
    // 2026, asked; REVIEW.md 249): libheif (libheif-js, LGPL-3.0: its WebAssembly build, the binary inside the module)
    // and gifenc (MIT), and the hub's own worker that runs them. These three files by name and nothing else of the
    // packages, from node_modules or from a copy beside the page (vendor/heic/). The worker runs under the policy its
    // own file is sent with: it imports from here, compiles the WebAssembly, and fetches nothing.
    if (starts_with(p, "/vendor/heic/")) {
      static const std::pair<const char *, const char *> HEIC[] = {
          {"worker.mjs", "js/heic-worker.mjs"},
          {"libheif.mjs", "node_modules/libheif-js/libheif-wasm/libheif-bundle.mjs"},
          {"gifenc.mjs", "node_modules/gifenc/dist/gifenc.esm.js"}};
      const string name = p.substr(13);
      for (const auto &f : HEIC) {
        if (name != f.first) continue;
        const string beside = WWW + "/vendor/heic/" + name;
        http::Response r = asset_response(is_file(beside) && name != "worker.mjs" ? beside : WWW + "/" + f.second, "text/javascript");
        if (name == "worker.mjs") r.extra += "Content-Security-Policy: default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'\r\n";
        return r;
      }
      return http::error(404, "no such file");
    }
  }

  // A page on another website must not be able to use what is here. Browsers
  // say where a request comes from (Origin, Sec-Fetch-Site); if that is not
  // this server itself, refuse.
  // The one exception is a reader that was loaded from another hub and is
  // paired with this one: it sends its token itself (never a cookie, which a
  // browser would attach for any site), or is pairing with the code.
  const bool cross = cross_site(req);
  if (cross) {
    const bool asked = m == "OPTIONS" && !req.header("access-control-request-method").empty();
    const bool allowed = asked || !bearer_of(req).empty() || (p == "/api/pair" && m == "POST");
    if (!allowed || !plain_origin(req.header("origin"))) return http::error(403, "requests from other sites are not allowed");
    if (asked) {
      http::Response r;
      r.status = 204;
      r.type = "text/plain";
      r.extra = "Access-Control-Allow-Methods: GET, POST, PUT, DELETE\r\nAccess-Control-Allow-Headers: Authorization, Content-Type, Range, X-Hub-Workspace, X-Hub-Reader\r\nAccess-Control-Max-Age: 600\r\n";
      return r;
    }
  }

  // Pairing: a new device shows it knows the code on offer and is given a token.
  if (p == "/api/pair" && m == "POST") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    string code, name = squeeze(str_of(body.p, "name")).substr(0, 60);
    for (char c : str_of(body.p, "code")) if (std::isalnum(static_cast<unsigned char>(c))) code += static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
    if (code.empty()) return http::error(400, "code required");
    // From a page of another site: only one on a home network, as another hub's reader is (see home_origin).
    if (cross && !home_origin(req.header("origin"))) return http::error(403, "pairing from that site is not allowed");
    std::lock_guard<std::mutex> g(auth_lock);
    bool on_offer = !pair_code.empty() && http::Clock::now() < pair_until;
    // Wrong codes from other sites are counted apart: five, and the code is closed to them, but still open to this
    // hub's own page. So a page elsewhere cannot use up the tries and cancel the code.
    if (cross && on_offer && pair_fails_away >= 5) return http::error(403, "too many wrong codes from other sites: make a new code");
    if (!on_offer || !secure::same(code, pair_code)) {
      // Five wrong tries and the code is withdrawn, so it cannot be guessed at.
      if (on_offer && cross) ++pair_fails_away;
      else if (on_offer && ++pair_fails >= 5) { pair_code.clear(); if (devices.empty()) offer_code(true); }
      return http::error(403, "wrong or expired pairing code");
    }
    pair_code.clear();
    string token = secure::random_token(32);
    Device d{secure::random_hex(8), name.empty() ? "device" : name, secure::sha256_hex(token), now_iso(), now_iso().substr(0, 10)};
    if (token.empty() || d.id.empty()) return http::error(500, "could not pair");
    devices.push_back(d);
    if (!save_devices()) { devices.pop_back(); return http::error(500, "could not save"); }
    std::printf("paired: %s (%s)\n", d.name.c_str(), d.id.c_str());
    std::fflush(stdout);
    Json out(cJSON_CreateObject());
    cJSON *o = cJSON_AddObjectToObject(out.p, "device");
    cJSON_AddStringToObject(o, "id", d.id.c_str());
    cJSON_AddStringToObject(o, "name", d.name.c_str());
    // A reader from another hub keeps the token itself; this hub's own page gets it as a cookie.
    if (cross) { cJSON_AddStringToObject(out.p, "token", (d.id + "." + token).c_str()); return json_response(out.p); }
    http::Response r = json_response(out.p);
    r.extra = device_cookie(d.id + "." + token, req.tls);
    return r;
  }

  const string device = device_of(req, cross);
  if (device.empty()) return http::error(401, "pairing required");
  // Which reader a device runs (X-Hub-Reader: a number, ORGANIZATION.md step 5): kept with the device, so the Move over
  // record can say which devices have not yet started on the reader that reads the new shapes. Written when it changes.
  if (const string rv = req.header("x-hub-reader"); !rv.empty() && rv.size() <= 12 && std::all_of(rv.begin(), rv.end(), [](unsigned char c) { return std::isdigit(c); })) {
    std::lock_guard<std::mutex> g(auth_lock);
    for (Device &d : devices) if (d.id == device && d.reader != rv) { d.reader = rv; save_devices(); }
  }

  // A page names the workspace it shows. A request from a page still showing one that is no longer open is refused
  // (412, with the one that is), so it can neither read from the open one nor write into it: a note, a front page, a
  // folder removed. Choosing a workspace and the live line are the exceptions. A request that names none (an older
  // page, a script) is served as before.
  if (const string ws = req.header("x-hub-workspace"); !ws.empty() && ws != workspace_id(ROOT) && p != "/api/workspace" && p != "/api/workspaces" && p != "/api/events") {
    http::Response r = http::error(412, "another workspace has been opened on this hub");
    r.extra += "X-Hub-Workspace: " + workspace_id(ROOT) + "\r\n";
    return r;
  }

  if (p == "/api/session" && m == "GET") return session_json(device, req.local && !cross);

  // Locks (ORGANIZATION.md, step 5): unlocking is a request, over an encrypted connection or on this computer only (a
  // password is not sent in the clear over the network). {"target": "<folder>" | "#<tag>", "password"} (the reader sends
  // it as typed, NFKC-normalised, as its lockHash takes it): checked as the reader checks it, and a grant kept for this
  // device and that lock. Five wrong tries in ten minutes and that lock is refused to this device for ten minutes (429).
  if (p == "/api/unlock" && m == "POST") {
    if (!req.tls && !req.local) return http::error(403, "unlocking needs the hub's encrypted address");
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    string target = str_of(body.p, "target");
    const string password = str_of(body.p, "password");
    if (target.empty() || password.empty() || password.size() > 1024) return http::error(400, "target and password required");
    std::shared_ptr<const LockSet> set = locks_now();
    const LockRule *rule = nullptr;
    if (target[0] == '#') {
      const string tag = lower(target.substr(1));
      for (const LockRule &r : set->rules) if (r.key == "#" + tag) rule = &r;
    } else {
      Strings parts;
      if (!clean_parts(target, parts, true)) return http::error(404, "no such lock");
      for (const LockRule &r : set->rules) if (r.key == join(parts)) rule = &r;
    }
    if (!rule) return http::error(404, "no such lock");
    const string tries_key = device + "|" + rule->key;
    const auto now = http::Clock::now();
    {
      std::lock_guard<std::mutex> g(grants_lock);
      auto &tries = lock_tries[tries_key];
      tries.erase(std::remove_if(tries.begin(), tries.end(), [&](const http::Clock::time_point &t) { return now - t > std::chrono::minutes(10); }), tries.end());
      if (tries.size() >= 5) return http::error(429, "too many wrong passwords: try again in ten minutes");
    }
    if (!secure::same(lock_hash(password, rule->salt, rule->rounds), rule->hash)) {
      std::lock_guard<std::mutex> g(grants_lock);
      lock_tries[tries_key].push_back(now);
      if (lock_tries.size() > 1000) lock_tries.erase(lock_tries.begin());   // bounded: a key's tries are let go of first
      return http::error(403, "that is not the password");
    }
    {
      std::lock_guard<std::mutex> g(grants_lock);
      lock_tries.erase(tries_key);
      auto &mine = grants[device];
      if (mine.size() < 4000) mine[rule->key] = now;
    }
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "unlocked", rule->key.c_str());
    return json_response(out.p);
  }
  // Locked again: {"target"} ends that grant of this device's, an empty body (or none) every grant it has. The reader's
  // "lock now", and a page closing (navigator.sendBeacon) send it.
  if (p == "/api/lock" && m == "POST") {
    string text;
    if (int bad = req.read_body(text, 4096)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    string target = str_of(body.p, "target");
    std::lock_guard<std::mutex> g(grants_lock);
    auto mine = grants.find(device);
    if (mine != grants.end()) {
      if (target.empty()) grants.erase(mine);
      else if (target[0] == '#') mine->second.erase("#" + lower(target.substr(1)));
      else { Strings parts; if (clean_parts(target, parts, true)) mine->second.erase(join(parts)); }
    }
    Json out(cJSON_CreateObject());
    cJSON_AddBoolToObject(out.p, "locked", true);
    return json_response(out.p);
  }
  // Every route that takes a path of the workspace, in its address or as "path": a path under a lock this device has not
  // unlocked is not there (404, never 403: the answer does not say that something is). A folder taken out must hold
  // nothing locked. An upload into another workspace is that one's (its locks are not this one's).
  {
    string named;
    if (starts_with(p, "/raw/")) named = p.substr(5);
    else if (starts_with(p, "/cards/")) named = p.substr(7);
    else if (p == "/api/files" || p == "/api/blocks" || p == "/api/sha256" || p == "/api/origin" || p == "/api/doc" || p == "/api/links" || p == "/api/file" || p == "/api/folder" || (p == "/api/upload" && !req.query.count("workspace"))) {
      auto q = req.query.find("path");
      if (q != req.query.end()) named = q->second;
    }
    Strings parts;
    if (!named.empty() && clean_parts(named, parts, false)) {
      const bool locked = p == "/api/folder" ? folder_holds_locked(device, join(parts)) : hidden_from(device, join(parts));
      if (locked) {
        if (p == "/api/upload") req.discard_body(profile.max_upload);
        return http::error(404, p == "/api/doc" || p == "/api/blocks" ? "no such doc" : p == "/api/folder" ? "no such folder" : "no such file");
      }
    }
  }
  // Folders of this computer served where they are: seen, added and stopped only from this computer itself, by its own
  // page (not a reader loaded from another hub), as at the terminal. A paired device cannot make the hub show more.
  if (p == "/api/served" && (m == "GET" || m == "POST" || m == "DELETE")) {
    if (!req.local || cross) return http::error(403, "only on the hub's own computer");
    if (m != "GET") {
      string why;
      if (m == "POST") {
        string text;
        if (int bad = json_body(req, text)) return body_error(bad);
        Json body(cJSON_Parse(text.c_str()));
        if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
        Served made;
        std::lock_guard<std::mutex> g(store_lock);
        why = serve_folder(str_of(body.p, "path"), str_of(body.p, "name"), made);
      } else {
        auto it = req.query.find("name");
        if (it == req.query.end()) return http::error(400, "name required");
        std::lock_guard<std::mutex> g(store_lock);
        why = unserve_folder(it->second);
        if (!why.empty() && starts_with(why, "nothing is served")) return http::error(404, why);
      }
      if (!why.empty()) return http::error(400, why);
    }
    return served_response();
  }
  if (p == "/api/pair/code" && m == "POST") {
    std::lock_guard<std::mutex> g(auth_lock);
    string code = offer_code(false);
    if (code.empty()) return http::error(503, "cannot generate a pairing code");
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "code", (code.substr(0, 4) + "-" + code.substr(4)).c_str());
    cJSON_AddNumberToObject(out.p, "minutes", 10);
    return json_response(out.p);
  }
  if (p == "/api/devices" && m == "GET") {
    Json out(cJSON_CreateArray());
    std::lock_guard<std::mutex> g(auth_lock);
    for (const Device &d : devices) {
      cJSON *o = cJSON_CreateObject();
      cJSON_AddStringToObject(o, "id", d.id.c_str());
      cJSON_AddStringToObject(o, "name", d.name.c_str());
      cJSON_AddStringToObject(o, "created", d.created.c_str());
      cJSON_AddStringToObject(o, "seen", d.seen.c_str());
      if (!d.reader.empty()) cJSON_AddStringToObject(o, "reader", d.reader.c_str());
      cJSON_AddBoolToObject(o, "current", d.id == device);
      cJSON_AddItemToArray(out.p, o);
    }
    return json_response(out.p);
  }
  if (starts_with(p, "/api/devices/") && m == "DELETE") {
    string id = p.substr(13);
    std::lock_guard<std::mutex> g(auth_lock);
    auto it = std::find_if(devices.begin(), devices.end(), [&](const Device &d) { return d.id == id; });
    if (it == devices.end()) return http::error(404, "no such device");
    devices.erase(it);
    if (!save_devices()) return http::error(500, "could not save");
    http::Response r;
    r.body = "{\"ok\":true}";
    if (id == device) r.extra = device_cookie("", req.tls, true);
    return r;
  }
  if (p == "/api/storage" && m == "GET") {
    Json out(cJSON_CreateObject());
    cJSON_AddNumberToObject(out.p, "used", static_cast<double>(used_bytes()));
    cJSON_AddNumberToObject(out.p, "quota", static_cast<double>(quota_bytes));
    const unsigned long long free = free_bytes();
    cJSON_AddNumberToObject(out.p, "free", static_cast<double>(free == ~0ULL ? 0 : free));
    return json_response(out.p);
  }

  // Files as they are on disk (HTML documents, images and the like).
  if (starts_with(p, "/raw/")) {
    Strings parts;
    if (!clean_parts(p.substr(5), parts, true)) return http::error(404, "not found");   // hidden files are not served, as they are not listed
    string abs = ROOT + "/" + join(parts);
    if (!inside(abs)) return http::error(404, "not found");
    // A file inside a book: sent whole, from the zip.
    string book, inner;
    if (in_book(parts, book, inner)) {
      http::Response r;
      if (int bad = book_item(book, inner, r.body)) return book_error(bad);
      r.type = mime_of(parts.back());
      r.extra = CSP_RAW;
      return r;
    }
    // A picture inside a Word document: likewise.
    if (in_word(parts, book, inner)) {
      http::Response r;
      if (int bad = book_item(book, inner, r.body)) return book_error(bad);
      r.type = mime_of(parts.back());
      r.extra = CSP_RAW;
      return r;
    }
    bool dir;
    uint64_t size64;
    if (!fs::info(abs, dir, size64) || dir) return http::error(404, "no such file");
    const unsigned long long size = size64;
    http::Response r;
    r.type = mime_of(parts.back());
    r.extra = "Accept-Ranges: bytes\r\n";
    // A browser's PDF viewer does not start inside a sandbox; a PDF cannot touch the reader anyway.
    // A page listed by its exact path under "scripts" in hub.json may run its own scripts, apart from the reader.
    bool app = false;
    if (is_html(parts.back())) {
      Json cfg(read_config());
      const Strings apps = list_of(cfg.p, "scripts");
      app = std::find(apps.begin(), apps.end(), join(parts)) != apps.end();
    }
    // A page holding a script the hub trusts (the Chordbook player) may run that script and nothing else.
    Strings players;
    struct stat st;
    if (!app && is_html(parts.back()) && ::stat(abs.c_str(), &st) == 0) players = trusted_in(abs, size, static_cast<long long>(st.st_mtime));
    if (r.type != "application/pdf") r.extra += app ? CSP_APP : !players.empty() ? csp_player(players) : CSP_RAW;
    // "Range: bytes=a-b", "bytes=a-" or "bytes=-n" (the last n): send that part
    // only. This is what lets a browser play and seek video, and read a large
    // PDF a piece at a time.
    auto rh = req.headers.find("range");
    unsigned long long start = 0, end = size == 0 ? 0 : size - 1;
    bool partial = false;
    if (rh != req.headers.end() && starts_with(rh->second, "bytes=")) {
      string spec = rh->second.substr(6);
      size_t dash = spec.find('-');
      string a = dash == string::npos ? "" : spec.substr(0, dash), b = dash == string::npos ? "" : spec.substr(dash + 1);
      auto digits = [](const string &t) { return !t.empty() && t.size() < 19 && std::all_of(t.begin(), t.end(), [](unsigned char c) { return std::isdigit(c); }); };
      if (dash != string::npos && (a.empty() || digits(a)) && (b.empty() || digits(b)) && !(a.empty() && b.empty())) {
        partial = true;
        if (a.empty()) { unsigned long long n = std::stoull(b); start = n >= size ? 0 : size - n; }
        else { start = std::stoull(a); if (!b.empty()) end = std::min(std::stoull(b), size == 0 ? 0 : size - 1); }
        if (size == 0 || start >= size || start > end) {
          r.status = 416;
          r.extra += "Content-Range: bytes */" + std::to_string(size) + "\r\n";
          return r;
        }
        end = std::min(end, start + MAX_RANGE - 1);
      }
    }
    r.file = abs;
    r.length = size;
    if (partial) {
      r.status = 206;
      r.extra += "Content-Range: bytes " + std::to_string(start) + "-" + std::to_string(end) + "/" + std::to_string(size) + "\r\n";
      r.offset = start;
      r.length = end - start + 1;
    }
    return r;
  }

  // The event stream: answer the headers here and keep the connection for watch_loop.
  if (p == "/api/events") {
    std::lock_guard<std::mutex> g(clients_lock);
    // Places held by pages that have since closed are freed first.
    clients.erase(std::remove_if(clients.begin(), clients.end(), [](const std::shared_ptr<http::Conn> &c) { return c->gone(); }), clients.end());
    if (static_cast<int>(clients.size()) >= profile.max_streams) return http::error(503, "too many open pages");
    http::Response r;
    req.conn->within(5000);
    if (!req.conn->write_all(string("HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-store\r\nConnection: keep-alive\r\n") + COMMON_HEADERS + "\r\n\n")) { r.status = 500; r.close = true; return r; }
    req.conn->who = device;
    clients.push_back(req.conn);
    r.hold = true;
    return r;
  }

  if (p == "/api/search" && m == "GET") {
    auto it = req.query.find("q");
    string q = it == req.query.end() ? "" : folded(squeeze(it->second));
    if (chars_of(q) < 2 || chars_of(q) > SEARCH_QUERY_MOST) return http::error(400, "search for 2 to 200 characters");   // characters, not bytes
    const std::vector<SearchTerm> terms = search_terms(q);
    if (terms.empty()) return http::error(400, "search for 2 to 200 characters");   // nothing but commas and letters alone
    auto any = req.query.find("any");
    Json cfg(read_config());
    SearchHits found;
    search_tree(ROOT, "", list_of(cfg.p, "ignore"), terms, any != req.query.end() && any->second == "1", found);
    Json hits(found.answer());
    std::shared_ptr<const LockSet> lockset = locks_now();
    const std::vector<size_t> closed = lockset->rules.empty() ? std::vector<size_t>{} : closed_for(*lockset, device);
    for (int i = cJSON_GetArraySize(hits.p) - 1; !closed.empty() && i >= 0; i--)
      if (locked_in(*lockset, closed, str_of(cJSON_GetArrayItem(hits.p, i), "path"))) cJSON_DeleteItemFromArray(hits.p, i);   // what is locked is not found
    return json_response(hits.p);
  }

  if (p == "/api/docs") {
    // Making the list reads the start of every document for its title, so it
    // is kept until something listed changes: this server's own changes
    // (generation), and the folder looked over for others' (one stat per file,
    // nothing read, at most once per watch interval: tree_stamp).
    http::Response r;
    Sink out;
    std::lock_guard<std::mutex> g(listing_lock);
    const unsigned long long gen = generation.load(), stamp = tree_stamp();
    if (!listing_ok || gen != listing_gen || stamp != listing_stamp || ROOT != listing_root) {
      std::shared_ptr<ListFile> file = make_list_file();
      listing_mem.reset();
      if (!file) { // in memory, when the file cannot be written (a full disk)
        auto text = std::make_shared<string>();
        out.mem = text.get();
        make_list(out);
        text->shrink_to_fit();
        listing_mem = std::move(text);
      }
      listing_file = file;
      listing_gen = gen;
      listing_stamp = stamp;
      listing_root = ROOT;
      listing_ok = true;
    }
    // Epoch prevents a reboot's generation=1 from validating a previous boot's
    // list. Workspace and scan stamp prevent reuse across workspaces/edits.
    static const string epoch = secure::random_hex(8);
    // What is locked for this device is left out of its list (see cut_list), and its tag says which locks are closed.
    std::shared_ptr<const LockSet> lockset = locks_now();
    const std::vector<size_t> closed = lockset->rules.empty() ? std::vector<size_t>{} : closed_for(*lockset, device);
    string sig;
    if (!closed.empty()) {
      sig = lockset->id + "|" + std::to_string(listing_gen) + "|" + std::to_string(listing_stamp) + "|" + listing_root;
      for (size_t i : closed) sig += "|" + lockset->rules[i].key;
      sig = secure::sha256_hex(sig).substr(0, 16);
    }
    const string tag = epoch.empty() ? "" : "W/\"docs-" + epoch + "-" + workspace_id(ROOT) + "-" + std::to_string(listing_gen) + "-" + std::to_string(listing_stamp) + (sig.empty() ? "" : "-" + sig) + "\"";
    r.etag = tag;
    r.extra = "Vary: X-Hub-Workspace, Authorization, Cookie\r\n";
    if (!tag.empty() && req.header("if-none-match") == tag) { r.status = 304; return r; }
    std::shared_ptr<ListFile> from = listing_file;
    std::shared_ptr<const string> from_mem = listing_mem;
    if (!sig.empty()) {
      auto cut = std::find_if(list_cuts.begin(), list_cuts.end(), [&](const ListCut &c) { return c.sig == sig; });
      if (cut == list_cuts.end()) {
        ListCut made{sig, nullptr, nullptr};
        auto file = std::make_shared<ListFile>();
        file->path = CACHE + "/docs-" + std::to_string(++listing_made) + ".json";
        FILE *in = from ? std::fopen(from->path.c_str(), "rb") : nullptr;
        FILE *f = std::fopen(file->path.c_str(), "wb");
        Sink cut_out;
        auto text = std::make_shared<string>();
        if (f) cut_out.file = f; else cut_out.mem = text.get();
        const bool ok = (from ? in != nullptr : from_mem != nullptr) && cut_list(in, from ? nullptr : from_mem.get(), cut_out, *lockset, closed);
        if (in) std::fclose(in);
        if (f && (std::fclose(f) != 0 || !ok || !fs::file_size(file->path, file->size))) return http::error(507, "storage is full");
        if (!ok) return http::error(500, "could not make the list");
        if (f) { cache_counted(static_cast<long long>(file->size)); made.file = file; } else { file->path.clear(); made.mem = text; }
        if (list_cuts.size() >= 3) list_cuts.erase(list_cuts.begin());
        list_cuts.push_back(made);
        cut = list_cuts.end() - 1;
      }
      from = cut->file;
      from_mem = cut->mem;
    }
    if (!from) { r.shared = from_mem; return r; }
    r = file_response(from->path, "application/json");
    r.etag = tag;
    r.extra += "Vary: X-Hub-Workspace, Authorization, Cookie\r\n";
    r.keep = from;
    return r;
  }

  // What the server detected about the machine, and the limits it chose.
  if (p == "/api/device") {
    Json d(cJSON_CreateObject());
    cJSON_AddStringToObject(d.p, "profile", profile.name);
    cJSON_AddNumberToObject(d.p, "cores", device_cores);
    cJSON_AddNumberToObject(d.p, "memoryMB", static_cast<double>(device_memory_mb));
    cJSON_AddNumberToObject(d.p, "maxUploadMB", static_cast<double>(profile.max_upload >> 20));
    cJSON_AddNumberToObject(d.p, "maxUpload", static_cast<double>(profile.max_upload));
    cJSON_AddNumberToObject(d.p, "watchMs", profile.watch_ms);
    cJSON_AddNumberToObject(d.p, "maxConnections", profile.max_conns);
    cJSON_AddNumberToObject(d.p, "quotaMB", static_cast<double>(quota_bytes >> 20));
    return json_response(d.p);
  }

  if (p == "/api/hubs" && m == "GET") { Json out(hubs_json(read_hubs())); return json_response(out.p); }
  if (p == "/api/hubs" && m == "PUT") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    std::vector<Hub> hubs;
    const cJSON *h;
    int seen = 0;
    cJSON_ArrayForEach(h, cJSON_GetObjectItemCaseSensitive(body.p, "hubs")) {
      if (++seen > 12) break;
      Hub hub{squeeze(str_of(h, "name")).substr(0, 40), origin_of(str_of(h, "url"))};
      if (hub.url.empty() || hub.name.empty() || std::any_of(hubs.begin(), hubs.end(), [&](const Hub &x) { return x.url == hub.url; })) continue;
      hubs.push_back(hub);
    }
    Json file(cJSON_CreateObject());
    cJSON_AddItemToObject(file.p, "hubs", hubs_json(hubs));
    if (!secure::spit(STATE + "/hubs.json", dump(file.p, true) + "\n", 0600)) return http::error(500, "could not save");
    Json out(hubs_json(read_hubs()));
    return json_response(out.p);
  }

  // A named copy of the settings and the tags, and putting one back (ORGANIZATION.md, step 5: the Move over page keeps one
  // before it applies, and "put it back as it was" restores it). Copies are written beside hub.json under hidden names
  // the server makes (".hub.moveover.<time>-<4 hex>.json", with ".tags.json" and, since 22 November 2026, the details as
  // ".meta.jsonl" beside it), never named by the request; at most three are kept, the oldest let go. One asked for with
  // `keep=1` (".hub.kept.<time>-<4 hex>.json": the hub as it was before a migration, MIGRATION-READINESS.md G4) is never
  // let go by the hub, only by `DELETE /api/config/copy?copy=`; at most five of those (409 for a sixth). Restoring needs
  // `base` (the rev the page last saw: one changed since is refused, 409, with the settings), every lock unlocked by this
  // device (a copy from before a lock would take it away: 403 otherwise), and hub.json readable; the present files are
  // kept first (keep_earlier). The rev goes on from the present one, and every list's rev with it, so a device that held
  // the old lists brings them together with these. With `"details": true` what was said of each file (names, details)
  // is put back too (restore_meta), where the copy has them. `GET /api/config/copy/file` gives a copy's own files to a
  // device with every lock unlocked, for a backup kept off the hub.
  if ((p == "/api/config/copy" && (m == "POST" || m == "DELETE")) || (p == "/api/config/copies" && m == "GET") || (p == "/api/config/restore" && m == "POST") || (p == "/api/config/copy/file" && m == "GET")) {
    auto copies = []() {
      std::vector<std::pair<string, long long>> out;   // name, size
      each_entry(ROOT, [&](const string &name, bool is_dir, uint64_t size, int64_t) {
        if (!is_dir && copy_name_ok(name)) out.push_back({name, static_cast<long long>(size)});
      });
      // By the time each was made, whichever kind it is.
      std::sort(out.begin(), out.end(), [](const auto &x, const auto &y) { const string a = x.first.substr(copy_head(x.first)), b = y.first.substr(copy_head(y.first)); return a != b ? a < b : x.first < y.first; });
      return out;
    };
    auto let_go = [](const string &name) {
      ::unlink((ROOT + "/" + name).c_str());
      ::unlink((ROOT + "/" + copy_beside(name, ".tags.json")).c_str());
      ::unlink((ROOT + "/" + copy_beside(name, ".meta.jsonl")).c_str());
    };
    auto asked = [&]() { auto it = req.query.find("copy"); return it == req.query.end() ? string() : it->second; };
    std::lock_guard<std::mutex> g(store_lock);
    if (p == "/api/config/copies") {
      Json out(cJSON_CreateArray());
      for (const auto &[name, size] : copies()) {
        cJSON *o = cJSON_CreateObject();
        cJSON_AddStringToObject(o, "copy", name.c_str());
        cJSON_AddStringToObject(o, "at", copy_time(name).c_str());
        cJSON_AddNumberToObject(o, "size", static_cast<double>(size));
        cJSON_AddBoolToObject(o, "kept", copy_kept(name));
        cJSON_AddBoolToObject(o, "details", is_file(ROOT + "/" + copy_beside(name, ".meta.jsonl")));
        cJSON_AddItemToArray(out.p, o);
      }
      return json_response(out.p);
    }
    if (m == "DELETE") {
      const string name = asked();
      if (!copy_name_ok(name) || !is_file(ROOT + "/" + name)) return http::error(404, "no such copy");
      let_go(name);
      Json out(cJSON_CreateObject());
      cJSON_AddStringToObject(out.p, "copy", name.c_str());
      cJSON_AddBoolToObject(out.p, "letGo", true);
      return json_response(out.p);
    }
    if (p == "/api/config/copy/file") {
      // A copy's own files, as they are on the disk: what a locked tag or collection holds is in them, so only for a
      // device that has every lock open (as putting one back is).
      const string name = asked();
      auto part = req.query.find("part");
      const string which = part == req.query.end() ? "settings" : part->second;
      if (!copy_name_ok(name) || !is_file(ROOT + "/" + name)) return http::error(404, "no such copy");
      if (std::shared_ptr<const LockSet> lockset = locks_now(); !lockset->rules.empty() && !closed_for(*lockset, device).empty())
        return http::error(403, "unlock every lock on this device first: a copy holds what the locks keep");
      const string file = ROOT + "/" + (which == "settings" ? name : which == "tags" ? copy_beside(name, ".tags.json") : which == "details" ? copy_beside(name, ".meta.jsonl") : string());
      if (which != "settings" && which != "tags" && which != "details") return http::error(400, "part: settings, tags or details");
      if (!is_file(file)) return http::error(404, "the copy has no such part");
      http::Response r = file_response(file, which == "settings" ? "application/json; charset=utf-8" : "text/plain; charset=utf-8");
      r.extra += "Cache-Control: no-store\r\n";
      return r;
    }
    bool intact;
    Json file(read_settings_file(intact));
    if (!intact) return damaged_error("hub.json");
    if (tags_damaged()) return damaged_error("the tags' file (.hub.tags.json)");
    if (p == "/api/config/copy") {
      auto kq = req.query.find("keep");
      const bool keep = kq != req.query.end() && kq->second == "1";
      auto all = copies();
      if (keep && std::count_if(all.begin(), all.end(), [](const auto &c) { return copy_kept(c.first); }) >= 5) return http::error(409, "five copies are kept already: let one go first");
      const string iso = now_iso();   // 2026-11-22T01:23:45.678Z
      string stamp;
      for (char c : iso.substr(0, 19)) if (std::isdigit(static_cast<unsigned char>(c))) stamp += c;
      const string name = string(keep ? ".hub.kept." : ".hub.moveover.") + stamp.substr(0, 8) + "T" + stamp.substr(8, 6) + "-" + secure::random_hex(2) + ".json";
      uint64_t tags_size = 0, meta_size = 0;
      fs::file_size(tags_file(), tags_size);
      std::lock_guard<std::mutex> mg(meta_lock);
      fs::file_size(meta_file(), meta_size);
      if (!copy_name_ok(name) || !room_for(4096 + tags_size + meta_size)) return http::error(507, "storage is full");
      if (!write_json(ROOT + "/" + name, file.p)) return http::error(500, "could not save");
      // The tags, and what was said of each file: an empty file where there is none yet, so that putting the copy back
      // knows nothing was said then (a copy from before 22 November 2026 has no such file, and no details to put back).
      const string meta_copy = ROOT + "/" + copy_beside(name, ".meta.jsonl");
      bool ok = !is_file(tags_file()) || copy_file(tags_file(), ROOT + "/" + copy_beside(name, ".tags.json"));
      if (ok) ok = is_file(meta_file()) ? copy_file(meta_file(), meta_copy) : secure::spit(meta_copy, "", 0600);
      if (!ok) { let_go(name); return http::error(500, "could not save"); }
      all = copies();
      for (size_t i = 0, rolling = static_cast<size_t>(std::count_if(all.begin(), all.end(), [](const auto &c) { return !copy_kept(c.first); })); i < all.size() && rolling > 3; i++) {
        if (copy_kept(all[i].first)) continue;
        let_go(all[i].first);   // the oldest let go
        rolling--;
      }
      Json out(cJSON_CreateObject());
      cJSON_AddStringToObject(out.p, "copy", name.c_str());
      cJSON_AddStringToObject(out.p, "at", copy_time(name).c_str());
      cJSON_AddBoolToObject(out.p, "kept", keep);
      cJSON_AddBoolToObject(out.p, "details", true);
      return json_response(out.p);
    }
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    const string name = str_of(body.p, "copy");
    const cJSON *base = cJSON_GetObjectItemCaseSensitive(body.p, "base");
    const bool details = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(body.p, "details"));
    if (!copy_name_ok(name) || !is_file(ROOT + "/" + name)) return http::error(404, "no such copy");
    if (!cJSON_IsNumber(base)) return http::error(400, "base required: the rev of the settings last seen");
    const cJSON *rev = cJSON_GetObjectItemCaseSensitive(file.p, "rev");
    if (cJSON_IsNumber(rev) && rev->valuedouble > base->valuedouble) return config_response(device, 409);
    if (std::shared_ptr<const LockSet> lockset = locks_now(); !lockset->rules.empty() && !closed_for(*lockset, device).empty())
      return http::error(403, "unlock every lock on this device first: putting the settings back could take one away");
    const string meta_copy = ROOT + "/" + copy_beside(name, ".meta.jsonl");
    if (details && !is_file(meta_copy)) return http::error(409, "this copy was made without the details: put the settings back without them");
    bool copy_ok;
    Json back(read_kept(ROOT + "/" + name, copy_ok));
    if (!copy_ok || !cJSON_IsObject(back.p)) return http::error(500, "the copy is damaged and was left as it is");
    // The details first: lines added, nothing taken away, so a failure here leaves everything as it was.
    if (details) {
      std::lock_guard<std::mutex> mg(meta_lock);
      if (restore_meta(meta_copy) < 0) return http::error(500, "the details could not be put back; nothing else was changed");
    }
    const string tags_copy = ROOT + "/" + copy_beside(name, ".tags.json");
    keep_earlier(ROOT + "/hub.json", "hub", false);
    if (is_file(tags_file())) copy_file(tags_file(), ROOT + "/.tags.prev.json");
    // No tags file beside the copy: there was none when it was made (no tags yet, or the tags still inside hub.json),
    // so the tags made since go too, and any the copy holds inside it are written out from it (move_tags_out).
    if (is_file(tags_copy)) { if (!copy_file(tags_copy, tags_file())) return http::error(500, "could not save"); }
    else if (is_file(tags_file()) && ::unlink(tags_file().c_str()) != 0) return http::error(500, "could not save");
    settings_gen++;
    // The rev goes on from the present one, each list's with it.
    cJSON_DeleteItemFromObjectCaseSensitive(back.p, "rev");
    cJSON_AddNumberToObject(back.p, "rev", cJSON_IsNumber(rev) ? rev->valuedouble : 0);
    for (const char *list : {"tags", "collections", "sheets"}) list_changed(back.p, list);
    if (!write_settings(back.p)) return http::error(500, "could not save");
    touch_tree();
    return config_response(device);
  }

  // TAATAP's affirmations: the list, or what a device or another app sends merged into it, answered with the whole list.
  if (p == "/api/affirmations" && (m == "GET" || m == "POST")) {
    Json body(nullptr);
    if (m == "POST") {
      string text;
      if (int bad = json_body(req, text)) return body_error(bad);
      body.p = cJSON_Parse(text.c_str());
      if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    }
    std::map<string, Affirmation> items;
    std::map<string, string> removed;
    bool intact, changed = false;
    {
      std::lock_guard<std::mutex> g(affirm_lock);
      read_affirmations(items, removed, intact);
      if (!intact) return http::error(500, "affirmations.json in the hub's state folder cannot be read: it was left as it is");
      if (body.p && merge_affirmations(items, removed, body.p)) {
        Json file(affirmations_json(items, removed));
        if (!secure::spit(STATE + "/affirmations.json", dump(file.p, true) + "\n", 0600)) return http::error(500, "could not save");
        changed = true;
      }
    }
    // Other open readers fetch the list again.
    if (changed) tell_clients("event: affirmations\ndata: {}\n\n");
    Json out(affirmations_json(items, removed));
    return json_response(out.p);
  }

  // Defined concepts: the whole list, or one sent in its place, cleaned, answered with the list as kept. The file before
  // is kept beside it (.hub.concepts.prev.json); one that cannot be read is left as it is and said, never written over.
  if (p == "/api/concepts" && (m == "GET" || m == "PUT")) {
    std::lock_guard<std::mutex> g(concepts_lock);
    bool intact;
    Json kept(read_concepts(intact));
    if (!intact) return damaged_error("the concepts' file (.hub.concepts.json)");
    if (m == "GET") { if (!kept.p) kept.p = cJSON_CreateArray(); return json_response(kept.p); }
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    const cJSON *list = cJSON_IsArray(body.p) ? body.p : cJSON_IsObject(body.p) ? cJSON_GetObjectItemCaseSensitive(body.p, "concepts") : nullptr;
    if (!cJSON_IsArray(list)) return http::error(400, "concepts array required");
    Json clean(clean_concepts(list));
    if (kept.p && !write_json(ROOT + "/.hub.concepts.prev.json", kept.p)) return http::error(500, "could not save");
    if (!write_json(concepts_file(), clean.p)) return http::error(500, "could not save");
    announce(".hub.concepts.json");
    return json_response(clean.p);
  }

  // A damaged settings file is not papered over with defaults: those would drop the folder locks.
  if (p == "/api/config" && m == "GET") { if (damaged(ROOT + "/hub.json", false)) return damaged_error("hub.json"); return config_response(device); }
  if (p == "/api/config" && m == "PUT") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    std::lock_guard<std::mutex> g(store_lock);
    // Read once: one that cannot be read is refused rather than replaced by this change alone.
    bool intact;
    Json file(read_settings_file(intact));
    if (!intact) return damaged_error("hub.json");
    if (tags_damaged()) return damaged_error("the tags' file (.hub.tags.json)");
    // The guard (21 November 2026; ORGANIZATION.md, step 2): a body that says which rev of the settings it last saw
    // ("base") and sends a list changed on the hub since is refused, whole, with the settings as they are now, for the
    // device to merge with and send again. A body without "base" (a reader from before) is written as before.
    const cJSON *base = cJSON_GetObjectItemCaseSensitive(body.p, "base");
    if (cJSON_IsNumber(base)) {
      const bool sends_tags = cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(body.p, "tags")) || cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(body.p, "groups"));
      for (const char *list : {"tags", "collections", "sheets"}) {
        const bool sent = !strcmp(list, "tags") ? sends_tags : cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(body.p, list));
        if (sent && list_rev(file.p, list) > base->valuedouble) return config_response(device, 409);
      }
    }
    string title = squeeze(str_of(body.p, "title")), md;
    if (!title.empty() && read_file(ROOT + "/" + FRONT, md)) {
      // The front page's heading is the title: rewrite that line.
      string old;
      size_t at = 0, len = 0;
      if (first_h1(md, old, &at, &len)) md.replace(at, len, "# " + title);
      else md = "# " + title + "\n\n" + md;
      if (!write_file(ROOT + "/" + FRONT, md)) return http::error(500, "could not save");
    } else if (!title.empty()) {
      set_str(file.p, "title", title);
    }
    const cJSON *types = cJSON_GetObjectItemCaseSensitive(body.p, "highlights");
    if (cJSON_IsArray(types)) {
      cJSON *clean = cJSON_CreateArray();
      const cJSON *t;
      cJSON_ArrayForEach(t, types) {
        string id = str_of(t, "id"), color = str_of(t, "color"), name = trim(str_of(t, "name"));
        bool hex = color.size() == 7 && color[0] == '#' && std::all_of(color.begin() + 1, color.end(), [](unsigned char c) { return std::isxdigit(c); });
        if (id.empty() || !hex) continue;
        cJSON *o = cJSON_CreateObject();
        cJSON_AddStringToObject(o, "id", id.c_str());
        cJSON_AddStringToObject(o, "name", name.empty() ? "Untitled" : name.c_str());
        cJSON_AddStringToObject(o, "color", color.c_str());
        cJSON_AddItemToArray(clean, o);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "highlights");
      cJSON_AddItemToObject(file.p, "highlights", clean);
    }
    // Locks: which folders ("locks") and which tags ("tagLocks", ORGANIZATION.md step 5) are locked, and the salt and
    // verifier of the one password. The whole set is sent, and the server enforces them (locks_now): so a stored lock
    // stays as it is unless this device has unlocked it, and a new one takes the password the others have
    // (guarded_locks). Before 22 November 2026 any paired device could take a lock away here.
    {
      std::set<std::pair<string, string>> shared = lock_passwords(file.p);
      // A new lock with a password this device has given the hub lately (it holds the grant of a stored lock with that
      // salt and hash) is open for it as that one is: a locked folder open here and made a tag by Organize or the Move
      // over page leaves the tag open here too, not shut on the device that made it (REVIEW.md 179).
      auto key_for = [](const char *kind, const string &k) { return !strcmp(kind, "tagLocks") ? "#" + lower(trim(k)) : !strcmp(kind, "collLocks") ? "collection:" + k : k; };
      auto pw_of = [](const cJSON *l) { return std::make_pair(str_of(l, "salt"), str_of(l, "hash")); };
      std::set<std::pair<string, string>> known;
      for (const char *kind : {"locks", "tagLocks", "collLocks"}) {
        const cJSON *l;
        cJSON_ArrayForEach(l, cJSON_GetObjectItemCaseSensitive(file.p, kind))
          if (l->string && !str_of(l, "hash").empty() && granted(device, key_for(kind, l->string))) known.insert(pw_of(l));
      }
      for (const char *kind : {"locks", "tagLocks", "collLocks"}) {
        const cJSON *sent = cJSON_GetObjectItemCaseSensitive(body.p, kind);
        if (!cJSON_IsObject(sent)) continue;
        cJSON *clean = guarded_locks(sent, cJSON_GetObjectItemCaseSensitive(file.p, kind), shared, device, !strcmp(kind, "locks") ? 0 : !strcmp(kind, "tagLocks") ? 1 : 2);
        {
          const cJSON *l, *was;
          cJSON_ArrayForEach(l, clean) {
            if (!l->string || str_of(l, "hash").empty() || !known.count(pw_of(l))) continue;
            bool had = false;
            cJSON_ArrayForEach(was, cJSON_GetObjectItemCaseSensitive(file.p, kind)) if (was->string && key_for(kind, was->string) == key_for(kind, l->string) && !str_of(was, "hash").empty()) had = true;
            if (had) continue;
            std::lock_guard<std::mutex> g(grants_lock);
            auto &mine = grants[device];
            if (mine.size() < 4000) mine[key_for(kind, l->string)] = http::Clock::now();
          }
        }
        cJSON_DeleteItemFromObjectCaseSensitive(file.p, kind);
        if (strcmp(kind, "locks") && !cJSON_GetArraySize(clean)) cJSON_Delete(clean);
        else cJSON_AddItemToObject(file.p, kind, clean);
      }
    }
    // How the reader looks (its theme, its typeface, its reading settings), as the device that
    // last changed it left it. A device with no choice of its own yet starts from this, so the
    // look outlasts a browser that forgets, and is the same at another address. Only short,
    // plain values are kept: up to 16 (13 sent since the frame's theme, 21 November 2026), names and text of letters, digits and hyphens.
    const cJSON *look = cJSON_GetObjectItemCaseSensitive(body.p, "look");
    if (cJSON_IsObject(look)) {
      auto plain = [](const char *chars, size_t most, bool or_empty) {
        const string t = chars ? chars : "";
        return (or_empty || !t.empty()) && t.size() <= most && std::all_of(t.begin(), t.end(), [](unsigned char c) { return std::isalnum(c) || c == '-'; });
      };
      cJSON *clean = cJSON_CreateObject();
      int kept = 0;
      const cJSON *v;
      cJSON_ArrayForEach(v, look) {
        if (kept >= 16 || !plain(v->string, 20, false)) continue;
        if (cJSON_IsString(v) && plain(v->valuestring, 40, true)) cJSON_AddStringToObject(clean, v->string, v->valuestring);
        else if (cJSON_IsBool(v)) cJSON_AddBoolToObject(clean, v->string, cJSON_IsTrue(v));
        else if (cJSON_IsNumber(v)) cJSON_AddNumberToObject(clean, v->string, v->valuedouble);
        else continue;
        kept++;
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "look");
      cJSON_AddItemToObject(file.p, "look", clean);
    }
    // Which folders are codebases, as chosen when each was added: the library lists them under "Code". Folder paths of
    // the workspace, each once, up to 500. The whole list is replaced.
    const cJSON *code = cJSON_GetObjectItemCaseSensitive(body.p, "code");
    if (cJSON_IsArray(code)) {
      cJSON *clean = cJSON_CreateArray();
      std::set<string> seen;
      const cJSON *c;
      cJSON_ArrayForEach(c, code) {
        Strings parts;
        if (seen.size() >= 500 || !cJSON_IsString(c) || !clean_parts(c->valuestring, parts, true) || parts.empty()) continue;
        if (seen.insert(join(parts)).second) cJSON_AddItemToArray(clean, cJSON_CreateString(join(parts).c_str()));
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "code");
      cJSON_AddItemToObject(file.p, "code", clean);
    }
    // The tags ("#name"), kept so that every device has the same ones, as a whole list (a reader since 21 November 2026
    // sends only what changed, to /api/tags): each cleaned by clean_tag; up to 2000 tags and 40,000 items in all. They
    // go to their own file (see "tags, in a file of their own"); a tag whose content is as stored keeps its rev, one
    // changed or new has this write's. "tagLog" records sent with them are added to hub.json's. They were "groups"
    // until 24 October 2026: a page from before sends that name and is read the same.
    const cJSON *groups = cJSON_GetObjectItemCaseSensitive(body.p, "tags");
    if (!cJSON_IsArray(groups)) groups = cJSON_GetObjectItemCaseSensitive(body.p, "groups");
    if (cJSON_IsArray(groups)) {
      std::map<string, std::pair<unsigned long long, double>> stored;   // name -> its sum and rev
      std::set<string> seen;
      // A tag under a lock this device has not unlocked is kept as stored, whatever is sent (see tag_closed).
      std::shared_ptr<const LockSet> lockset = locks_now();
      const std::vector<size_t> closed = lockset->tags ? closed_for(*lockset, device) : std::vector<size_t>{};
      struct Held { string key, line; int n; };
      std::vector<Held> held;   // those tags, their lines, and how many items each holds
      each_stored_tag(file.p, [&](const cJSON *t, const string &line) {
        stored[tag_key(t)] = {tag_sum(t), tag_rev(t)};
        if (!closed.empty() && tag_closed(*lockset, closed, tag_key(t))) held.push_back({tag_key(t), line, cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(t, "items"))});
        return true;
      });
      const double rev = next_rev(file.p);
      bool differs = false;
      TagWriter w;
      const cJSON *grp;
      cJSON_ArrayForEach(grp, groups) {
        Json clean(clean_tag(grp));
        if (!clean.p || (!closed.empty() && tag_closed(*lockset, closed, tag_key(clean.p))) || !seen.insert(tag_key(clean.p)).second) continue;
        auto had = stored.find(tag_key(clean.p));
        const bool same = had != stored.end() && had->second.first == tag_sum(clean.p);
        differs = differs || !same;
        cJSON_AddNumberToObject(clean.p, "rev", same ? had->second.second : rev);
        w.line(dump(clean.p), cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(clean.p, "items")));
      }
      for (const Held &h : held) { w.line(h.line, h.n); seen.insert(h.key); }
      differs = differs || seen.size() != stored.size();
      if (!w.finish()) return http::error(500, "could not save");
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "groups");
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "tags");
      if (differs) list_changed(file.p, "tags");
    }
    { std::vector<std::pair<string, string>> renamed;
      if (add_tag_records(file.p, cJSON_GetObjectItemCaseSensitive(body.p, "tagLog"), &renamed)) list_changed(file.p, "tags");
      move_tag_locks(file.p, renamed, device); }
    // The collections (24 October 2026; TODO.md, "Collections over the uploads"): folders of the user's own, kept here so
    // every device has the same ones. Each an id (1 to 40 letters, digits, _ or -), a name (text without control
    // characters, up to 100 bytes), the id of the collection it is in or none, when it was last added to, and its
    // items, each the address of what it is (a file, a folder ending in "/", "#tag", "collection:<id>"; up to 1000
    // bytes) and when it was put there. Up to 500 collections and 20,000 items in all. An id seen twice keeps the
    // first; a parent that names no collection, the collection itself, or one that leads back to it (a loop) becomes
    // none. The whole list is replaced; the server reads nothing in it beyond this.
    // A collection as a group of tags (21 November 2026; ORGANIZATION.md, step 3) has "v": 2 and also "tags" (tag
    // names, up to 50, each once in lower case), "own" (one of them), "rule" and "except" (clean_rule; each kept only
    // when it says something) and "keep" (targets, up to 500, counted with the items); it has no parent (collections
    // do not nest). A body that sends a collection with no "v" whose stored one is a group (a reader from before step
    // 3) keeps the stored group's fields: an older reader cannot turn a group back into a folder by not knowing of it.
    const cJSON *colls = cJSON_GetObjectItemCaseSensitive(body.p, "collections");
    if (cJSON_IsArray(colls)) {
      const cJSON *stored = cJSON_GetObjectItemCaseSensitive(file.p, "collections");
      const std::map<string, const cJSON *> stored_groups = stored_groups_of(stored);
      cJSON *clean = cJSON_CreateArray();
      std::set<string> ids;
      int all_items = 0;
      const cJSON *c;
      cJSON_ArrayForEach(c, colls) {
        if (cJSON_GetArraySize(clean) >= COLLS_MOST || ids.count(str_of(c, "id"))) continue;
        cJSON *o = clean_collection(c, stored_groups, all_items, reader_of(req));
        if (!o) continue;
        ids.insert(str_of(o, "id"));
        cJSON_AddItemToArray(clean, o);
      }
      fix_coll_parents(clean);
      keep_locked_colls(stored, clean, device);
      coll_revs(stored, clean, next_rev(file.p));
      if (!cJSON_Compare(stored, clean, true)) list_changed(file.p, "collections");
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "collections");
      cJSON_AddItemToObject(file.p, "collections", clean);
    }
    // What the user said of alike documents (the reader's sets of versions and copies of one document, TODO.md
    // "Collections over the uploads", step 7): "same", lists of paths that are versions of one document whatever
    // their names say, and "apart", pairs that are not. Paths as text without control characters, up to 1000 bytes;
    // a list of 2 to 50 paths; up to 500 lists under each. The whole object is replaced; the server reads nothing in it.
    const cJSON *alike = cJSON_GetObjectItemCaseSensitive(body.p, "alike");
    if (cJSON_IsObject(alike)) {
      auto plain = [](const cJSON *v) {
        if (!cJSON_IsString(v) || !v->valuestring) return false;
        const string t = v->valuestring;
        return !t.empty() && t.size() <= 1000 && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; });
      };
      Json clean(cJSON_CreateObject());
      for (const char *name : {"same", "apart"}) {
        const cJSON *lists = cJSON_GetObjectItemCaseSensitive(alike, name);
        cJSON *out_lists = cJSON_AddArrayToObject(clean.p, name);
        if (!cJSON_IsArray(lists)) continue;
        int kept = 0;
        const cJSON *l;
        cJSON_ArrayForEach(l, lists) {
          if (kept >= 500 || !cJSON_IsArray(l)) continue;
          cJSON *o = cJSON_CreateArray();
          int n = 0;
          const cJSON *s;
          cJSON_ArrayForEach(s, l) { if (n >= 50 || !plain(s)) continue; cJSON_AddItemToArray(o, cJSON_CreateString(s->valuestring)); n++; }
          if (n < 2) { cJSON_Delete(o); continue; }
          cJSON_AddItemToArray(out_lists, o);
          kept++;
        }
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "alike");
      cJSON_AddItemToObject(file.p, "alike", clean.p);
      clean.p = nullptr;
    }
    // The pictures of the main front page (25 October 2026): up to five, each a picture's path in the workspace as the
    // reader writes paths (text without control characters, up to 1000 bytes), in the order they are shown. Which file
    // each names is the reader's to look up; a name that is no longer there is left out when it is drawn.
    const cJSON *pics = cJSON_GetObjectItemCaseSensitive(body.p, "frontPics");
    if (cJSON_IsArray(pics)) {
      cJSON *clean = cJSON_CreateArray();
      int n = 0;
      const cJSON *s;
      cJSON_ArrayForEach(s, pics) {
        if (n >= 5 || !cJSON_IsString(s) || !s->valuestring) continue;
        const string t = s->valuestring;
        if (t.empty() || t.size() > 1000 || std::any_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; })) continue;
        cJSON_AddItemToArray(clean, cJSON_CreateString(t.c_str()));
        n++;
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "frontPics");
      cJSON_AddItemToObject(file.p, "frontPics", clean);
    }
    // Thumbnails hidden (12 November 2026; TODO.md, "Thumbnails: the folder's picture, and hiding one"): the same on
    // every device. Each { "target", "ts", "off" }: what it is a thumbnail of (a file's or a book's path, a folder's
    // ending in "/"; text without control characters, up to 1000 bytes), when it was last changed, and whether it is
    // hidden (false: brought back, kept so that a device that hid it while out of reach does not hide it again). A target
    // seen twice keeps the later; up to 5000. The whole list is replaced; the server reads nothing in it beyond this.
    const cJSON *off = cJSON_GetObjectItemCaseSensitive(body.p, "thumbsOff");
    if (cJSON_IsArray(off)) {
      std::map<string, std::pair<double, bool>> by;
      std::vector<string> order;
      const cJSON *o;
      cJSON_ArrayForEach(o, off) {
        const cJSON *target = cJSON_GetObjectItemCaseSensitive(o, "target"), *ts = cJSON_GetObjectItemCaseSensitive(o, "ts"), *hid = cJSON_GetObjectItemCaseSensitive(o, "off");
        if (!cJSON_IsString(target) || !target->valuestring || !cJSON_IsBool(hid)) continue;
        const string t = target->valuestring;
        if (t.empty() || t.size() > 1000 || std::any_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; })) continue;
        const double when = cJSON_IsNumber(ts) && ts->valuedouble >= 0 ? ts->valuedouble : 0;
        auto at = by.find(t);
        if (at == by.end()) { if (order.size() >= 5000) continue; order.push_back(t); by[t] = {when, cJSON_IsTrue(hid)}; }
        else if (when >= at->second.first) at->second = {when, cJSON_IsTrue(hid)};
      }
      cJSON *clean = cJSON_CreateArray();
      for (const string &t : order) {
        cJSON *x = cJSON_CreateObject();
        cJSON_AddStringToObject(x, "target", t.c_str());
        cJSON_AddNumberToObject(x, "ts", by[t].first);
        cJSON_AddBoolToObject(x, "off", by[t].second);
        cJSON_AddItemToArray(clean, x);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "thumbsOff");
      if (order.empty()) cJSON_Delete(clean);   // none: the key goes, as it was before any was hidden
      else cJSON_AddItemToObject(file.p, "thumbsOff", clean);
    }
    // Your colour, the same on every device (5 December 2026, asked; hub/js/looksync.js, whose rules these are: keep them
    // in step): a register, [{ "k", "v", "ts" }], a key (lower-case letters, digits, ':' and '-', 1 to 40), its value
    // (letters, digits and '-', up to 40; empty: taken out, and kept so) and when it was last set. Unlike the lists
    // above it is not replaced: what is sent is brought together with what is held, a key at a time, the later kept
    // (the greater value at the same moment), so a device that was away overrules nothing changed since. Up to 300:
    // past that the oldest removals go first, then the oldest of the rest. The key stays once sent, even empty, which
    // is how a reader knows this hub keeps one. The server reads nothing in it beyond this.
    const cJSON *own = cJSON_GetObjectItemCaseSensitive(body.p, "ownLook");
    if (cJSON_IsArray(own)) {
      struct Entry { string v; double ts; };
      std::map<string, Entry> by;   // in the order of the keys, as the reader keeps them
      auto key_ok = [](const string &t) { return !t.empty() && t.size() <= 40 && std::all_of(t.begin(), t.end(), [](unsigned char c) { return (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == ':' || c == '-'; }); };
      auto value_ok = [](const string &t) { return t.size() <= 40 && std::all_of(t.begin(), t.end(), [](unsigned char c) { return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '-'; }); };
      auto take = [&](const cJSON *list) {
        const cJSON *o;
        cJSON_ArrayForEach(o, list) {
          const cJSON *k = cJSON_GetObjectItemCaseSensitive(o, "k"), *v = cJSON_GetObjectItemCaseSensitive(o, "v"), *ts = cJSON_GetObjectItemCaseSensitive(o, "ts");
          if (!cJSON_IsString(k) || !k->valuestring || !cJSON_IsString(v) || !v->valuestring || !cJSON_IsNumber(ts)) continue;
          const string key = k->valuestring, value = v->valuestring;
          const double when = ts->valuedouble;
          if (!key_ok(key) || !value_ok(value) || !std::isfinite(when) || when < 0) continue;
          auto at = by.find(key);
          if (at == by.end()) { if (by.size() >= 2000) continue; by[key] = {value, when}; }   // a budget for one request, before the cut below
          else if (when > at->second.ts || (when == at->second.ts && value > at->second.v)) at->second = {value, when};
        }
      };
      const cJSON *held = cJSON_GetObjectItemCaseSensitive(file.p, "ownLook");
      if (cJSON_IsArray(held)) take(held);
      take(own);
      if (by.size() > 300) {
        std::vector<std::map<string, Entry>::iterator> go;
        for (auto it = by.begin(); it != by.end(); ++it) go.push_back(it);
        std::stable_sort(go.begin(), go.end(), [](const auto &a, const auto &b) {
          const bool ea = a->second.v.empty(), eb = b->second.v.empty();
          if (ea != eb) return ea;
          if (a->second.ts != b->second.ts) return a->second.ts < b->second.ts;
          return a->first < b->first;
        });
        const size_t over = by.size() - 300;
        for (size_t i = 0; i < over; i++) by.erase(go[i]);
      }
      cJSON *clean = cJSON_CreateArray();
      for (const auto &e : by) {
        cJSON *x = cJSON_CreateObject();
        cJSON_AddStringToObject(x, "k", e.first.c_str());
        cJSON_AddStringToObject(x, "v", e.second.v.c_str());
        cJSON_AddNumberToObject(x, "ts", e.second.ts);
        cJSON_AddItemToArray(clean, x);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "ownLook");
      cJSON_AddItemToObject(file.p, "ownLook", clean);
    }
    // A folder's picture, chosen (12 November 2026; TODO.md, "A folder's picture, chosen or shuffled"): the same on every
    // device. Each { "folder", "pick", "ts" }: the folder (its path ending in "/"), what stands for it ("" the picture
    // the reader finds, "*" a different one of its pictures each visit, else the path of a file in it), and when it was
    // last changed. Text without control characters, up to 1000 bytes each; a pick outside its folder is left out. A
    // folder seen twice keeps the later; up to 5000. The whole list is replaced; the server reads nothing in it beyond this.
    const cJSON *fp = cJSON_GetObjectItemCaseSensitive(body.p, "folderPics");
    if (cJSON_IsArray(fp)) {
      const auto plain = [](const string &t) { return t.size() <= 1000 && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; }); };
      std::map<string, std::pair<double, string>> by;
      std::vector<string> order;
      const cJSON *o;
      cJSON_ArrayForEach(o, fp) {
        const cJSON *folder = cJSON_GetObjectItemCaseSensitive(o, "folder"), *ts = cJSON_GetObjectItemCaseSensitive(o, "ts"), *pick = cJSON_GetObjectItemCaseSensitive(o, "pick");
        if (!cJSON_IsString(folder) || !folder->valuestring || !cJSON_IsString(pick) || !pick->valuestring) continue;
        const string f = folder->valuestring, pk = pick->valuestring;
        if (f.size() < 2 || f.back() != '/' || !plain(f) || !plain(pk)) continue;
        if (!pk.empty() && pk != "*" && (pk.size() <= f.size() || pk.compare(0, f.size(), f) != 0 || pk.back() == '/')) continue;
        const double when = cJSON_IsNumber(ts) && ts->valuedouble >= 0 ? ts->valuedouble : 0;
        auto at = by.find(f);
        if (at == by.end()) { if (order.size() >= 5000) continue; order.push_back(f); by[f] = {when, pk}; }
        else if (when >= at->second.first) at->second = {when, pk};
      }
      cJSON *clean = cJSON_CreateArray();
      for (const string &f : order) {
        cJSON *x = cJSON_CreateObject();
        cJSON_AddStringToObject(x, "folder", f.c_str());
        cJSON_AddStringToObject(x, "pick", by[f].second.c_str());
        cJSON_AddNumberToObject(x, "ts", by[f].first);
        cJSON_AddItemToArray(clean, x);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "folderPics");
      if (order.empty()) cJSON_Delete(clean);
      else cJSON_AddItemToObject(file.p, "folderPics", clean);
    }
    // Auto-download (19 November 2026; TODO.md, "Auto-download for tags and collections"): a tag or a collection whose
    // things every device keeps by itself. Each { "target", "on", "ts", "before" }: "#tag" or "collection:<id>" (text
    // without control characters, up to 1000 bytes), whether it is on (false kept, so a device that turned it on while
    // out of reach and sends its list later is outvoted by the later word), when it was last changed, and, only when on,
    // the paths under it when it was turned on "from now on", left alone (text without control characters, up to 1000
    // bytes each; 20,000 in all). A target seen twice keeps the later; up to 500. The whole list is replaced; an empty one
    // takes the key out. The server reads nothing in it beyond this: what is under a target is the reader's to say.
    const cJSON *ak = cJSON_GetObjectItemCaseSensitive(body.p, "autoKeep");
    if (cJSON_IsArray(ak)) {
      const auto plain = [](const string &t) { return !t.empty() && t.size() <= 1000 && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; }); };
      const auto target_ok = [&](const string &t) {
        if (!plain(t)) return false;
        if (t[0] == '#') return t.size() > 1;
        if (t.compare(0, 11, "collection:") != 0) return false;
        const string id = t.substr(11);
        return !id.empty() && id.size() <= 40 && std::all_of(id.begin(), id.end(), [](unsigned char ch) { return std::isalnum(ch) || ch == '_' || ch == '-'; });
      };
      struct Auto { double ts; bool on; const cJSON *before; };
      std::map<string, Auto> by;
      std::vector<string> order;
      const cJSON *o;
      cJSON_ArrayForEach(o, ak) {
        const cJSON *target = cJSON_GetObjectItemCaseSensitive(o, "target"), *ts = cJSON_GetObjectItemCaseSensitive(o, "ts"), *on = cJSON_GetObjectItemCaseSensitive(o, "on");
        if (!cJSON_IsString(target) || !target->valuestring || !cJSON_IsBool(on)) continue;
        const string t = target->valuestring;
        if (!target_ok(t)) continue;
        const double when = cJSON_IsNumber(ts) && ts->valuedouble >= 0 ? ts->valuedouble : 0;
        const Auto a{when, cJSON_IsTrue(on) != 0, cJSON_GetObjectItemCaseSensitive(o, "before")};
        auto at = by.find(t);
        if (at == by.end()) { if (order.size() >= 500) continue; order.push_back(t); by[t] = a; }
        else if (when >= at->second.ts) at->second = a;
      }
      cJSON *clean = cJSON_CreateArray();
      size_t room = 20000;
      for (const string &t : order) {
        const Auto &a = by[t];
        cJSON *x = cJSON_CreateObject();
        cJSON_AddStringToObject(x, "target", t.c_str());
        cJSON_AddBoolToObject(x, "on", a.on);
        cJSON_AddNumberToObject(x, "ts", a.ts);
        if (a.on && cJSON_IsArray(a.before)) {
          cJSON *bf = cJSON_CreateArray();
          const cJSON *p;
          cJSON_ArrayForEach(p, a.before) {
            if (!room) break;
            if (!cJSON_IsString(p) || !p->valuestring || !plain(p->valuestring)) continue;
            cJSON_AddItemToArray(bf, cJSON_CreateString(p->valuestring));
            room--;
          }
          if (cJSON_GetArraySize(bf)) cJSON_AddItemToObject(x, "before", bf); else cJSON_Delete(bf);
        }
        cJSON_AddItemToArray(clean, x);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "autoKeep");
      if (order.empty()) cJSON_Delete(clean);
      else cJSON_AddItemToObject(file.p, "autoKeep", clean);
    }
    // The Move over page's record (ORGANIZATION.md, step 5): { state: "report" | "review" | "applied", at, by, copy,
    // done: [steps], folders: { "<top folder>": { tag, inner: [names], nested, skip } } }, up to 2000 folders, each
    // name and tag text without control characters (folders up to 255 bytes, tags up to 160); `copy` a copy's name
    // (copy_name_ok). The whole record is replaced; null takes it out. The server reads nothing in it.
    if (const cJSON *mo = cJSON_GetObjectItemCaseSensitive(body.p, "moveOver"); mo) {
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "moveOver");
      if (cJSON_IsObject(mo)) {
        const auto text_ok = [](const cJSON *v, size_t most) { return plain_text(v, most); };
        cJSON *o = cJSON_CreateObject();
        const string st = str_of(mo, "state");
        cJSON_AddStringToObject(o, "state", st == "review" || st == "applied" ? st.c_str() : "report");
        const cJSON *at = cJSON_GetObjectItemCaseSensitive(mo, "at"), *by = cJSON_GetObjectItemCaseSensitive(mo, "by");
        if (cJSON_IsNumber(at) && at->valuedouble >= 0) cJSON_AddNumberToObject(o, "at", at->valuedouble);
        if (text_ok(by, 80)) cJSON_AddStringToObject(o, "by", by->valuestring);
        if (copy_name_ok(str_of(mo, "copy"))) cJSON_AddStringToObject(o, "copy", str_of(mo, "copy").c_str());
        cJSON *done = cJSON_AddArrayToObject(o, "done");
        const cJSON *x;
        cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(mo, "done")) if (cJSON_GetArraySize(done) < 12 && text_ok(x, 20)) cJSON_AddItemToArray(done, cJSON_CreateString(x->valuestring));
        cJSON *folders = cJSON_AddObjectToObject(o, "folders");
        int n = 0;
        cJSON_ArrayForEach(x, cJSON_GetObjectItemCaseSensitive(mo, "folders")) {
          if (n >= 2000 || !x->string || !*x->string || std::strlen(x->string) > 255 || !cJSON_IsObject(x)) continue;
          const string name = x->string;
          if (std::any_of(name.begin(), name.end(), [](unsigned char c) { return c < 0x20 || c == 0x7f; }) || cJSON_GetObjectItemCaseSensitive(folders, name.c_str())) continue;
          cJSON *f = cJSON_AddObjectToObject(folders, name.c_str());
          const cJSON *tag = cJSON_GetObjectItemCaseSensitive(x, "tag"), *y;
          cJSON_AddStringToObject(f, "tag", text_ok(tag, TAG_NAME_MOST) ? tag->valuestring : "");
          cJSON *inner = cJSON_AddArrayToObject(f, "inner");
          cJSON_ArrayForEach(y, cJSON_GetObjectItemCaseSensitive(x, "inner")) if (cJSON_GetArraySize(inner) < 100 && text_ok(y, 255)) cJSON_AddItemToArray(inner, cJSON_CreateString(y->valuestring));
          cJSON_AddBoolToObject(f, "nested", cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(x, "nested")));
          cJSON_AddBoolToObject(f, "skip", cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(x, "skip")));
          n++;
        }
        cJSON_AddItemToObject(file.p, "moveOver", o);
      }
    }
    // A tag's front page and where a tag was made from (ORGANIZATION.md, step 5): "tagFronts" [{ tag, path, ts }] (the
    // folder's FRONTPAGE.md stays where it is and is shown at the top of the tag's page) and "tagFrom" [{ tag, folder }]
    // (the tag's picture is the folder's: "folderPics" stays as it is). Up to 2000 each; a tag once (the later kept);
    // text without control characters (tags up to 160 bytes, paths up to 1000). The whole list is replaced; [] takes it out.
    for (const char *list : {"tagFronts", "tagFrom"}) {
      const cJSON *sent = cJSON_GetObjectItemCaseSensitive(body.p, list);
      if (!cJSON_IsArray(sent)) continue;
      const bool fronts = !strcmp(list, "tagFronts");
      const char *field = fronts ? "path" : "folder";
      std::map<string, cJSON *> by;
      std::vector<string> order;
      Json held(cJSON_CreateArray());
      const cJSON *x;
      cJSON_ArrayForEach(x, sent) {
        const cJSON *tag = cJSON_GetObjectItemCaseSensitive(x, "tag"), *at = cJSON_GetObjectItemCaseSensitive(x, field), *ts = cJSON_GetObjectItemCaseSensitive(x, "ts");
        Strings parts;
        if (!plain_text(tag, TAG_NAME_MOST) || !plain_text(at, 1000) || !clean_parts(at->valuestring, parts, true)) continue;
        const string key = lower(tag->valuestring);
        if (!by.count(key)) { if (order.size() >= 2000) continue; order.push_back(key); }
        cJSON *o = cJSON_CreateObject();
        cJSON_AddStringToObject(o, "tag", tag->valuestring);
        cJSON_AddStringToObject(o, field, join(parts).c_str());
        if (fronts && cJSON_IsNumber(ts) && ts->valuedouble >= 0) cJSON_AddNumberToObject(o, "ts", ts->valuedouble);
        cJSON_AddItemToArray(held.p, o);
        by[key] = o;
      }
      cJSON *clean = cJSON_CreateArray();
      for (const string &k : order) cJSON_AddItemToArray(clean, cJSON_Duplicate(by[k], true));
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, list);
      if (order.empty()) cJSON_Delete(clean); else cJSON_AddItemToObject(file.p, list, clean);
    }
    // The sheets (13 November 2026; TODO.md, "Sheets: highlights and notes brought together"): pages of the reader that
    // bring together the highlights and notes a rule finds, the same on every device. Each { "id", "name", "ts", "rule",
    // "group", "curated", "items", "hidden" }: an id (1 to 40 letters, digits, _ or -), a name (text without control
    // characters, up to 100 bytes), when it was last changed, and its rule: "types" (highlight type ids), "kinds" (of
    // "note", "highlight"), "where" (targets as a collection's items are: a file, a folder ending in
    // "/", "#tag", "collection:<id>"; up to 1000 bytes), up to 50 of each; "days" (the last so many, 1 to 36500) or
    // "since" (a time); "words" (text, up to 200 bytes). "group" is how its page is laid out ("doc", "type" or "date").
    // A curated sheet ("curated": true) also has "items", in the user's order, each { "id" } (a note's) or
    // { "heading" } (text, up to 200 bytes), and "hidden" (notes' ids). Up to 200 sheets, 20,000 items and hidden ids in
    // all. An id seen twice keeps the first. The whole list is replaced; the server reads nothing in it beyond this:
    // which notes a rule finds is the reader's to work out.
    const cJSON *sheets = cJSON_GetObjectItemCaseSensitive(body.p, "sheets");
    if (cJSON_IsArray(sheets)) {
      const auto plain = [](const cJSON *v, size_t most) {
        if (!cJSON_IsString(v) || !v->valuestring) return false;
        const string t = v->valuestring;
        return !t.empty() && t.size() <= most && std::none_of(t.begin(), t.end(), [](unsigned char ch) { return ch < 0x20 || ch == 0x7f; });
      };
      const auto is_id = [](const cJSON *v) {
        if (!cJSON_IsString(v) || !v->valuestring) return false;
        const string t = v->valuestring;
        return !t.empty() && t.size() <= 40 && std::all_of(t.begin(), t.end(), [](unsigned char ch) { return std::isalnum(ch) || ch == '_' || ch == '-'; });
      };
      cJSON *clean = cJSON_CreateArray();
      std::set<string> ids;
      int kept = 0, all_items = 0;
      const cJSON *s;
      cJSON_ArrayForEach(s, sheets) {
        const cJSON *id = cJSON_GetObjectItemCaseSensitive(s, "id"), *name = cJSON_GetObjectItemCaseSensitive(s, "name"), *ts = cJSON_GetObjectItemCaseSensitive(s, "ts");
        const cJSON *rule = cJSON_GetObjectItemCaseSensitive(s, "rule"), *group = cJSON_GetObjectItemCaseSensitive(s, "group");
        if (kept >= 200 || !is_id(id) || !plain(name, 100) || ids.count(id->valuestring)) continue;
        ids.insert(id->valuestring);
        cJSON *o = cJSON_CreateObject(), *r = clean_rule(rule, true);
        cJSON_AddStringToObject(o, "id", id->valuestring);
        cJSON_AddStringToObject(o, "name", name->valuestring);
        if (cJSON_IsNumber(ts) && ts->valuedouble >= 0) cJSON_AddNumberToObject(o, "ts", ts->valuedouble);
        cJSON_AddItemToObject(o, "rule", r);
        const string lay = cJSON_IsString(group) && group->valuestring ? group->valuestring : "";
        cJSON_AddStringToObject(o, "group", lay == "type" || lay == "date" ? lay.c_str() : "doc");
        if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(s, "curated"))) {
          cJSON_AddBoolToObject(o, "curated", true);
          cJSON *items = cJSON_CreateArray(), *hidden = cJSON_CreateArray();
          const cJSON *list = cJSON_GetObjectItemCaseSensitive(s, "items"), *it;
          if (cJSON_IsArray(list)) cJSON_ArrayForEach(it, list) {
            const cJSON *nid = cJSON_GetObjectItemCaseSensitive(it, "id"), *head = cJSON_GetObjectItemCaseSensitive(it, "heading");
            if (all_items >= 20000 || (!is_id(nid) && !plain(head, 200))) continue;
            cJSON *x = cJSON_CreateObject();
            if (is_id(nid)) cJSON_AddStringToObject(x, "id", nid->valuestring); else cJSON_AddStringToObject(x, "heading", head->valuestring);
            cJSON_AddItemToArray(items, x);
            all_items++;
          }
          list = cJSON_GetObjectItemCaseSensitive(s, "hidden");
          if (cJSON_IsArray(list)) cJSON_ArrayForEach(it, list) {
            if (all_items >= 20000 || !is_id(it)) continue;
            cJSON_AddItemToArray(hidden, cJSON_CreateString(it->valuestring));
            all_items++;
          }
          cJSON_AddItemToObject(o, "items", items);
          cJSON_AddItemToObject(o, "hidden", hidden);
        }
        cJSON_AddItemToArray(clean, o);
        kept++;
      }
      const cJSON *was = cJSON_GetObjectItemCaseSensitive(file.p, "sheets");
      if (kept ? !cJSON_Compare(was, clean, true) : cJSON_GetArraySize(was) > 0) list_changed(file.p, "sheets");
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "sheets");
      if (!kept) cJSON_Delete(clean);   // none: the key goes, as it was before any was made
      else cJSON_AddItemToObject(file.p, "sheets", clean);
    }
    if (!write_settings(file.p)) return http::error(500, "could not save");
    touch_tree();
    return config_response(device);
  }

  // The collections, changed one at a time (22 November 2026; the sync dialog, ORGANIZATION.md, Section 10, 6½), as the
  // tags are: { "base", "set": [collections], "drop": [ids] }. "base", the rev of the settings the device last saw, is
  // needed: a collection it sets or drops that was changed on the hub since (its own "rev" is later), or one it sets
  // that the hub does not have while the collections changed since (dropped there, perhaps), refuses the whole change,
  // 409 with the settings as they are now, for the device to bring the two together and send again; those it does not
  // touch may have changed. A collection set replaces the one of its id where it was, or is added last; one dropped
  // goes; one locked to this device stays as stored. Past 500 collections or 20,000 items in all: 413, nothing written.
  if (p == "/api/collections" && m == "POST") {
    string text;
    if (int bad = req.read_body(text, TAGS_BODY_MOST)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    text.clear();
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    const cJSON *base = cJSON_GetObjectItemCaseSensitive(body.p, "base"), *set = cJSON_GetObjectItemCaseSensitive(body.p, "set"), *drop = cJSON_GetObjectItemCaseSensitive(body.p, "drop");
    if (!cJSON_IsNumber(base)) return http::error(400, "base required: the rev of the settings last seen");
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json file(read_settings_file(intact));
    if (!intact) return damaged_error("hub.json");
    const cJSON *stored = cJSON_GetObjectItemCaseSensitive(file.p, "collections");
    const std::map<string, const cJSON *> stored_groups = stored_groups_of(stored);
    // What is sent, cleaned, by id (owned by `keep`); the ids dropped. Nothing locked to this device is touched.
    Json keep(cJSON_CreateArray());
    std::map<string, cJSON *> sent;
    std::set<string> dropped;
    int counted = 0;
    const cJSON *c;
    cJSON_ArrayForEach(c, set) {
      if (sent.count(str_of(c, "id"))) continue;
      cJSON *o = clean_collection(c, stored_groups, counted, reader_of(req));
      if (!o) continue;
      cJSON_AddItemToArray(keep.p, o);
      sent[str_of(o, "id")] = o;
    }
    cJSON_ArrayForEach(c, drop) if (coll_id(c)) dropped.insert(c->valuestring);
    if (std::shared_ptr<const LockSet> lockset = locks_now(); !lockset->rules.empty())
      for (size_t i : closed_for(*lockset, device)) {
        const string &k = lockset->rules[i].key;
        if (starts_with(k, "collection:")) { sent.erase(k.substr(11)); dropped.erase(k.substr(11)); }
      }
    const double rev = next_rev(file.p);
    Json out(cJSON_CreateArray());
    std::set<string> placed;
    cJSON_ArrayForEach(c, stored) {
      const string id = str_of(c, "id");
      const bool touched = sent.count(id) || dropped.count(id);
      if (touched && coll_rev(c) > base->valuedouble) return config_response(device, 409);
      if (sent.count(id)) { cJSON_AddItemToArray(out.p, cJSON_Duplicate(sent[id], true)); placed.insert(id); }
      else if (!dropped.count(id)) cJSON_AddItemToArray(out.p, cJSON_Duplicate(c, true));
    }
    const bool since = list_rev(file.p, "collections") > base->valuedouble;
    for (auto &kv : sent) {
      if (placed.count(kv.first)) continue;
      if (since) return config_response(device, 409);   // new here, while the hub's changed: dropped there, perhaps
      cJSON_AddItemToArray(out.p, cJSON_Duplicate(kv.second, true));
    }
    int n = 0, items = 0;
    cJSON_ArrayForEach(c, out.p) {
      n++;
      for (const char *k : {"items", "keep", "order", "hidden"}) items += cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(c, k));   // a curated order and hidden notes count too (step 7)
    }
    if (n > COLLS_MOST || items > COLL_ITEMS_ALL) return http::error(413, "too many collections: at most 500, holding 20,000 items in all");
    fix_coll_parents(out.p);
    coll_revs(stored, out.p, rev);   // one set as it is stored keeps its rev: nothing changed, nothing written
    if (!cJSON_Compare(stored, out.p, true)) {
      list_changed(file.p, "collections");
      cJSON_DeleteItemFromObjectCaseSensitive(file.p, "collections");
      cJSON_AddItemToObject(file.p, "collections", out.p);
      out.p = nullptr;
      if (!write_settings(file.p)) return http::error(500, "could not save");
      touch_tree();
    }
    return config_response(device);
  }

  // The tags, changed a few at a time (21 November 2026; ORGANIZATION.md, step 2): { "base", "set": [tags], "drop":
  // [names], "log": [records] }. "base" is the rev of the settings the device last saw, and is needed: a tag it sets or
  // drops that was changed on the hub since then (its own "rev" is later), or one it sets that the hub does not have
  // while the tags changed since (renamed or dropped there, perhaps), refuses the whole change, 409 with the settings
  // as they are now; tags it does not touch may have changed without that. A tag set replaces the one of its
  // name (in lower case) where it was, or is added last; one dropped goes. "add": [tags] puts the items of each after
  // those of the tag of its name, stored or set in the same request (a tag too large for one body is sent so: set
  // with its first items, then added to; guarded by base as a set is); one the hub does not have is refused, 409. No
  // limit on the tags or their items; bodies up to 512 KB (a reader sends a larger change in pieces).
  if (p == "/api/tags" && m == "POST") {
    string text;
    if (int bad = req.read_body(text, TAGS_BODY_MOST)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    text.clear();
    text.shrink_to_fit();
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    const cJSON *base = cJSON_GetObjectItemCaseSensitive(body.p, "base"), *set = cJSON_GetObjectItemCaseSensitive(body.p, "set"), *drop = cJSON_GetObjectItemCaseSensitive(body.p, "drop");
    if (!cJSON_IsNumber(base)) return http::error(400, "base required: the rev of the settings last seen");
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json file(read_settings_file(intact));
    if (!intact) return damaged_error("hub.json");
    if (tags_damaged()) return damaged_error("the tags' file (.hub.tags.json)");
    // What is sent, cleaned, by name; the names dropped.
    std::map<string, cJSON *> sent;   // owned by `keep`
    Json keep(cJSON_CreateArray());
    std::set<string> dropped;
    const cJSON *t;
    cJSON_ArrayForEach(t, set) {
      cJSON *clean = clean_tag(t);
      if (!clean) continue;
      cJSON_AddItemToArray(keep.p, clean);
      sent[tag_key(clean)] = clean;
    }
    // Items to add to a tag (its later parts), by name; a set of the same name in this request takes them after its own.
    std::map<string, cJSON *> added;   // owned by `keep`
    cJSON_ArrayForEach(t, cJSON_GetObjectItemCaseSensitive(body.p, "add")) {
      cJSON *clean = clean_tag(t);
      if (!clean) continue;
      cJSON_AddItemToArray(keep.p, clean);
      const string key = tag_key(clean);
      if (sent.count(key)) { cJSON *to = cJSON_GetObjectItemCaseSensitive(sent[key], "items"), *it; cJSON *from = cJSON_GetObjectItemCaseSensitive(clean, "items"); while ((it = cJSON_DetachItemFromArray(from, 0))) cJSON_AddItemToArray(to, it); }
      else if (added.count(key)) { cJSON *to = cJSON_GetObjectItemCaseSensitive(added[key], "items"), *it; cJSON *from = cJSON_GetObjectItemCaseSensitive(clean, "items"); while ((it = cJSON_DetachItemFromArray(from, 0))) cJSON_AddItemToArray(to, it); }
      else added[key] = clean;
    }
    cJSON_ArrayForEach(t, drop) if (plain_text(t, TAG_NAME_MOST)) dropped.insert(lower(t->valuestring));
    // Nothing is changed, renamed or dropped under a lock this device has not unlocked (see tag_closed): as stored.
    if (std::shared_ptr<const LockSet> lockset = locks_now(); lockset->tags) {
      const std::vector<size_t> closed = closed_for(*lockset, device);
      for (auto at = sent.begin(); at != sent.end();) at = tag_closed(*lockset, closed, at->first) ? sent.erase(at) : std::next(at);
      for (auto at = dropped.begin(); at != dropped.end();) at = tag_closed(*lockset, closed, *at) ? dropped.erase(at) : std::next(at);
      for (auto at = added.begin(); at != added.end();) at = tag_closed(*lockset, closed, at->first) ? added.erase(at) : std::next(at);
    }
    const double rev = next_rev(file.p);
    bool conflict = false;
    std::set<string> placed;
    TagWriter w;
    int items = 0;
    each_stored_tag(file.p, [&](const cJSON *tag, const string &line) {
      const string key = tag_key(tag);
      const bool touched = sent.count(key) || dropped.count(key) || added.count(key);
      if (touched && tag_rev(tag) > base->valuedouble) { conflict = true; return false; }
      if (dropped.count(key) && !sent.count(key)) return true;
      if (added.count(key)) {
        // The stored tag with the items sent after its own: parsed here, one tag (the line is written anew).
        Json with(cJSON_Duplicate(tag, 1));
        cJSON *to = cJSON_GetObjectItemCaseSensitive(with.p, "items"), *from = cJSON_GetObjectItemCaseSensitive(added[key], "items"), *it;
        if (!cJSON_IsArray(to)) { cJSON_DeleteItemFromObjectCaseSensitive(with.p, "items"); to = cJSON_AddArrayToObject(with.p, "items"); }
        while ((it = cJSON_DetachItemFromArray(from, 0))) cJSON_AddItemToArray(to, it);
        const cJSON *ts = cJSON_GetObjectItemCaseSensitive(added[key], "ts");
        if (cJSON_IsNumber(ts)) { cJSON_DeleteItemFromObjectCaseSensitive(with.p, "ts"); cJSON_AddNumberToObject(with.p, "ts", ts->valuedouble); }
        cJSON_DeleteItemFromObjectCaseSensitive(with.p, "rev");
        cJSON_AddNumberToObject(with.p, "rev", rev);
        const int n = cJSON_GetArraySize(to);
        w.line(dump(with.p), n);
        items += n;
        placed.insert(key);
        return true;
      }
      if (sent.count(key)) {
        cJSON *with = sent[key];
        cJSON_DeleteItemFromObjectCaseSensitive(with, "rev");
        cJSON_AddNumberToObject(with, "rev", rev);
        const int n = cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(with, "items"));
        w.line(dump(with), n);
        items += n;
        placed.insert(key);
        return true;
      }
      const int n = cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(tag, "items"));
      w.line(line, n);
      items += n;
      return true;
    });
    // A tag set that the hub does not have, while its tags changed since `base`: it may have been renamed or dropped
    // there since (another device's rename takes the old name away), so that is refused too, for the device to bring
    // its list together with the hub's records first. A tag new on both sides is joined the same way.
    if (!conflict && list_rev(file.p, "tags") > base->valuedouble) for (auto &kv : sent) if (!placed.count(kv.first)) { conflict = true; break; }
    // Items added to a tag the hub does not have (taken away since, or never there): refused, for the device to send it whole.
    if (!conflict) for (auto &kv : added) if (!placed.count(kv.first)) { conflict = true; break; }
    if (conflict) return config_response(device, 409);
    for (auto &kv : sent) {
      if (placed.count(kv.first)) continue;
      cJSON_DeleteItemFromObjectCaseSensitive(kv.second, "rev");
      cJSON_AddNumberToObject(kv.second, "rev", rev);
      const int n = cJSON_GetArraySize(cJSON_GetObjectItemCaseSensitive(kv.second, "items"));
      w.line(dump(kv.second), n);
      items += n;
    }
    if (!w.finish()) return http::error(500, "could not save");
    cJSON_DeleteItemFromObjectCaseSensitive(file.p, "tags");
    cJSON_DeleteItemFromObjectCaseSensitive(file.p, "groups");
    std::vector<std::pair<string, string>> renamed;
    add_tag_records(file.p, cJSON_GetObjectItemCaseSensitive(body.p, "log"), &renamed);
    move_tag_locks(file.p, renamed, device);
    list_changed(file.p, "tags");
    if (!write_settings(file.p)) return http::error(500, "could not save");
    touch_tree();
    return config_response(device);
  }

  // Take a folder, and everything in it, out of the workspace. The notes
  // folder is the reader's own and stays. Any lock on the folder goes with it.
  // The folders at the top of the workspace, by name: every one, also one that holds nothing the reader lists (only a
  // .txt, a .zip), so that Organize asks for the files of each (MIGRATION-READINESS.md, G5: such a folder's files were in
  // no table). Not a hidden one, the notes', the page's, one served where it is, or one locked to this device.
  if (p == "/api/files" && m == "GET" && req.query.count("tops") && !req.query.count("path")) {
    Json out(cJSON_CreateObject());
    cJSON *list = cJSON_AddArrayToObject(out.p, "folders");
    Strings found;
    each_entry(ROOT, [&](const string &name, bool is_dir, uint64_t, int64_t) {
      if (is_dir && !name.empty() && name[0] != '.' && lower(name) != "notes" && !sys::is_link(ROOT + "/" + name) && !in_page_folder(ROOT + "/" + name) && !hidden_from(device, name)) found.push_back(name);
    });
    std::sort(found.begin(), found.end());
    for (const string &name : found) cJSON_AddItemToArray(list, cJSON_CreateString(name.c_str()));
    return json_response(out.p);
  }
  if (p == "/api/files" && m == "GET") {
    Strings parts;
    auto it = req.query.find("path");
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || parts.empty()) return http::error(400, "bad path");
    string abs = ROOT + "/" + join(parts);
    if (!is_dir(abs) || sys::is_link(abs) || in_page_folder(abs) || !inside(abs)) return http::error(404, "no such folder");
    Json names(read_names(ROOT));
    http::Response r;
    Sink out;
    bool first = true;
    // A folder of tens of thousands of files is written to a file and sent from there, as the document list is, not
    // held in memory as one answer.
    std::shared_ptr<ListFile> file = std::make_shared<ListFile>();
    FILE *f = nullptr;
    { std::lock_guard<std::mutex> g(listing_lock); file->path = CACHE + "/files-" + std::to_string(++listing_made) + ".json"; }
    make_dirs(CACHE);
    if (!(f = std::fopen(file->path.c_str(), "wb"))) file.reset();   // a folder that cannot be written to: in memory instead
    if (f) out.file = f;
    else out.mem = &r.body;
    out.put("[");
    std::shared_ptr<const LockSet> lockset = locks_now();
    const std::vector<size_t> closed = lockset->rules.empty() ? std::vector<size_t>{} : closed_for(*lockset, device);
    std::function<bool(const string &)> hide;
    if (!closed.empty()) hide = [&](const string &r) { return locked_in(*lockset, closed, r); };
    walk_files(abs, join(parts), names.p, out, first, hide);
    out.put("]");
    out.flush();
    if (!file) return r;
    if (std::fclose(f) != 0 || !out.ok || !fs::file_size(file->path, file->size)) return http::error(507, "storage is full");
    cache_counted(static_cast<long long>(file->size));
    r = file_response(file->path, "application/json");
    r.keep = file;
    return r;
  }

  if (p == "/api/folder" && m == "DELETE") {
    Strings parts;
    auto it = req.query.find("path");
    struct stat st;
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || lower(parts[0]) == "notes" ||
        sys::is_link(ROOT + "/" + join(parts)) || !within(ROOT + "/" + join(parts)) || ::stat((ROOT + "/" + join(parts)).c_str(), &st) != 0 || !S_ISDIR(st.st_mode)) return http::error(400, "no such folder");
    string key = join(parts);
    // Not the page's own folder, nor a folder that holds it.
    if (in_page_folder(ROOT + "/" + key) || starts_with(WWW + "/", ROOT + "/" + key + "/")) return http::error(400, "no such folder");
    // Nor a folder another program keeps, nor one that holds it ("Apps"): its files are not the user's to take with it.
    if (holds_kept(key)) return http::error(409, "another program keeps files in this folder");
    std::lock_guard<std::mutex> g(store_lock);
    std::lock_guard<std::mutex> rl(removed_lock);
    let_go_old(ROOT);
    // Moved into .removed/, so it can be put back. Where it cannot be moved (another disk), it is deleted, as before.
    const string undo = new_id(), into = ROOT + "/" + REMOVED + "/" + undo;
    make_dirs(into);
    const bool kept = sys::move(ROOT + "/" + key, into + "/" + parts.back());
    if (!kept) { remove_tree(into); if (!remove_tree(ROOT + "/" + key)) return http::error(500, "could not remove"); }
    else changed(ROOT + "/" + key, 0);   // gone from the list (moved, so nothing is freed yet)
    touch_tree();
    Json taken(cJSON_CreateObject());   // the locks it had, put back with it
    Json file(read_settings_file());
    cJSON *locks = cJSON_GetObjectItemCaseSensitive(file.p, "locks");
    if (cJSON_IsObject(locks) && !damaged(ROOT + "/hub.json", false)) {
      Strings gone;
      const cJSON *l;
      cJSON_ArrayForEach(l, locks) { string k = l->string ? l->string : ""; if (k == key || k.compare(0, key.size() + 1, key + "/") == 0) gone.push_back(k); }
      for (const string &k : gone) cJSON_AddItemToObject(taken.p, k.c_str(), cJSON_DetachItemFromObjectCaseSensitive(locks, k.c_str()));
      if (!gone.empty() && !write_settings(file.p)) return http::error(500, "could not save");
    }
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "removed", key.c_str());
    if (kept) {
      Json info(cJSON_CreateObject());
      cJSON_AddStringToObject(info.p, "from", key.c_str());
      cJSON_AddStringToObject(info.p, "at", now_iso().c_str());
      cJSON_AddItemToObject(info.p, "locks", cJSON_Duplicate(taken.p, true));
      write_file(into + ".json", dump(info.p, true) + "\n");
      cJSON_AddStringToObject(out.p, "undo", undo.c_str());
    }
    return json_response(out.p);
  }

  // One file taken out of the workspace (an exact copy of another, say: the reader's "alike" sets), as a folder is:
  // moved into .removed/<undo>/<its name>, put back by POST /api/folder/restore, let go after seven days. 400 for
  // anything that is not a file of the workspace's own (a folder, a path into a book, a hidden name, notes, the page's
  // folder, a link out, a file inside a folder served where it is); if it cannot be moved it is deleted, with no undo.
  if (p == "/api/file" && m == "DELETE") {
    Strings parts;
    auto it = req.query.find("path");
    struct stat st;
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || lower(parts[0]) == "notes" || parts.size() < 1 ||
        sys::is_link(ROOT + "/" + join(parts)) || !within(ROOT + "/" + join(parts)) || ::stat((ROOT + "/" + join(parts)).c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return http::error(400, "no such file");
    const string key = join(parts);
    if (in_page_folder(ROOT + "/" + key) || lower(parts.back()) == "hub.json" || lower(parts.back()) == "frontpage.md") return http::error(400, "no such file");
    for (size_t i = 1; i < parts.size(); i++) if (sys::is_link(ROOT + "/" + join(Strings(parts.begin(), parts.begin() + static_cast<long>(i))))) return http::error(400, "no such file");   // inside a folder served where it is: never written through
    std::lock_guard<std::mutex> g(store_lock);
    std::lock_guard<std::mutex> rl(removed_lock);
    let_go_old(ROOT);
    const string undo = new_id(), into = ROOT + "/" + REMOVED + "/" + undo;
    make_dirs(into);
    const bool kept = sys::move(ROOT + "/" + key, into + "/" + parts.back());
    if (!kept) { remove_tree(into); if (::remove((ROOT + "/" + key).c_str()) != 0) return http::error(500, "could not remove"); }
    else changed(ROOT + "/" + key, 0);
    touch_tree();
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "removed", key.c_str());
    if (kept) {
      Json info(cJSON_CreateObject());
      cJSON_AddStringToObject(info.p, "from", key.c_str());
      cJSON_AddStringToObject(info.p, "at", now_iso().c_str());
      cJSON_AddItemToObject(info.p, "locks", cJSON_CreateObject());
      write_file(into + ".json", dump(info.p, true) + "\n");
      cJSON_AddStringToObject(out.p, "undo", undo.c_str());
    }
    return json_response(out.p);
  }

  // Removed folders: what can still be put back, oldest first.
  if (p == "/api/removed" && m == "GET") {
    std::lock_guard<std::mutex> rl(removed_lock);
    let_go_old(ROOT);
    Json list(cJSON_CreateArray());
    for (const Removed &r : removed_list(ROOT)) {
      cJSON *o = cJSON_CreateObject();
      cJSON_AddStringToObject(o, "undo", r.undo.c_str());
      cJSON_AddStringToObject(o, "from", r.from.c_str());
      cJSON_AddStringToObject(o, "at", r.at.c_str());
      cJSON_AddNumberToObject(o, "size", static_cast<double>(r.size));
      cJSON_AddBoolToObject(o, "locked", r.locked);   // the reader does not name a locked folder
      cJSON_AddItemToArray(list.p, o);
    }
    return json_response(list.p);
  }
  // Let one go now, for good.
  if (p == "/api/removed" && m == "DELETE") {
    auto it = req.query.find("undo");
    if (it == req.query.end() || !undo_ok(it->second)) return http::error(404, "nothing removed by that name");
    std::lock_guard<std::mutex> rl(removed_lock);
    if (!is_file(ROOT + "/" + REMOVED + "/" + it->second + ".json")) return http::error(404, "nothing removed by that name");
    let_go(ROOT, it->second);
    touch_tree();
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "undo", it->second.c_str());
    cJSON_AddBoolToObject(out.p, "letGo", true);
    return json_response(out.p);
  }
  // Put a removed folder back where it was, with its locks.
  if (p == "/api/folder/restore" && m == "POST") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    const string undo = str_of(body.p, "undo");
    if (!undo_ok(undo)) return http::error(404, "nothing removed by that name");
    std::lock_guard<std::mutex> g(store_lock);
    std::lock_guard<std::mutex> rl(removed_lock);
    const string held = ROOT + "/" + REMOVED + "/" + undo;
    string about;
    if (!read_file(held + ".json", about)) return http::error(404, "nothing removed by that name");
    Json info(cJSON_Parse(about.c_str()));
    Strings parts;
    if (!clean_parts(str_of(info.p, "from"), parts, true) || lower(parts[0]) == "notes") return http::error(404, "nothing removed by that name");
    const string key = join(parts), back = ROOT + "/" + key;
    if (is_dir(back) || is_file(back)) return http::error(409, "something by that name is there now");
    make_dirs(dirname_of(back));
    if (!sys::move(held + "/" + parts.back(), back)) return http::error(500, "could not put it back");
    changed(back, 0);   // in the list again
    let_go(ROOT, undo);
    const cJSON *locks = cJSON_GetObjectItemCaseSensitive(info.p, "locks");
    if (cJSON_IsObject(locks) && cJSON_GetArraySize(locks) > 0 && !damaged(ROOT + "/hub.json", false)) {
      Json file(read_settings_file());
      cJSON *now = cJSON_GetObjectItemCaseSensitive(file.p, "locks");
      if (!cJSON_IsObject(now)) { cJSON_DeleteItemFromObjectCaseSensitive(file.p, "locks"); now = cJSON_AddObjectToObject(file.p, "locks"); }
      const cJSON *l;
      cJSON_ArrayForEach(l, locks) if (l->string && !cJSON_GetObjectItemCaseSensitive(now, l->string)) cJSON_AddItemToObject(now, l->string, cJSON_Duplicate(l, true));
      if (!write_settings(file.p)) return http::error(500, "could not save");
    }
    touch_tree();
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "restored", key.c_str());
    return json_response(out.p);
  }

  // The web addresses in a text or JSON file: as a list, and as a page of media cards.
  if ((p == "/api/links" && m == "GET") || (starts_with(p, "/cards/") && m == "GET")) {
    const bool page = p != "/api/links";
    Strings parts;
    auto it = req.query.find("path");
    if (!clean_parts(page ? p.substr(7) : it == req.query.end() ? "" : it->second, parts, true) || !(is_link_file(parts.back()) || is_html(parts.back()))) return http::error(404, "no such file");
    const string abs = ROOT + "/" + join(parts);
    struct stat st;
    if (!inside(abs) || ::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return http::error(404, "no such file");
    if (static_cast<unsigned long long>(st.st_size) > most_in_memory()) return http::error(413, "too large to read through");
    string text;
    if (!read_file(abs, text)) return http::error(404, "no such file");
    bool more = false;
    const std::vector<links::Item> list = links::find(parts.back(), text, static_cast<size_t>(-1), more);
    if (page) {
      // The reader says which colours its pane has, so the gallery matches: six hex digits each, or the plain theme's.
      links::Look look;
      auto colour = [&](const char *name, string &into) {
        const auto q = req.query.find(name);
        if (q != req.query.end() && q->second.size() == 6 && std::all_of(q->second.begin(), q->second.end(), [](unsigned char ch) { return std::isxdigit(ch); })) into = q->second;
      };
      colour("paper", look.paper);
      colour("shade", look.shade);
      colour("ink", look.ink);
      colour("muted", look.muted);
      colour("rule", look.rule);
      colour("accent", look.accent);
      const auto wide = req.query.find("size");
      if (wide != req.query.end() && !wide->second.empty() && wide->second.size() <= 3 && std::all_of(wide->second.begin(), wide->second.end(), [](unsigned char ch) { return std::isdigit(ch); }))
        look.card = std::min(420, std::max(70, std::stoi(wide->second)));
      const auto rev = req.query.find("rev");
      look.reversed = rev != req.query.end() && rev->second == "1";
      // The order the reader remembers for the cards, one of the menu's; anything else is the file's.
      const auto ord = req.query.find("order");
      if (ord != req.query.end()) for (const char *v : {"name", "name-desc", "kind", "kind-desc", "shuffle"}) if (ord->second == v) look.order = v;
      // From the reader's find: the item to open the page at, counted as /api/search counts it.
      const auto want = req.query.find("item");
      if (want != req.query.end() && !want->second.empty() && want->second.size() <= 9 && std::all_of(want->second.begin(), want->second.end(), [](unsigned char ch) { return std::isdigit(ch); }))
        look.item = static_cast<size_t>(std::stoul(want->second));
      const string nonce = secure::random_hex(16);
      http::Response r;
      r.type = "text/html";
      r.body = links::cards(parts.back(), list, more, nonce, look);
      r.extra = csp_cards(nonce);
      return r;
    }
    Json out(cJSON_CreateObject());
    cJSON *all = cJSON_AddArrayToObject(out.p, "items");
    for (const links::Item &item : list) {
      cJSON *one = cJSON_CreateObject();
      cJSON_AddStringToObject(one, "title", item.title.c_str());
      cJSON_AddStringToObject(one, "thumb", item.thumb.c_str());
      cJSON_AddStringToObject(one, "preview", item.preview.c_str());
      cJSON_AddStringToObject(one, "page", item.page.c_str());
      cJSON *media = cJSON_AddArrayToObject(one, "media");
      for (const links::Link &l : item.media) {
        cJSON *entry = cJSON_CreateObject();
        cJSON_AddStringToObject(entry, "url", l.url.c_str());
        cJSON_AddStringToObject(entry, "kind", l.kind);
        cJSON_AddItemToArray(media, entry);
      }
      cJSON_AddItemToArray(all, one);
    }
    cJSON_AddBoolToObject(out.p, "more", more);
    return json_response(out.p);
  }

  // The blocks of a document, each known by a hash of its words: what a
  // highlight is anchored to (see the engine's marginalia-anchor.hpp).
  if (p == "/api/blocks" && m == "GET") {
    Strings parts;
    auto it = req.query.find("path");
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || !(readable(parts.back()) || is_word(parts.back())) || !inside(ROOT + "/" + join(parts))) return http::error(404, "no such doc");
    const string abs = ROOT + "/" + join(parts);
    string text, book, inner;
    if (in_book(parts, book, inner)) {
      if (int bad = book_item(book, inner, text)) return book_error(bad);
    } else if (is_word(parts.back())) {
      if (int bad = word_html(abs, text)) return word_error(bad);
    } else {
      struct stat st;
      if (::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return http::error(404, "no such doc");
      if (static_cast<unsigned long long>(st.st_size) > most_in_memory()) return http::error(413, "too large to map");   // the whole file is held in memory
      if (!read_file(abs, text)) return http::error(404, "no such doc");
    }
    const string &name = parts.back();
    // Anything that is neither markdown nor a page is shown as one block of code.
    const std::vector<string> texts = ends_with(name, ".md") ? anchor::markdown_blocks(text) : is_html(name) || is_word(name) ? anchor::html_blocks(text) : std::vector<string>{text};
    Json out(cJSON_CreateObject());
    cJSON *list = cJSON_AddArrayToObject(out.p, "blocks");
    for (const anchor::Block &b : anchor::blocks(texts)) {
      cJSON *one = cJSON_CreateObject();
      cJSON_AddStringToObject(one, "hash", b.hash.c_str());
      cJSON_AddNumberToObject(one, "nth", b.nth);
      cJSON_AddNumberToObject(one, "len", static_cast<double>(b.len));
      cJSON_AddItemToArray(list, one);
    }
    return json_response(out.p);
  }

  // Show a file or a folder of the workspace in this computer's file manager (sys::reveal): Finder, File Explorer, or
  // the folder opened on Linux. Only from this computer itself, by its own page, as /api/served: the person is at the
  // screen it opens on, and a paired device (a phone) cannot make the hub start a program here. The real place is
  // shown, every link followed, so a file in a folder served where it is is shown where it really is.
  if (p == "/api/reveal" && m == "POST") {
    if (!req.local || cross) return http::error(403, "only on the hub's own computer");
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    Strings parts;
    if (!clean_parts(str_of(body.p, "path"), parts, true) || !inside(ROOT + "/" + join(parts))) return http::error(404, "no such file");
    const string abs = ROOT + "/" + join(parts);
    struct stat st;
    string real;
    if (::stat(abs.c_str(), &st) != 0 || !(S_ISREG(st.st_mode) || S_ISDIR(st.st_mode)) || !sys::final_path(abs, real)) return http::error(404, "no such file");
    string how;
    if (!sys::reveal(real, S_ISDIR(st.st_mode), how)) return http::error(500, "the file manager could not be opened on this computer");
    Json out(cJSON_CreateObject());
    cJSON_AddBoolToObject(out.p, "shown", true);
    cJSON_AddStringToObject(out.p, "how", how.c_str());
    cJSON_AddStringToObject(out.p, "where", real.c_str());
    return json_response(out.p);
  }

  // Whether the workspace holds a file with these bytes (the index by content, above): { "same": path } or {}. Asked by a
  // device before it sends a small file (under 16 MB, which it can hash itself), so a duplicate is not sent over wifi.
  if (p == "/api/have" && m == "GET") {
    auto h = req.query.find("sha256"), z = req.query.find("size");
    if (h == req.query.end() || z == req.query.end() || !hex64(h->second)) return http::error(400, "sha256 and size wanted");
    char *end = nullptr;
    const unsigned long long size = std::strtoull(z->second.c_str(), &end, 10);
    if (z->second.empty() || *end) return http::error(400, "sha256 and size wanted");
    Json out(cJSON_CreateObject());
    const string there = same_in(ROOT, h->second, size);
    if (!there.empty() && !hidden_from(device, there)) cJSON_AddStringToObject(out.p, "same", there.c_str());
    return json_response(out.p);
  }

  // How far the pass over the index has gone (step 8): { files, known, hashed, busy, whole, paused }. `files`: what this
  // pass has seen so far (the last one's, once it ended), `known` how many of them are indexed, `whole` whether the last
  // ended having been over everything. POST { pause: bool } pauses it, kept across restarts (`.hub-index/paused`), or
  // lets it go on.
  if (p == "/api/index" && (m == "GET" || m == "POST")) {
    if (m == "POST") {
      string body;
      if (int st = json_body(req, body)) return body_error(st);
      Json in(cJSON_Parse(body.c_str()));
      const cJSON *pause = cJSON_GetObjectItemCaseSensitive(in.p, "pause");
      if (!cJSON_IsBool(pause)) return http::error(400, "pause wanted: true or false");
      const string flag = index_dir(ROOT) + "/paused";
      if (cJSON_IsTrue(pause)) {
        make_dirs(index_dir(ROOT));
        FILE *f = std::fopen(flag.c_str(), "wb");
        if (!f) return http::error(500, "could not pause the index");
        std::fclose(f);
      } else if (::unlink(flag.c_str()) != 0 && is_file(flag)) return http::error(500, "could not let the index go on");
      pass_now.paused = cJSON_IsTrue(pause);
    }
    // This workspace's pass only: another's (one opened before) says nothing here, as if none had begun.
    bool ours;
    { std::lock_guard<std::mutex> l(pass_now.m); ours = pass_now.root == ROOT; }
    const bool busy = ours && pass_now.busy.load();
    Json out(cJSON_CreateObject());
    cJSON_AddNumberToObject(out.p, "files", ours ? static_cast<double>(pass_now.seen.load()) : 0);
    // A file that came in a later round of a wide folder is counted known, not seen: never more known than seen.
    cJSON_AddNumberToObject(out.p, "known", ours ? static_cast<double>(std::min(pass_now.known.load(), pass_now.seen.load())) : 0);
    cJSON_AddNumberToObject(out.p, "hashed", ours ? static_cast<double>(pass_now.hashed.load()) : 0);
    cJSON_AddBoolToObject(out.p, "busy", busy);
    cJSON_AddBoolToObject(out.p, "whole", ours && !busy && pass_now.whole.load());
    cJSON_AddBoolToObject(out.p, "paused", index_paused(ROOT));   // this workspace's own flag (the thread's is the workspace it last saw)
    return json_response(out.p);
  }
  // The sets of paths in the workspace with the same bytes (step 8): { "sets": [[path, …]], "more"? }. A path whose file
  // is no longer as it was indexed, or locked to the device, or kept by another program (kept_by_another), is left out of its set, and a set left with one path is not
  // given. At most 5000 sets, 512 KB, and 20,000 paths looked at.
  if (p == "/api/same" && m == "GET") {
    std::lock_guard<std::mutex> g(same_lock);   // same.txt is not written again while it is read (on Windows it could not be)
    if (!same_sets_locked(ROOT)) return http::error(500, "could not work out the copies");
    Json out(cJSON_CreateObject());
    cJSON *sets = cJSON_AddArrayToObject(out.p, "sets");
    std::ifstream in(index_dir(ROOT) + "/same.txt");
    string line;
    size_t n = 0, bytes = 0, looked = 0, fronts = 0;
    bool more = false;
    // The locks once for the request, not once a path. A lock on a tag holds a markdown file by the tags its front matter
    // gives, which means opening the file: at most SAME_FRONTS of them a request; past that a markdown path is left out
    // (the safe side) and the answer says `more`.
    const std::shared_ptr<const LockSet> lockset = locks_now();
    const std::vector<size_t> closed = lockset->rules.empty() ? std::vector<size_t>() : closed_for(*lockset, device);
    bool by_tag = false;
    for (size_t i : closed) if (!lockset->rules[i].tags.empty()) by_tag = true;
    const Strings no_tags;
    const auto shown = [&](const string &rel) {
      if (closed.empty()) return true;
      if (!by_tag || !ends_with(lower(rel), ".md")) return !locked_in(*lockset, closed, rel, &no_tags);
      if (fronts >= SAME_FRONTS) { more = true; return false; }
      fronts++;
      return !locked_in(*lockset, closed, rel);
    };
    while (!more && std::getline(in, line)) {
      cJSON *set = cJSON_CreateArray();
      size_t at = 0, len = 0;
      int count = 0;
      IndexLine l;
      for (int field = 0;; field = (field + 1) % 3) {   // size, mtime, path; size, mtime, path; …
        const size_t tab = line.find('\t', at);
        const string part = line.substr(at, tab == string::npos ? string::npos : tab - at);
        if (field == 0) l.size = std::strtoull(part.c_str(), nullptr, 10);
        else if (field == 1) l.mtime = std::strtoll(part.c_str(), nullptr, 10);
        else if (++looked > 20000) { more = true; break; }
        else {
          l.rel = part;
          if (!part.empty() && !kept_by_another(part) && index_holds(ROOT, l) && shown(part)) { cJSON_AddItemToArray(set, cJSON_CreateString(part.c_str())); count++; len += part.size() + 3; }
        }
        if (tab == string::npos) break;
        at = tab + 1;
      }
      if (count < 2) { cJSON_Delete(set); continue; }
      if (n >= 5000 || bytes + len > (512u << 10)) { cJSON_Delete(set); more = true; break; }
      cJSON_AddItemToArray(sets, set);
      n++;
      bytes += len;
    }
    if (more) cJSON_AddBoolToObject(out.p, "more", true);
    return json_response(out.p);
  }
  // Where a file came from (step 8): { path, sha256?, from?: { device, rel, label }, at? }: its SHA-256 if the index has
  // it as the file is now, and what its upload said, if it was uploaded (by-path.jsonl, its last line for the path).
  if (p == "/api/origin" && m == "GET") {
    auto q = req.query.find("path");
    Strings parts;
    if (q == req.query.end() || !clean_parts(q->second, parts, false)) return http::error(400, "path wanted");
    // Cleaned as /api/sha256 cleans a path as well: a hidden name anywhere in it, or node_modules, is no file here (404),
    // so that whether one is there is not given away.
    if (!clean_parts(q->second, parts, true) || parts.empty() || (parts.size() == 1 && (parts[0] == "hub.json")) || lower(parts[0]) == "notes") return http::error(404, "no such file");
    const string rel = join(parts), abs = ROOT + "/" + rel;
    struct stat st;
    if (::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode) || !(within(abs) || in_served(abs))) return http::error(404, "no such file");
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "path", rel.c_str());
    const string hex = indexed_hex(ROOT, rel, static_cast<unsigned long long>(st.st_size), static_cast<long long>(st.st_mtime));
    if (!hex.empty()) cJSON_AddStringToObject(out.p, "sha256", hex.c_str());
    {
      // Read without the index's lock (up to 16 MB, which would hold up uploads and the pass): the file is only appended
      // to, or put in place whole by compact_from, so a line read is one written; a last line still being written does
      // not parse and is passed over.
      std::ifstream in(index_dir(ROOT) + "/by-path.jsonl");
      string line, last;
      const string needle = "\"path\":" + dump(Json(cJSON_CreateString(rel.c_str())).p, false);
      while (std::getline(in, line)) if (line.find(needle) != string::npos && !in.eof()) last = line;
      Json j(cJSON_Parse(last.c_str()));
      const cJSON *size = j.p ? cJSON_GetObjectItemCaseSensitive(j.p, "size") : nullptr, *mtime = j.p ? cJSON_GetObjectItemCaseSensitive(j.p, "mtime") : nullptr;
      // Only while the file is the one uploaded: one put at that path since, by hand or otherwise, came from nowhere known.
      if (j.p && str_of(j.p, "path") == rel && cJSON_IsNumber(size) && cJSON_IsNumber(mtime) && static_cast<unsigned long long>(size->valuedouble) == static_cast<unsigned long long>(st.st_size) && static_cast<long long>(mtime->valuedouble) == static_cast<long long>(st.st_mtime)) {
        if (const cJSON *from = cJSON_GetObjectItemCaseSensitive(j.p, "from"); cJSON_IsObject(from)) cJSON_AddItemToObject(out.p, "from", cJSON_Duplicate(from, true));
        if (const string at = str_of(j.p, "at"); !at.empty()) cJSON_AddStringToObject(out.p, "at", at.c_str());
      }
    }
    return json_response(out.p);
  }

  // A thing's details (see "a thing's details", above). GET /api/meta?since=<rev> → { rev, items: [entries changed
  // since, in order] }, leaving out what is locked to the device; PUT /api/meta { items: [{ path, read?, fields?, at? }] }
  // → { rev, items: [the entries as they now are] }.
  if (p == "/api/meta" && (m == "GET" || m == "PUT")) {
    std::lock_guard<std::mutex> g(meta_lock);
    const long long now_rev = meta_rev_now();
    if (m == "GET") {
      long long since = 0;
      if (auto it = req.query.find("since"); it != req.query.end()) {
        char *end = nullptr;
        since = std::strtoll(it->second.c_str(), &end, 10);
        if (it->second.empty() || *end || since < 0) return http::error(400, "since: a rev");
      }
      uint64_t size = 0;
      fs::file_size(meta_file(), size);
      http::Response r;
      Sink out;
      std::shared_ptr<ListFile> file;
      FILE *f = nullptr;
      if (size > (256u << 10)) {
        file = std::make_shared<ListFile>();
        static std::atomic<unsigned long long> made{0};
        file->path = CACHE + "/meta-" + std::to_string(++made) + ".json";
        make_dirs(CACHE);
        if (!(f = std::fopen(file->path.c_str(), "wb"))) file.reset();
      }
      if (f) out.file = f; else out.mem = &r.body;
      const string head = "{\"rev\":" + std::to_string(now_rev) + ",\"items\":[";
      out.put(head.data(), head.size());
      bool first = true;
      long long held = 0;   // lines left out, locked to this device: once it unlocks, it asks again from 0
      if (since < now_rev) each_meta([&](const cJSON *e, const string &line) {
        const cJSON *rv = cJSON_GetObjectItemCaseSensitive(e, "rev");
        if (!cJSON_IsNumber(rv) || rv->valuedouble <= static_cast<double>(since)) return true;
        if (hidden_from(device, str_of(e, "path"))) { held++; return true; }
        if (!first) out.put(",", 1);
        first = false;
        out.put(line.data(), line.size());
        return true;
      });
      const string tail = "],\"held\":" + std::to_string(held) + "}";
      out.put(tail.data(), tail.size());
      out.flush();
      if (!file) return r;
      if (std::fclose(f) != 0 || !out.ok || !fs::file_size(file->path, file->size)) return http::error(507, "storage is full");
      cache_counted(static_cast<long long>(file->size));
      http::Response sent = file_response(file->path, "application/json");
      sent.keep = file;
      return sent;
    }
    string text;
    if (int bad = req.read_body(text, META_BODY_MOST)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    const cJSON *items = cJSON_GetObjectItemCaseSensitive(body.p, "items");
    if (!cJSON_IsArray(items)) return http::error(400, "items required");
    if (cJSON_GetArraySize(items) > META_ITEMS_MOST) return http::error(413, "at most 500 items at once");
    // The paths asked about, each once, cleaned; a path that is no file of the workspace's (or one locked to this
    // device) is left out.
    std::map<string, cJSON *> entries;   // path → its entry as it stands (from the file, or new); freed below
    struct Free { std::map<string, cJSON *> &m; ~Free() { for (auto &kv : m) cJSON_Delete(kv.second); } } free_entries{entries};
    std::vector<std::pair<string, const cJSON *>> asked;
    const cJSON *it;
    cJSON_ArrayForEach(it, items) {
      Strings parts;
      const string path = str_of(it, "path");
      if (path.empty() || path.size() > 1000 || !clean_parts(path, parts, true)) continue;
      const string rel = join(parts), abs = ROOT + "/" + rel;
      struct stat st;
      if (!inside(abs) || ::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode) || parts.back()[0] == '.' || hidden_from(device, rel)) continue;
      if (lower(parts[0]) == "notes" || (parts.size() == 1 && lower(parts[0]) == "hub.json")) continue;   // the hub's own
      if (kept_by_another(rel)) continue;   // another program's file: no details, no name in the hub
      asked.push_back({rel, it});
      if (!entries.count(rel)) entries.emplace(rel, nullptr);
    }
    each_meta([&](const cJSON *e, const string &) {
      auto at = entries.find(str_of(e, "path"));
      if (at != entries.end()) { cJSON_Delete(at->second); at->second = cJSON_Duplicate(e, true); }
      return true;
    });
    std::set<string> changed, reread;   // entries to write; those whose "read" was written (their size and time with it)
    for (const auto &[rel, sent] : asked) {
      cJSON *&ep = entries.at(rel);
      if (!ep) {
        ep = cJSON_CreateObject();
        cJSON_AddStringToObject(ep, "path", rel.c_str());
      }
      for (const char *k : {"mine", "at"}) if (!cJSON_IsObject(cJSON_GetObjectItemCaseSensitive(ep, k))) { cJSON_DeleteItemFromObjectCaseSensitive(ep, k); cJSON_AddItemToObject(ep, k, cJSON_CreateObject()); }
      // No "read" until a device has read the file: an entry made by an edit alone has none (an empty one means "read,
      // and it says nothing"), so every device still reads the file when it is played.
      if (cJSON_HasObjectItem(ep, "read") && !cJSON_IsObject(cJSON_GetObjectItemCaseSensitive(ep, "read"))) cJSON_DeleteItemFromObjectCaseSensitive(ep, "read");
      // What was read from the file: replaces what was read before, whole, with the size and time of the file read.
      if (const cJSON *rd = cJSON_GetObjectItemCaseSensitive(sent, "read"); cJSON_IsObject(rd)) {
        cJSON *clean = meta_fields(rd, false);
        const cJSON *had = cJSON_GetObjectItemCaseSensitive(ep, "read");
        // Read again because the file changed (its size or time not those kept): written even when it says the same;
        // never read before: written even when it is nothing (it was read).
        struct stat fst;
        const bool moved = ::stat((ROOT + "/" + rel).c_str(), &fst) == 0 && (meta_num(ep, "size") != static_cast<double>(fst.st_size) || meta_num(ep, "changed") != static_cast<double>(fst.st_mtime) * 1000);
        if (!had || moved || dump(clean) != dump(had)) {
          if (had) cJSON_ReplaceItemInObjectCaseSensitive(ep, "read", clean); else cJSON_AddItemToObject(ep, "read", clean);
          changed.insert(rel);
          reread.insert(rel);
        } else cJSON_Delete(clean);
      }
      // What the user said: field by field, each only if its stamp is later than the one the field has.
      const string at = str_of(sent, "at");
      const cJSON *fields = cJSON_GetObjectItemCaseSensitive(sent, "fields");
      if (stamp_ok(at) && cJSON_IsObject(fields)) {
        Json clean(meta_fields(fields, true));
        cJSON *mine = cJSON_GetObjectItemCaseSensitive(ep, "mine"), *stamps = cJSON_GetObjectItemCaseSensitive(ep, "at");
        const cJSON *v;
        cJSON_ArrayForEach(v, clean.p) {
          if (!meta_field(v->string)) continue;
          const string had = str_of(stamps, v->string);
          if (!had.empty() && had >= at) continue;
          cJSON_DeleteItemFromObjectCaseSensitive(mine, v->string);
          cJSON_AddItemToObject(mine, v->string, cJSON_Duplicate(v, true));
          cJSON_DeleteItemFromObjectCaseSensitive(stamps, v->string);
          cJSON_AddStringToObject(stamps, v->string, at.c_str());
          changed.insert(rel);
        }
      }
    }
    // Written: each entry changed, as it now is, with the next rev; the file's size and time only beside a "read" just
    // written (they say which version of the file it was read from: an edit alone leaves them as they were).
    long long rev = now_rev;
    string lines;
    for (const string &rel : changed) {
      cJSON *ep = entries.at(rel);
      struct stat st;
      if (reread.count(rel) && ::stat((ROOT + "/" + rel).c_str(), &st) == 0) {
        for (const char *k : {"size", "changed"}) cJSON_DeleteItemFromObjectCaseSensitive(ep, k);
        cJSON_AddNumberToObject(ep, "size", static_cast<double>(st.st_size));
        cJSON_AddNumberToObject(ep, "changed", static_cast<double>(st.st_mtime) * 1000);
      }
      cJSON_DeleteItemFromObjectCaseSensitive(ep, "rev");
      cJSON_AddNumberToObject(ep, "rev", static_cast<double>(++rev));
      lines += dump(ep) + "\n";
    }
    if (!lines.empty()) {
      if (!room_for(lines.size() + 1)) return http::error(507, "storage is full");
      // After a failure here the last rev is worked out again from the file, whatever reached it.
      if (!meta_append(lines)) { meta_rev = -1; return http::error(500, "could not save"); }
      meta_rev = rev;
      uint64_t size = 0;
      if (fs::file_size(meta_file(), size) && size > std::max<uint64_t>(1u << 20, 2 * meta_compacted)) compact_meta();
    }
    Json out(cJSON_CreateObject());
    cJSON_AddNumberToObject(out.p, "rev", static_cast<double>(rev));
    cJSON *list = cJSON_AddArrayToObject(out.p, "items");
    std::set<string> done;
    for (const auto &[rel, sent] : asked) if (done.insert(rel).second) cJSON_AddItemToArray(list, cJSON_Duplicate(entries.at(rel), true));
    return json_response(out.p);
  }

  // A file's SHA-256 (see file_sha256): { path, size, sha256 }.
  if (p == "/api/sha256" && m == "GET") {
    Strings parts;
    auto it = req.query.find("path");
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || !inside(ROOT + "/" + join(parts))) return http::error(404, "no such file");
    const string abs = ROOT + "/" + join(parts);
    struct stat st;
    if (::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return http::error(404, "no such file");
    const unsigned long long size = static_cast<unsigned long long>(st.st_size);
    // The index's answer when it has this file as it is now (a folder's bucket read, not the file): asked once for each
    // copy a device would rather not fetch again (step 8b), which on a Raspberry Pi must not mean reading every file whole.
    string hex = indexed_hex(ROOT, join(parts), size, static_cast<long long>(st.st_mtime));
    if (hex.empty()) hex = file_sha256(abs, size, static_cast<long long>(st.st_mtime));
    if (hex.empty()) return http::error(500, "could not read the file");
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "path", join(parts).c_str());
    cJSON_AddNumberToObject(out.p, "size", static_cast<double>(size));
    cJSON_AddStringToObject(out.p, "sha256", hex.c_str());
    return json_response(out.p);
  }

  if (p == "/api/doc") {
    Strings parts;
    auto it = req.query.find("path");
    if (it == req.query.end() || !clean_parts(it->second, parts, true) || !(readable(parts.back()) || is_word(parts.back())) || !inside(ROOT + "/" + join(parts))) return http::error(404, "no such doc");
    string book, inner;
    if (in_book(parts, book, inner)) {
      http::Response page;
      page.type = "text/plain";
      if (int bad = book_item(book, inner, page.body)) return book_error(bad);
      return page;
    }
    // A Word document: the HTML made from it (docx.hpp), as text, as a page's is.
    if (is_word(parts.back())) {
      http::Response page;
      page.type = "text/plain";
      if (int bad = word_html(ROOT + "/" + join(parts), page.body)) return word_error(bad);
      return page;
    }
    http::Response r = file_response(ROOT + "/" + join(parts), "text/plain");
    return r.status == 200 ? r : http::error(404, "no such doc");
  }

  // The front page is the only document the reader may write.
  if (p == "/api/front" && m == "PUT") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    if (!has_str(body.p, "markdown")) return http::error(400, "markdown required");
    string md = str_of(body.p, "markdown");
    if (md.empty() || md.back() != '\n') md += '\n';
    // With "folder", it is that folder's own front page; without, the workspace's.
    string dir = ROOT, folder = str_of(body.p, "folder");
    if (!folder.empty()) {
      Strings parts;
      if (!clean_parts(folder, parts, true) || !is_dir(ROOT + "/" + join(parts)) || !within(ROOT + "/" + join(parts))) return http::error(400, "no such folder");
      dir = ROOT + "/" + join(parts);
      if (in_page_folder(dir)) return http::error(400, "no such folder");
      if (hidden_from(device, join(parts) + "/" + FRONT)) return http::error(400, "no such folder");
    }
    std::lock_guard<std::mutex> g(store_lock);
    if (!write_file(dir + "/" + FRONT, md)) return http::error(500, "could not save");
    touch_tree();
    Json cfg(read_config());
    return json_response(cfg.p);
  }

  // Nor is a damaged notes file answered as "no notes": a reader would replace its own copy with nothing.
  if (p == "/api/notes" && m == "GET") {
    bool intact;
    Json notes(read_notes(intact));
    if (!intact) return damaged_error("notes.json");
    // Notes on a document locked for this device are not there for it, as the document is not (their "doc" names it).
    std::shared_ptr<const LockSet> lockset = locks_now();
    const std::vector<size_t> closed = lockset->rules.empty() ? std::vector<size_t>{} : closed_for(*lockset, device);
    if (!closed.empty()) {
      std::map<string, bool> seen;   // a document's answer, once
      for (int i = cJSON_GetArraySize(notes.p) - 1; i >= 0; i--) {
        const string doc = str_of(cJSON_GetArrayItem(notes.p, i), "doc");
        auto at = seen.find(doc);
        if (at == seen.end()) at = seen.emplace(doc, locked_in(*lockset, closed, doc)).first;
        if (at->second) cJSON_DeleteItemFromArray(notes.p, i);
      }
    }
    return json_response(notes.p);
  }
  if (p == "/api/notes" && m == "POST") {
    string raw;
    if (int bad = json_body(req, raw)) return body_error(bad);
    Json body(cJSON_Parse(raw.c_str()));
    // A highlight is a note with a quote and no text yet; on a sound or video file, a moment of it (`media`) and no text.
    string doc = str_of(body.p, "doc"), text = str_of(body.p, "text"), quote = str_of(body.p, "quote");
    Json media(clean_media(cJSON_GetObjectItemCaseSensitive(body.p, "media")));
    if (doc.empty() || (text.empty() && quote.empty() && !media.p)) return http::error(400, "doc and text, quote or media required");
    if (hidden_from(device, doc)) return http::error(404, "no such doc");
    // A reply answers another note: its id, in the same characters a note's own id may have.
    const string reply_to = str_of(body.p, "replyTo");
    const bool reply_ok = reply_to.size() >= 1 && reply_to.size() <= 40 && std::all_of(reply_to.begin(), reply_to.end(), [](unsigned char c) { return std::isalnum(c) || c == '_' || c == '-'; });
    if (!reply_to.empty() && !reply_ok) return http::error(400, "replyTo is not a note's id");
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json notes(read_notes(intact));   // read once; one that cannot be read is refused, never replaced
    if (!intact) return damaged_error("notes.json");
    // A note written while the hub was out of reach arrives later with the id
    // and time it was given on the device. Sending the same one twice is harmless.
    string own_id = str_of(body.p, "id"), own_ts = str_of(body.p, "ts");
    const cJSON *seen;
    cJSON_ArrayForEach(seen, notes.p) if (!own_id.empty() && str_of(seen, "id") == own_id) return json_response(seen);
    if (!room_for(raw.size())) return http::error(507, "storage is full");
    bool id_ok = own_id.size() >= 6 && own_id.size() <= 40 && std::all_of(own_id.begin(), own_id.end(), [](unsigned char c) { return std::isalnum(c) || c == '_' || c == '-'; });
    bool ts_ok = own_ts.size() >= 20 && own_ts.size() <= 30 && own_ts.back() == 'Z' && own_ts[4] == '-' && own_ts[7] == '-' && own_ts[10] == 'T' && own_ts[13] == ':' && own_ts[16] == ':' &&
                 std::all_of(own_ts.begin(), own_ts.end() - 1, [](unsigned char c) { return std::isdigit(c) || c == '-' || c == 'T' || c == ':' || c == '.'; });
    cJSON *note = cJSON_CreateObject();
    cJSON_AddStringToObject(note, "id", id_ok ? own_id.c_str() : new_id().c_str());
    cJSON_AddStringToObject(note, "doc", doc.c_str());
    cJSON_AddStringToObject(note, "heading", str_of(body.p, "heading").c_str());
    cJSON_AddStringToObject(note, "headingText", str_of(body.p, "headingText").c_str());
    cJSON_AddStringToObject(note, "quote", quote.c_str());
    // The same words as markdown, with the look they had on a PDF's page (24 November 2026; hub/js/lines.js): kept
    // only beside a quote, and only as long as one may sensibly be.
    if (const string md = str_of(body.p, "quoteMd"); !quote.empty() && quote_md_ok(md)) cJSON_AddStringToObject(note, "quoteMd", md.c_str());
    cJSON_AddStringToObject(note, "type", str_of(body.p, "type").c_str());
    if (cJSON *a = clean_anchor(cJSON_GetObjectItemCaseSensitive(body.p, "anchor"))) cJSON_AddItemToObject(note, "anchor", a);
    if (cJSON *mg = clean_mg(cJSON_GetObjectItemCaseSensitive(body.p, "mg"))) cJSON_AddItemToObject(note, "mg", mg);
    if (media.p) { cJSON_AddItemToObject(note, "media", media.p); media.p = nullptr; }
    cJSON_AddStringToObject(note, "text", text.c_str());
    if (reply_ok) cJSON_AddStringToObject(note, "replyTo", reply_to.c_str());
    // Where it was written, when not on its document (22 November 2026; ORGANIZATION.md, step 7, Section 12's step 2):
    // { "sheet": "<id>" }, the sheet or collection whose page it was written on. An id, nothing else; else left out.
    if (const cJSON *via = cJSON_GetObjectItemCaseSensitive(body.p, "via"); cJSON_IsObject(via) && coll_id(cJSON_GetObjectItemCaseSensitive(via, "sheet")))
      cJSON_AddStringToObject(cJSON_AddObjectToObject(note, "via"), "sheet", cJSON_GetObjectItemCaseSensitive(via, "sheet")->valuestring);
    cJSON_AddStringToObject(note, "ts", ts_ok ? own_ts.c_str() : now_iso().c_str());
    cJSON_AddStringToObject(note, "status", text.empty() ? "highlight" : "open");
    if (const string at = str_of(body.p, "at"); stamp_ok(at)) {
      cJSON *stamps = cJSON_AddObjectToObject(note, "stamps");
      for (const char *part : {"text", "type", "place"}) cJSON_AddStringToObject(stamps, part, at.c_str());
    }
    cJSON_AddItemToArray(notes.p, note);
    if (!write_notes(notes.p)) return http::error(500, "could not save");
    return json_response(note);
  }
  // Notes carried to another version of their document (24 October 2026; TODO.md, "Collections over the uploads",
  // step 9). The page says where each goes in the other version; the server makes the copies, so nothing of a note is
  // lost or made up: each copy has every field of its original (text, type, time, stamps, status, media, Claude's
  // reply) but a new id, the other document, the place given (quote, anchor, heading, headingText), `from` (the
  // original's id and document, and when), `quoteFrom` where the words differed, and `placed`, how it was placed
  // (exact, nearby, fuzzy, heading, lost). A reply whose note is carried in the same call follows it. The originals
  // are untouched. {"to": "<path>", "notes": [{ "id", "quote", "anchor"?, "heading"?, "headingText"?, "placed", "quoteFrom"? }]}
  // → the copies, in order. 400 without `to` or notes (up to 500); an id that is no note is left out.
  if (p == "/api/notes/carry" && m == "POST") {
    string raw;
    if (int bad = json_body(req, raw)) return body_error(bad);
    Json body(cJSON_Parse(raw.c_str()));
    const string to = str_of(body.p, "to");
    const cJSON *list = cJSON_GetObjectItemCaseSensitive(body.p, "notes");
    Strings to_parts;
    if (to.empty() || !clean_parts(to, to_parts, true) || !cJSON_IsArray(list) || cJSON_GetArraySize(list) > 500) return http::error(400, "to and notes required");
    if (hidden_from(device, join(to_parts))) return http::error(404, "no such doc");
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json notes(read_notes(intact));
    if (!intact) return damaged_error("notes.json");
    if (!room_for(raw.size() * 2)) return http::error(507, "storage is full");
    std::map<string, const cJSON *> by_id;
    const cJSON *n;
    cJSON_ArrayForEach(n, notes.p) by_id[str_of(n, "id")] = n;
    std::map<string, string> new_ids;   // the original's id -> its copy's
    Json out(cJSON_CreateArray());
    const string at = now_iso();
    const cJSON *want;
    cJSON_ArrayForEach(want, list) {
      const string id = str_of(want, "id");
      auto found = by_id.find(id);
      if (found == by_id.end() || hidden_from(device, str_of(found->second, "doc"))) continue;
      const cJSON *orig = found->second;
      cJSON *copy = cJSON_Duplicate(orig, true);
      cJSON_DeleteItemFromObjectCaseSensitive(copy, "id");
      cJSON_DeleteItemFromObjectCaseSensitive(copy, "doc");
      cJSON_DeleteItemFromObjectCaseSensitive(copy, "anchor");
      cJSON_DeleteItemFromObjectCaseSensitive(copy, "mg");   // the engine's anchor is the other file's
      for (const char *k : {"from", "quoteFrom", "placed", "quote", "heading", "headingText"}) cJSON_DeleteItemFromObjectCaseSensitive(copy, k);
      if (str_of(want, "quote").substr(0, 20000) != str_of(orig, "quote")) cJSON_DeleteItemFromObjectCaseSensitive(copy, "quoteMd");   // the look of other words
      const string made = new_id();
      cJSON_AddStringToObject(copy, "id", made.c_str());
      cJSON_AddStringToObject(copy, "doc", join(to_parts).c_str());
      cJSON_AddStringToObject(copy, "quote", str_of(want, "quote").substr(0, 20000).c_str());
      cJSON_AddStringToObject(copy, "heading", str_of(want, "heading").substr(0, 500).c_str());
      cJSON_AddStringToObject(copy, "headingText", str_of(want, "headingText").substr(0, 500).c_str());
      if (cJSON *a = clean_anchor(cJSON_GetObjectItemCaseSensitive(want, "anchor"))) cJSON_AddItemToObject(copy, "anchor", a);
      const string placed = str_of(want, "placed");
      cJSON_AddStringToObject(copy, "placed", (placed == "exact" || placed == "nearby" || placed == "fuzzy" || placed == "heading" ? placed : "lost").c_str());
      const string quote_from = str_of(want, "quoteFrom");
      if (!quote_from.empty()) cJSON_AddStringToObject(copy, "quoteFrom", quote_from.substr(0, 20000).c_str());
      cJSON *from = cJSON_AddObjectToObject(copy, "from");
      cJSON_AddStringToObject(from, "id", id.c_str());
      cJSON_AddStringToObject(from, "doc", str_of(orig, "doc").c_str());
      cJSON_AddStringToObject(from, "at", at.c_str());
      // A reply follows the note it answers when that is carried too (in order: the note before its replies).
      const string reply_to = str_of(orig, "replyTo");
      if (!reply_to.empty() && new_ids.count(reply_to)) { cJSON_DeleteItemFromObjectCaseSensitive(copy, "replyTo"); cJSON_AddStringToObject(copy, "replyTo", new_ids[reply_to].c_str()); }
      new_ids[id] = made;
      cJSON_AddItemToArray(notes.p, copy);
      cJSON_AddItemToArray(out.p, cJSON_Duplicate(copy, true));
    }
    if (cJSON_GetArraySize(out.p) && !write_notes(notes.p)) return http::error(500, "could not save");
    return json_response(out.p);
  }
  // Notes moved to an exact copy (24 November 2026, asked: "replace them all with one … so notes dont get lost on
  // different versions"): { "from", "to" }, two files of the same bytes, checked here by their SHA-256. Every note on
  // `from` (a book's: on its pages too) is put on `to` as it is, its id, anchors, replies and links unchanged: the
  // words are where they were, byte for byte. Nothing else of the note changes. → { "moved": n }. 409 when the two are
  // not the same bytes, 404 when either is not there (or is locked to this device).
  // With "versions": true (24 November 2026, asked: "replace needs to fully remove the unwanted versions from the hub"),
  // the two may differ: a version is being taken off for another. Every note on `from` is still moved, its id, replies
  // and links unchanged, and also given `from` ({ id: its own, doc: where it was, at }); one named in "places" (as
  // /api/notes/carry takes them: id, quote, anchor, heading, headingText, placed, quoteFrom) is put where the reader
  // found its words in `to`. A note not named (on a PDF's page, a book's page, a moment) keeps its place as it was.
  if (p == "/api/notes/move" && m == "POST") {
    string raw;
    if (int bad = json_body(req, raw)) return body_error(bad);
    Json body(cJSON_Parse(raw.c_str()));
    Strings fp, tp;
    if (!cJSON_IsObject(body.p) || !clean_parts(str_of(body.p, "from"), fp, true) || !clean_parts(str_of(body.p, "to"), tp, true)) return http::error(400, "from and to required");
    const string from = join(fp), to = join(tp);
    if (from == to) return http::error(400, "from and to are one file");
    if (hidden_from(device, from) || hidden_from(device, to) || kept_by_another(from) || kept_by_another(to)) return http::error(404, "no such file");
    string hex[2];
    const string rels[2] = {from, to};
    for (int i = 0; i < 2; i++) {
      const string abs = ROOT + "/" + rels[i];
      struct stat st;
      if (!inside(abs) || ::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return http::error(404, "no such file");
      const unsigned long long size = static_cast<unsigned long long>(st.st_size);
      hex[i] = indexed_hex(ROOT, rels[i], size, static_cast<long long>(st.st_mtime));
      if (hex[i].empty()) hex[i] = file_sha256(abs, size, static_cast<long long>(st.st_mtime));
      if (hex[i].empty()) return http::error(500, "could not read the file");
    }
    const bool versions = cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(body.p, "versions"));
    const bool differ = hex[0] != hex[1];
    if (differ && !versions) return http::error(409, "not the same bytes");
    const cJSON *places = cJSON_GetObjectItemCaseSensitive(body.p, "places");
    if (places && (!cJSON_IsArray(places) || cJSON_GetArraySize(places) > 5000)) return http::error(400, "places must be a list");
    std::map<string, const cJSON *> place_of;
    if (differ && places) { const cJSON *x; cJSON_ArrayForEach(x, places) { const string id = str_of(x, "id"); if (!id.empty()) place_of[id] = x; } }
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json notes(read_notes(intact));
    if (!intact) return damaged_error("notes.json");
    if (differ && !room_for(raw.size() * 2)) return http::error(507, "storage is full");
    int moved = 0;
    const string at = now_iso();
    cJSON *n;
    cJSON_ArrayForEach(n, notes.p) {
      const string doc = str_of(n, "doc");
      string now;
      if (doc == from) now = to;
      else if (starts_with(doc, from + "/")) now = to + doc.substr(from.size());   // a page of a book
      else continue;
      set_str(n, "doc", now);
      if (differ) {
        const string id = str_of(n, "id");
        if (!cJSON_IsObject(cJSON_GetObjectItemCaseSensitive(n, "from"))) {   // where it was first, if it was carried before
          cJSON_DeleteItemFromObjectCaseSensitive(n, "from");
          cJSON *f = cJSON_AddObjectToObject(n, "from");
          cJSON_AddStringToObject(f, "id", id.c_str());
          cJSON_AddStringToObject(f, "doc", doc.c_str());
          cJSON_AddStringToObject(f, "at", at.c_str());
        }
        auto pl = place_of.find(id);
        if (pl != place_of.end()) {
          const cJSON *w = pl->second;
          if (str_of(w, "quote").substr(0, 20000) != str_of(n, "quote")) cJSON_DeleteItemFromObjectCaseSensitive(n, "quoteMd");   // the look of other words
          for (const char *k : {"quote", "heading", "headingText", "anchor", "placed", "quoteFrom"}) cJSON_DeleteItemFromObjectCaseSensitive(n, k);
          cJSON_AddStringToObject(n, "quote", str_of(w, "quote").substr(0, 20000).c_str());
          cJSON_AddStringToObject(n, "heading", str_of(w, "heading").substr(0, 500).c_str());
          cJSON_AddStringToObject(n, "headingText", str_of(w, "headingText").substr(0, 500).c_str());
          if (cJSON *a = clean_anchor(cJSON_GetObjectItemCaseSensitive(w, "anchor"))) cJSON_AddItemToObject(n, "anchor", a);
          const string placed = str_of(w, "placed");
          cJSON_AddStringToObject(n, "placed", (placed == "exact" || placed == "nearby" || placed == "fuzzy" || placed == "heading" ? placed : "lost").c_str());
          const string quote_from = str_of(w, "quoteFrom");
          if (!quote_from.empty()) cJSON_AddStringToObject(n, "quoteFrom", quote_from.substr(0, 20000).c_str());
        }
      }
      moved++;
    }
    if (moved && !write_notes(notes.p)) return http::error(500, "could not save");
    Json out(cJSON_CreateObject());
    cJSON_AddNumberToObject(out.p, "moved", moved);
    return json_response(out.p);
  }
  if (starts_with(p, "/api/notes/") && (m == "PUT" || m == "DELETE")) {
    string id = p.substr(11);
    // The body is read before the lock is taken, so a slow sender holds nobody else up.
    string text;
    if (m == "PUT") { if (int bad = json_body(req, text)) return body_error(bad); }
    std::lock_guard<std::mutex> g(store_lock);
    bool intact;
    Json notes(read_notes(intact));   // read once; one that cannot be read is refused, never replaced
    if (!intact) return damaged_error("notes.json");
    int index = 0;
    cJSON *note = nullptr, *item;
    cJSON_ArrayForEach(item, notes.p) { if (str_of(item, "id") == id) { note = item; break; } index++; }
    if (!note || hidden_from(device, str_of(note, "doc"))) return http::error(404, "no such note");
    if (m == "DELETE") {
      cJSON_DeleteItemFromArray(notes.p, index);
      if (!write_notes(notes.p)) return http::error(500, "could not save");
      http::Response r;
      r.body = "{\"ok\":true}";
      return r;
    }
    Json body(cJSON_Parse(text.c_str()));
    if (!cJSON_IsObject(body.p)) return http::error(400, "json object required");
    // Each part of the note a stamped change touches is changed only if the change is newer than the last one that part
    // had (see stamp_ok). A change without a stamp (from a page older than stamps) is applied, as it always was.
    const string at = str_of(body.p, "at");
    const bool stamped = stamp_ok(at);
    auto newer = [&](const char *part) {
      if (!stamped) return true;
      cJSON *stamps = cJSON_GetObjectItemCaseSensitive(note, "stamps");
      if (!cJSON_IsObject(stamps)) { cJSON_DeleteItemFromObjectCaseSensitive(note, "stamps"); stamps = cJSON_AddObjectToObject(note, "stamps"); }
      const string had = str_of(stamps, part);
      if (!had.empty() && at <= had) return false;
      set_str(stamps, part, at);
      return true;
    };
    if (has_str(body.p, "text") && newer("text")) set_str(note, "text", str_of(body.p, "text"));
    if (has_str(body.p, "type") && newer("type")) set_str(note, "type", str_of(body.p, "type"));
    cJSON *a = clean_anchor(cJSON_GetObjectItemCaseSensitive(body.p, "anchor"));
    cJSON *mg = clean_mg(cJSON_GetObjectItemCaseSensitive(body.p, "mg"));
    Json media(clean_media(cJSON_GetObjectItemCaseSensitive(body.p, "media")));
    const bool place = a || mg || media.p || has_str(body.p, "quote") || has_str(body.p, "heading") || has_str(body.p, "headingText");
    if (place && newer("place")) {
      // A moment of a sound or video file is replaced only by another: a new quote leaves it as it is.
      if (media.p) { cJSON_DeleteItemFromObjectCaseSensitive(note, "media"); cJSON_AddItemToObject(note, "media", media.p); media.p = nullptr; }
      for (const char *key : {"quote", "heading", "headingText"}) if (has_str(body.p, key)) set_str(note, key, str_of(body.p, key));
      // A new quote comes with its own look (quoteMd), or with none: the old one is for the old words.
      if (has_str(body.p, "quote") || has_str(body.p, "quoteMd")) {
        cJSON_DeleteItemFromObjectCaseSensitive(note, "quoteMd");
        if (const string md = str_of(body.p, "quoteMd"); quote_md_ok(md) && !str_of(note, "quote").empty()) cJSON_AddStringToObject(note, "quoteMd", md.c_str());
      }
      // A new quote comes with its own anchor, or with none: the old one is for the old quote.
      if (a || has_str(body.p, "quote")) cJSON_DeleteItemFromObjectCaseSensitive(note, "anchor");
      if (a) { cJSON_AddItemToObject(note, "anchor", a); a = nullptr; }
      if (mg || has_str(body.p, "quote")) cJSON_DeleteItemFromObjectCaseSensitive(note, "mg");
      if (mg) { cJSON_AddItemToObject(note, "mg", mg); mg = nullptr; }
    }
    cJSON_Delete(a);
    cJSON_Delete(mg);
    if (str_of(note, "status") == "highlight" && !str_of(note, "text").empty()) set_str(note, "status", "open");
    if (!write_notes(notes.p)) return http::error(500, "could not save");
    return json_response(note);
  }

  if (p == "/api/workspaces") return workspaces_response();
  // Switch to another workspace: the home folder, or one made from an upload.
  if (p == "/api/workspace" && m == "POST") {
    string text;
    if (int bad = json_body(req, text)) return body_error(bad);
    Json body(cJSON_Parse(text.c_str()));
    const string want = str_of(body.p, "root");
    for (const Workspace &w : list_workspaces()) {
      if (w.root != want || want.empty()) continue;
      std::lock_guard<std::mutex> g(store_lock);
      open_workspace(w);
      return workspaces_response();
    }
    return http::error(404, "no such workspace");
  }

  // One file of an uploaded folder. Without "workspace" it is added to the
  // open workspace; with it, to a workspace of its own, made on first use.
  // Existing files are never overwritten. The body goes to disk a piece at a
  // time, under a temporary name until it is complete.
  // A name too long for this system (on Windows, 259 characters for the whole path, the served folder included;
  // elsewhere, 255 bytes a part) is shortened rather than refused (see fit_path), and the answer says what it was saved as.
  if (p == "/api/upload" && m == "POST") {
    Strings parts;
    auto it = req.query.find("path"), ws = req.query.find("workspace");
    string base = ROOT;
    if (ws != req.query.end()) {
      if (WORKSPACES.empty()) return http::error(501, "this server keeps no workspaces of its own");
      if (clean_name(ws->second).empty()) return http::error(400, "bad path");
      base = WORKSPACES + "/" + clean_name(ws->second);
    }
    if (it == req.query.end() || !clean_parts(it->second, parts, true)) return http::error(400, "bad path");
    if (req.content_length > profile.max_upload) return http::error(413, "body too large");
    const string asked = join(parts);
    if (!fit_path(base, parts)) return http::error(400, "the name is too long for this system");
    string abs = base + "/" + join(parts);
    if (!within(abs, base)) return http::error(400, "bad path");   // not through a link that leads out of the workspace, a folder served where it is among them
    if (in_page_folder(abs)) return http::error(400, "bad path");   // the page's own files are not changed through the API
    // A refusal after this point reads the body first: answered while the file
    // is still being sent, the browser sees a broken connection and no answer.
    auto refuse = [&](int status, const char *why) { req.discard_body(profile.max_upload); return http::error(status, why); };
    // The workspace's own notes and settings are written only by their own requests, which keep an earlier copy and
    // never write over a damaged file: an upload would replace them whole, every note gone at once. As DELETE /api/file.
    if (lower(parts[0]) == "notes" || (parts.size() == 1 && lower(parts[0]) == "hub.json")) return refuse(400, "the hub's own notes and settings are not uploaded over");
    string tmp = abs + "." + secure::random_hex(4) + ".tmp";
    if (sys::path_too_long(tmp)) return refuse(400, "the name is too long for this system");
    Json out(cJSON_CreateObject());
    if (join(parts) != asked) { cJSON_AddStringToObject(out.p, "path", join(parts).c_str()); cJSON_AddBoolToObject(out.p, "shortened", true); }
    // A file that is here already is left as it is, unless the upload says it is a newer
    // copy of it ("replace=1": an update of a folder that was uploaded before). A folder
    // of that name is never replaced by a file.
    bool exists_dir = false;
    uint64_t exists_size = 0;
    const bool exists = fs::info(abs, exists_dir, exists_size), replace = exists && !exists_dir && req.query.count("replace");
    if (exists && !replace) {
      req.discard_body(profile.max_upload);
      cJSON_AddBoolToObject(out.p, "skipped", true);
      return json_response(out.p);
    }
    const unsigned long long old_size = replace ? exists_size : 0;
    // Where it came from, as the upload dialog names it ("old hard drive"): a short line of text, kept in the index only.
    string label = req.query.count("from") ? req.query.at("from") : "";
    if (label.size() > 80 || std::any_of(label.begin(), label.end(), [](char c) { return static_cast<unsigned char>(c) < 0x20 || c == 0x7f; })) label.clear();
    if (!room_in(base, req.content_length)) return http::error(507, "storage is full");
    make_dirs(dirname_of(abs));
    // The SHA-256 is worked out as the body arrives: one state, no second read of the file (ORGANIZATION.md, step 4).
    struct Sha { mbedtls_sha256_context c; Sha() { mbedtls_sha256_init(&c); mbedtls_sha256_starts(&c, 0); } ~Sha() { mbedtls_sha256_free(&c); } } sha;
    if (int bad = req.save_body(tmp, profile.max_upload, profile.piece, [&](const char *d, size_t n) { mbedtls_sha256_update(&sha.c, reinterpret_cast<const unsigned char *>(d), n); }))
      return bad == 507 ? http::error(507, "storage is full") : bad == 500 ? refuse(500, "could not save") : body_error(bad);
    unsigned char sum[32];
    mbedtls_sha256_finish(&sha.c, sum);
    const string hex = secure::hex(sum, sizeof sum);
    cJSON_AddStringToObject(out.p, "sha256", hex.c_str());
    // The same bytes here already, at another path, and the upload asked to merge: nothing is written; the answer names
    // that file, which the reader then puts under the upload's tags. Never for a replacement (an edited scan, an app's
    // own file), which means that path and no other.
    // Only into the open workspace, whose locks are known here: another's file could be under one of its own.
    // Nor into a file another program keeps (same_in passes them over), nor for an upload into its folder: that program
    // reads its file back at the path it sent.
    if (req.query.count("merge") && !replace && base == ROOT && !kept_by_another(join(parts))) {
      const string there = same_in(base, hex, req.content_length, join(parts));
      if (!there.empty() && !hidden_from(device, there)) {   // a locked file is not named to a device that has not unlocked it
        ::unlink(tmp.c_str());
        cJSON_AddStringToObject(out.p, "same", there.c_str());
        cJSON_AddStringToObject(out.p, "root", base.c_str());
        return json_response(out.p);
      }
    }
    if (!sys::replace(tmp, abs)) { ::unlink(tmp.c_str()); return http::error(500, "could not save"); }
    changed(abs, static_cast<long long>(req.content_length) - static_cast<long long>(old_size));   // what it adds; less than nothing if it shrank
    if (join(parts) != asked) { std::lock_guard<std::mutex> g(store_lock); remember_name(base, join(parts), asked); }
    struct stat saved_st;
    if (::stat(abs.c_str(), &saved_st) == 0) index_file(base, join(parts), hex, req.content_length, static_cast<long long>(saved_st.st_mtime), device, asked, label);
    touch_tree();
    cJSON_AddBoolToObject(out.p, "saved", true);
    if (replace) cJSON_AddBoolToObject(out.p, "replaced", true);
    cJSON_AddStringToObject(out.p, "root", base.c_str());
    return json_response(out.p);
  }

  return http::error(404, "not found");
}

// Every answer leaves with the headers that say what a browser may do with it.
static http::Response route(http::Request &req) {
  ROOT = root_now();
  renew_cookie.clear();
  http::Response r = answer(req);
  // The pass over the index waits while a request is being answered, its body sent included (http::Options::busy); the
  // live line, which stays open (held), is not one, nor is asking how far the pass has got, which a page open on it does
  // every few seconds.
  if (req.path == "/api/index" && req.method == "GET") r.idle = true;
  if (r.hold) return r;
  if (req.method == "POST" || req.method == "PUT" || req.method == "DELETE") {
    // Also covers hidden/state files, permanent purges and failed writes that
    // cleaned up temporary files. Readers coalesce this with ordinary events.
    tell_clients("event: storage\ndata: {}\n\n");
  }
  if (!renew_cookie.empty() && r.extra.find("Set-Cookie") == string::npos) r.extra += device_cookie(renew_cookie, req.tls);

  bool page = req.method == "GET" && (req.path == "/" || req.path == "/trust") && r.status == 200;
  if (page) {
    // The page may also talk to the other hubs it has been told about.
    string csp = CSP_PAGE, also;
    if (req.path == "/") for (const Hub &h : read_hubs()) also += " " + h.url;
    // The trust page, opened at an address, asks the name whether this device trusts it yet (see trust.js).
    if (req.path == "/trust" && !public_origin.empty() && !req.tls) also += " " + public_origin;
    size_t at = csp.find("connect-src 'self'");
    if (at != string::npos) csp.insert(at + 18, also);
    r.extra += csp;
    // The other hubs are part of what the page is: a device that kept the page before one was added is told it has
    // changed (its tag differs), as when the page's own file changes, and so does not keep a policy that leaves it out.
    if (!also.empty() && !r.etag.empty()) r.etag.insert(r.etag.size() - 1, "-" + workspace_id(also));
  }
  else if (r.extra.find("Content-Security-Policy") == string::npos && r.type != "application/pdf") r.extra += CSP_DATA;
  r.extra += req.path == "/api/trust" ? COMMON_HEADERS_TRUST : COMMON_HEADERS;
  // The microphone (voice memos) is the reader's own page's and no one else's: not a frame's, not a file's opened in a
  // tab of its own. A second lock: a file from the folder runs no script on this origin anyway (CSP_RAW), and a
  // scripted page is a stranger to it (csp_player, CSP_APP). Safari does not read this header; the others do.
  r.extra += page && req.path == "/" ? "Permissions-Policy: microphone=(self)\r\n" : "Permissions-Policy: microphone=()\r\n";
  // A reader loaded from another hub may read the answer (see cross_site, above).
  if (cross_site(req) && plain_origin(req.header("origin"))) r.extra += "Access-Control-Allow-Origin: " + req.header("origin") + "\r\nAccess-Control-Expose-Headers: X-Hub-Workspace\r\nVary: Origin\r\n";
  // A page file the browser already has: say so, and send nothing. Done last,
  // so the answer carries the same headers the file itself would (a browser
  // applies them to the copy it holds).
  if (!r.etag.empty() && r.status == 200 && req.header("if-none-match") == r.etag) { r.status = 304; r.body.clear(); r.shared.reset(); r.file.clear(); r.length = 0; }
  return r;
}

// The folders the server works with: the one it serves (and the workspace that was open last time), the page's, the
// workspaces', the state folder, each as its real path. 0, or what to exit with (said on stderr).
static int settle_folders(const string &folder, string www, string workspaces) {
  string resolved;
  if (!sys::real_path(folder, resolved) || !is_dir(resolved)) { std::fprintf(stderr, "not a folder: %s\n", folder.c_str()); return 1; }
  HOME_DIR = open_root = ROOT = resolved;
  if (sys::real_path(STATE, resolved)) STATE = resolved;
  if (starts_with(STATE + "/", ROOT + "/")) { std::fprintf(stderr, "the state folder must not be inside the folder being served\n"); return 1; }
  // The page lives beside the server (../hub from server-cpp/), or inside the folder being served.
  if (www.empty()) www = is_file(ROOT + "/hub/index.html") ? ROOT + "/hub" : is_file("../hub/index.html") ? "../hub" : "hub";
  if (!sys::real_path(www, resolved) || !is_file(resolved + "/index.html")) { std::fprintf(stderr, "no index.html in %s\n", www.c_str()); return 1; }
  WWW = resolved;
  // Workspaces of their own are kept beside the page, unless the page is part
  // of what is being served, or where --workspaces says.
  if (workspaces.empty() && !starts_with(WWW + "/", HOME_DIR + "/")) workspaces = WWW + "/workspaces";
  if (!workspaces.empty()) {
    make_dirs(workspaces);
    if (!sys::real_path(workspaces, resolved)) { std::fprintf(stderr, "cannot use %s for workspaces\n", workspaces.c_str()); return 1; }
    WORKSPACES = resolved;
    if (starts_with(STATE + "/", WORKSPACES + "/") || starts_with(WORKSPACES + "/", HOME_DIR + "/")) { std::fprintf(stderr, "the workspaces folder must not hold the state folder, or be inside the folder being served\n"); return 1; }
    // Start on the workspace that was open last time, if it is still there.
    string last;
    if (secure::slurp(WORKSPACES + "/.current", last) && !trim(last).empty() && is_dir(WORKSPACES + "/" + trim(last))) open_root = ROOT = WORKSPACES + "/" + trim(last);
  }
  return 0;
}

// hubd <folder> --add-folder <path> [--name <name>] | --remove-folder <name> | --folders: what "folders on this
// computer" in the reader's settings does, at the terminal, in the workspace the hub opens (the one open when it last
// ran). A hub that is running shows the change within a few seconds; nothing needs restarting.
static int folder_command(const string &what, const string &arg, const string &name) {
  if (what == "--add-folder") {
    Served made;
    const size_t before = served_here().size();
    const string why = serve_folder(arg, name, made);
    if (!why.empty()) { std::fprintf(stderr, "not served: %s\n", why.c_str()); return 1; }
    if (served_here().size() == before) std::printf("%s is served already, as \"%s\"\n", made.path.c_str(), made.name.c_str());
    else std::printf("serving %s as \"%s\" in %s\n  Nothing was copied: the hub reads it where it is, and writes nothing into it.\n", made.path.c_str(), made.name.c_str(), ROOT.c_str());
    return 0;
  }
  if (what == "--remove-folder") {
    const string why = unserve_folder(arg);
    if (!why.empty()) { std::fprintf(stderr, "%s\n", why.c_str()); return 1; }
    std::printf("stopped serving \"%s\". The folder itself is as it was; notes on what is in it are kept.\n", arg.c_str());
    return 0;
  }
  const std::vector<Served> here = served_here();
  if (here.empty()) std::printf("no folders are served where they are in %s\n  add one: npm run add-folder -- <path>   (on Windows: npm run add-folder:win -- <path>)\n", ROOT.c_str());
  for (const Served &f : here) std::printf("%-24s %s%s\n", f.name.c_str(), f.path.c_str(), served_found(f) ? "" : "   (not found: moved, or its disk is not connected)");
  return 0;
}

static bool loopback(const string &host) { return starts_with(host, "127.") || host == "localhost"; }

int main(int argc, char **argv) {
  string folder = ".", host = "127.0.0.1", www, forced, workspaces, command, command_arg, serve_name;
  int port = 4321;
  bool want_tls = false, insecure = false, make_cert = false, new_authority = false;
  long long quota_mb = -1;
  const char *state_env = std::getenv("HUB_STATE");
  STATE = state_env ? state_env : sys::default_state_dir();
  for (int i = 1; i < argc; i++) {
    string a = argv[i];
    if (a == "--port" && i + 1 < argc) port = std::atoi(argv[++i]);
    else if (a == "--host" && i + 1 < argc) host = argv[++i];
    else if (a == "--www" && i + 1 < argc) www = argv[++i];
    else if (a == "--profile" && i + 1 < argc) forced = argv[++i];
    else if (a == "--state" && i + 1 < argc) STATE = argv[++i];
    else if (a == "--workspaces" && i + 1 < argc) workspaces = argv[++i];
    else if (a == "--allow-host" && i + 1 < argc) extra_hosts.push_back(argv[++i]);
    else if (a == "--quota-mb" && i + 1 < argc) quota_mb = std::atoll(argv[++i]);
    else if (a == "--title" && i + 1 < argc) default_title = argv[++i];
    else if (a == "--index-settle" && i + 1 < argc) pass_settle_s = std::max(0, std::atoi(argv[++i]));
    else if (a == "--tls") want_tls = true;
    else if (a == "--insecure-http") insecure = true;
    else if (a == "--pair-local") pair_local = true;
    else if (a == "--make-cert") make_cert = true;
    else if (a == "--new-authority") make_cert = new_authority = true;
    else if ((a == "--add-folder" || a == "--remove-folder") && i + 1 < argc) { command = a; command_arg = argv[++i]; }
    else if (a == "--folders") command = a;
    else if (a == "--name" && i + 1 < argc) serve_name = argv[++i];
    else if (a == "--help" || a == "-h") {
      std::printf("usage: hubd [folder] [--port 4321] [--host 127.0.0.1] [--www <folder>/hub] [--profile desktop|small]\n"
                  "            [--state <dir>] [--workspaces <dir>] [--tls] [--insecure-http] [--pair-local] [--allow-host <name>] [--quota-mb <n>] [--title <name>]\n"
                  "            [--index-settle <seconds>]\n"
                  "       hubd --make-cert [--state <dir>] [--allow-host <name>]\n"
                  "       hubd --new-authority [--state <dir>] [--allow-host <name>]\n"
                  "       hubd [folder] --add-folder <path> [--name <name>] | --remove-folder <name> | --folders\n\n"
                  "  --state         where certificates and the list of paired devices are kept (default ~/.config/hub)\n"
                  "  --workspaces    where uploads opened as workspaces of their own are kept (default: workspaces/ beside the page,\n"
                  "                  when the page is not inside the folder being served; otherwise none are kept)\n"
                  "  --tls           serve HTTPS. Always on when --host is not this machine only\n"
                  "  --insecure-http serve the network without encryption anyway (not recommended)\n"
                  "  --pair-local    ask this machine's own browser to pair too\n"
                  "  --allow-host    another name this server may be reached by (repeatable)\n"
                  "  --quota-mb      most the folder may hold in total; 0 for no limit\n"
                  "  --title         what a workspace is called when neither hub.json nor a front page names it (default: its folder's name)\n"
                  "  --index-settle  how long a file is left alone before the index reads it (default 60 seconds)\n"
                  "  --make-cert     make or renew the certificates, print how to trust them, and stop\n"
                  "  --new-authority replace the authority devices install (each device then installs the new one once)\n"
                  "  --add-folder    show a folder of this computer in the workspace without copying it in (read-only), and stop\n"
                  "  --remove-folder stop showing one (the folder itself is not touched); --folders lists them\n");
      return 0;
    } else folder = a;
  }
  make_dirs(STATE);
  sys::owner_only(STATE, 0700);
  if (!command.empty()) {   // a change to the folders served where they are: nothing is started
    if (int bad = settle_folders(folder, www, workspaces)) return bad;
    return folder_command(command, command_arg, serve_name);
  }
  if (!sys::net_start()) { std::fprintf(stderr, "the network could not be started\n"); return 1; }   // before the machine's names are asked for
  bind_host = host;
  if (!secure::rng().ok) { std::fprintf(stderr, "no source of random numbers\n"); return 1; }

  // Beyond this machine, everything is encrypted.
  if (!loopback(host) && !insecure) want_tls = true;
  static http::Tls tls;
  if (want_tls || make_cert) {
    secure::Certs certs;
    string err;
    Strings names;
    for (const string &n : host_names()) if (n.find(':') == string::npos) names.push_back(n);
    Strings scope = {HUB_NAME};   // what a new authority may vouch for: the name, and names asked for by hand
    for (const string &h : extra_hosts) scope.push_back(lower(h));
    if (!secure::ensure_certs(STATE, names, scope, certs, err, new_authority)) { std::fprintf(stderr, "certificates: %s\n", err.c_str()); return 1; }
    if (certs.new_authority) {
      std::printf("A NEW AUTHORITY WAS MADE. It can vouch for %s only%s: no other name, and no address.\n"
                  "  Every device that uses this hub must install it once (steps below, or the hub's /trust page).\n",
                  HUB_NAME.c_str(), extra_hosts.empty() ? "" : " (and the names given with --allow-host)");
      if (certs.replaced_open) std::printf("  It replaces an earlier authority that had no such limits. That one's key has been deleted here.\n"
                                           "  REMOVE THE EARLIER ONE (\"Hub local authority\") from every device it was installed on:\n"
                                           "    iPhone: Settings > General > VPN & Device Management > Hub local authority > Remove Profile\n"
                                           "    Mac:    Keychain Access > search \"Hub local authority\" > delete it\n");
    }
    if (certs.issued || make_cert) {
      std::printf("certificate %s for:", certs.issued ? "made" : "is current");
      for (const string &n : certs.covered) std::printf(" %s", n.c_str());
      std::printf("\n");
    }
    // Only the names asked for by hand are worth a word: the machine's own names and addresses are left out by design.
    Strings asked_out;
    for (const string &n : certs.left_out) if (std::find(scope.begin(), scope.end(), n) != scope.end()) asked_out.push_back(n);
    if (!asked_out.empty()) {
      std::printf("not in the certificate (outside what the authority may vouch for):");
      for (const string &n : asked_out) std::printf(" %s", n.c_str());
      std::printf("\n  A name of your own has to be known when the authority is made: --allow-host with --new-authority.\n");
    }
    authority_broad = certs.addresses;
    if (certs.addresses) {
      std::printf("NOTE: this hub's authority was made before 19 October 2026. It may vouch for any name under .local and any\n"
                  "  private address, not only this hub, so a copy of its key could pose as the router or a printer too.\n"
                  "  If no device has installed it yet, replace it now: cd hub && npm run cert:new-authority (see CERTIFICATES.md).\n");
    }
    if (std::find(certs.covered.begin(), certs.covered.end(), HUB_NAME) != certs.covered.end()) public_origin = "https://" + HUB_NAME + ":" + std::to_string(port);
    // Where to go to trust it, and the fingerprint to check there, together (23). The trust page comes over a connection
    // that is not encrypted yet, so what it shows can be swapped on the way; what is printed here cannot.
    std::printf("To trust this hub on another device (once for each device):\n");
    if (!loopback(host)) {
      std::printf("  open http://%s:%d/trust\n", HUB_NAME.c_str(), port);
      for (const sys::LanAddress &a : sys::lan_addresses()) {
        char ip[INET_ADDRSTRLEN] = "";
        ::inet_ntop(AF_INET, &a.addr, ip, sizeof ip);
        std::printf("    (a device that cannot find that name: http://%s:%d/trust)\n", ip, port);
        break;
      }
    } else {
      std::printf("  (this hub answers this machine only: start it with --host 0.0.0.0 for other devices)\n");
    }
    std::printf("  and check that the page shows this fingerprint, the one printed here (SHA-256):\n    %s\n"
                "  If it does not, do not install it: someone on the network may be in between.\n"
                "  Without the network at all: copy %s to the device (AirDrop, a cable, a USB stick) and install it from there.\n",
                certs.ca_fingerprint.c_str(), certs.ca_path.c_str());
    if (make_cert) return 0;
    if (!tls.load(certs.cert_path, certs.key_path, err)) { std::fprintf(stderr, "TLS: %s\n", err.c_str()); return 1; }
    tls_on = true;
  } else if (!loopback(host)) {
    std::printf("WARNING: serving the network without encryption. Anyone on it can read and change what is sent.\n");
  }

  if (int bad = settle_folders(folder, www, workspaces)) return bad;
  if (port <= 0 || port > 65535) { std::fprintf(stderr, "bad port\n"); return 1; }

  detect_profile(forced);
  quota_bytes = (quota_mb >= 0 ? static_cast<unsigned long long>(quota_mb) : profile.quota_mb) << 20;
  CACHE = HOME_DIR + "/.hub-cache";
  if (is_dir(CACHE)) { unsigned long long freed = 0; remove_tree(CACHE, freed); } // lists left by an earlier run
  load_devices();
  std::printf("hubd: %s://%s:%d  (reading %s)\n", tls_on ? "https" : "http", host == "0.0.0.0" ? "localhost" : host.c_str(), port, ROOT.c_str());
  if (tls_on) std::printf("On this computer, open http://localhost:%d (no certificate needed).\n", port);
  if (!loopback(host)) std::printf("Every other device: %s (the same address on every device, whatever this machine's IP)\n",
                                   public_origin.empty() ? ("http://" + HUB_NAME + ":" + std::to_string(port)).c_str() : public_origin.c_str());
  std::printf("device: %s profile, %u cores, %llu MB memory; uploads up to %zu MB, %d connections at once\n", profile.name, device_cores, device_memory_mb, profile.max_upload >> 20, profile.max_conns);
  std::thread(watch_loop).detach();
  std::thread(index_loop).detach();   // the pass over what was there before the index (step 8)
  std::printf("folder: checked for changes every %d ms\n", profile.watch_ms);
  uint64_t disk_total = 0, disk_free = 0;
  if (fs::space(ROOT, disk_total, disk_free)) std::printf("disk: %llu MB free of %llu MB", static_cast<unsigned long long>(disk_free >> 20), static_cast<unsigned long long>(disk_total >> 20));
  else std::printf("disk: free space unknown");
  if (quota_bytes) std::printf("; the folder may hold up to %llu MB\n", quota_bytes >> 20);
  else std::printf("; the folder may fill it, less 16 MB\n");
  std::printf("%zu paired device%s%s\n", devices.size(), devices.size() == 1 ? "" : "s", pair_local ? "" : "; this machine's own browser needs no pairing");
  // With nobody paired yet, someone has to be let in: offer a code on the terminal.
  if (devices.empty() && (pair_local || !loopback(host))) { std::lock_guard<std::mutex> g(auth_lock); offer_code(true); }
  // Only a hub that other devices may reach is announced on the network.
  if (!loopback(host)) sys::announce(HUB_NAME, port, [](const string &what) { std::printf("name: %s\n", what.c_str()); std::fflush(stdout); });
  std::fflush(stdout);
  http::Options opt;
  opt.host = host;
  opt.port = port;
  COOKIE = "hub_device_" + std::to_string(port);
  opt.tls = tls_on ? &tls : nullptr;
  opt.max_conns = profile.max_conns;
  opt.keepalive_ms = profile.keepalive_ms;
  opt.piece = profile.piece;
  opt.busy = [](bool on) { if (on) serving++; else { serving--; served_at = steady_ms(); } };   // pass_wait gives way meanwhile
  return http::serve(opt, route);
}
