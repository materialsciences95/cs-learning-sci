// A Word document (.docx), made into a page the reader shows as it shows its own documents (1 December 2026, asked:
// "Can this read docx? I want to build that support, same as any other type of finished doc").
//
// A .docx is a zip of XML files ("WordprocessingML"):
//
//   word/document.xml           the text: paragraphs (<w:p>) of runs (<w:r>) of text (<w:t>), tables (<w:tbl>)
//   word/styles.xml             what each paragraph style is ("heading 1", "Quote"), so headings are found by
//                               their style's name or outline level whatever language the style ids are in
//   word/numbering.xml          which numbered paragraphs are bullets and which are numbers
//   word/_rels/document.xml.rels where a link leads and which file a picture is
//   word/footnotes.xml, word/endnotes.xml
//   word/media/…                the pictures
//
// What comes out is plain HTML, one block to a line (a line is what search counts): headings, paragraphs, quotes,
// lists (nested, numbered or not), tables (with cells joined across and down), bold, italic, underline, struck
// through, raised and lowered text, links to web and mail addresses, pictures, footnotes and endnotes gathered under
// the text. Nothing else: no styles, colours, fonts or sizes, which the reader's own take the place of, as for a book.
// A picture is written as "<name>.docx/word/media/<file>", beside the document: the server sends it from inside the
// zip (/raw/, `in_word` in hub.cpp), and the reader keeps it with the document as it keeps a markdown file's pictures.
// Not shown: text boxes and shapes, charts, equations as more than their words, comments, and pictures in a format a
// browser does not draw (EMF, WMF, TIFF; a line says one was left out). Changes tracked and not accepted are shown as
// the document would be with them accepted: insertions in, deletions out.
//
// As epub.hpp does, the XML is not parsed into a tree: the tags are taken as they go by (next_tag), so what is held
// is the file's text and what is written out, never a tree several times the file's size.
#pragma once

#include <algorithm>
#include <cctype>
#include <map>
#include <string>
#include <vector>

#include "epub.hpp"   // next_tag, attr, resolve
#include "zip.hpp"

namespace docx {

using std::string;

// The value of an attribute by its name without its prefix ("val" finds w:val), entities undone; "" when not there.
inline string val(const string &attrs, const string &local) {
  for (size_t at = attrs.find(local + "="); at != string::npos; at = attrs.find(local + "=", at + 1)) {
    size_t s = at;
    if (s > 0 && attrs[s - 1] == ':') { while (s > 0 && !std::isspace(static_cast<unsigned char>(attrs[s - 1]))) s--; }
    else if (s > 0 && !std::isspace(static_cast<unsigned char>(attrs[s - 1]))) continue;   // the end of a longer name
    return epub::attr(" " + attrs.substr(s), attrs.substr(s, at + local.size() - s));
  }
  return "";
}
inline bool self_closed(const epub::Tag &t) { return !t.attrs.empty() && t.attrs.back() == '/'; }
// A switch such as <w:b/>, <w:b w:val="1"/>, <w:b w:val="false"/>: whether it is on.
inline bool on(const epub::Tag &t) { const string v = val(t.attrs, "val"); return v.empty() || (v != "0" && v != "false" && v != "off" && v != "none"); }

// Text for HTML: entities undone, then <, > and & written as entities again; control characters (a line break in the
// XML's text) made spaces, so one block stays one line.
inline void put_text(string &out, const string &raw) {
  string plain;
  for (size_t k = 0; k < raw.size();) {
    if (raw[k] == '&') { const size_t took = anchor::entity(raw, k, plain); if (took) { k += took; continue; } }
    plain += raw[k++];
  }
  for (char c : plain) {
    const unsigned char u = static_cast<unsigned char>(c);
    if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '&') out += "&amp;";
    else if (u < 0x20 || u == 0x7f) out += ' ';
    else out += c;
  }
}
inline string attr_text(const string &s) {
  string out;
  put_text(out, s);
  string q;
  for (char c : out) { if (c == '"') q += "&quot;"; else q += c; }
  return q;
}
// A path as an address: each byte that is not a letter, a digit, "-._~" or "/" written as %XX.
inline string url_path(const string &p) {
  static const char *hex = "0123456789ABCDEF";
  string out;
  for (unsigned char c : p) {
    if (std::isalnum(c) || c == '-' || c == '.' || c == '_' || c == '~' || c == '/') out += static_cast<char>(c);
    else { out += '%'; out += hex[c >> 4]; out += hex[c & 15]; }
  }
  return out;
}
// A whole number written at the start of `s` (up to six digits), or `none` when it does not start with one. Never throws.
inline int number(const string &s, int none = -1) {
  size_t k = 0;
  int n = 0;
  for (; k < s.size() && k < 6 && std::isdigit(static_cast<unsigned char>(s[k])); k++) n = n * 10 + (s[k] - '0');
  return k ? n : none;
}
inline string lower(string s) { for (char &c : s) c = static_cast<char>(std::tolower(static_cast<unsigned char>(c))); return s; }

struct Style {
  string name, based_on, num_id, ilvl;
  int outline = -1;          // w:outlineLvl, 0 for the first level
  bool bold = false, italic = false;
};
struct Level { string fmt = "decimal"; int start = 1; };
struct Rel { string target; bool external = false; };

struct Doc {
  const string &file;
  const std::vector<zip::Entry> &entries;
  size_t max;
  string prefix;                          // the document's file name as an address, for its pictures
  std::map<string, Style> styles;         // by style id
  std::map<string, std::map<int, Level>> abstract;   // abstractNumId -> level -> how it is numbered
  std::map<string, string> nums;          // numId -> abstractNumId
  std::map<string, std::map<int, int>> starts;       // numId -> level -> its own start (lvlOverride)
  std::map<string, Rel> rels;             // the part being written's relationships
  string part = "word/document.xml";
  std::map<string, string> notes[2];      // footnotes, endnotes: id -> its HTML
  std::vector<std::pair<int, string>> cited;   // in the order they are referred to: (0 footnote | 1 endnote, id)
  std::map<std::pair<int, int>, int> counted;  // (numId as a number's place in `nums`, level) -> items so far
  int depth = 0;                          // tables inside tables
  int inline_depth = 0;                   // links and paragraphs inside runs: a file made to nest them without end is not followed down
  Doc(const string &f, const std::vector<zip::Entry> &e, size_t m) : file(f), entries(e), max(m) {}
  bool load(const string &name, string &out) const { const zip::Entry *e = zip::find(entries, name); return e && zip::read(file, *e, out, max) == 0; }
};

// ---- the small files ----------------------------------------------------------------------------------------------
inline void read_rels(Doc &d, const string &part) {
  d.rels.clear();
  const size_t slash = part.rfind('/');
  const string dir = slash == string::npos ? "" : part.substr(0, slash + 1), rels = dir + "_rels/" + part.substr(slash + 1) + ".rels";
  string xml;
  if (!d.load(rels, xml)) return;
  epub::Tag t;
  for (size_t at = 0; epub::next_tag(xml, at, t); at = t.end) {
    if (t.closing || t.name != "Relationship") continue;
    Rel r;
    r.external = lower(epub::attr(t.attrs, "TargetMode")) == "external";
    const string target = epub::attr(t.attrs, "Target");
    r.target = r.external ? target : epub::resolve(part, target);
    d.rels[epub::attr(t.attrs, "Id")] = r;
  }
}
inline void read_styles(Doc &d) {
  string xml;
  if (!d.load("word/styles.xml", xml)) return;
  epub::Tag t;
  Style *s = nullptr;
  bool in_num = false;
  for (size_t at = 0; epub::next_tag(xml, at, t); at = t.end) {
    if (t.name == "style") { s = t.closing ? nullptr : &d.styles[val(t.attrs, "styleId")]; continue; }
    if (!s || t.closing) { if (t.name == "numPr") in_num = false; continue; }
    if (t.name == "name") s->name = lower(val(t.attrs, "val"));
    else if (t.name == "basedOn") s->based_on = val(t.attrs, "val");
    else if (t.name == "outlineLvl") s->outline = number(val(t.attrs, "val"));
    else if (t.name == "numPr") in_num = !self_closed(t);
    else if (in_num && t.name == "numId") s->num_id = val(t.attrs, "val");
    else if (in_num && t.name == "ilvl") s->ilvl = val(t.attrs, "val");
    else if (t.name == "b") s->bold = on(t);
    else if (t.name == "i") s->italic = on(t);
  }
}
inline void read_numbering(Doc &d) {
  string xml;
  if (!d.load("word/numbering.xml", xml)) return;
  epub::Tag t;
  string abs, num;
  int lvl = -1;
  for (size_t at = 0; epub::next_tag(xml, at, t); at = t.end) {
    if (t.closing) { if (t.name == "abstractNum") abs.clear(); else if (t.name == "num") num.clear(); else if (t.name == "lvl" || t.name == "lvlOverride") lvl = -1; continue; }
    const string v = val(t.attrs, t.name == "abstractNum" ? "abstractNumId" : t.name == "num" ? "numId" : t.name == "lvl" || t.name == "lvlOverride" ? "ilvl" : "val");
    const int n = number(v);
    if (t.name == "abstractNum") abs = v;
    else if (t.name == "num") num = v;
    else if (t.name == "lvl" || t.name == "lvlOverride") lvl = n;
    else if (t.name == "abstractNumId" && !num.empty()) d.nums[num] = v;
    else if (lvl >= 0 && lvl < 9 && !abs.empty() && t.name == "numFmt") d.abstract[abs][lvl].fmt = v;
    else if (lvl >= 0 && lvl < 9 && !abs.empty() && t.name == "start" && n >= 0) d.abstract[abs][lvl].start = n;
    else if (lvl >= 0 && lvl < 9 && !num.empty() && t.name == "startOverride" && n >= 0) d.starts[num][lvl] = n;
  }
}

// ---- what a paragraph is --------------------------------------------------------------------------------------------
// 1 to 6 for a heading; 0 for a paragraph; -1 a quote; -2 a subtitle. By the style's name first ("heading 2",
// "title"), else its outline level, following the styles it is based on.
inline int kind_of(const Doc &d, const string &style_id, int outline) {
  if (outline >= 0 && outline < 6) return outline + 1;
  string id = style_id;
  for (int k = 0; k < 12 && !id.empty(); k++) {
    const auto it = d.styles.find(id);
    if (it == d.styles.end()) break;
    const Style &s = it->second;
    if (s.name == "title") return 1;
    if (s.name == "subtitle") return -2;
    if (s.name == "quote" || s.name == "intense quote" || s.name == "block text") return -1;
    if (s.name.size() == 9 && s.name.compare(0, 8, "heading ") == 0 && s.name[8] >= '1' && s.name[8] <= '9') return std::min(6, s.name[8] - '0');
    if (s.outline >= 0 && s.outline < 9) return s.outline < 6 ? s.outline + 1 : 0;
    id = s.based_on;
  }
  return 0;
}
// The list a paragraph's style puts it in, when the paragraph does not say.
inline void style_list(const Doc &d, const string &style_id, string &num, string &ilvl) {
  string id = style_id;
  for (int k = 0; k < 12 && !id.empty(); k++) {
    const auto it = d.styles.find(id);
    if (it == d.styles.end()) return;
    if (num.empty() && !it->second.num_id.empty()) num = it->second.num_id;
    if (ilvl.empty() && !it->second.ilvl.empty()) ilvl = it->second.ilvl;
    id = it->second.based_on;
  }
}

// ---- the text ---------------------------------------------------------------------------------------------------------
struct Cursor {
  const string &xml;
  size_t at = 0;
  bool next(epub::Tag &t) { if (!epub::next_tag(xml, at, t)) { at = xml.size(); return false; } at = t.end; return true; }
  // Past the end of the element just opened (named `name`), however deep the same name goes inside it.
  void skip(const string &name) {
    epub::Tag t;
    for (int depth = 1; depth > 0 && next(t);) {
      if (t.name != name) continue;
      if (t.closing) depth--; else if (!self_closed(t)) depth++;
    }
  }
  // The raw text up to the closing tag of `name` (as in <w:t>…</w:t>).
  string text_to(const string &name) {
    const size_t from = at;
    epub::Tag t;
    while (next(t)) if (t.closing && t.name == name) return xml.substr(from, xml.rfind('<', t.end - 1) - from);
    return "";
  }
};

// How a run of text looks, as tags opened and closed around it.
struct Look {
  bool b = false, i = false, u = false, s = false, sup = false, sub = false;
  bool operator==(const Look &o) const { return b == o.b && i == o.i && u == o.u && s == o.s && sup == o.sup && sub == o.sub; }
  bool plain() const { return !(b || i || u || s || sup || sub); }
};
struct Line {   // what is being written into one block
  string html;
  Look open;   // the look of the tags open now
  bool words = false;   // anything shown: text, a picture
  void close() {
    if (open.sub) html += "</sub>";
    if (open.sup) html += "</sup>";
    if (open.s) html += "</s>";
    if (open.u) html += "</u>";
    if (open.i) html += "</em>";
    if (open.b) html += "</strong>";
    open = Look();
  }
  void look(const Look &l) {
    if (l == open) return;
    close();
    if (l.b) html += "<strong>";
    if (l.i) html += "<em>";
    if (l.u) html += "<u>";
    if (l.s) html += "<s>";
    if (l.sup) html += "<sup>";
    if (l.sub) html += "<sub>";
    open = l;
  }
};

inline void block_until(Doc &d, Cursor &c, const string &close, string &out);

// A picture, from a <w:drawing> or a <w:pict>: the first picture file it names, with the words given for it.
inline void picture(Doc &d, Cursor &c, const string &name, Line &line) {
  epub::Tag t;
  string id, alt;
  for (int depth = 1; depth > 0 && c.next(t);) {
    if (t.name == name) { if (t.closing) depth--; else if (!self_closed(t)) depth++; continue; }
    if (t.closing) continue;
    if (t.name == "blip" && id.empty()) id = val(t.attrs, "embed");
    else if (t.name == "imagedata" && id.empty()) id = val(t.attrs, "id");
    else if (t.name == "docPr" && alt.empty()) { alt = val(t.attrs, "descr"); if (alt.empty()) alt = val(t.attrs, "title"); }
  }
  const auto it = d.rels.find(id);
  if (id.empty() || it == d.rels.end() || it->second.external || it->second.target.empty()) return;
  const string &target = it->second.target, ext = lower(target.substr(target.rfind('.') == string::npos ? target.size() : target.rfind('.')));
  line.close();
  if (ext == ".png" || ext == ".jpg" || ext == ".jpeg" || ext == ".gif" || ext == ".webp" || ext == ".svg") {
    line.html += "<img src=\"" + d.prefix + "/" + url_path(target) + "\" alt=\"" + attr_text(alt) + "\">";
  } else {
    line.html += "<em>[a picture" + (alt.empty() ? string() : ", “" + attr_text(alt) + "”,") + " in a form the browser does not draw (" + attr_text(ext.empty() ? ext : ext.substr(1)) + ")]</em>";
  }
  line.words = true;
}

// The runs of a paragraph (or of a link inside one), up to the end of `close`.
inline void runs(Doc &d, Cursor &c, const string &close, Line &line, const Look &para) {
  epub::Tag t;
  Look look = para;
  bool in_run = false;
  while (c.next(t)) {
    if (t.closing) {
      if (t.name == close) return;
      if (t.name == "r") { in_run = false; look = para; }
      continue;
    }
    const string &n = t.name;
    const bool shut = self_closed(t);
    if (n == "r") { in_run = !shut; look = para; }
    else if (n == "rPr") {
      if (shut) continue;
      // How this run looks: its own switches, and a character style named strong or emphasis.
      for (epub::Tag p; c.next(p);) {
        if (p.closing) { if (p.name == "rPr") break; continue; }
        if (p.name == "b") look.b = on(p);
        else if (p.name == "i") look.i = on(p);
        else if (p.name == "u") look.u = on(p);
        else if (p.name == "strike" || p.name == "dstrike") look.s = on(p);
        else if (p.name == "vertAlign") { const string v = val(p.attrs, "val"); look.sup = v == "superscript"; look.sub = v == "subscript"; }
        else if (p.name == "position") { const string v = val(p.attrs, "val"); if (!v.empty() && v != "0") { look.sup = v[0] != '-'; look.sub = v[0] == '-'; } }   // raised or lowered by hand (LibreOffice writes so)
        else if (p.name == "rStyle") {
          const auto it = d.styles.find(val(p.attrs, "val"));
          if (it != d.styles.end()) { if (it->second.bold || it->second.name.find("strong") != string::npos) look.b = true; if (it->second.italic || it->second.name.find("emphasis") != string::npos) look.i = true; }
        }
        else if (!self_closed(p) && (p.name == "rPrChange")) c.skip(p.name);   // what it was before a tracked change
      }
    }
    else if (n == "t" && !shut) { const string raw = c.text_to("t"); if (!raw.empty()) { line.look(look); put_text(line.html, raw); line.words = true; } }
    else if (n == "tab" && in_run) { line.look(look); line.html += ' '; }
    else if ((n == "br" && val(t.attrs, "type") != "page" && val(t.attrs, "type") != "column") || n == "cr") { line.close(); line.html += "<br>"; }
    else if (n == "noBreakHyphen") { line.look(look); line.html += "‑"; }
    else if ((n == "drawing" || n == "pict") && !shut) picture(d, c, n, line);
    else if (n == "Fallback" && !shut) c.skip(n);   // the same drawing again, for programs that cannot read the first
    else if ((n == "footnoteReference" || n == "endnoteReference") && in_run) {
      const int kind = n == "footnoteReference" ? 0 : 1;
      const string id = val(t.attrs, "id");
      if (d.notes[kind].count(id)) {
        d.cited.push_back({kind, id});
        line.close();
        line.html += "<sup>" + std::to_string(d.cited.size()) + "</sup>";
      }
    }
    else if (n == "hyperlink" && !shut) {
      const auto it = d.rels.find(val(t.attrs, "id"));
      string href = it != d.rels.end() && it->second.external ? it->second.target : "";
      const string low = lower(href);
      if (low.compare(0, 7, "http://") != 0 && low.compare(0, 8, "https://") != 0 && low.compare(0, 7, "mailto:") != 0) href.clear();
      line.close();
      if (d.inline_depth > 16) continue;   // nested past any real document's: its words go on as the paragraph's
      if (!href.empty()) line.html += "<a href=\"" + attr_text(href) + "\">";
      d.inline_depth++;
      runs(d, c, "hyperlink", line, para);
      d.inline_depth--;
      line.close();
      if (!href.empty()) line.html += "</a>";
    }
    // Left out: what was deleted (a tracked change), field codes (their results are shown), the properties of what
    // is shown, and objects.
    else if (!shut && (n == "del" || n == "moveFrom" || n == "instrText" || n == "delText" || n == "sdtPr" || n == "pPrChange" || n == "object" || n == "fldData")) c.skip(n);
    else if (!shut && n == "p" && d.inline_depth <= 16) { line.close(); d.inline_depth++; runs(d, c, "p", line, para); d.inline_depth--; }   // a paragraph inside a run (a text box the drawing did not hold): its words go on
    // Anything else (ins, smartTag, fldSimple, sdt, sdtContent, customXml, the parts of an equation) is gone into.
  }
}

// One paragraph, just opened: its properties, then its runs. A list item is handed to `lists`.
struct ListOpen { int level; string tag; };
struct Lists {
  std::vector<ListOpen> open;
  void close_all(string &out) { while (!open.empty()) { out += "</li></" + open.back().tag + ">\n"; open.pop_back(); } }
};
inline string list_tag(const Doc &d, const string &num, int level, string &attrs, int &start) {
  const auto a = d.nums.find(num);
  Level lv;
  if (a != d.nums.end()) {
    const auto abs = d.abstract.find(a->second);
    if (abs != d.abstract.end()) { const auto l = abs->second.find(level); if (l != abs->second.end()) lv = l->second; }
  }
  const auto s = d.starts.find(num);
  if (s != d.starts.end()) { const auto l = s->second.find(level); if (l != s->second.end()) lv.start = l->second; }
  start = lv.start;
  if (lv.fmt == "bullet" || lv.fmt == "none") return "ul";
  attrs = lv.fmt == "lowerLetter" ? " type=\"a\"" : lv.fmt == "upperLetter" ? " type=\"A\"" : lv.fmt == "lowerRoman" ? " type=\"i\"" : lv.fmt == "upperRoman" ? " type=\"I\"" : "";
  return "ol";
}
inline void paragraph(Doc &d, Cursor &c, Lists &lists, string &out) {
  epub::Tag t;
  string style, num, ilvl;
  int outline = -1;
  Line line;
  const size_t back = c.at;
  // Its properties come first, if it has any.
  if (c.next(t) && !t.closing && t.name == "pPr" && !self_closed(t)) {
    bool in_num = false;
    for (epub::Tag p; c.next(p);) {
      if (p.closing) { if (p.name == "pPr") break; if (p.name == "numPr") in_num = false; continue; }
      if (p.name == "pStyle") style = val(p.attrs, "val");
      else if (p.name == "numPr") in_num = !self_closed(p);
      else if (in_num && p.name == "numId") num = val(p.attrs, "val");
      else if (in_num && p.name == "ilvl") ilvl = val(p.attrs, "val");
      else if (p.name == "outlineLvl") outline = number(val(p.attrs, "val"));
      else if (!self_closed(p) && (p.name == "rPr" || p.name == "pPrChange" || p.name == "sectPr")) c.skip(p.name);
    }
  } else c.at = back;
  runs(d, c, "p", line, Look());
  line.close();
  int kind = kind_of(d, style, outline);
  if (num.empty() && kind == 0) style_list(d, style, num, ilvl);
  const bool listed = !num.empty() && num != "0" && kind == 0;
  if (!listed) lists.close_all(out);
  if (!line.words) return;   // an empty paragraph: Word's way of making room, not a block
  if (listed) {
    const int level = std::min(8, std::max(0, number(ilvl, 0)));
    string attrs;
    int start = 1;
    const string tag = list_tag(d, num, level, attrs, start);
    while (!lists.open.empty() && (lists.open.back().level > level || (lists.open.back().level == level && lists.open.back().tag != tag))) { out += "</li></" + lists.open.back().tag + ">\n"; lists.open.pop_back(); }
    // Numbers go on from where the list left off, across what came between; a list one level up begins its own again.
    int numbered = 0;
    { int place = 0; for (const auto &n : d.nums) { if (n.first == num) break; place++; }
      for (auto &k : d.counted) if (k.first.first == place && k.first.second > level) k.second = 0;
      numbered = ++d.counted[{place, level}]; }
    if (!lists.open.empty() && lists.open.back().level == level) out += "</li>\n<li>";
    else {
      if (tag == "ol" && start + numbered - 1 != 1) attrs += " start=\"" + std::to_string(start + numbered - 1) + "\"";
      out += "<" + tag + attrs + ">\n<li>";
      lists.open.push_back({level, tag});
    }
    out += line.html;
    return;
  }
  if (kind >= 1) out += "<h" + std::to_string(kind) + ">" + line.html + "</h" + std::to_string(kind) + ">\n";
  else if (kind == -1) out += "<blockquote><p>" + line.html + "</p></blockquote>\n";
  else if (kind == -2) out += "<p><em>" + line.html + "</em></p>\n";
  else out += "<p>" + line.html + "</p>\n";
}

// A table, just opened. Cells joined across (gridSpan) become colspan; joined down (vMerge), rowspan.
inline void table(Doc &d, Cursor &c, string &out) {
  struct Cell { string html; int col = 0, span = 1, merge = 0, rows = 1; };   // merge: 0 none, 1 begins, 2 goes on
  struct Row { std::vector<Cell> cells; bool head = false; };
  std::vector<Row> rows;
  epub::Tag t;
  d.depth++;
  while (c.next(t)) {
    if (t.closing) { if (t.name == "tbl") break; continue; }
    if (self_closed(t)) continue;
    if (t.name == "tblPr" || t.name == "tblGrid" || t.name == "tblPrEx") { c.skip(t.name); continue; }
    if (t.name == "tr") { rows.emplace_back(); continue; }
    if (t.name == "trPr") {
      for (epub::Tag p; c.next(p);) { if (p.closing) { if (p.name == "trPr") break; continue; } if (p.name == "tblHeader" && on(p) && !rows.empty()) rows.back().head = true; }
      continue;
    }
    if (t.name == "tc" && !rows.empty()) {
      Cell cell;
      // Its properties, then its blocks.
      const size_t back = c.at;
      epub::Tag p;
      if (c.next(p) && !p.closing && p.name == "tcPr" && !self_closed(p)) {
        for (epub::Tag q; c.next(q);) {
          if (q.closing) { if (q.name == "tcPr") break; continue; }
          if (q.name == "gridSpan") cell.span = std::max(1, std::min(64, number(val(q.attrs, "val"), 1)));
          else if (q.name == "vMerge") cell.merge = val(q.attrs, "val") == "restart" ? 1 : 2;
          else if (!self_closed(q) && q.name == "tcPrChange") c.skip(q.name);
        }
      } else c.at = back;
      if (d.depth <= 8) block_until(d, c, "tc", cell.html); else c.skip("tc");
      // One paragraph alone in a cell is the cell's words, with no paragraph around them.
      if (cell.html.size() > 8 && cell.html.compare(0, 3, "<p>") == 0 && cell.html.find("<p>", 3) == string::npos && cell.html.compare(cell.html.size() - 5, 5, "</p>\n") == 0)
        cell.html = cell.html.substr(3, cell.html.size() - 8);
      while (!cell.html.empty() && cell.html.back() == '\n') cell.html.pop_back();
      Row &row = rows.back();
      cell.col = row.cells.empty() ? 0 : row.cells.back().col + row.cells.back().span;
      row.cells.push_back(cell);
    }
    // sdt, customXml and the like around rows and cells are gone into.
  }
  d.depth--;
  // Each cell that begins a join down covers the cells under it at its column that go on with it.
  for (size_t r = 0; r < rows.size(); r++)
    for (Cell &cell : rows[r].cells) {
      if (cell.merge != 1) continue;
      for (size_t below = r + 1; below < rows.size(); below++) {
        bool goes_on = false;
        for (const Cell &u : rows[below].cells) if (u.col == cell.col) { goes_on = u.merge == 2; break; }
        if (!goes_on) break;
        cell.rows++;
      }
    }
  if (rows.empty()) return;
  size_t heads = 0;
  while (heads < rows.size() && rows[heads].head) heads++;
  out += "<table>\n";
  for (size_t r = 0; r < rows.size(); r++) {
    if (r == 0 && heads) out += "<thead>\n";
    if (r == heads) out += "<tbody>\n";
    const char *cell_tag = r < heads ? "th" : "td";
    out += "<tr>";
    for (const Cell &cell : rows[r].cells) {
      if (cell.merge == 2) continue;
      out += string("<") + cell_tag;
      if (cell.span > 1) out += " colspan=\"" + std::to_string(cell.span) + "\"";
      if (cell.rows > 1) out += " rowspan=\"" + std::to_string(cell.rows) + "\"";
      out += ">" + cell.html + "</" + cell_tag + ">";
    }
    out += "</tr>\n";
    if (heads && r + 1 == heads) out += "</thead>\n";
  }
  out += heads < rows.size() ? "</tbody>\n</table>\n" : "</table>\n";
}

// Blocks (paragraphs, lists, tables) up to the end of `close`.
inline void block_until(Doc &d, Cursor &c, const string &close, string &out) {
  Lists lists;
  epub::Tag t;
  while (c.next(t)) {
    if (t.closing) { if (t.name == close) break; continue; }
    if (self_closed(t)) continue;
    if (t.name == "p") paragraph(d, c, lists, out);
    else if (t.name == "tbl") { lists.close_all(out); table(d, c, out); }
    else if (t.name == "sectPr" || t.name == "sdtPr" || t.name == "sdtEndPr" || t.name == "del" || t.name == "moveFrom" || t.name == "tcPr" || t.name == "Fallback") c.skip(t.name);
    // body, sdt, sdtContent, customXml, ins: gone into
  }
  lists.close_all(out);
}

// The footnotes or endnotes, each made into HTML, before the text that refers to them is.
inline void read_notes(Doc &d, int kind) {
  const string part = kind == 0 ? "word/footnotes.xml" : "word/endnotes.xml", one = kind == 0 ? "footnote" : "endnote";
  string xml;
  if (!d.load(part, xml)) return;
  d.part = part;
  read_rels(d, part);
  Cursor c{xml};
  epub::Tag t;
  while (c.next(t)) {
    if (t.closing || t.name != one || self_closed(t)) continue;
    const string type = val(t.attrs, "type"), id = val(t.attrs, "id");
    if (!type.empty() && type != "normal") { c.skip(one); continue; }   // the line over the notes, and its kin
    string html;
    block_until(d, c, one, html);
    // As a cell's: one paragraph is the note's words.
    if (html.size() > 8 && html.compare(0, 3, "<p>") == 0 && html.find("<p>", 3) == string::npos && html.compare(html.size() - 5, 5, "</p>\n") == 0) html = html.substr(3, html.size() - 8);
    while (!html.empty() && html.back() == '\n') html.pop_back();
    while (!html.empty() && html[0] == ' ') html.erase(0, 1);   // the space Word puts after the note's own number
    for (size_t nl; (nl = html.find('\n')) != string::npos;) html[nl] = ' ';
    d.notes[kind][id] = html;
  }
}

// The document as HTML, one block to a line. `name` is the .docx's own file name (its pictures are found beside it).
// False if it is not a Word document that can be read: no word/document.xml, or the zip damaged.
inline bool to_html(const string &file, const std::vector<zip::Entry> &entries, const string &name, string &out, size_t max) {
  out.clear();
  Doc d(file, entries, max);
  d.prefix = url_path(name);
  string xml;
  if (!d.load("word/document.xml", xml)) return false;
  read_styles(d);
  read_numbering(d);
  read_notes(d, 0);
  read_notes(d, 1);
  d.part = "word/document.xml";
  read_rels(d, d.part);
  Cursor c{xml};
  block_until(d, c, "document", out);
  if (!d.cited.empty()) {
    out += "<hr>\n<h2>Footnotes</h2>\n<ol>\n";
    for (const auto &n : d.cited) out += "<li>" + d.notes[n.first][n.second] + "</li>\n";
    out += "</ol>\n";
  }
  return true;
}

}  // namespace docx
