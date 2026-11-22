// Documents and books open full screen on a phone (readingKey in app.js; 22 November 2026): the top bar is away until
// the toggle over the page's top left brings it back. The checks that press that bar on a phone start with the setting
// "documents full screen" off (view.phoneFull), as a user may have it, so they find the bar where it was before; a
// context made with `fullScreen: true` keeps the default (the browser suite's "documents full screen on a phone").
export function barsOut(browser) {
  const make = browser.newContext.bind(browser);
  browser.newContext = async (o = {}) => {
    const { fullScreen, ...opts } = o;
    const ctx = await make(opts);
    if (opts.isMobile && !fullScreen) await ctx.addInitScript(() => {
      if (window.top !== window) return;   // the reader's own page, not a book's or an app's frame
      try {
        const v = JSON.parse(localStorage.getItem('view') || 'null') || {};
        if (v.phoneFull !== false) localStorage.setItem('view', JSON.stringify({ ...v, phoneFull: false }));
      } catch { /* a page that may keep nothing */ }
    });
    return ctx;
  };
  return browser;
}
