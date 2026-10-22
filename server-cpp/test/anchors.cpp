// The server's anchors (the document engine's marginalia-anchor.hpp, as installed) against the engine's cases (anchor-vectors.json):
// the same folding and hashing, and the same blocks read from HTML and Markdown sources. The header and the cases
// both come from the installed package; the engine checks them itself too (app/scripts/anchor-hpp-test.mjs), and this
// is the check that the version installed here, as this server compiles it, still gives them.
//   build/anchors [path/to/anchor-vectors.json]     (default: the installed package's, ../hub/node_modules/…)
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

#include "marginalia-anchor.hpp"
#include "../vendor/cJSON.h"

static int checks = 0, failed = 0;
static void check(const std::string &what, bool ok, const std::string &detail = "") {
  checks++;
  if (!ok) { failed++; std::printf("FAIL %s %s\n", what.c_str(), detail.c_str()); }
}
static std::string str(const cJSON *o, const char *k) {
  const cJSON *v = cJSON_GetObjectItemCaseSensitive(o, k);
  return cJSON_IsString(v) ? v->valuestring : "";
}
static std::vector<std::string> strings(const cJSON *o, const char *k) {
  std::vector<std::string> out;
  const cJSON *a = cJSON_GetObjectItemCaseSensitive(o, k), *e = nullptr;
  cJSON_ArrayForEach(e, a) out.push_back(cJSON_IsString(e) ? e->valuestring : "");
  return out;
}
static std::string joined(const std::vector<std::string> &v) {
  std::string s;
  for (const auto &x : v) s += "[" + x + "]";
  return s;
}

int main(int argc, char **argv) {
  const std::string path = argc > 1 ? argv[1] : "../hub/node_modules/marginalia-engine/dist/anchor-vectors.json";
  std::ifstream in(path, std::ios::binary);
  if (!in) {
    std::printf("anchors: skipped (no %s: run npm install in hub/)\n", path.c_str());
    return 0;
  }
  std::stringstream text;
  text << in.rdbuf();
  cJSON *v = cJSON_Parse(text.str().c_str());
  if (!v) { std::printf("anchors: %s is not JSON\n", path.c_str()); return 1; }

  const cJSON *c = nullptr;
  cJSON_ArrayForEach(c, cJSON_GetObjectItemCaseSensitive(v, "fold")) {
    const std::string t = str(c, "text"), folded = anchor::fold(t);
    check("fold " + t, folded == str(c, "folded"), folded);
    check("hash " + t, anchor::hash(str(c, "folded")) == str(c, "hash"), anchor::hash(str(c, "folded")));
  }
  for (const char *kind : {"html", "markdown"}) {
    cJSON_ArrayForEach(c, cJSON_GetObjectItemCaseSensitive(v, kind)) {
      const std::string name = std::string(kind) + " " + str(c, "name"), src = str(c, "src");
      const std::vector<std::string> want = strings(c, "blocks"), hashes = strings(c, "hashes");
      const std::vector<std::string> got = std::string(kind) == "html" ? anchor::html_blocks(src) : anchor::markdown_blocks(src);
      check(name + ": blocks", got == want, joined(got) + " want " + joined(want));
      for (size_t i = 0; i < got.size() && i < hashes.size(); i++) {
        const std::string f = anchor::fold(got[i]);
        check(name + ": hash of block " + std::to_string(i), (f.empty() ? "" : anchor::hash(f)) == hashes[i]);
      }
    }
  }
  cJSON_Delete(v);
  if (failed) std::printf("%d of %d anchor checks FAILED\n", failed, checks);
  else std::printf("anchors: %d checks ok (the server's, against the engine's cases)\n", checks);
  return failed ? 1 : 0;
}
