// The document engine's files, as its package lists them (marginalia-engine's dist/manifest.json):
//
//   { "name": "marginalia-engine", "version": "0.2.0", "files": ["anchor.js", …, "wasm/marginalia_wasm_bg.wasm"],
//     "ocr": ["ocr.js", …] }
//
// The reader loads them from /vendor/marginalia/<version>/<file>, the version read from the manifest itself
// (/vendor/marginalia/manifest.json). A path that names the version makes each version's files a set of their own: the
// service worker keeps them by path, so it can never pair one version's worker with another's WebAssembly, and the list
// of what is served comes from the package rather than from a copy here that goes stale when the engine adds a module.
// The OCR part is not served (its models are not in the package), nor the type declarations, the Node entry or the docs.
#pragma once

#include <cctype>
#include <set>
#include <string>

#include "../vendor/cJSON.h"

namespace engine {

struct Manifest {
  std::string version;          // "" when there is no usable manifest: nothing is served
  std::set<std::string> files;  // what a browser may load, OCR left out
};

// A version as it may appear in a path: digits, letters, '.', '-' and '+', at most 40 characters, not "." or "..".
inline bool plain_version(const std::string &v) {
  if (v.empty() || v.size() > 40 || v == "." || v == "..") return false;
  for (unsigned char c : v)
    if (!(std::isalnum(c) || c == '.' || c == '-' || c == '+')) return false;
  return true;
}

// A file as it may appear in the manifest: a relative path of plain names (letters, digits, '.', '-', '_'), at most two
// deep, ending in .js, .css or .wasm. Anything else in the list is ignored, so a manifest can never open another path.
inline bool plain_file(const std::string &f) {
  if (f.empty() || f.size() > 120 || f.front() == '/' || f.find("..") != std::string::npos) return false;
  int slashes = 0;
  for (unsigned char c : f) {
    if (c == '/') { if (++slashes > 1) return false; }
    else if (!(std::isalnum(c) || c == '.' || c == '-' || c == '_')) return false;
  }
  auto ends = [&](const char *s) { const std::string e(s); return f.size() > e.size() && f.compare(f.size() - e.size(), e.size(), e) == 0; };
  return ends(".js") || ends(".css") || ends(".wasm");
}

// The manifest of the package named `want`: the document engine's, or Devbox's (served the same way: /vendor/devbox/,
// its manifest { "name": "devbox", "version", "files", "runners" }; see hub.cpp). A manifest naming another package
// serves nothing.
inline Manifest parse(const std::string &text, const char *want = "marginalia-engine") {
  Manifest m;
  cJSON *root = cJSON_Parse(text.c_str());
  if (!root) return m;
  const cJSON *name = cJSON_GetObjectItemCaseSensitive(root, "name"), *version = cJSON_GetObjectItemCaseSensitive(root, "version");
  const cJSON *files = cJSON_GetObjectItemCaseSensitive(root, "files"), *ocr = cJSON_GetObjectItemCaseSensitive(root, "ocr");
  if (cJSON_IsString(name) && std::string(name->valuestring) == want && cJSON_IsString(version) && plain_version(version->valuestring) &&
      cJSON_IsArray(files)) {
    std::set<std::string> skip;
    const cJSON *f = nullptr;
    if (cJSON_IsArray(ocr)) cJSON_ArrayForEach(f, ocr) if (cJSON_IsString(f)) skip.insert(f->valuestring);
    cJSON_ArrayForEach(f, files) if (cJSON_IsString(f) && plain_file(f->valuestring) && !skip.count(f->valuestring)) m.files.insert(f->valuestring);
    if (!m.files.empty()) m.version = version->valuestring;
  }
  cJSON_Delete(root);
  return m;
}

// The file of the package that `rest` (what follows /vendor/marginalia/) names: "" unless it is "<version>/<file>" for
// this manifest's version and one of its files.
inline std::string file_for(const Manifest &m, const std::string &rest) {
  const size_t slash = rest.find('/');
  if (m.version.empty() || slash == std::string::npos || rest.compare(0, slash, m.version) != 0 || slash != m.version.size()) return "";
  const std::string name = rest.substr(slash + 1);
  return m.files.count(name) ? name : "";
}

inline const char *type_of(const std::string &file) {
  const size_t dot = file.rfind('.');
  const std::string ext = dot == std::string::npos ? "" : file.substr(dot);
  return ext == ".js" ? "text/javascript" : ext == ".css" ? "text/css" : "application/wasm";
}

}  // namespace engine
