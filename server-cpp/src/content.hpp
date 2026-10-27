// A handoff carries this catalogue, not the document bytes. Only an exact expected
// version may fill a missing path. No client may invent a path or replace a file.
#pragma once
static const char *CONTENT = ".hub-content.json";
// Held around reading and rewriting the catalogue and installing a recovered file; taken before store_lock.
static std::mutex content_lock;
static cJSON *content_catalogue() {
  const string path = ROOT + "/" + CONTENT;
  if (!is_file(path)) return cJSON_CreateObject();
  string text;
  uint64_t size = 0;
  cJSON *out = nullptr;
  if (within(path) && fs::file_size(path, size) && size <= (32u << 20) && read_file(path, text)) out = cJSON_Parse(text.c_str());
  const cJSON *version = cJSON_GetObjectItemCaseSensitive(out, "version");
  if (!cJSON_IsObject(out) || !cJSON_IsNumber(version) || version->valueint != 1 ||
      !cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(out, "files")) || !cJSON_IsArray(cJSON_GetObjectItemCaseSensitive(out, "docs"))) {
    cJSON_Delete(out); out = cJSON_CreateObject(); cJSON_AddBoolToObject(out, "damaged", true);
  }
  return out;
}
static bool content_path(const string &path) {
  Strings parts;
  return path.size() < 4096 && clean_parts(path, parts, true) && join(parts) == path && lower(parts[0]) != "notes" &&
         path != "hub.json" && !in_page_folder(ROOT + "/" + path);
}
static bool content_entry(const cJSON *f) {
  const string hash = str_of(f, "sha256");
  const cJSON *n = cJSON_GetObjectItemCaseSensitive(f, "size");
  return content_path(str_of(f, "path")) && hash.size() == 64 &&
    std::all_of(hash.begin(), hash.end(), [](char ch) { return (ch >= '0' && ch <= '9') || (ch >= 'a' && ch <= 'f'); }) &&
    cJSON_IsNumber(n) && n->valuedouble >= 0 && n->valuedouble <= 9007199254740991.0 && std::floor(n->valuedouble) == n->valuedouble;
}
static uint64_t content_size(const cJSON *f) { return static_cast<uint64_t>(cJSON_GetObjectItemCaseSensitive(f, "size")->valuedouble); }
static string content_hash(const string &abs) {
  struct stat st;
  if (::stat(abs.c_str(), &st) != 0 || !S_ISREG(st.st_mode)) return "";
  { std::lock_guard<std::mutex> g(prints_lock); prints.erase(abs); }
  return file_sha256(abs, static_cast<uint64_t>(st.st_size), static_cast<long long>(st.st_mtime));
}
static bool content_here(const cJSON *f) {
  const string abs = ROOT + "/" + str_of(f, "path");
  uint64_t size = 0;
  return inside(abs) && fs::file_size(abs, size) && size == content_size(f) && content_hash(abs) == str_of(f, "sha256");
}
static bool content_forget(cJSON *catalogue, const string &path) {
  cJSON *files = cJSON_GetObjectItemCaseSensitive(catalogue, "files");
  bool found = false;
  Strings partials;
  for (int i = cJSON_GetArraySize(files) - 1; i >= 0; --i) {
    const string p = str_of(cJSON_GetArrayItem(files, i), "path");
    if (p == path || starts_with(p, path + "/")) {
      partials.push_back(ROOT + "/.hub-content-parts/" + secure::sha256_hex(p + str_of(cJSON_GetArrayItem(files, i), "sha256")));
      cJSON_DeleteItemFromArray(files, i); found = true;
    }
  }
  if (found && !write_json(ROOT + "/" + CONTENT, catalogue)) return false;
  for (const string &part : partials) {
    uint64_t bytes = 0;
    if (within(part) && fs::file_size(part, bytes) && ::unlink(part.c_str()) == 0) changed(part, -static_cast<long long>(bytes));
  }
  return true;
}
static void pending_docs(Sink &out, bool &first) {
  Json catalogue(content_catalogue());
  std::set<string> missing_files;
  const cJSON *d, *f;
  cJSON_ArrayForEach(f, cJSON_GetObjectItemCaseSensitive(catalogue.p, "files")) {
    if (content_entry(f) && !is_file(ROOT + "/" + str_of(f, "path"))) missing_files.insert(str_of(f, "path"));
  }
  cJSON_ArrayForEach(d, cJSON_GetObjectItemCaseSensitive(catalogue.p, "docs")) {
    const string path = str_of(d, "path");
    if (!content_path(path)) continue;
    bool missing = missing_files.count(path) != 0;
    for (string parent = dirname_of(path); !missing && !parent.empty(); parent = dirname_of(parent)) missing = missing_files.count(parent) != 0;
    if (!missing) continue;
    Json copy(cJSON_Duplicate(d, true));
    cJSON_DeleteItemFromObjectCaseSensitive(copy.p, "unavailable");
    cJSON_AddBoolToObject(copy.p, "unavailable", true);
    if (!first) out.put(",");
    first = false;
    out.put(dump(copy.p).c_str());
  }
}
static bool content_waiting(const string &path) {
  // Asked on every read: a file that is here (or the book a page is in) waits for nothing, and the catalogue,
  // up to 32 MB, is not parsed for it.
  for (string at = path; !at.empty(); at = dirname_of(at)) if (is_file(ROOT + "/" + at)) return false;
  if (!is_file(ROOT + "/" + CONTENT)) return false;
  Json catalogue(content_catalogue());
  const cJSON *f;
  cJSON_ArrayForEach(f, cJSON_GetObjectItemCaseSensitive(catalogue.p, "files")) {
    if (!content_entry(f)) continue;
    const string p = str_of(f, "path");
    if ((path == p || starts_with(path, p + "/")) && !is_file(ROOT + "/" + p)) return true;
  }
  return false;
}
static bool cancel_content(const string &path) {
  Json catalogue(content_catalogue());
  return content_forget(catalogue.p, path);
}
static bool export_content_files(const string &dir, const string &rel, cJSON *files, const Strings &ignore, int depth = 0) {
  if (depth > profile.max_depth) return false;
  bool ok = true;
  if (!fs::each(dir, [&](const fs::Entry &e) {
    const string p = rel.empty() ? e.name : rel + "/" + e.name, abs = dir + "/" + e.name;
    if (e.name[0] == '.' || lower(e.name) == "node_modules" || lower(e.name) == "notes" || p == "hub.json" || in_page_folder(abs) || matches(p, ignore) || !inside(abs)) return;
    // A symlink cycle never becomes an unbounded walk.
    string real;
    if (!sys::final_path(abs, real)) { ok = false; return; }
    if (e.dir) { if (!export_content_files(abs, p, files, ignore, depth + 1)) ok = false; return; }
    if (!content_path(p) || cJSON_GetArraySize(files) >= 100000) { ok = false; return; }
    const string hash = content_hash(abs);
    if (hash.empty()) { ok = false; return; }
    cJSON *f = cJSON_CreateObject();
    cJSON_AddStringToObject(f, "path", p.c_str());
    cJSON_AddNumberToObject(f, "size", static_cast<double>(e.size));
    cJSON_AddStringToObject(f, "sha256", hash.c_str());
    cJSON_AddItemToArray(files, f);
  })) ok = false;
  return ok;
}
static int export_content() {
  Json out(cJSON_CreateObject()), old(content_catalogue());
  if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(old.p, "damaged"))) { std::fprintf(stderr, "the existing content catalogue is damaged; repair it before handing off\n"); return 1; }
  cJSON_AddNumberToObject(out.p, "version", 1);
  cJSON_AddStringToObject(out.p, "root", logical_root(ROOT).c_str());
  cJSON *sources = cJSON_AddArrayToObject(out.p, "sourceFolders");
  std::set<string> source_names;
  for (const string &name : portable_sources(ROOT)) source_names.insert(name);
  for (const Served &f : served_here()) source_names.insert(f.name);
  for (const string &name : source_names) cJSON_AddItemToArray(sources, cJSON_CreateString(name.c_str()));
  cJSON *files = cJSON_AddArrayToObject(out.p, "files");
  Json cfg(read_config());
  if (!export_content_files(ROOT, "", files, list_of(cfg.p, "ignore"))) { std::fprintf(stderr, "could not catalogue all content (unreadable file or link cycle)\n"); return 1; }
  const cJSON *f;
  cJSON_ArrayForEach(f, cJSON_GetObjectItemCaseSensitive(old.p, "files")) {
    if (!content_entry(f)) continue;
    bool found = false;
    const cJSON *now;
    cJSON_ArrayForEach(now, files) if (str_of(now, "path") == str_of(f, "path")) { found = true; break; }
    if (!found) cJSON_AddItemToArray(files, cJSON_Duplicate(f, true));
  }
  string docs;
  Sink sink; sink.mem = &docs; make_list(sink);
  cJSON_AddItemToObject(out.p, "docs", cJSON_Parse(docs.c_str()));
  const string text = dump(out.p);
  if (text.size() > (32u << 20)) { std::fprintf(stderr, "content catalogue exceeds 32 MB\n"); return 1; }
  std::printf("%s\n", text.c_str());
  return 0;
}
static http::Response content_response(http::Request &req) {
  // Drain bounded rejected chunks before replying, so HTTP clients receive the
  // offset/conflict response instead of a connection reset while still sending.
  struct Drain { http::Request &req; ~Drain() { if (req.body_left <= (4u << 20)) req.discard_body(4u << 20); } } drain{req};
  std::lock_guard<std::mutex> cl(content_lock);
  Json catalogue(content_catalogue());
  if (cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(catalogue.p, "damaged"))) return http::error(500, "the content catalogue is damaged; restore its metadata from the handoff");
  cJSON *files = cJSON_GetObjectItemCaseSensitive(catalogue.p, "files");
  if (req.method == "GET") {
    Json out(cJSON_CreateObject());
    cJSON_AddStringToObject(out.p, "root", logical_root(ROOT).c_str());
    cJSON *missing = cJSON_AddArrayToObject(out.p, "files");
    bool pruned = false;
    for (int i = cJSON_GetArraySize(files) - 1; i >= 0; --i) {
      const cJSON *f = cJSON_GetArrayItem(files, i);
      if (!content_entry(f)) continue;
      if (content_here(f)) { cJSON_DeleteItemFromArray(files, i); pruned = true; continue; }
      cJSON *copy = cJSON_Duplicate(f, true);
      const string abs = ROOT + "/" + str_of(f, "path");
      cJSON_AddBoolToObject(copy, "conflict", is_file(abs) || is_dir(abs) || !within(abs));
      cJSON_AddItemToArray(missing, copy);
    }
    if (pruned && !write_json(ROOT + "/" + CONTENT, catalogue.p)) return http::error(500, "could not save content catalogue");
    cJSON_AddNumberToObject(out.p, "chunkSize", 4u << 20);
    return json_response(out.p);
  }
  const auto q = req.query.find("path");
  if (q == req.query.end() || !content_path(q->second)) return http::error(400, "bad content path");
  const string path = q->second, abs = ROOT + "/" + path;
  if (req.method == "DELETE") {
    if (!content_forget(catalogue.p, path)) return http::error(500, "could not save content catalogue");
    touch_tree();
    return http::error(200, "content recovery cancelled; local files were left alone");
  }
  if (req.method != "POST") return http::error(405, "method not allowed");
  cJSON *f = nullptr;
  for (int i = 0; i < cJSON_GetArraySize(files); ++i) {
    cJSON *item = cJSON_GetArrayItem(files, i);
    if (str_of(item, "path") == path && content_entry(item)) { f = item; break; }
  }
  const auto hash = req.query.find("sha256"), off = req.query.find("offset");
  if (!f || hash == req.query.end() || hash->second != str_of(f, "sha256")) return http::error(409, "this version is not requested");
  if (!within(abs) || is_file(abs) || is_dir(abs) || sys::is_link(abs)) return http::error(409, "a local file already occupies this path");
  if (req.content_length > (4u << 20)) return http::error(413, "content chunk exceeds 4 MB");
  if (off == req.query.end() || off->second.empty() || off->second.size() > 16 || !std::all_of(off->second.begin(), off->second.end(), [](unsigned char c) { return std::isdigit(c); })) return http::error(400, "offset required");
  const uint64_t offset = std::stoull(off->second), size = content_size(f);
  const string staging = ROOT + "/.hub-content-parts", part = staging + "/" + secure::sha256_hex(path + hash->second), chunk = part + ".chunk";
  if (!within(staging) || !within(part) || !within(chunk)) return http::error(400, "bad staging path");
  make_dirs(staging);
  uint64_t received = 0;
  fs::file_size(part, received);
  auto progress = [&](int status) {
    Json out(cJSON_CreateObject());
    cJSON_AddNumberToObject(out.p, "offset", static_cast<double>(received));
    cJSON_AddBoolToObject(out.p, "saved", received == size);
    return json_response(out.p, status);
  };
  if (offset != received) return progress(409);
  if (received > size || req.content_length > size - received) return http::error(400, "content size mismatch");
  if (!room_in(ROOT, req.content_length * 2)) return http::error(507, "storage is full");
  if (int bad = req.save_body(chunk, 4u << 20, profile.piece)) return body_error(bad);
  FILE *dest = std::fopen(part.c_str(), "ab"), *src = std::fopen(chunk.c_str(), "rb");
  bool ok = dest && src;
  if (ok) { char buf[65536]; size_t n; while ((n = std::fread(buf, 1, sizeof buf, src)) > 0) if (std::fwrite(buf, 1, n, dest) != n) { ok = false; break; } if (std::ferror(src)) ok = false; }
  if (src) std::fclose(src);
  if (dest && std::fclose(dest) != 0) ok = false;
  ::unlink(chunk.c_str());
  if (!ok) { ::unlink(part.c_str()); return http::error(507, "could not store content chunk"); }
  received += req.content_length;
  changed(part, static_cast<long long>(req.content_length));
  if (received < size) return progress(200);
  if (content_hash(part) != hash->second) { ::unlink(part.c_str()); changed(part, -static_cast<long long>(received)); return http::error(422, "content checksum mismatch"); }
  // Install without replacing any file, then retire the request. A crash between
  // the two is reconciled by GET; it never permits overwriting existing bytes.
  make_dirs(dirname_of(abs));
  if (!within(abs) || is_file(abs) || is_dir(abs) || !sys::install_new_file(part, abs)) return http::error(409, "could not install content without replacing a local file");
  if (!content_forget(catalogue.p, path)) return http::error(500, "could not save content catalogue");
  changed(abs, 0);   // bytes already counted while receiving the part
  touch_tree();
  return progress(200);
}
