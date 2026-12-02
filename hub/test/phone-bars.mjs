// Documents and books could open full screen on a phone (readingKey in app.js; 22 November 2026; off by default since 2 December): the bar is away until
// the toggle over the page's top left brings it back. The checks that press that bar on a phone start with the setting
// "documents full screen" off (view.docsFull, the default since 2 December 2026), so they find the bar; a context made
// with `fullScreen: true` switches it on (the browser suite's "documents full screen on a phone").
// The same for "quick buttons below" (view.quickBar, 24 November 2026): off, the top bar as it was, unless the context is
// made with `quickBar: true`.
export function barsOut(browser) {
  const make = browser.newContext.bind(browser);
  browser.newContext = async (o = {}) => {
    const { fullScreen, quickBar, ...opts } = o;
    const ctx = await make(opts);
    if (opts.isMobile) await ctx.addInitScript(([full, below]) => {
      if (window.top !== window) return;   // the reader's own page, not a book's or an app's frame
      try {
        const v = JSON.parse(localStorage.getItem('view') || 'null') || {};
        const set = { ...(full && v.docsFull === undefined ? { docsFull: true } : {}), ...(below || v.quickBar === false ? {} : { quickBar: false }) };
        if (Object.keys(set).length) localStorage.setItem('view', JSON.stringify({ ...v, ...set }));
      } catch { /* a page that may keep nothing */ }
    }, [!!fullScreen, !!quickBar]);
    return ctx;
  };
  return browser;
}
