# References

Everything cited while working through this folder: books, sites, videos, courses.

## Source documents

- [Functions and Proofs, From Zero](discrete-math/sources/1-functions-and-proofs.md)
- [Where to Begin: A Thinking Toolbox for LeetCode](discrete-math/sources/2-leetcode-thinking-toolbox.md)
- [The Machine Under Everything](discrete-math/sources/3-the-machine-under-everything.md)

## External

- [RFC 8446: The Transport Layer Security (TLS) Protocol Version 1.3](https://www.rfc-editor.org/rfc/rfc8446) — cited in docs/09-network-security/01
- [RFC 5280, section 4.2.1.10: Name Constraints](https://www.rfc-editor.org/rfc/rfc5280#section-4.2.1.10) — cited in docs/09-network-security/01
- [Let's Encrypt: How It Works](https://letsencrypt.org/how-it-works/) — cited in docs/09-network-security/01
- [Certificate Transparency](https://certificate.transparency.dev/) — cited in docs/09-network-security/01
- [MDN: Secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts) — cited in docs/09-network-security/01
- [MDN: Same-origin policy](https://developer.mozilla.org/en-US/docs/Web/Security/Same-origin_policy) — cited in docs/09-network-security/03
- [MDN: Cross-Origin Resource Sharing (CORS)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS) — cited in docs/09-network-security/03
- [MDN: Content Security Policy (CSP)](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CSP) — cited in docs/09-network-security/03
- [OWASP: Cross Site Request Forgery (CSRF)](https://owasp.org/www-community/attacks/csrf) — cited in docs/09-network-security/03
- [Wikipedia: DNS rebinding](https://en.wikipedia.org/wiki/DNS_rebinding) — cited in docs/09-network-security/03

All ten opened on 3 October 2026.

## docs/10-react-rendering (30 October 2026)

Cited by name in `docs/10-react-rendering/01-rerenders-and-the-layers-under-them.md`. **Not opened:** the session that wrote it could not reach these sites (react.dev, v8.dev, web.dev, developer.chrome.com, developer.mozilla.org, owasp.org, tanstack.com were outside its allowed network), so no addresses are written here from memory. Add each link once it has been opened and checked.

- react.dev: "Render and Commit"; "Preserving and Resetting State"; "You Might Not Need an Effect"; reference pages for `memo`, `useMemo`, `useCallback`, `useSyncExternalStore`, `useTransition`, `useDeferredValue`, `<Profiler>`, `<StrictMode>`; "React Compiler" and the blog post announcing React Compiler 1.0
- legacy.reactjs.org: "Reconciliation"; Andrew Clark, "React Fiber Architecture" (GitHub)
- v8.dev blog: "Trash talk: the Orinoco garbage collector"; "Pointer compression in V8"; "Fast properties in V8"; "Elements kinds in V8"; "High-performance garbage collection for C++"
- web.dev: "Interaction to Next Paint (INP)"
- Chrome for Developers: "Fix memory problems"; Chrome DevTools Protocol, `Memory` domain
- MDN: `MutationObserver`; `PerformanceLongTaskTiming`; `WeakRef`; "Storage quotas and eviction criteria"
- OWASP Cheat Sheet Series: "Cross Site Scripting Prevention"
- TanStack Query docs: "Render Optimizations"
- Meteor blog: "An interesting kind of JavaScript memory leak"
