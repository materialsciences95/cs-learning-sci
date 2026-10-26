// The code sandbox's editor: CodeMirror 6, with only what the sandbox uses, bundled into one module
// (hub/js/codemirror.js, by `npm run editor`) so the page loads it from its own server and the service worker can
// keep it. Its colours are the reader's own (--paper, --ink, --c-kw, ...), so it follows whichever theme a pane has.
import { EditorState, Compartment } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, placeholder } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { indentOnInput, bracketMatching, syntaxHighlighting, HighlightStyle, indentUnit } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { tags as t } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { html } from '@codemirror/lang-html';
import { css } from '@codemirror/lang-css';

const LANGS = { js: () => javascript(), ts: () => javascript({ typescript: true }), c: () => cpp(), cpp: () => cpp(), python: () => python(), html: () => html(), css: () => css() };

const colours = HighlightStyle.define([
  { tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.definitionKeyword, t.modifier], color: 'var(--c-kw)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.character], color: 'var(--c-str)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: 'var(--c-com)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--c-num)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: 'var(--c-fn)' },
  { tag: [t.typeName, t.className, t.standard(t.typeName), t.namespace], color: 'var(--c-type)' },
  { tag: t.processingInstruction, color: 'var(--c-kw)' },
  { tag: [t.tagName, t.angleBracket], color: 'var(--c-kw)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--c-fn)' },
  { tag: t.attributeValue, color: 'var(--c-str)' },
  { tag: t.invalid, color: 'var(--accent)' },
]);

const look = EditorView.theme({
  '&': { color: 'var(--ink)', backgroundColor: 'var(--field)', fontSize: '14px', border: '1px solid var(--rule)', borderRadius: '6px' },
  '&.cm-focused': { outline: '2px solid var(--accent)', outlineOffset: '-1px' },
  '.cm-scroller': { fontFamily: 'ui-monospace, Menlo, Consolas, monospace', lineHeight: '1.5' },
  '.cm-content': { caretColor: 'var(--ink)', padding: '6px 0' },
  '.cm-cursor': { borderLeftColor: 'var(--ink)' },
  '.cm-gutters': { backgroundColor: 'var(--shade)', color: 'var(--muted)', border: 'none', borderRight: '1px solid var(--rule)' },
  '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--mark) 25%, transparent)' },
  '.cm-activeLineGutter': { backgroundColor: 'color-mix(in srgb, var(--mark) 40%, transparent)', color: 'var(--ink)' },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'color-mix(in srgb, var(--accent) 25%, transparent)' },
  '.cm-matchingBracket': { backgroundColor: 'color-mix(in srgb, var(--accent) 20%, transparent)', outline: '1px solid var(--rule)' },
  '.cm-placeholder': { color: 'var(--muted)' },
});

// An editor in `parent`. `run` is called on Ctrl/Cmd-Enter, `change` with the text after each edit.
export function makeEditor(parent, { doc = '', lang = 'js', run, change, hint = '' } = {}) {
  const language = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightActiveLine(), drawSelection(), history(),
        indentOnInput(), bracketMatching(), closeBrackets(), indentUnit.of('  '), EditorState.tabSize.of(2),
        syntaxHighlighting(colours), look, placeholder(hint),
        language.of((LANGS[lang] || LANGS.js)()),
        keymap.of([{ key: 'Mod-Enter', run: () => { run?.(); return true; } }, ...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap, indentWithTab]),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) change?.(u.state.doc.toString()); }),
      ],
    }),
  });
  return {
    view,
    // Another language, for the same editor (the HTML, CSS and JS of a page share one).
    setLang: (l) => view.dispatch({ effects: language.reconfigure((LANGS[l] || LANGS.js)()) }),
    get text() { return view.state.doc.toString(); },
    set text(s) { view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: s } }); },
    focus: () => view.focus(),
    destroy: () => view.destroy(),
  };
}
