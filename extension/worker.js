// The extension's background: the button and the shortcuts. Pressing either gives the extension the tab it was pressed
// in, for that visit (activeTab), and nothing else: no site is open to it otherwise. It then puts ident.js and
// content.js into that tab and tells them what was pressed. It holds no notes (overlay.js and panel.js keep them).

async function into(tab) {
  await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['ident.js', 'content.js'] });
}
// A page the browser keeps extensions out of (its own pages, the extension store), or no video there: said on the button.
function say(tab, text, title) {
  chrome.action.setBadgeText({ tabId: tab.id, text }).catch(() => {});
  if (title) chrome.action.setTitle({ tabId: tab.id, title }).catch(() => {});
  if (text) setTimeout(() => chrome.action.setBadgeText({ tabId: tab.id, text: '' }).catch(() => {}), 4000);
}
async function press(tab, kind) {
  try {
    await into(tab);
    const r = await chrome.tabs.sendMessage(tab.id, { kind });
    say(tab, r?.found ? '' : '?', r?.found ? '' : 'No video found on this page yet: start it playing, then press again');
  } catch { say(tab, '!', 'Notes cannot be shown on this page (the browser keeps extensions out of it)'); }
}
chrome.action.onClicked.addListener((tab) => press(tab, 'toggle'));
chrome.commands.onCommand.addListener((command, tab) => { if (command === 'mark' && tab) press(tab, 'mark'); });
// For the tests (extension/test/extension.mjs), which cannot press the browser's own button.
globalThis.cslPress = (tabId, kind) => press({ id: tabId }, kind);
