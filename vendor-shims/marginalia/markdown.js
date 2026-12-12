// Keyboard helpers for markdown editing in note textareas.
export function markdownKeys(textarea) {
  if (!textarea || textarea._mgMdWired) return;
  textarea._mgMdWired = true;
  textarea.addEventListener('keydown', (e) => {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const val = textarea.value;

    if (e.key === '[' && !e.metaKey && !e.ctrlKey && !e.altKey && start !== end) {
      e.preventDefault();
      const sel = val.slice(start, end);
      const next = val.slice(0, start) + `[${sel}]()` + val.slice(end);
      textarea.value = next;
      const pos = start + sel.length + 3;
      textarea.setSelectionRange(pos, pos);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }

    if (e.key === 'Tab') {
      const lineStart = val.lastIndexOf('\n', start - 1) + 1;
      const line = val.slice(lineStart, start);
      if (/^\s*([-*+]|\d+\.)\s/.test(line)) {
        e.preventDefault();
        if (e.shiftKey) {
          if (val.slice(lineStart, lineStart + 2) === '  ') {
            textarea.value = val.slice(0, lineStart) + val.slice(lineStart + 2);
            textarea.setSelectionRange(Math.max(lineStart, start - 2), Math.max(lineStart, end - 2));
          }
        } else {
          textarea.value = val.slice(0, lineStart) + '  ' + val.slice(lineStart);
          textarea.setSelectionRange(start + 2, end + 2);
        }
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  });
}
