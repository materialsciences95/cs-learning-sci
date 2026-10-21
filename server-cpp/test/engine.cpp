// Which of the document engine's files the server serves (src/engine.hpp): only what its manifest lists, under the
// version it names, never its OCR part, and never a path the manifest could smuggle in.
//   build/engine-files [path/to/manifest.json]   (also checks the installed package's manifest, if there is one)
#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

#include "../src/engine.hpp"

static int checks = 0, failed = 0;
static void check(const std::string &what, bool ok) {
  checks++;
  if (!ok) { failed++; std::printf("FAIL %s\n", what.c_str()); }
}

int main(int argc, char **argv) {
  const engine::Manifest m = engine::parse(R"({"name": "marginalia-engine", "version": "0.2.0",
    "files": ["index.js", "worker.js", "ui.css", "wasm/marginalia_wasm_bg.wasm", "ocr.js", "wasm-ocr/marginalia_wasm.js",
              "../secret.js", "/etc/passwd.js", "a/b/c.js", "notes.md", "dist\\x.js", "", 7],
    "ocr": ["ocr.js", "wasm-ocr/marginalia_wasm.js"]})");
  check("version read", m.version == "0.2.0");
  check("a listed module", engine::file_for(m, "0.2.0/index.js") == "index.js");
  check("its WebAssembly", engine::file_for(m, "0.2.0/wasm/marginalia_wasm_bg.wasm") == "wasm/marginalia_wasm_bg.wasm");
  check("another version", engine::file_for(m, "0.1.0/index.js").empty());
  check("no version", engine::file_for(m, "index.js").empty());
  check("a version that starts the same", engine::file_for(m, "0.2.0.1/index.js").empty() && engine::file_for(m, "0.2/index.js").empty());
  check("the OCR part", engine::file_for(m, "0.2.0/ocr.js").empty() && engine::file_for(m, "0.2.0/wasm-ocr/marginalia_wasm.js").empty());
  check("not listed", engine::file_for(m, "0.2.0/node.js").empty() && engine::file_for(m, "0.2.0/manifest.json").empty());
  check("paths out are never listed", m.files.size() == 4);
  check("climbing out", engine::file_for(m, "0.2.0/../secret.js").empty() && engine::file_for(m, "0.2.0//etc/passwd.js").empty());
  check("types", std::string(engine::type_of("a.js")) == "text/javascript" && std::string(engine::type_of("u.css")) == "text/css" &&
                     std::string(engine::type_of("w/x.wasm")) == "application/wasm");
  check("another package's manifest", engine::parse(R"({"name": "x", "version": "1.0.0", "files": ["index.js"]})").version.empty());
  check("a version that is a path", engine::parse(R"({"name": "marginalia-engine", "version": "../..", "files": ["index.js"]})").version.empty());
  check("not JSON", engine::parse("{").version.empty());
  check("nothing listed, nothing served", engine::parse(R"({"name": "marginalia-engine", "version": "1.0.0", "files": []})").version.empty());
  check("an empty manifest serves nothing", engine::file_for(engine::Manifest{}, "/index.js").empty());

  // The installed package's own manifest: read, with the modules the reader imports and the workers they start.
  const std::string path = argc > 1 ? argv[1] : "../hub/node_modules/marginalia-engine/dist/manifest.json";
  std::ifstream in(path, std::ios::binary);
  if (in) {
    std::stringstream text;
    text << in.rdbuf();
    const engine::Manifest got = engine::parse(text.str());
    check("installed manifest read", !got.version.empty());
    for (const char *f : {"index.js", "worker.js", "html.js", "anchor.js", "selection.js", "themes.js", "recolor-worker.js", "ui.css", "wasm/marginalia_wasm_bg.wasm"})
      check(std::string("installed: ") + f, engine::file_for(got, got.version + "/" + f) == f);
    for (const std::string &f : got.files) check("installed, not OCR: " + f, f.rfind("wasm-ocr/", 0) != 0 && f != "ocr-worker.js");
  }
  if (failed) std::printf("%d of %d engine file checks FAILED\n", failed, checks);
  else std::printf("engine files: %d checks ok%s\n", checks, in ? "" : " (no installed package to check as well)");
  return failed ? 1 : 0;
}
