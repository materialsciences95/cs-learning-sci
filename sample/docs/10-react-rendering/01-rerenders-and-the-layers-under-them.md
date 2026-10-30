# Re-renders, and the layers under them: a React-centred field guide

> **What this teaches**: What a "re-render" is at each layer it passes through (React, JavaScript, V8, the browser engine, the operating system), why components render more than they need to, how to stop it with structure before reaching for memoization, and how to *measure* the cost instead of guessing. It then widens to the questions tech leads and architects ask of a React codebase: correctness under concurrency, stability, security, memory, persistence, and the JavaScript and TypeScript quirks underneath. The worked example throughout is this hub's own reader, which has no React but had every one of the same diseases (`REVIEW.md` 103).

**Language**: TypeScript and React (TSX), with JavaScript, V8 (C++) and the browser underneath
**Effort**: a long read; exercises at the end, with answers
**Companion reads**: `REVIEW.md` 103 and `TODO.md` ("Less drawn again", 30 October 2026) for the measurements this guide quotes; `docs/02-data-structures/lru-cache.md` for the cache used in one of the fixes

---

## 0. The map: five layers, five meanings of "render"

When someone says "this component re-renders too much", they could mean any of five different costs. Keeping them apart is most of the skill.

| Layer | What "rendering" means there | What it costs | What makes it worse |
|---|---|---|---|
| **React** | Calling your component function, building React elements, diffing them against last time (reconciliation) | CPU on the main thread; short-lived allocations | Big subtrees rendering for a change none of them shows |
| **JavaScript** | Running the function body: every `{}`, `[]`, `() => {}`, `.map`, template string is a new allocation | Allocation rate, which drives garbage collection | Work in the body that could be done once; new identities that defeat React's bail-outs |
| **V8** (the JS engine, C++) | Executing and optimising that code; collecting the garbage it leaves | GC pauses; deoptimisations; memory | Objects that live just long enough to be promoted; changing object shapes |
| **Browser engine** (Blink, WebKit, Gecko; C++) | Applying DOM changes, then style → layout → paint → composite | Main-thread time, then GPU time; memory per DOM node, per layer, per decoded image | Many DOM mutations; layout read after write ("thrashing"); large decoded images |
| **Operating system** | The process that holds all of the above | Resident memory (RSS); on phones, being killed | Leaks that only grow; caches with no budget |

The important asymmetry: **React re-rendering a component does not mean the DOM changed.** If the new elements equal the old ones, React commits nothing and the browser does nothing. The cost of such a "wasted" render is the React and JavaScript rows only. That is often cheap, and sometimes not, and the only way to know is to measure (§5).

---

## 1. What a render actually is

### 1.1 Trigger, render, commit, paint

React's own docs describe three steps, and the browser adds a fourth:

1. **Trigger.** Something asks for an update: the first mount, a `setState`, a context value changing, an external store signalling.
2. **Render.** React calls your component functions (and the ones below them that need it) to get the new tree of elements. **Rendering is calling your function.** It must be pure: same props, state and context in, same elements out, no side effects. React may call it, throw the result away, and call it again (that is what concurrent rendering and Strict Mode rely on).
3. **Commit.** React applies the *difference* between the old and the new tree to the DOM: inserts, removals, attribute and text changes. Then it runs layout effects (`useLayoutEffect`) synchronously, and schedules passive effects (`useEffect`).
4. **Paint.** The browser, on its next frame, recalculates style for what changed, lays out the affected boxes, paints, and composites the layers on the GPU.

```tsx
function Price({ amount }: { amount: number }) {
  console.log('render');            // runs at step 2, every time React calls Price
  return <span>{amount.toFixed(2)}</span>;   // the DOM text node changes at step 3 only if the string differs
}
```

### 1.2 Fibers: where a component's state actually lives

Since React 16 every mounted element instance is a **fiber**: a plain JavaScript object holding its type, key, props, a pointer to its parent, first child and next sibling, its pending work, and `memoizedState`, which for a function component is the head of a **linked list of hooks** (one node per `useState`, `useMemo`, `useRef`, `useEffect`... in call order). That is why hooks must be called in the same order every render: React walks that list by position, not by name.

React keeps **two trees** of fibers: `current` (what is on screen) and `workInProgress` (being built). Each fiber has an `alternate` pointing to its twin. A render builds or reuses the work-in-progress fibers; the commit swaps the trees. This double-buffering is what lets a render be interrupted and thrown away without damaging what is on screen.

In concurrent rendering (React 18 onward, when an update is a transition or deferred), the render phase works in slices and yields to the browser between them, so a long render need not block input. Updates carry a priority (React calls them **lanes**): a keystroke is urgent; a transition is not, and can be interrupted by a keystroke.

### 1.3 Reconciliation: the two rules that decide reuse

React does not diff arbitrary trees optimally (that is cubic in general). It uses two heuristics:

1. **Different element type ⇒ different subtree.** If a `<div>` becomes a `<section>`, or `<ListA>` becomes `<ListB>`, React unmounts the old subtree (losing its state and DOM) and mounts the new one.
2. **Keys identify children across renders.** Among siblings, an element with the same `key` and type is the "same" child, wherever it moved.

Everything about remounts versus updates (and so about lost state and recreated DOM) follows from those two rules.

### 1.4 A cost model you can reason with

- **Render cost** ≈ the work in the function bodies of every component that renders, plus creating their elements, plus diffing their children. It grows with *how many components render*, not with how many DOM nodes change.
- **Commit cost** ≈ the number of DOM mutations. It grows with *how much actually changed*.
- **Browser cost** ≈ how much style, layout and paint those mutations invalidate. One class change on `<body>` can restyle the whole document; one text change in a fixed-size box can be nearly free.

A wasted render pays only the first. A *remount* pays all three, plus the loss of state, focus, scroll position and anything the browser cached about those nodes. **Remounts are much worse than re-renders**, and they are the ones people miss.

---

## 2. Why a component renders: the complete list

A function component renders when, and only when:

1. **Its own state changed.** `setState(x)` schedules a render unless `x` is identical to the current state by `Object.is`. (React's docs note that it may still call the component once before bailing out of its children; do not rely on zero calls.)
2. **Its parent rendered.** This is the default and the one most often misunderstood: **a component re-renders because its parent did, not because its props changed.** React does not compare props unless you ask it to (`memo`, §4.5).
3. **A context it reads changed.** Every component that calls `useContext(C)` (or `use(C)`) renders when the nearest provider's `value` changes by `Object.is`, *even if it is wrapped in `memo`*.
4. **An external store it subscribes to changed.** Through `useSyncExternalStore` (directly, or inside a library such as Redux or Zustand), when the snapshot it reads is a different value.
5. **Its key or type changed**, which is not a re-render but a remount (§1.3).
6. **In development only**: Strict Mode calls component bodies twice to surface impurity, and runs effects mount → unmount → mount once, to surface missing cleanup. Fast Refresh re-renders on save. None of these happen in production builds, so never measure performance in development mode.

```tsx
function Parent() {
  const [n, setN] = useState(0);
  return (
    <>
      <button onClick={() => setN(n + 1)}>{n}</button>
      <Child />            {/* renders on every click: its parent rendered. It has no props at all. */}
    </>
  );
}
```

---

## 3. The usual suspects

### 3.1 New identities every render

```tsx
function Toolbar() {
  const [q, setQ] = useState('');
  return <Results options={{ fuzzy: true }} onPick={(id) => open(id)} columns={['a', 'b']} query={q} />;
}
```

Each render creates a new object, a new function and a new array. To a `memo`-wrapped `Results` they are all "changed", because `Object.is({}, {})` is false. Memoising `Results` without stabilising these does nothing except add a comparison.

### 3.2 A context value that is a new object every time

```tsx
<AuthContext.Provider value={{ user, signOut }}>   {/* a new object on every render of the provider */}
```

Every consumer renders whenever the provider's component renders, for any reason, because the `value` is a new object. Memoise it (`useMemo(() => ({ user, signOut }), [user, signOut])`), or split it (§4.4).

### 3.3 One context for everything

A single `AppContext` holding the user, the theme, the open document, the cursor position and the notes means that a mouse move re-renders the theme toggle. Contexts are broadcast channels with no selectors: **split them by how often they change**, or move fast-changing values into a store with selectors.

### 3.4 State held too high

```tsx
function Page() {
  const [draft, setDraft] = useState('');        // typed into at 10 characters a second...
  return (
    <Layout>
      <HugeDocument />                           // ...re-rendered at 10 times a second
      <textarea value={draft} onChange={(e) => setDraft(e.target.value)} />
    </Layout>
  );
}
```

The state lives in `Page`, so every keystroke renders everything `Page` renders. Move the draft into a `NoteBox` component (§4.2).

### 3.5 Components defined inside components

```tsx
function List({ items }: { items: Item[] }) {
  function Row({ item }: { item: Item }) { const [open, setOpen] = useState(false); /* ... */ }   // ✗
  return items.map((it) => <Row key={it.id} item={it} />);
}
```

`Row` is a *new function* every time `List` renders, so by rule 1 of §1.3 it is a different type: every row **unmounts and remounts** on every render of `List`, losing `open`, recreating its DOM, and dropping focus. Define components at module level.

### 3.6 Keys that lie

- **Index keys on a list that reorders or filters**: state and DOM follow the *position*, not the item. Delete the first row and the second row's typed-in text appears in what is now the first.
- **Random keys** (`key={Math.random()}` or `crypto.randomUUID()` in render): every row remounts on every render.
- Use a stable id from the data. If there is none, make one when the data arrives, not when it renders.

### 3.7 Effects that set state

```tsx
const [items, setItems] = useState<Item[]>([]);
const [visible, setVisible] = useState<Item[]>([]);
useEffect(() => { setVisible(items.filter((i) => i.shown)); }, [items]);   // ✗ render, commit, effect, render again
```

`visible` is *derived* from `items`. Storing it costs a second render after every change, and a frame where the two disagree. Compute it during render (memoised if expensive): `const visible = useMemo(() => items.filter((i) => i.shown), [items]);`. The React docs page "You Might Not Need an Effect" is the canonical list of these.

### 3.8 Subscribing to the whole store

```tsx
const state = useStore();                         // ✗ renders on any change anywhere in the store
const count = useStore((s) => s.cart.length);     // ✓ renders only when the number changes
const pair  = useStore((s) => ({ a: s.a, b: s.b }));   // ✗ a new object every time: renders on every change,
                                                       //   unless the library compares shallowly
```

With raw `useSyncExternalStore`, `getSnapshot` **must return the same value when nothing changed**. Returning a fresh object from it is not only slow; React detects the endless change and errors.

### 3.9 High-frequency events

`scroll`, `pointermove`, `resize`, `input`, `selectionchange`: a `setState` in such a handler renders at the event rate, which can exceed the frame rate. This was the worst finding in this hub (§8): every `selectionchange` while the user dragged across a paragraph rebuilt the whole notes panel, about 30 times for one paragraph, blocking the page for up to 1.8 s.

### 3.10 Refetches that replace equal data

```ts
const fresh = await (await fetch('/api/notes')).json();   // always new objects, even if nothing changed
setNotes(fresh);                                          // every consumer renders; every memo is invalidated
```

`JSON.parse` cannot give you the old objects back. Either compare and keep the old reference when equal, or use a data library that does **structural sharing** (TanStack Query does by default: unchanged parts of the new data are replaced by the old references, so `Object.is` holds where nothing changed).

---

## 4. Preventing them, in order of preference

### 4.1 First: decide whether it matters

Most re-renders are cheap. A component that renders in 0.05 ms can render a thousand times before anyone could notice. The goal is not zero re-renders; it is **no interaction slower than a frame budget**, and no memory growth. Measure first (§5), then fix the largest cost. Structural fixes (§4.2 to §4.4) come before memoisation, because they remove work rather than adding comparisons to skip it.

### 4.2 Move state down

Put state in the lowest component that needs it. The note draft of §3.4 belongs in the note box:

```tsx
function NoteBox() {
  const [draft, setDraft] = useState('');
  return <textarea value={draft} onChange={(e) => setDraft(e.target.value)} />;
}
function Page() { return <Layout><HugeDocument /><NoteBox /></Layout>; }   // typing renders NoteBox only
```

### 4.3 Lift content up: pass elements as `children`

When a wrapper needs state but wraps something expensive, let the *parent* create the expensive elements:

```tsx
function Resizable({ children }: { children: React.ReactNode }) {
  const [w, setW] = useState(300);              // changes at pointer rate while dragging
  return <div style={{ width: w }} onPointerMove={/* ... */}>{children}</div>;
}
function Page() {
  return <Resizable><HugeDocument /></Resizable>;   // HugeDocument does NOT render while dragging
}
```

Why it works: the `<HugeDocument />` element was created by `Page`, which did not render. When `Resizable` renders, `children` is **the same element object** as last time, and React skips an element whose props object is identical. No `memo` needed.

### 4.4 Split contexts, and keep their values stable

- One context per change rate (theme; user; document; selection).
- Separate **state** and **dispatch**: components that only call `dispatch` read a context whose value never changes.
- Memoise provider values. Better still, put the provider in a small component whose only job is to hold that state, so it renders only when that state changes.

### 4.5 `memo`, `useMemo`, `useCallback`: what they buy and what they cost

- `memo(Component)` makes React compare props shallowly (`Object.is` per prop) and skip the render if all are equal.
- `useMemo(f, deps)` keeps the last result and recomputes only when a dependency changes.
- `useCallback(fn, deps)` is `useMemo(() => fn, deps)`: a stable function identity.

They **cost** memory (each keeps its previous dependencies and value alive on the fiber, for as long as the component is mounted), a comparison on every render, and code that is easy to get subtly wrong (a missing dependency is a stale value; an object dependency that is new every render makes the memo useless but still paid for). They **pay** when a subtree is expensive *and* its props can actually be kept stable. A custom comparison function in `memo` that returns "equal" when it should not is a correctness bug that shows up as UI that does not update.

### 4.6 The React Compiler

The React Compiler (stable since its 1.0 release in 2025) is a build-time transform that memoises components and hooks automatically, at a finer grain than you would by hand (it can cache individual JSX subtrees and values). It is the direction React is going: write plain code, let the compiler insert the caching. It relies on your code following the **Rules of React**: components and hooks are pure during render, props and state are never mutated, hooks are called unconditionally. Code that breaks those rules is skipped (or miscompiled if the breakage is invisible to it). So the compiler makes the rules load-bearing: lint them (`eslint-plugin-react-hooks`), and treat a mutation of props or state as a bug, not a style issue.

### 4.7 External stores with selectors

For state that changes often and is read in many places (a cursor, a selection, live data), a store with selector subscriptions (`useSyncExternalStore`, Zustand, Redux with `useSelector`) beats context: each component renders only when *its slice* changes. Return primitives or stable references from selectors; use the library's shallow-equality helper when returning a small object.

### 4.8 High-frequency events: coalesce, compare, or keep it out of React

- **Compare before setting**: if the visible result has not changed, do not set state. (This hub's fix: the notes panel depends only on *whether* words are selected, so it is redrawn only when that flips.)
- **Coalesce to one update per frame** with `requestAnimationFrame`, or throttle.
- **Keep transient values in refs** and update the DOM directly for things like a drag position, committing to state only on release.
- **Let CSS do it**: hover, focus and many transitions need no state at all.
- **Uncontrolled inputs** (`defaultValue` plus a ref, or a form action) avoid a render per keystroke when nothing else needs the value as it is typed.

### 4.9 Lists that are long

Rendering 5,000 rows is slow however well each row is memoised. **Virtualise** (render only the rows in view: libraries such as TanStack Virtual or react-window), paginate, or let the browser skip off-screen work with CSS `content-visibility: auto` (plus `contain-intrinsic-size` so the scrollbar stays honest).

### 4.10 Concurrency: `useTransition` and `useDeferredValue`

These **do not reduce work**. They change its priority: the urgent update (the keystroke) commits first, the expensive one (the filtered list) renders in interruptible slices and can be abandoned if another keystroke arrives. Use them when the work is necessary but must not block input. Use §4.2 to §4.9 when the work is unnecessary.

### 4.11 Structural sharing on refetch

Keep old references for unchanged data (§3.10). A hand-written version: compare a canonical serialisation (stable key order) and keep the old array if equal. TanStack Query and RTK Query do a field-by-field version of this for you.

### 4.12 Keys on purpose

A key is also a *tool*: `<Editor key={docId} />` deliberately remounts the editor when the document changes, resetting all of its state cleanly, instead of an effect that tries to reset each piece by hand.

---

## 5. Measuring and testing the cost

### 5.1 What to measure

| Quantity | Why | Good looks like |
|---|---|---|
| Renders per interaction, per component | Finds the needless ones | Only components whose output changed |
| Render duration (`actualDuration`) vs `baseDuration` | `actualDuration` is what this commit cost; `baseDuration` is what a render of the whole subtree with no memoisation would cost: the gap is what memoisation saves | Small `actualDuration` on frequent interactions |
| DOM mutations per interaction | Separates "rendered" from "changed" | Proportional to what visibly changed |
| Long tasks (main-thread work over 50 ms) | Each one delays input and frames | None during typing, scrolling, dragging |
| INP (Interaction to Next Paint) | The Core Web Vital for responsiveness since March 2024 | 200 ms or less at the 75th percentile |
| JS heap, DOM node count, event-listener count | Leaks show as growth after repeating an action | Flat after repeats (after a forced GC) |

### 5.2 Tools

- **React DevTools Profiler**: record an interaction; the flame graph shows each commit and each component's render time, and the setting "Record why each component rendered while profiling" names the cause (props changed, hooks changed, parent rendered). "Highlight updates when components render" flashes renders live.
- **`<Profiler id onRender>`**: the same data in code: `onRender(id, phase, actualDuration, baseDuration, startTime, commitTime)`. Usable in tests and (with the profiling build) in production sampling.
- **Chrome DevTools Performance panel**: the main-thread flame chart, long tasks marked in red, an Interactions track with each interaction's latency, and CPU throttling to approximate a phone. The **Performance monitor** shows live JS heap, DOM nodes and listeners.
- **Chrome DevTools Memory panel**: heap snapshots, the *comparison* view between two snapshots, the filter for **detached DOM** nodes, and the allocation timeline. The retainers pane answers "what is keeping this alive".
- **`PerformanceObserver`** for `longtask` and `event` entries in the page itself; the `web-vitals` library for INP.
- **`MutationObserver`**: counting nodes added and removed per region of the page is a framework-free way to see what each action redraws. This is how this hub's redraws were found (§8).
- Third-party helpers such as **react-scan** (visual render highlighting, no code changes) and **why-did-you-render** (logs avoidable re-renders of chosen components). Treat them as development aids.

### 5.3 Render counts in unit tests

```tsx
import { Profiler } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

test('typing in the note box does not render the document', () => {
  const renders: Record<string, number> = {};
  const count = (id: string) => () => { renders[id] = (renders[id] ?? 0) + 1; };
  render(
    <Page
      document={<Profiler id="doc" onRender={count('doc')}><HugeDocument /></Profiler>}
    />,
  );
  const before = renders.doc ?? 0;
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'hello' } });
  expect(renders.doc ?? 0).toBe(before);   // the document did not render for the keystroke
});
```

Assert on **counts**, not milliseconds, in unit tests: counts are deterministic, timings are not.

### 5.4 End-to-end budgets: Playwright and the DevTools Protocol

For timings and memory, drive a real browser and read what the engine itself reports:

```ts
const cdp = await context.newCDPSession(page);
await cdp.send('HeapProfiler.collectGarbage');                 // so growth is real, not garbage not yet collected
const before = await cdp.send('Memory.getDOMCounters');         // { documents, nodes, jsEventListeners }
for (let i = 0; i < 20; i++) { await openAndCloseSettings(page); }
await cdp.send('HeapProfiler.collectGarbage');
const after = await cdp.send('Memory.getDOMCounters');
expect(after.nodes - before.nodes).toBeLessThan(50);            // a leak grows with the repeats
expect(after.jsEventListeners).toBeLessThanOrEqual(before.jsEventListeners);
```

Long tasks can be gathered with a `PerformanceObserver` added by `page.addInitScript`, and the CPU slowed with `Emulation.setCPUThrottlingRate` to stand in for a phone.

### 5.5 Three lessons from measuring this hub

1. **Compare before and after on the same state.** The first "after" numbers here looked worse than the "before" ones: each run of the probe had added notes to the scratch workspace, so later runs drew more. Reset the fixture, then run old code and new code against identical data.
2. **Prove the test catches the bug.** Run the new test against the old code (`git stash` the fix) and see it fail. One check written here passed on the old code too; it was waiting 1.5 s for an event the page batches for up to 3 s.
3. **Know the background work.** A redraw counted as "idle" turned out to be a book-scanning pass that runs five seconds after start. Profiling, with the call stacks of the renderers, named it; guessing would not have.

---

## 6. Memory, from the top to the bottom

### 6.1 React's layer

- **Fibers**: one object per mounted element instance, with a few dozen fields, and up to two per instance because of the `alternate`. A component tree of 10,000 elements is 10,000 to 20,000 fibers before any of your data.
- **Hooks**: one node per hook call on each instance. `useMemo`, `useCallback` and `memo` keep their previous inputs and result **alive for the life of the component**: a memoised 5 MB derived array is 5 MB that cannot be collected until the component unmounts or the inputs change.
- **Closures**: every handler and effect created during render captures the render's props and state. A closure stored somewhere long-lived (a global event bus, a module-level cache, an un-cleaned subscription) keeps that whole render's data alive. This is also the "stale closure" correctness bug (§7.1).
- **Unmount frees, unless something outside holds on**: React drops its references when a component unmounts. Leaks come from references *outside* React: a `window` listener without cleanup, a `setInterval` never cleared, a subscription never closed, a module-level `Map` keyed by objects that should have been a `WeakMap`.

### 6.2 JavaScript's layer

- **Allocation rate drives GC.** Every render's objects, arrays, closures and strings are garbage a moment later. Cheap individually; a component tree that allocates a megabyte per keystroke makes the collector run often.
- **Closures share one scope object.** In V8, all closures created in the same scope share a single context object holding every variable *any* of them captures. A tiny closure that lives long can keep alive a large variable captured only by a sibling closure that is long gone. This is the classic "interesting kind of JavaScript memory leak" (Meteor's write-up names it).

  ```js
  function attach(el) {
    const big = new Array(1e6).fill('x');
    const log = () => console.log(big.length);    // captures big
    el.onclick = () => console.log('clicked');    // captures nothing... but shares the scope with log
    log();
  }                                                // el.onclick keeps `big` alive for as long as el lives
  ```
- **Strings**: a substring of 13 characters or more is, in V8, often a *sliced string* pointing into its parent, which keeps the whole parent alive. Concatenation builds *cons strings* (ropes) that are flattened later. Holding a short slice of a huge response can hold the whole response.
- **`Map` vs `WeakMap`**: a `Map` keyed by DOM nodes or component objects keeps them alive; a `WeakMap` does not. This hub keeps "what the highlights on this page were drawn from" in a `WeakMap` keyed by the page's element, so a page that is closed takes its entry with it.
- **`WeakRef` and `FinalizationRegistry`** exist but run at the collector's convenience, not yours: never put correctness on them.
- **Identity from parsing**: `JSON.parse` and `structuredClone` always make new objects (see §3.10 for what that does to React).

### 6.3 V8's layer (C++)

- **The heap is generational.** New objects go to the *young generation*, a small area collected by a fast copying *scavenger*; objects that survive two scavenges are *promoted* to the *old generation*, collected by *mark-compact* with concurrent and parallel marking (the Orinoco project). Most render garbage dies young and is cheap. Objects that live "a little while" (held by a memo cache across a few renders, or by a pending promise) get promoted and cost more to collect.
- **Pointer compression.** On 64-bit Chrome, V8 stores references as 32-bit offsets into a 4 GB "cage", halving the size of most objects; small integers (*Smis*) are stored inline in the reference itself, with no allocation.
- **Hidden classes and inline caches.** V8 gives each object a *map* (hidden class) describing its layout: which property lives at which offset. A property access site that has only ever seen one map is *monomorphic* and compiles to a compare and a load; a few maps make it *polymorphic*; many make it *megamorphic*, a hash lookup. Objects created with the same properties in the same order share a map. `delete obj.x`, adding properties in different orders, or mixing types in one field fragment the maps.

  ```cpp
  // A sketch of what a monomorphic property load amounts to once optimised (not V8's actual code).
  struct Map;                                  // the hidden class: property name -> offset
  struct HeapObject { Map* map; };             // every heap object starts with its map
  using Tagged = uint32_t;                     // a compressed reference, or a Smi

  Tagged load_x(HeapObject* o, Map* seen, int offset, Tagged (*generic)(HeapObject*)) {
    if (o->map == seen)                        // one comparison...
      return *reinterpret_cast<Tagged*>(reinterpret_cast<char*>(o) + offset);   // ...and one load
    return generic(o);                         // another shape here: the site goes polymorphic, then megamorphic
  }
  ```
- **Elements kinds.** Arrays are tracked as packed small integers, packed doubles, or packed general elements, and *holey* variants of each. Transitions only go one way (toward more general). `new Array(n)` starts holey; putting a string into an array of numbers makes it general for good.
- **Deoptimisation.** Optimised code is built on assumptions (this site sees one map, this value is a number); when one breaks, V8 throws the optimised code away and falls back. Hot render code that sees wildly different object shapes never stays optimised.

### 6.4 The browser engine's layer (C++)

- **DOM nodes are C++ objects**, with style data, layout objects and, often, a JavaScript wrapper. A DOM element costs an order of magnitude or more than a small JavaScript object, which is why virtualising long lists (§4.9) saves memory as well as time.
- **One heap for both sides.** Blink allocates DOM objects in Oilpan (its C++ garbage-collected heap, also published as the `cppgc` library), and V8 and Oilpan trace *across* each other, so a cycle between a JS object and a DOM node is collected. But a JavaScript reference to a **detached** node keeps that node, and its whole detached subtree, alive. Heap snapshots list these as "Detached".
- **Event listeners** hold their closures, and through them everything those closures capture.
- **Images are stored decoded**: width × height × 4 bytes. A 4000 × 3000 photo is about 48 MB decoded, whatever its JPEG weighs. Serve sizes that fit the screen, and let `loading="lazy"` and `decoding="async"` defer the work.
- **Object URLs** (`URL.createObjectURL(blob)`) keep their blob alive until `URL.revokeObjectURL`, or until the document goes.
- **Layers and canvases** take GPU memory: each composited layer (`will-change`, 3D transforms, some animations) is a texture; a canvas has a backing store of width × height × 4 at its device-pixel size.

### 6.5 The operating system's layer

Browsers run each site in its own process (or a few). On a desktop, a leak shows as a tab whose memory only grows. On a phone, the system *kills* the content process under memory pressure, and the user sees the page reload, losing anything held only in memory. The in-page measure of a whole page's memory, `performance.measureUserAgentSpecificMemory()`, is available only to cross-origin-isolated pages in Chromium; otherwise use DevTools and the protocol's counters (§5.4).

**Rough orders of magnitude, to reason with (measure yours):** a small JS object, tens of bytes; a fiber, a few hundred; a DOM element with style and layout, from several hundred bytes to kilobytes; a decoded photo, megabytes; a composited layer, megabytes.

---

## 7. The quirks tech leads and architects watch for

### 7.1 Correctness

- **Stale closures.** A function created in one render sees that render's values forever.

  ```tsx
  useEffect(() => {
    const id = setInterval(() => setCount(count + 1), 1000);   // ✗ always count(at mount) + 1
    return () => clearInterval(id);
  }, []);
  // ✓ setCount((c) => c + 1): the update reads the latest state, not the captured one
  ```
- **Effect dependencies are not optional.** A missing one is a stale value; an object or function dependency that is new every render runs the effect every render. Lint with `react-hooks/exhaustive-deps` and fix the cause, not the warning.
- **Races in data fetching.** Responses can arrive out of order:

  ```tsx
  useEffect(() => {
    const ctl = new AbortController();
    fetch(`/api/doc/${id}`, { signal: ctl.signal }).then((r) => r.json()).then(setDoc).catch(() => {});
    return () => ctl.abort();   // a newer id cancels the older request; its answer never lands
  }, [id]);
  ```
- **Strict Mode's double effects** are a test of your cleanup, not a bug in React. If mounting twice breaks something, unmounting once (navigating away) breaks it too.
- **`useLayoutEffect` vs `useEffect`.** Layout effects run before paint and block it: use them only to measure and adjust layout (to avoid a visible flicker). Everything else belongs in `useEffect`.
- **Refs are not reactive.** Changing `ref.current` renders nothing; reading it during render makes output depend on something React does not track (and the compiler cannot reason about).
- **Batching.** Since React 18 every update in the same tick is batched, including in promises and timeouts. `flushSync` forces a synchronous commit, at a price; reach for it only to read layout right after a change.
- **Tearing.** In concurrent rendering, a component reading a mutable external store directly can show two different values within one commit. `useSyncExternalStore` exists to prevent this.
- **Error boundaries** catch errors thrown during render, in lifecycle methods and in constructors below them. They do **not** catch errors in event handlers, in async code (promises, timeouts), during server rendering, or in the boundary itself. They are still class components (the `react-error-boundary` package wraps one).
- **Hydration mismatches.** Server-rendered HTML must match the first client render exactly. `Date.now()`, `Math.random()`, the user's locale or time zone, `typeof window` checks, and extensions that edit the DOM all break it. Render such values after mount, or pass them from the server.
- **Suspense waterfalls.** Components that each fetch when they render, nested, fetch one after another. Start fetches together (in a loader, a parent, or a server component) and let the children only read.

### 7.2 Stability

- **Unhandled promise rejections** disappear silently in production unless you listen for `unhandledrejection` and report them.
- **Timeouts, retries and backoff** on every network call; **idempotency keys** so that a retried write is not applied twice.
- **Background tabs** throttle timers (to about once a second, and more in long-hidden tabs). Do not drive correctness from `setInterval`; react to `visibilitychange` and re-sync when the page returns.
- **Offline is a state, not an error**: model it, show it calmly, queue writes (§7.4).

### 7.3 Security

- **React escapes text, not markup you inject.** `dangerouslySetInnerHTML` needs a sanitiser (DOMPurify) on anything not written by you. This hub cleans every note's markdown with DOMPurify before showing it.
- **Spreading untrusted objects into props is injection.** `<div {...fromJson} />` with `{"dangerouslySetInnerHTML": {"__html": "<img src=x onerror=alert(1)>"}}` in the JSON executes. Pick the props you accept by name.
- **URLs are code.** `href={userUrl}` with `javascript:...` runs script on click. React has warned about `javascript:` URLs since 16.9, but validate the scheme yourself (allow `https:`, `mailto:` and relative URLs) rather than rely on the framework.
- **Server Components and Server Functions.** Everything passed from a server component to a client component is serialised **into the page**, visible to the user: never pass secrets, tokens or whole database rows "just to use one field". A Server Function (`'use server'`) is a **public HTTP endpoint**: authenticate, authorise and validate its arguments inside it, as for any API route.
- **Environment variables** marked public by the bundler (for example `NEXT_PUBLIC_` or `VITE_`) are compiled into the JavaScript everyone downloads.
- **Tokens**: an `HttpOnly`, `Secure`, `SameSite` cookie cannot be read by an XSS payload; a token in `localStorage` can.
- **Content Security Policy**, `sandbox` on frames (this hub runs untrusted pages in sandboxed frames with no shared origin), checking `event.origin` on `postMessage`, and refusing to deep-merge untrusted JSON (prototype pollution through `__proto__`).
- **Supply chain**: a lockfile committed and installed exactly (`npm ci`), few dependencies, provenance where available, and updates read before they are taken. (This hub pins its own document engine by commit for the same reason.)

### 7.4 Persistence

- **`localStorage`** is synchronous (it blocks the main thread), holds strings only, and is small (about 5 MB per origin in most browsers). Use it for small preferences. Use **IndexedDB** for data: asynchronous, structured, large.
- **Quotas and eviction.** Browsers may evict a site's storage under pressure unless it is *persisted* (`navigator.storage.persist()`); Safari also limits how long script-written storage survives for sites the user has not interacted with recently. Check `navigator.storage.estimate()` before blaming the device, and show quota errors with the numbers the browser reports.
- **Version your stored schema** and migrate on read; old clients and new data meet more often than you expect.
- **Hydrating from storage** after the first render causes a flash; before it, a mismatch with server-rendered HTML. Decide which, on purpose.
- **Several tabs**: listen to the `storage` event or use a `BroadcastChannel`, or two tabs will overwrite each other's state.
- **Optimistic UI** needs a rollback path; an **outbox** (writes queued locally, sent in order, removed only when the server confirms) survives reloads and offline periods. This hub does exactly that for notes.
- **Conflicts**: last-writer-wins is only correct with a clock you can trust. This hub stamps each field of a note with a *hybrid logical clock* so that a later edit wins even when device clocks disagree. CRDTs go further, merging concurrent edits instead of picking one.
- **Never say "saved" until it is read back.** A write that did not throw is not a write that persisted (quota, a cut-off body, a locked store). This hub counts a download as kept only after reading it back from the device.

### 7.5 TypeScript

- **Types vanish at runtime.** A `User` type on `await res.json()` is a promise, not a check. Validate at every boundary (network, storage, `postMessage`, URL) with a schema library (Zod, Valibot) and derive the type from the schema.
- **Discriminated unions with exhaustive checks** make impossible states unrepresentable:

  ```ts
  type Load<T> = { s: 'idle' } | { s: 'loading' } | { s: 'ok'; data: T } | { s: 'err'; error: Error };
  function view<T>(l: Load<T>) {
    switch (l.s) {
      case 'idle': case 'loading': return null;
      case 'ok': return l.data;
      case 'err': throw l.error;
      default: { const never: never = l; return never; }   // a new state added and not handled: a compile error
    }
  }
  ```
- **`as` is a lie the compiler believes.** Prefer type guards that check.
- **Turn on `strict`, `noUncheckedIndexedAccess`** (`arr[i]` may be `undefined`), and `exactOptionalPropertyTypes`.
- **`readonly`** on props and state types turns accidental mutation (which React and its compiler depend on you never doing) into a compile error.
- **Branded types** (`type NoteId = string & { readonly brand: 'NoteId' }`) stop a document path being passed where a note id was meant.

### 7.6 JavaScript and the event loop

- **Order of work**: a task (an event, a timer, a message) runs to completion; then *all* microtasks (promise callbacks, `queueMicrotask`); then, if a frame is due, `requestAnimationFrame` callbacks, style, layout and paint. A long chain of microtasks delays painting as surely as a long task does.
- **50 ms** is the long-task threshold: keep work per event under it, and split longer work (`scheduler.yield()` where supported, or `setTimeout(0)` chunks).
- **`Object.is`** is React's equality: `Object.is(NaN, NaN)` is true and `Object.is(0, -0)` is false, unlike `===`.
- **`JSON.stringify` is not a canonical form.** Key order follows insertion order. This hub's first attempt to tell "the server's notes equal what is shown" failed because the server writes a note's keys in a different order and adds its own timestamps; the fix compares notes with sorted keys, ignoring the timestamps.
- **`Intl` and `toLocaleString` are expensive to set up.** Calling `date.toLocaleString(...)` for each of 500 notes on every render builds formatters 500 times. Make one `Intl.DateTimeFormat` and reuse it. (This hub still does the former: Exercise 4.)
- **`Array.prototype.sort`** is stable since ES2019, sorts as strings by default (`[10, 9, 1].sort()` gives `[1, 10, 9]`), and must be given a comparator that is consistent.
- **Floating point**: money in integer cents; never compare computed floats with `===`.

---

## 8. Case study: this hub, which has no React and had every disease

This reader is plain JavaScript that rebuilds parts of the page with functions such as `renderNotes()` and `renderTree()`: the equivalent of components with no memoisation and no reconciler. Measured on a workspace of 1,546 files with 150 notes on one document (`REVIEW.md` 103):

| What it did | The React disease | The fix here | The React fix |
|---|---|---|---|
| Rebuilt the whole notes panel at every `selectionchange` while words were dragged over (≈30 times per paragraph; up to 1.8 s blocked) | `setState` in a high-frequency handler (§3.9) | Redraw only when the panel's output changes: when the first words are selected | Compare before `setState`; coalesce to a frame; keep transient values in refs (§4.8) |
| Re-placed every highlight in the page on every notes redraw (≈110 ms each), even when no highlight changed | An expensive child rendered because its parent did (§2, rule 2) | Remember what the highlights were drawn from (`marksSig`, in a `WeakMap` per page) and skip when equal | `useMemo` keyed on the highlight data, or `memo` on the highlighted document |
| Drew the notes again when the server echoed the reader's own write | Refetch replacing equal data (§3.10) | Compare a canonical form (sorted keys, minus server timestamps) and keep what is shown | Structural sharing |
| Drew the notes panel for a change to another document's notes | A context too broad (§3.3) | Compare only what the panel shows (`panelShown`) | Split the context; a store with a selector |
| Parsed and sanitised every note's markdown on every redraw | Expensive pure work in render | A bounded cache of results per text (`noteTextHtml`, 600 entries, oldest dropped) | `useMemo` per note, or the React Compiler |
| A start-up pass redrew the notes panel | A broad "refresh everything" call | `chrome({ notes: false })` | Narrower subscriptions |

The same state, before and after: dragging across a paragraph went from 13 long tasks (836 ms) to none; a note from another device from 386 ms to 71 ms; saving a note from 1,047 ms to 346 ms. The heap, DOM nodes and listeners stayed flat over repeats, before and after: these were **time** problems, not leaks, which the memory counters proved rather than assumed.

What is still left there, and why it is left: the file list is rebuilt whole on every change (about 75 ms with every folder of 1,500 files open), which wants keyed in-place updates, the reconciler React would give for free; and adding one highlight re-places them all, because the document engine has no "add one mark" yet.

---

## 9. Checklists

### When reviewing a change

- Does any `setState` run in a handler for `scroll`, `pointermove`, `input`, `resize` or `selectionchange`? Is it compared, coalesced, or moved into a ref?
- Are new objects, arrays or functions passed to memoised children, or as context values?
- Is state held higher than the components that use it?
- Is anything derived stored in state and synced by an effect?
- Are keys stable ids? Are any components defined inside other components?
- Does every effect that subscribes, listens or starts a timer return a cleanup?
- Can a fetch's answer arrive after a newer one? Is it aborted?
- Is anything untrusted rendered as HTML, spread into props, or used as a URL?
- Does anything cross a trust boundary (server to client, storage to state, network to state) without validation?
- Does a write report success before it is confirmed?

### When designing

- Which state changes at the input rate, and how far down the tree can it live?
- Which data is shared, how often does it change, and does each reader need all of it (context vs store with selectors)?
- What is the budget: the longest acceptable task for typing, scrolling and dragging on the slowest device you support? Is it tested (§5.3, §5.4)?
- What grows with the data (rows, files, notes)? Does each have a budget (virtualisation, pagination, a cache cap)?
- What happens offline, on a reload in the middle of a write, and in two tabs at once?

---

## 10. Exercises

1. A `<SearchBox>` updates `query` state in `<App>`, and `<App>` also renders a `<Map>` that takes 40 ms to render and does not use `query`. Typing feels sluggish. Give two fixes that need no `memo`, and say why each works.
2. A component reads `useContext(Settings)` and is wrapped in `memo`. It still renders on every keystroke elsewhere in the app. Why, and what are two ways to stop it?
3. A list keyed by index lets the user delete rows. Each row has an uncontrolled `<input>`. Describe exactly what the user sees after deleting the first row, and why.
4. This hub's notes panel calls `new Date(n.ts).toLocaleString(undefined, {...})` once per note per redraw. Rewrite it to build each formatter once, and explain which layer of §0 the saving is in.
5. A heap snapshot after closing a modal 20 times shows 20 detached `<div>` trees. Name three likely culprits and how the retainers pane would tell them apart.

### Answers

1. **Move the state down**: put `query` inside `<SearchBox>` (and lift only the *submitted* query, if anything needs it), so typing renders the search box alone. **Lift content up**: make `<App>` pass `<Map />` as `children` to a component that owns `query`; the map element is created by a component that does not render on keystrokes, so React skips it. (A third fix that does need a hook: `useDeferredValue(query)` for whatever consumes it, which leaves typing urgent.)
2. `memo` compares props only; context changes go around it (§2, rule 3). The provider's `value` is new on each of its renders (a fresh object), or the context holds fast-changing data. Fix: memoise the provider's value, split the context so this component reads only the slow part, or move the fast part to a store with a selector.
3. With index keys React pairs rows by position: the new first row (the old second item) gets key 0, so it reuses the DOM and state that key 0 had, the deleted row's. The labels drawn from the data move up, but each uncontrolled input keeps the text that was typed *at its position*: the deleted row's text now sits beside the second item, every row below is shifted the same way, and the last row's DOM (with its text) is the one removed. Stable ids as keys fix it.
4. Build one formatter per option set outside the loop (or at module level) and call `.format(date)` for each note:

   ```js
   const day = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
   const dayTime = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
   meta.append((shared ? dayTime : day).format(new Date(n.ts)));
   ```
   The saving is in the JavaScript and engine layers: creating a formatter resolves locale data each time; formatting with an existing one does not.
5. A `window` or `document` listener added on open and not removed on close (its closure captures the modal); a module-level array or `Map` that collects modal instances (or their DOM) and is never cleared; a timer or subscription started on open and never cleared, whose callback references the modal. In the retainers pane, the chain from a GC root to the detached node names the holder: a listener registered on the window, a `Map` or array reached from a module's scope, or a closure held by a pending timer or a subscription's list of callbacks.

---

## Sources

Read these on the sites named; titles as published. *The links were not checked from the session that wrote this (react.dev and the others were outside its allowed network), so they are given by name, not as addresses.*

- react.dev: "Render and Commit"; "Preserving and Resetting State"; "You Might Not Need an Effect"; the reference pages for `memo`, `useMemo`, `useCallback`, `useSyncExternalStore`, `useTransition`, `useDeferredValue`, `<Profiler>` and `<StrictMode>`; "React Compiler" and the React blog's announcement of React Compiler 1.0
- legacy.reactjs.org: "Reconciliation"; Andrew Clark, "React Fiber Architecture" (GitHub, acdlite/react-fiber-architecture)
- v8.dev blog: "Trash talk: the Orinoco garbage collector"; "Pointer compression in V8"; "Fast properties in V8"; "Elements kinds in V8"; "High-performance garbage collection for C++" (Oilpan)
- web.dev: "Interaction to Next Paint (INP)"
- Chrome for Developers: "Fix memory problems" (DevTools); the Chrome DevTools Protocol's `Memory` domain
- MDN: `MutationObserver`; `PerformanceLongTaskTiming`; `WeakRef`; "Storage quotas and eviction criteria"
- OWASP Cheat Sheet Series: "Cross Site Scripting Prevention"
- TanStack Query docs: "Render Optimizations" (structural sharing)
- Meteor blog: "An interesting kind of JavaScript memory leak"
- This repository: `REVIEW.md` 103, `TODO.md` (30 October 2026), `hub/app.js` (`takeSelection`, `highlightAll`, `loadNotes`, `noteTextHtml`)
