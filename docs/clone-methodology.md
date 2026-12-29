# Clone methodology for reusable UI asset extraction

This project clones reference sites only as a means to extract reusable UI assets. The durable output is not a copied brand/site; it is a set of generalized components, blocks, compositions, templates, and notes that become our own UI inventory.

## Core principle

```txt
reference site -> observe/capture -> reproduce -> verify -> generalize -> registry asset
```

A clone is successful only when it teaches us how to preserve a valuable UI pattern as an owned reusable artifact.

## Artifact intent

For every reference target, write down what we are trying to keep:

- **Visual pattern**: layout, typography, colors, background treatment, density, depth.
- **Motion pattern**: entrance timing, scroll behavior, hover/click transitions, frame sequence.
- **Interaction pattern**: dropdowns, media controls, theme toggles, cursor/focus states.
- **Reusable abstraction**: what props/configuration make this pattern useful outside the original brand.
- **Ownership boundary**: which brand names, copy, images, logos, and proprietary assets must be replaced before reuse.

## Evidence channels

Use multiple evidence channels. Each channel answers a different question.

### Mandatory Ralph gate for high-fidelity clones

For high-fidelity clone tasks, follow [clone-ralph-gate.md](./clone-ralph-gate.md) before implementation and before completion. The short version is:

1. Start from `targets/_template-clone/` so `METHOD_LOG.md`, `COMPARE.md`, `ARTIFACT.md`, `source/notes.md`, and `verification/capture-config.json` exist before edits.
2. Run a visible browser comparison when the runtime can display one; headless screenshots do not replace this pass.
3. Collect computed-style evidence for the current lowest-scoring gap before guessing CSS: on the original side from the `rdea capture` outputs (`source/public-artifacts/hydrated-dom/<bp>/<slug>/computed-styles-tree.json`, `box-table.json`, `cssom.css`), on the clone side with DevTools or a browser on localhost.
4. Create an interaction candidate inventory and interaction matrix for safe visible controls.
5. Check structural parity, not only text or screenshot similarity.
6. Use pair/state-level metrics (`rms`, `score_approx`, `mae`, `mae_score`, pixel tolerances, pass/fail) and summarize `weighted_score`, `normalized_score`, and the lowest gap in `COMPARE.md`.

A target with only a manual category score is not evidence-grade and should remain in progress.

### 1. Evidence from the guarded capture (no DevTools on the original)

The original is reached only through rdea (`rdea capture`, and the guarded `rdea` lane commands): GET/HEAD only, allow-listed hosts only. Do not open the original in DevTools, Chrome DevTools MCP, an ad-hoc Playwright/Puppeteer script or curl: those paths bypass the guard. DevTools and browsers are for the LOCAL clone (`http://localhost:<port>/`) only.

What a DevTools handoff used to provide is already in the capture. `HD` = `source/public-artifacts/hydrated-dom/<bp>/<slug>/` (full-tier job):

| Evidence | Where it is |
| --- | --- |
| DOM subtree of a component | `HD/dom.html` (shadow roots included), `HD/dom-light.html` |
| Computed CSS (fonts, colors, spacing, shadows, radii, transforms) | `HD/computed-styles-tree.json`, `HD/box-table.json`, `HD/cssom.css`, `HD/stylesheets.json`, `HD/hover-rules.json` |
| Network asset URLs, font files, CSS/JS chunks | `source/public-artifacts/resource-manifest.json`, files under `source/assets/<host>/`, `HD/network.json`, `HD/assets.json`, `HD/fonts.json` |
| Served (pre-hydration) HTML | `source/site-level/served-html/<slug>.html` |
| Animations, keyframes, timing | `HD/framer-animations.json`, `HD/inline-transforms.json`, `HD/settled-state.json`; runtime `getAnimations()` per load/scroll/hover step: `rdea extract-animations --side live` -> `source/public-artifacts/specs/entrance-anims.json` |
| Media / canvas / SVG / library classification | `HD/classifier.json`, `HD/canvas-detail.json`, `HD/inline-svgs.json`; WebGL: `rdea extract-webgl-shader` / `rdea extract-webgl-uniforms --side live` |
| Hover / click / open states | `rdea extract-state-space --side live`, `rdea state-harvest --side live`, `rdea self-verify` |
| Screenshot | `HD/fullpage.png` (check only, not an extraction source) |

A user may still describe what they see on the original (for example "this value changes from X to Y over 480ms on hover"); treat it as a pointer to look up in the capture, not as a reason to open the original outside rdea. Record each finding:

```md
## Evidence finding
- Date:
- Source (capture file / rdea lane output, or localhost for the clone side):
- Element/section:
- What was read:
- Why it matters:
- Reuse implication:
```

Do not blindly paste original implementation into final reusable assets. First use it to understand the visual/motion contract, then reimplement/generalize.


### Console snippets (LOCAL clone only)

The snippets below are for checking the clone at `http://localhost:<port>/` in DevTools, so its values can be compared with the capture files above. Do not run them on the original.

1. Open the clone on localhost and select the element in the DevTools Elements panel.
2. Run one of the snippets below in Console.
3. Compare the output with the same element in the capture files and note the difference in `targets/<id>/METHOD_LOG.md`.

#### Selected element snapshot

Run after selecting an element as `$0`:

```js
(() => {
  const el = $0;
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const picked = [
    'display','position','boxSizing','width','height','margin','padding','gap',
    'fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','textTransform',
    'color','background','backgroundColor','backgroundImage','border','borderRadius',
    'boxShadow','opacity','transform','filter','backdropFilter','overflow','zIndex',
    'transition','animation','animationName','animationDuration','animationTimingFunction'
  ];
  const styles = Object.fromEntries(picked.map(k => [k, cs.getPropertyValue(k) || cs[k]]));
  return {
    tag: el.tagName,
    id: el.id,
    className: el.className,
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    text: el.innerText?.slice(0, 1000),
    html: el.outerHTML.slice(0, 5000),
    styles,
  };
})()
```

#### Ancestor context

Use when a component's layout depends on wrappers:

```js
(() => {
  let el = $0;
  const chain = [];
  while (el && el.nodeType === 1 && chain.length < 8) {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    chain.push({
      tag: el.tagName,
      id: el.id,
      className: String(el.className),
      rect: { x: r.x, y: r.y, width: r.width, height: r.height },
      display: cs.display,
      position: cs.position,
      padding: cs.padding,
      margin: cs.margin,
      gap: cs.gap,
      transform: cs.transform,
      overflow: cs.overflow,
    });
    el = el.parentElement;
  }
  return chain;
})()
```

#### Animation/keyframe inspection

Use on animated elements:

```js
(async () => {
  const el = $0;
  return el.getAnimations({ subtree: true }).map(a => ({
    id: a.id,
    playState: a.playState,
    currentTime: a.currentTime,
    playbackRate: a.playbackRate,
    type: a.effect?.constructor?.name,
    timing: a.effect?.getTiming?.(),
    keyframes: a.effect?.getKeyframes?.(),
  }));
})()
```

#### Media/canvas/SVG classifier

Use to classify whether dynamic visuals are media, CSS/JS animation, SVG, canvas/WebGL, or DOM motion:

```js
(() => {
  const media = [...document.querySelectorAll('video,audio,source')].map(el => ({
    tag: el.tagName,
    src: el.currentSrc || el.src,
    type: el.type,
    controls: el.controls,
    autoplay: el.autoplay,
    loop: el.loop,
    muted: el.muted,
  }));
  const canvases = [...document.querySelectorAll('canvas')].map((el, i) => {
    let ctx = 'unknown';
    try {
      ctx = el.getContext('webgl2') ? 'webgl2' : el.getContext('webgl') ? 'webgl' : el.getContext('2d') ? '2d' : 'none';
    } catch {}
    const r = el.getBoundingClientRect();
    return { index: i, width: el.width, height: el.height, rect: { width: r.width, height: r.height }, context: ctx };
  });
  const svgs = [...document.querySelectorAll('svg')].map((el, i) => {
    const r = el.getBoundingClientRect();
    return { index: i, className: String(el.getAttribute('class') || ''), rect: { width: r.width, height: r.height }, text: el.outerHTML.slice(0, 500) };
  });
  const animated = [...document.querySelectorAll('*')]
    .filter(el => getComputedStyle(el).animationName !== 'none' || getComputedStyle(el).transitionDuration !== '0s' || el.getAnimations().length)
    .slice(0, 100)
    .map(el => {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { tag: el.tagName, className: String(el.className), rect: { width: r.width, height: r.height }, animation: cs.animation, transition: cs.transition, transform: cs.transform };
    });
  return { media, canvases, svgCount: svgs.length, svgs: svgs.slice(0, 20), animatedCount: animated.length, animated };
})()
```

#### Network asset evidence

For exact assets of the original, use what `rdea capture` downloaded (`source/assets/<host>/`, listed in `source/public-artifacts/resource-manifest.json`), not a DevTools Network export of the original. Kinds to check:

- fonts: `.woff`, `.woff2`, `.ttf`, `.otf`
- raster images: `.png`, `.jpg`, `.webp`, `.avif`
- videos: `.mp4`, `.webm`, `.mov`, streaming manifests
- vector/animation data: `.svg`, `.json`, `.lottie`, `.riv`, `.wasm`
- CSS/JS chunks if public and relevant

#### Dynamic type classification

Use evidence, not guesswork (original side: `HD/classifier.json`, `HD/canvas-detail.json`, `HD/network.json`, `rdea extract-animations`, `rdea extract-webgl-*`):

| Evidence | Likely implementation type | Clone strategy |
| --- | --- | --- |
| `<video>` / media network request | Video | Use original only for study; recreate with replaceable video slot or poster/video props. |
| `<canvas>` with WebGL context | Canvas/WebGL motion graphic | Inspect dimensions/assets/shaders where public; implement as canvas/WebGL component or approximate with CSS/SVG if reusable value permits. |
| `<canvas>` with 2D context | Canvas animation | Record frames and infer draw loop; recreate with 2D canvas or simplify if not central. |
| `<svg>` with animated attributes/classes | SVG motion graphic | Extract structure; recreate as parameterized SVG component. |
| CSS `animation`/`transition`/keyframes | CSS motion | Capture keyframes/timing and port to Tailwind/CSS module. |
| Web Animations API output from `getAnimations()` | JS-driven DOM motion | Capture keyframes/timing; implement with CSS, Framer Motion, or native WAAPI depending on portability. |
| Repeated transform/style changes with no CSS keyframes | JS/React animation loop | Record frames, inspect event handlers/chunks if public, then reproduce behavior. |
| `.lottie`, `.json`, `.riv`, `.wasm` requests | External animation runtime | Decide whether to include runtime dependency or convert/approximate. |

#### Limits

The capture exposes public runtime artifacts, not necessarily the original private source. If source maps are absent, bundled JS may show behavior but not clean component source. The goal is still to infer and rebuild a reusable owned component, not to paste a private/proprietary implementation.

### 2. Playwright static capture

Use Playwright for reproducible screenshots and DOM/data extraction. On the original this is `rdea capture` (guarded); do not run your own Playwright against the original. Ad-hoc Playwright is for localhost only.

Minimum captures:

- desktop hero, e.g. `1440x900`
- desktop full page, e.g. `1440xfull`
- mobile hero, e.g. `390x844` or `430x932`
- mobile full page
- interaction states: hover/click/open menus/dialogs/players

Store reference and local evidence under:

```txt
targets/<id>/verification/
  ref-*.png
  local-*.png
  diff-*.png
  *-compare-report.json
```

Recommended naming:

```txt
ref-desktop-hero.png
local-desktop-hero-iter1.png
diff-desktop-hero-iter1.png
ref-mobile-hero.png
local-mobile-hero-iter1.png
ref-desktop-hover-product-nav.png
local-desktop-hover-product-nav.png
```

### 2.1 Interaction-state matrix capture

When a target has visible controls, do not stop at default hero/full-page screenshots.
Build an interaction-state matrix by enumerating every meaningful visible control and capturing the screen after:

- hover
- focus
- click / tap
- open / close
- expand / collapse
- play / pause / scrub
- theme toggle
- menu / dropdown / modal / drawer transitions

For each control, record:

1. the trigger element selector or text
2. the pre-state screenshot
3. the post-action screenshot
4. any DOM/class/style changes
5. whether the state is deterministic or time-based
6. whether the control still passes structural parity before it is marked complete

Use this when the UI is stateful enough that a static clone misses the real product feel. This is especially useful for:

- navigation menus
- launch/video modals
- audio players
- carousels and scroll-linked reveals
- dark/light toggles
- CTA hover states

### 2.1.1 Exhaustive interactive sweep

For high-fidelity clones, start with an inventory of all visible interactive candidates and sweep them in batches before you trust a similarity score.

Use a conservative filter:

- visible buttons
- visible links
- controls with `cursor: pointer`
- items with `role="button"` or similar interactive roles

For each candidate, record:

- before screenshot
- after screenshot
- whether the click produced a state change
- whether the effect was local, modal, navigational, or no-op
- whether the element should be treated as a baseline, regression, or releasable state

Why this matters:

- a static hero/full-page score can hide missing interactions
- one section can look correct while its active state is broken
- an exhaustive sweep lowers false confidence by exposing “looks right, behaves wrong” gaps
- a control can still be incomplete when it is missing icons, hierarchy, spacing, or affordance placement even if the text matches

### 2.1.2 Structural parity gate

Do not mark a checklist item complete until the reference/local comparison confirms structural parity, not just visual similarity or click behavior.

Structural parity includes:

- icon presence and icon set
- hierarchy and nesting
- grid / card / column composition
- spacing, padding, gap, and density
- size, alignment, and visual emphasis
- hover / active / expanded affordance placement
- any other structural cue that changes how the control reads or functions visually

If the structure is off, the item stays unchecked even when the screen looks “close.”

The sweep still must exclude destructive, authenticated, or unsafe actions, and it should avoid repeated clicks on semantically identical duplicates unless they are representative samples.

Recommended capture shape:

```txt
targets/<id>/verification/
  ref-*-before.png
  ref-*-after.png
  local-*-before.png
  local-*-after.png
  diff-*-after.png
  interaction-matrix.json
```

Treat the matrix as a reusable state contract. The goal is not to copy event handlers verbatim, but to preserve the observable visual/state transition.

### 2.2 Ralph convergence loop for interaction fidelity

Use the interaction-state matrix as an explicit Ralph loop until fidelity converges.

Loop order:

1. Capture the current reference state matrix.
2. Capture the local state matrix for the same controls and viewports.
3. Compare screenshots and DOM/state diffs.
4. Implement the smallest reusable component/state change that reduces the gap.
5. Re-run the same matrix.
6. Repeat until the normalized score reaches the loop gate.

Loop gate:

- `normalized_score == 100` when a stabilized ceiling is available
- otherwise keep iterating toward the best stable ceiling score and record the residual gap

### 2.2.1 Scorecard contract

The Ralph loop is not complete unless the target writes a scorecard artifact for the current iteration.

Required scorecard fields:

- `weighted_score`
- `normalized_score` when a ceiling lane exists
- the per-view or per-axis breakdown that produced the total
- the exact reference/local capture set used for the comparison

Required behavior:

1. Recompute the scorecard after every material change.
2. Keep the current lowest-scoring axis/state in the notes.
3. Do not advance to a “done” or “review-ready” state if the scorecard is missing.
4. If the scorecard cannot be computed, explain why and treat the loop as incomplete.

What counts as progress:

- smaller screenshot diff
- fewer mismatched states
- better class / `aria-*` / `data-state` alignment
- matching animation timing or transition endpoints
- improved structural parity in the compared control (icons, layout, spacing, hierarchy, affordance placement)

What does not count as convergence:

- matching one screenshot while breaking another state
- copying a raw implementation that cannot be generalized
- improving static layout while regressing interaction behavior

For stateful targets, this loop is the primary fidelity path, not an optional extra.

### 2.3 State classes: baseline, regression, releasable

Not every observed state should be treated the same. Split them into three classes:

- **Baseline state** — a verified interaction or visual state that must remain working while we iterate.
  - Examples: video open, menu dropdown open, player controls, theme toggle.
- **Regression state** — a previously working state that must be re-checked after each change.
  - If it breaks, the current iteration fails even if screenshots improved.
- **Releasable state** — a state that is currently acceptable to change because it is not yet locked, or because the new implementation intentionally replaces the old one.

Rules:

1. Baseline states are protected by the regression gate.
2. Releasable states may change, but the change must be intentional and documented.
3. If a baseline state blocks a necessary improvement, promote the new target to releasable, then re-baseline it after the change proves better.
4. Never let “preserve everything” prevent a better product-accurate implementation.

This separation prevents two opposite failure modes:

- over-freezing the UI so it cannot improve
- improving fidelity while silently breaking an important behavior

In practice, Ralph should keep a short baseline matrix of the important states, run it every loop, and allow new work to update the releasable set when the implementation goal changes.

### 3. Playwright DOM and asset extraction

Use extraction scripts when screenshots are insufficient.

Capture:

- page title and metadata
- body text outline
- image/source URLs with natural dimensions
- background images
- font requests
- CSS/JS chunk URLs when public
- computed styles for selected elements

Store under:

```txt
targets/<id>/source/
  captured.html
  extracted.json
  notes.md
```

Also keep scratch experiments in:

```txt
_scratch/<slug>-capture/
```

### 4. Local exact mirror/proxy lane

When a public site ships static/public Next.js chunks or assets, a local reverse proxy can provide a high-fidelity verification baseline.

Use this lane to answer:

- Is our screenshot/diff pipeline accurate?
- What does the original public artifact do under localhost with the same viewport?
- Are visual gaps caused by our implementation or by capture environment differences?

Keep it in its own folder:

```txt
templates/<name>-exact-mirror/
```

This is for local study/QA only. Do not promote exact mirrored code/assets as owned UI.

### 5. Frame-level motion capture

Use frame-level capture when motion is part of the value.

Capture both reference and local at the same viewport, same action, and same timestamps.

Examples:

```txt
ref-frame-product-000.png
ref-frame-product-120.png
ref-frame-product-240.png
ref-frame-product-480.png
ref-frame-product-900.png
local-frame-product-000.png
local-frame-product-120.png
...
diff-dyn-product-240.png
```

Use for:

- nav dropdown open/close
- launch video modal animation
- audio/player expand, collapse, progress, spin
- scroll section transitions
- mobile menu transitions
- card hover/tilt/parallax

For each motion, record:

```md
## Motion: <name>
- Trigger:
- Viewport:
- Timestamps captured:
- Duration observed:
- Easing impression:
- Properties changing:
- Residual mismatch:
- Reusable component implication:
```

### 6. Video/screen recording

Use recording when frame sampling misses continuous behavior.

Record:

- reference scroll video
- local scroll video
- reference interaction video
- local interaction video

Then either sample frames or write a qualitative motion note. For high-value interactions, compare frame-by-frame before implementing abstractions.


### 7. Public artifact reverse tracing

Use this when the site is public and browser-delivered artifacts are enough to improve fidelity. This method does **not** recover a private source repository, but it can recover the public runtime evidence the browser receives: HTML, CSS chunks, JavaScript chunks, fonts, image/video/audio URLs, metadata, Tailwind class strings, component names left in bundles, and interaction/media clues.

On one early target this method proved useful: the public site exposed HTML plus Next/Turbopack chunks, fonts, images, videos, and audio. The JS/CSS chunks did not expose `sourceMappingURL`, so clean original TypeScript/React files were not recoverable, but minified chunks still revealed useful implementation evidence such as component names, hero copy, CTA structure, media URLs, and Tailwind class strings.

Recommended steps:

1. Fetch the public HTML: `rdea capture` (served HTML in `source/site-level/served-html/`).
2. Extract `<script src>` and `<link href>` assets: `HD/network.json`, `HD/stylesheets.json`, `resource-manifest.json`.
3. Download JS/CSS chunks: the download-assets step of `rdea capture` (`source/assets/<host>/`).
4. Check for `sourceMappingURL` in the downloaded chunks.
5. Grep chunks for component names, text copy, asset paths, animation/media strings, and class names.
6. Read the capture's classifier for media, canvas, SVG, and animated elements (`HD/classifier.json`, `HD/canvas-detail.json`); runtime motion via `rdea extract-animations --side live`.
7. Store findings under `targets/<id>/source/public-artifacts/`.
8. Convert findings into reusable implementation notes, not pasted proprietary source.

Store evidence like:

```txt
targets/<id>/source/public-artifacts/
  assets.json
  asset-summary.json
  live-classification.json
  INSPECTION.md
```

Use this method especially when the local clone is visually weak and screenshot-only iteration is too slow. Public artifacts can reveal exact class structures, media sources, timing hints, and component boundaries.

Limits:

- If source maps are absent, do not claim private source recovery.
- Minified chunks are evidence, not clean reusable source.
- Do not ship copied brand, copy, logos, or media commercially without permission.
- Final registry assets should be generalized and owned: replace brand/copy/assets and expose props/configuration.

## Implementation loop

Use this loop for each target:

1. **Define extraction goal**
  - What UI do we want to own?
  - Which tier: primitive, block, composition, template, or starter?

2. **Capture reference**
  - Screenshots, DOM, assets, computed styles, videos/frames.

3. **Build a local study clone**
  - Start concrete and faithful.
  - Keep brand/copy/assets isolated so they can be replaced later.

4. **Verify parity**
  - Run local server.
  - Capture matching screenshots/frames.
  - Generate diffs/reports.
  - Document gaps.

5. **Iterate**
  - Fix highest-impact visual/motion differences first.
  - Avoid premature abstraction while parity is poor.

6. **Generalize**
  - Convert one-off clone code into reusable component API.
  - Extract tokens/configuration.
  - Replace hard-coded brand/copy/assets with props or examples.

7. **Promote**
  - Put reusable outputs in `registry/components`, `templates`, or `starters` according to artifact tier.
  - Keep the reference capture and comparison evidence in `targets/<id>`.

8. **Record learnings**
  - What worked?
  - What failed?
  - Which capture method was decisive?
  - What should future clone attempts do first?

## Method log format

Every meaningful attempt or discovery should be appended to a target-specific methodology log:

```txt
targets/<id>/METHOD_LOG.md
```

Use this entry format:

```md
## YYYY-MM-DD HH:mm — <short title>

### Context
What we were trying to match or extract.

### Method tried
rdea capture evidence / DevTools on the localhost clone / DOM extraction / video / frame sampling / manual CSS tuning / exact mirror.

### Evidence
Paths to screenshots, scripts, JSON, videos, copied snippets, or notes.

### Result
What improved, what failed, and what remains uncertain.

### Reuse lesson
How this changes our future componentization approach.

### Next action
The next concrete step.
```

## Promotion quality checklist

Before a clone-derived UI becomes a reusable asset:

- [ ] Source/reference URL is recorded.
- [ ] Desired reusable pattern is stated.
- [ ] Brand/copy/assets are separated from structure and behavior.
- [ ] Component API is documented.
- [ ] Desktop and mobile screenshots exist.
- [ ] Important motion states are captured or explicitly marked non-goal.
- [ ] Build/typecheck passes for the artifact/template.
- [ ] Known fidelity gaps are documented.
- [ ] Legal/ethical reuse boundary is stated.
