# Clone gate

**VERSION v2.0 — 2026-06-24.** (Supersedes the discovery-order accretion of v1; same filename, same rule/dimension IDs.)

**Purpose.** This gate turns a clone of a live website into a mandatory startup-and-completion contract. It exists so that every high-fidelity clone target starts with the full evidence lattice the methodology has earned — rather than rediscovering each lane by accident on a new site. The deliverable is a *target-agnostic reusable method*; concrete case-study references in these rules are proving grounds, not the method.

**Reading order.** Read top-to-bottom once. **Part A (Principles)** states the five invariants every rule derives from — internalize these and most rules follow. **Part B (State space)** is the dimension taxonomy (D1–D19) that defines *completeness*. **Part C (Techniques)** is the builder/extraction how-to (the R-rules that tell you how to reproduce each dimension). **Part D (Verification harness & graduation)** is how a clone is measured and when it graduates. The **Appendix** holds the dated changelog, status flags, and case-study origins — consult it for "why was this rule added," never for the rule itself.

**Every R# and D# label is an immutable ID** referenced by METHOD_LOGs, tools, and a mirror repo. IDs are never renumbered, merged, or retired. A rule may be re-phrased and relocated; its normative requirement is preserved.

**Terminology (one term per concept — used consistently below).**

| Term | Meaning |
|---|---|
| **loop** | one full Extract→Analyze→Build→Measure→Report cycle on a target |
| **sweep** | an automated pass that triggers/probes every element and emits a gap list (e.g. self-verify, link-integrity) |
| **ledger** | a recorded artifact enumerating what was covered and what was explicitly NOT (closure evidence) |
| **lane** | an evidence-producing pass focused on one concern (visual, motion, ceiling, content-coverage, etc.) |
| **dimension** | one enumerable category of difference between two pages (D1–D19); the completeness frame |
| **axis** | a grouping of dimensions along one degree of freedom of the state space (Part B) |
| **ralph** | legacy alias for the persistence-driven loop; "loop" is the current term |

---

## Contents

| Part | Section |
|---|---|
| A | Principles — the invariants (P1–P5) |
| B | The state space — dimension taxonomy (D1–D19) by axis |
| C | Techniques & builder playbooks (the R how-to rules) |
| D | Verification harness & graduation |
| — | Appendix: changelog, status flags, case-study origins |

---

# Part A — Principles (the invariants)

Five axioms. Every rule in Parts C and D is an instance of one of these. When a new failure appears, locate the principle it violates and extend that principle's existing probe — do not invent a new case-rule. (The recurrence of nav/tab/menu/route bugs across targets was caused by treating each as a new case instead of as one instance of **P4**.)

## P1 — Reconstruct, don't mirror

The deliverable is a **reusable, editable design basis** — templates to build on, not a hosted copy of the original. A verbatim origin bundle is a non-editable black box and is therefore useless as design. Everything must be rebuilt from extraction as editable code. A whole-route or whole-page verbatim mirror is forbidden as an end state. The *only* permitted verbatim embed is a single component whose internal renderer provably cannot be reconstructed pixel-identical (after an honest attempt) — embedded as an isolated, quarantined, clearly-marked unit, surrounded by reconstructed chrome.

*Derived rules:* R24, R24-1, R24-2, R24-3.

## P2 — Measured, not assumed

No score, ceiling, or impossibility claim is trusted without fresh evidence. A "floor," "ceiling," or "platform-impossible" verdict requires proof on file — a named blocker, the evidence that establishes it, and a follow-up to revisit. The metric must also prove itself: at true visual identity it must return its maximum, or it is structurally biased and must be rewritten. Iterating against an unmeasured ceiling produces numbers, not evidence. Equally: never declare something irreproducible without first attempting reconstruction (the inverse failure — claiming an extractable WebGL hero "proprietary").

*Derived rules:* R8-1 (measurement integrity), R8-2 (metric self-faithfulness), R8-3, R11 (measured fidelity), R14 family (quantitative dynamic fidelity), the §6 ceiling/5-loop-regression rule, the strict `platform-impossibility` definition.

## P3 — The static metric is BLIND; vision + exercise is the verdict

The static-pixel/MAE metric measures only the states it actually captures. It cannot see motion, 3D animation, scroll-driven scene change, interaction behavior, or any state it doesn't exercise — a faithful live 3D render scores the same as a frozen PNG; a visually-correct sphere can score *worse* than a wrong one. Therefore, for any animated, 3D, scroll-driven, or interaction-heavy target, an automated pixel score is **insufficient**: the verdict comes from (a) a vision-judged side-by-side browser comparison and (b) actually *exercising* the clone (real input, real triggers, functional checks). Throughout this project the real gaps were caught by a human eye in a browser — that eye is now an in-loop stage, not a manual afterthought.

*Derived rules:* R20 (metric blindness / functional 3D-identity lane), R23 (vision-judged comparison), R33 (functional real-input sweep), R18 (self-verify sweep), R26-5 (visual verdict on interactions).

## P4 — State-coverage closure (the spine)

**This is the central unifying invariant. Most recurring bugs are instances of a violation of P4.**

A live site is not a page — it is a set of **reachable states**. Each state is a point in a product space:

> **state = route × interaction-depth × scroll-position × time/motion × breakpoint × theme/locale**

For **every reachable state**, the clone must:

1. **DISCOVER** it — to *fixpoint*, never to a fixed cap. (Routes are found by following navigation transitively; in-page states by closing the interaction graph transitively; both terminate only when a full pass adds nothing new.)
2. **REPRODUCE** it — build the state as editable code.
3. **VERIFY** it — exercise the state on both live and local and diff the result.
4. **RECORD** any state left unreproduced — in a ledger, with a reason (P5).

The recurring nav/tab/menu/route defects are **all the same bug**: a reachable state that was not discovered to fixpoint (a CMS detail page two tiers deep), not reproduced (a frozen dropdown), or not verified (a menu that "opens" on both sides but shows structurally different content). Catch them with this principle, not with one more sub-rule per shape.

*Derived rules:* the entire discovery/interaction family — R10 (route-graph closure), R12 (unified interaction-crawler / BFS to closure), R13 (interaction parity), R16 (uncapped route closure), R26 family (interaction reconstruction + full-depth ledger), R31 (CMS-aware fixpoint discovery + link integrity); and the breakpoint/theme/scroll/motion dimensions in Part B.

## P5 — Honest boundaries + ledgers

What is not reproduced is **recorded**, never silently passed. Every lane that can have gaps emits a ledger that enumerates both what was covered *and* what was explicitly excluded (with reason). An absent or empty ledger blocks graduation exactly like a failing check. "Didn't get to it" / "looked fine online" is a gap, not an exception. A genuine boundary (irreproducible component, out-of-scope external host, live-data field) is allowed only when written down under the strict definition that applies to it.

*Derived rules:* R7-1 manifest discipline, R9 ground-truth ledgers, R10-4/R10-5 scope recording, R12-5 `uncovered.json`, R26-6(e) interaction ledger, R31 link-closure ledger, the auto-progression "no silent caps" discipline, and every "recorded exclusion" in Part B.

---

# Part B — The state space (axes)

This is the **completeness frame** (R19-1). The ways two pages can differ are enumerable at the category level. A target's completeness claim = this table filled in for that target: each dimension covered by an **implemented probe + a fresh run artifact**, or a **recorded exclusion with reason** (P5). New lessons LAND here by extending an existing dimension's probe instead of becoming a new surprise category.

The dimensions are grouped by the **state axes** of P4. Every D# keeps its immutable ID, its probe, and its artifact.

## R19-1 — the dimension taxonomy

> The static-pair MAE metric forces fidelity only on dimensions it actually measures; static lanes matured early, so dynamic-dimension inexactness passed silently. Enumerating the dimensions is what makes "measured" mean "complete." (Meta: see R19-3 — loop convergence ≠ completeness; and the **gate-integrity audit R19-2** binds each row to a real probe + run.)

| # | Dimension | Axis | Probe (implemented) | Artifact |
|---|---|---|---|---|
| D1 | Route space (every reachable URL) | Route-space | uncapped discovery to fixpoint (R16, R31) | route-graph.json |
| D2 | Static layout/paint (per breakpoint) | Static-paint/Content | static pairs + heights | static-pairs.json |
| D3 | Assets (img/video/font present + loading) | Static-paint/Content | broken-asset probe (R15) | asset check log |
| D4 | Internal link integrity | Route-space | link-integrity sweep (R16-2, R31) | link report |
| D5 | Interactive-effect presence (click→route/state/noop) | Interaction-depth | self-verify effect dim | gap-report.json |
| D6 | Post-trigger END-STATE appearance | Interaction-depth | self-verify end-state dim (R18-4) | endstate PNG pairs |
| D7 | Transition motion (duration/curve/trajectory) | Motion/Time | E(t) + x(t) probes (R14-4) | curves in report |
| D8 | Hover/focus/pointer-position states | Interaction-depth | hover dim + pointer grid (R13-3) | gap-report |
| D9 | Time-driven animation (entrance, loops, shaders) | Motion/Time | float-check / uniform parity (R14-3) / entrance inventory | specs/*.json |
| D10 | Breakpoint-conditional interactivity | Breakpoint | sweep per viewport (R18-3) | per-VP gap-reports |
| D11 | Input modality (mouse vs touch vs KEYBOARD) | Interaction-depth | real-coordinate clicks; keyboard probe | sweep logs |
| D12 | Persistent/global state (theme, storage, scroll lock) | Theme/Locale | behavioral checks | verify scripts |
| D13 | Content drift vs live (text, hrefs, prices) | Static-paint/Content | external-href rule; byte-exact extraction | drift flags |
| D14 | Measurement integrity itself | Measurement-integrity | R11 probe, anim-freeze, live self-consistency | checklist |
| D15 | A11y tree / reader semantics | Recorded exclusion | NOT instrumented — recorded exclusion | — |
| D16 | Network/error states (offline, 404 pages) | Recorded exclusion | NOT instrumented — recorded exclusion | — |
| D17 | Scroll-progress scene state (pinned/scroll-jacked sections, scroll-driven camera/3D) | Scroll | scroll-probe (sample N scroll fractions, live-vs-local at each) | scroll-states/*.png + report |
| D18 | Interaction liveness (do toggles actually toggle?) — mega-menu/dropdown open, mobile menu, accordion expand, dismiss+persist, show-more, selector-open | Interaction-depth | trigger-and-assert sweep (R26): click/hover each control, assert the state change AND that revealed internal links reach built routes | interaction sweep log |
| D19 | Motion reproduction (entrance/scroll-reveal/hover/loop animations actually play) — NOT frozen to end-state | Motion/Time | WAAPI capture from live (R30) → replay; getAnimations()>1 + load-sequence + R23 vision | brand-motion-spec.json + load-seq PNGs |

> **Table ordering is by D# ID** (D1…D19 sequential). The historical out-of-order placement (D17 before D14) was a presentation accretion, now fixed; the IDs themselves are unchanged.

## Axis summaries

**Route-space axis (D1, D4).** Every reachable URL is a build + measure target (R7-5). Discovery is a fixpoint over the navigation graph (R10, R16, R31), CMS-collection-aware (R31). Link integrity (D4) is a separate mandatory gate — invisible to pixel scoring because the linking page renders fine while the destination is missing.

**Interaction-depth axis (D5, D6, D8, D11, D18).** Every control's effect, end-state, hover/focus/pointer behavior, input modality, and liveness. Closed transitively as a state graph (P4) — depth-1 is never sufficient.

**Scroll axis (D17).** Scroll-progress scene state for pinned / scroll-jacked / scroll-driven sections. The static fullPage pair flattens all scroll-states into one composite and is BLIND to it (R21).

**Motion/Time axis (D7, D9, D19).** Transition motion (duration/curve/trajectory), time-driven animation (entrances, loops, shaders), and motion *reproduction* (the clone must actually animate, not freeze to end-state). The static metric scores a frozen end-state ~99 and forces nothing back unless R30 does.

**Breakpoint axis (D10).** Breakpoint-conditional layout and interactivity. Every breakpoint the live site defines is in scope; mobile-only controls are invisible to a desktop-only sweep (R18-3).

**Theme/Locale axis (D12, plus non-determinism handling).** Persistent/global state (theme, storage, scroll lock) and non-deterministic references (random theme rotation, A/B layout, rotating content) — see R11, which probes for non-determinism and reproduces the *mechanism*, not one arbitrary variant.

**Static-paint/Content axis (D2, D3, D13).** Static layout/paint per breakpoint, asset presence/loading, and content drift vs live. The mature, well-instrumented lanes.

**Measurement-integrity axis (D14).** The measurement itself must be trustworthy (animations/clocks frozen on both sides, live self-consistency, scorer self-test) before any score counts — see R8-1, R11, R29.

**Recorded exclusions (D15, D16).** A11y tree / reader semantics and network/error states are deliberately NOT instrumented — recorded as exclusions (P5), not silently dropped.

## R19-3 — loop ≠ completeness

Loop iterations converge *measured* error to zero; the COMPLETENESS of "measured" comes only from R19-1 coverage. A gap that survives many loops is a design problem (an un-instrumented dimension), not an iteration-count problem — the loop reaches zero on instrumented dimensions in 1–2 iterations and NEVER catches un-instrumented ones at any count. Report the two separately: "loops converged (measured gaps 0)" AND "dimension coverage D1–D14 probed, D15–D16 excluded." Never let a converged loop imply a complete clone.

---

# Part C — Techniques & builder playbooks

The HOW-TO rules. Each is tagged with its immutable R# ID. Grouped by topic: **Extraction**, **Build-discipline**, **Interaction-reconstruction**, **Motion-reproduction**, **Asset & CSS**, **Builder-branches**.

## C.1 — Extraction

### R7-4 / §3a — Hydrated DOM extraction

The fully hydrated DOM (post-framework-render) contains ~70% of what's needed to clone a page and must be extracted as **structured data**, not just snapshotted as HTML. After hydration completes, capture via headless Playwright `evaluate()`:

```txt
source/public-artifacts/hydrated-dom/
  dom.html                 # document.documentElement.outerHTML (post-hydration)
  summary.json             # ★ high-leverage compact extract (R7-4) — see below
  assets.json              # every referenced resource URL de-duplicated, typed — <img src|srcset>, <video src|poster>, <source>, <link href>, CSS url(), preload hints, .riv/.lottie/.json animation payloads — feeds §3b
  inline-svgs.json         # every inline <svg> with viewBox + raw markup
  framer-animations.json   # parsed script[type="framer/appear"] (or framework equivalent)
  computed-styles-tree.json# per-component computed style for every data-framer-name / data-section / <section>
  inline-transforms.json   # every element with style="transform:…"/"scale(…)" — position + scale + rotation
  text-content.json        # text nodes grouped by section, with selector path (see R9-1)
  fonts.json               # @font-face + document.fonts entries — family + weight + URL
  classifier.json          # media / canvas / WebGL / iframe / lottie inventory
```

**`summary.json` — high-leverage extract (R7-4).** A study-tier loop showed `computed-styles-tree.json` at 333 KB while only 2–3 values drove the build. `summary.json` is the canonical build-time source (full trees are kept for re-derivation, consulted only when summary lacks a signal). It carries `per_section` (viewport_box, primary_assets with natural dims + role, gap_px, padding_px, section_height_px, named_animations with spring params), `design_tokens` (colors_top10, fonts_used, spacing_scale, radius_scale), `spring_contracts`, a `section_order` array, and a per-section target-height map.

Extraction must be reproducible (`scripts/extract-hydrated-dom.mjs` or per-target `verification/extract-hydrated-dom.mjs`), run after `networkidle` + an extra wait for framework hydration markers (`[data-framer-hydrate-v2]` for Framer, `__NEXT_DATA__` for Next.js).

**What this extraction is for (and is NOT):**

| Use | Allowed? |
|---|---|
| Reference asset URLs in study/proxy templates | Yes |
| Copy animation timing/easing values into local framer-motion variants | Yes (values, not brand) |
| Re-use inline SVGs (icons, decorative paths) | Yes |
| Reproduce DOM structure / nesting / spacing | Yes |
| Pin framework-runtime hashes for ceiling-lane stability | Yes |
| Ship the live site's brand-named text/copy in production | No — replace with generic placeholders |
| Ship downloaded raster images of live customers/logos | No — replace with self-made or licensed equivalent |
| Re-distribute minified JS chunks | No |

**Tier hierarchy** (why hydrated-DOM extraction is required, not optional): Tier 1 screenshots = pixel comparison only, ~30% coverage; **Tier 2 hydrated DOM (this lane)** = asset URLs + animation JSON + inline styles + text + SVG, low cost (script), ~70%; Tier 3 source code = source maps / bundles downloaded by `rdea capture` (Framer = minified only), high cost / unavailable, <10% net beyond Tier 2. Tier 2 is the largest gap to close before any further iteration.

### R8-4 — Multi-breakpoint extraction

§3a extraction must run at **every breakpoint the live site defines**, not only desktop. Auto-detect breakpoints from the live site's responsive variants (hidden-class patterns on compiled-output platforms, `@media` thresholds, or platform runtime config). Minimum required = desktop + mobile; tablet and any additional breakpoints the live site defines are also required. Each breakpoint gets its own subdirectory `hydrated-dom/<breakpoint>/`. A missing breakpoint is a Stage 1 gap recorded in the extractor manifest. (R8-4 also governs multi-breakpoint resource download, content-coverage sub-metrics, and animation extraction — see the rules below.)

### R8-5 — Single-capture-run coherence

All §3a + §3b + §3c + §9 artifacts for a target must originate from ONE coherent capture run. Cross-target reuse is forbidden — each target re-extracts its own artifacts. Each run emits `extraction-manifest.json` at the root of `hydrated-dom/`:

```json
{ "capture_run_id": "<uuid>", "captured_at": "<ISO-8601>", "source_url": "<target URL>",
  "live_html_sha": "<sha256 of outerHTML>", "breakpoints": [1440, 390],
  "artifacts": ["dom.html", "summary.json", "computed-styles-tree.json", "..."] }
```

Build agents MUST consume only artifacts sharing the same `capture_run_id`; a mixed-run build is invalid and flagged as a methodology gap in `loop-NNN/recon.md`. The `capture_run_id` is propagated to the scorecard metadata so the measurement chain is fully traceable.

### R7-1 / §3b — Resource download (download the actual bytes)

§3a extracts asset *URLs*; §3b downloads the **actual bytes**. A clone that references live CDN URLs at runtime is not offline-stable and silently breaks when the host rotates a hash.

- **Every file type** — no fixed allowlist. Resolve each URL and write it with its actual content type: raster, video, vector (SVG files + sprite sheets), fonts, and animation payloads (`.riv`, `.lottie`, `.json`). If the page references it, download it as whatever it is.
- **Every state** — the default DOM is only one source of URLs. Assets revealed by click/hover/scroll/modal (surfaced by §3d) are download targets too. A resource is in scope if *any* reachable state references it (P4).

Output: downloaded bytes under `templates/<target>/public/assets/` (content-typed) + `source/public-artifacts/resource-manifest.json` (a URL→local-path map). Every referenced URL resolves to either an existing local file OR a `failure` record with a non-empty `reason`. Zero undocumented gaps. The build references local paths only. Runs as a separate parallel extraction agent (consistent with §3d). **Multi-breakpoint (R8-4):** discovery covers all extracted breakpoints (a mobile-only asset is in scope); the manifest records which breakpoint(s) each URL came from. **Capture-run coherence (R8-5):** use the asset lists from the same `capture_run_id`; record it in the manifest.

### R5 / §3d — State-space DOM extraction (parallel-by-type)

§3a captures the **default-render** DOM; the live page also holds content reachable only via interaction. Each interaction type is its own script + its own agent invocation, running concurrently (≤5 concurrent agents), each writing its own subdirectory (no shared files = no race):

| Strategy | Selector source | Trigger | Settle wait | Capture |
|---|---|---|---|---|
| **click** | clickables with class-toggle/DOM-mutation (Tabs, FAQ, nav) | `element.click()` | networkidle + variant-swap end | each variant: full DOM + screenshot + delta |
| **hover** | `*Hover Space*` / `:hover` layout-mutating / nav hover | `page.hover(selector)` | 600ms | hovered DOM + screenshot + delta |
| **scroll** | section anchors + `data-framer-appear-id` + IO thresholds | `page.evaluate(scrollTo)` | networkidle + 1 RAF | each checkpoint (0/25/50/75/100% + thresholds) |
| **modal** | video-play / dialog-open triggers | `element.click()` + waitFor | modal mount + 1 RAF | pre + post + delta + close + diff |
| **form** | inputs with onBlur/onChange UI mutation | `input.fill()` + `blur()` | 300ms | per-field intermediate states |

Output under `hydrated-dom/state-space/<strategy>/catalogue.json + <id>/`. **Constraints (empirically derived):** ≤5 concurrent agents; separate ports per agent when a local proxy is needed; separate subdirectories; each script self-contained (copies shared scaffolding rather than importing — trades ~150 lines for execution isolation). **Anti-pattern:** the original R5 "consolidated extractor with strategy functions" framing serializes execution and bloats agent context (validation: consolidated 196s → parallel 61.9s, 3.17× speedup, equal-or-better quality). **Mandatory coverage** (any miss = gap recorded in `catalogue.json`): every class/DOM-mutating clickable, every `*-Hover Space`, every `data-framer-appear-id` scroll section, every modal-opening control. Extraction failure for a known interactive records the reason in `catalogue.json` + `loop-NNN/recon.md`.

### R9 / R9-1 / R9-2 / R9-3 — Ground-truth completeness & semantic-truth

A clone's faithfulness has two failure modes earlier rules did not address: an **extractor false-negative** (section-ancestor-only `text-content.json` silently drops visible text outside platform-specific section selectors), and **raw-HTML grep mistaken for visibility** (Framer ships hidden component-name attributes + `ssr-variant` wrappers whose class names suggest hiding but whose computed visibility is `visible` — `curl + grep` cannot distinguish them). The downstream hazard: a build "fixes" an apparent absence by deleting a visible heading, a real regression the gate could not detect because the ground truth was wrong.

- **R9-1 — body-wide visible-text extraction.** `text-content.json` must capture every visible text node in `<body>` via a body-wide TreeWalker — never restricted to platform-specific section selectors. Each node carries `y_abs`, `nearest_framer_ancestor`, and a `section` attribution (y-band intersection; orphan bucket for text before/after any section). Duplicate-named section instances are preserved as separate `instance_idx` groups — name-based dedup is forbidden (it drops valid distinct DOM instances).
- **R9-2 — semantic-truth source for section-identity decisions.** When a build wave decides a heading/section-defining text "exists" / "doesn't exist" / "has changed," it must consult (a) the latest post-R9-1 `text-content.json` AND (b) a fresh Playwright `getComputedStyle` + `getBoundingClientRect` probe of the candidate on the live page. `curl + grep` is never sufficient. Record the probe in `loop-NNN/section-identity-evidence.json` (coordinate, computed display/visibility/opacity, rect dims, screenshot). A wave that changes section identity without this evidence is blocked.
- **R9-3 — visibility ground-truth contract.** "Visible" means: `display !== 'none'`, `visibility !== 'hidden'`, `parseFloat(opacity) > 0`, and `getBoundingClientRect()` returns non-zero width AND height. Any other proxy (`ssr-variant` class tokens, `data-framer-hidden`, comment presence, ancestor-class matches) is forbidden as a visibility inference on either side. Symmetric: a local element marked "removed" must also satisfy "not visible" by this contract, not by source-comment alone.

Verified by §0 Check 4 (canonical-string self-test, see Part D). R9 is part of Stage 4 exit; R9-2 evidence is required for any wave whose diff changes section-identity decisions.

### Tier hierarchy reference

(See R7-4 above — the Tier 1/2/3 table is the extraction cost/coverage frame.)

## C.2 — Build-discipline

### R4 / R8-3 — Verbatim use of extracted values (platform-conditional)

When the §3a extraction contains a value for a property, the build **must use that value verbatim**. Approximation is permitted only when extraction genuinely failed — recorded in `loop-NNN/recon.md` with the extraction attempt and the failure reason. "Looked cleaner" / "felt more on-brand" / "generic SaaS equivalent" are not valid reasons (the "generic SaaS equivalents" syndrome).

**Platform-conditional "verbatim" (R8-3).** Verbatim means *visual-result fidelity*, not DOM-structure fidelity:

- **Authored-source platforms** (semantic HTML/CSS/JS in normal flow — hand-coded React/Next.js): reproduce the DOM structure as-is; R4 applies directly (structure, nesting, values all lifted).
- **Compiled-output platforms** (no-code compilers — Framer, Webflow — where the DOM is absolute-positioned, fixed-pixel, runtime-driven): treat the live DOM as a **spec, not source**. Copying compiled absolute-positioned DOM into a React build yields empty boxes on any coordinate drift and zero responsiveness. Instead extract the *visual computed geometry* (box sizes, typography, colors, spacing, animation values) and reproduce it with **robust flow layout** (flex/grid, responsive units, semantic containers). Verbatim still means "extracted values 1:1" for every color, type property, spacing value, and animation parameter — only the layout vehicle changes. A 1-pixel coordinate drift must not collapse the layout.

Platform detection: `data-framer-name`/`__framer*`/Webflow `data-w-*`/Webflow section classes ⇒ compiled output (second branch); otherwise authored source. Record detected platform in `loop-NNN/recon.md`.

| Property type | Extracted location | Build rule |
|---|---|---|
| Dimensions (width/height/padding/gap/margin) | inline-transforms / computed-styles-tree / summary | Verbatim |
| Colors | computed-styles-tree | Verbatim |
| Borders (radius/width/style) | computed-styles-tree | Verbatim |
| Shadows | computed-styles-tree | Verbatim (every stop) |
| Font (family/size/weight/line-height/letter-spacing) | computed-styles-tree / fonts | Verbatim |
| Animation (duration/delay/easing/spring/keyframes) | framer-animations | Verbatim |
| Transforms (translate/scale/rotate matrices) | inline-transforms | Verbatim |
| Layout patterns (image-stack opacity toggle, tab variant swap, accordion expand) | hydrated DOM structure | Replicate verbatim |
| Brand text/copy | text-content | Replace with generic (§3a boundary) |
| Brand assets | assets | See §3c (study may reference; promotion replaces) |

Build deviations from an extracted value go in a METHOD_LOG "Build deviations" sub-section with the reason.

### R7-5 — Every route is a build + measure target

A site is not one page. Every route the live site exposes is its own build target and measurement target — each with its own section composition, static/state/scroll pairs, and breakpoints. Home-page-only completion is not completion.

### R7-6 — `multi_route_parity` is content-fidelity, not route count

`multi_route_parity` does NOT count route existence. A locally-present route that is a stub scores 0 for that route. Each live route is measured with the §8 sub-metrics against its live counterpart; the metric is the mean of those per-route content-fidelity scores. **Existence ≠ completion.**

### Lift-fidelity closes (b1–b5)

Bind to existing rules; apply on new/regenerated targets where noted.

- **b1 (→ §3a/build-discipline).** When an element carries BOTH a `color(display-p3 …)` inline fill and an sRGB attr/hex for the same color, prefer the sRGB form (or verify the p3 form renders identically) — a p3 inline fill can misrender (violet → olive) and override the correct hex.
- **b2 (→ FIX_ANIM definition).** FIX_ANIM must promote ONLY true entrance-animation elements; it must NOT promote elements whose hidden state is hover/focus-gated (tooltip class, `pointer-events:none`, `:hover`-governed rule) — promoting those bakes a hover-only overlay the live default never shows. *Changes tool behavior — apply on NEW/regenerated targets; do not silently alter shipped targets.*
- **b3 (→ extract CSS collection).** Per-page CSS extraction must collect EVERY page-scoped `<link rel=stylesheet>` href, not just the first — a page can ship multiple bundles; dropping the rest loses whole layouts.
- **b4 (→ build-discipline).** When `images.unoptimized` is set, lifted optimizer URLs (`/_next/image?url=…&w=…&q=…`) 404 — de-reference them to the raw decoded asset path during Build.
- **b5 (→ R15/R16 integrity).** Drive the integrity sweep from the DISCOVERED route list, never guessed paths; a 404 that ALSO 404s on live is faithful, not a defect.

## C.3 — Interaction-reconstruction

### R10 family — interaction-driven route discovery (state-graph closure)

> Route discovery is a fixpoint over the navigation graph (P4), not a homepage-nav scan. A clone whose route list is smaller than the live reachable graph fails `multi_route_parity` (R7-5).

- **R10-1 — BFS route-graph closure.** From the seed URL(s), collect every navigational target (`a[href]`, `[role=link]`, `[data-href]`, framework `<Link>`), enqueue every same-origin unvisited target, repeat until the internal graph is closed or an explicit `--max`/`--depth` cap is hit (**caps must be logged, never silent**). Tool: `rdea capture` (discover-routes step) → `route-graph.json`. Every discovered internal route is an R7-5 target.
- **R10-2 — JS-router nav requires interaction, not just href.** SPA/app shells navigate via `onClick`/router calls with no `href`; discover by clicking nav controls and recording the resulting `location.pathname`, or probing candidate paths from visible nav labels. Record method per route.
- **R10-3 — action-safety denylist (authed).** Discovery on an authenticated/stateful surface must NOT click action controls (`create|delete|remove|send|submit|save|pay|buy|checkout|upgrade|subscribe|invite|logout|disconnect|revoke|archive|publish|deploy|confirm|cancel|approve|reject`). Discovery follows navigation only; mutating app state during a crawl is forbidden (multi-tenant explicit-consent principle). Authed discovery reuses the stored session (storageState / CDP attach). *(Refined by R10-9 — the denylist blocks only NON-navigating destructive ops.)*
- **R10-4 — external-domain boundary.** A target whose host ≠ seed origin is external: recorded in `external-links.json`, never crawled or cloned. Cloning stops at the origin boundary unless the user explicitly extends scope to a named host.
- **R10-5 — route classification before build.** Tag routes in `route-graph.json`: `distinct-design` (full clone), `templated` (clone template + representative instances), `boilerplate` (legal pages → low-fidelity text), `coming-soon/stub` (reproduce the stub), `auth/external` (out of scope per R10-4). `multi_route_parity` is computed over the in-scope set; classification + deliberate exclusions recorded in `COMPARE.md`.
- **R10-6 — navigation must be wired, not just visually present.** Every navigational element whose live counterpart routes to an in-scope page MUST be wired to that route (framework `<Link>`/router push), preserving identical styling. "Interactivity out of scope" build prompts must still EXCLUDE navigation from that exclusion — route-to-route navigation is part of multi-route fidelity. Verify by a click-through smoke pass (each labeled nav element resolves to its mapped route).
- **R10-7 — recursive in-page state-graph closure + back/close edges.** §3d state exploration must NOT stop at depth-1. Treat in-page interaction as a state graph and close it transitively: **state identity** = signature over visible interactive elements + key content (maintain a visited-set, no re-explore); **BFS/DFS to bounded depth** (re-inventory NEW clickables per reached state; cap by depth ≤3–4 + total-clicks, log the cap); **reachability via path-replay** (replay the click-path from a fresh load; record entry path in `catalogue.json`); **back/close edges are first-class** (Escape, backdrop, Close/Back/`←`, browser Back — wire every inverse). Newly discovered deep states are build+reproduce targets; forward AND inverse transitions are wired (R10-6).
- **R10-8 — classify clicks by OBSERVED EFFECT, not href or label** (supersedes the href-only reading of R10-1/R10-2). Route discovery + state exploration are ONE click-driven pass. For every safe element, click and classify: URL→same-origin path = **route edge** (record + build/wire, regardless of href/label); URL→different origin = external (record, R10-4); same URL + DOM changed = in-page state (capture §3d, recurse R10-7); same URL + no change = no-op (record); pre-judged destructive-without-navigation = action (record, do NOT click). `a[href]` enumeration is a fast first pass, never sufficient alone for JS-router/SPA apps.
- **R10-9 — action denylist blocks only NON-navigating destructive ops.** "Upgrade"/"Subscribe"/"Settings"/"Workspace"/"Account"/"Plan" almost always NAVIGATE — follow them. Refuse only ops that mutate/end-session WITHOUT navigating (delete, remove, send, submit, pay/checkout, logout, disconnect, revoke, trash, unsubscribe, deactivate). When uncertain, prefer click-and-observe on a throwaway session, except clearly irreversible verbs (delete/pay/logout) which stay record-only.

`route-graph.json` + `external-links.json` must exist before a multi-route target can claim site-level completion; `multi_route_parity = 1.0` is evaluated against the discovered in-scope set, not a hand-picked subset.

### R11 family — non-deterministic reference detection

> A single-load scaffold of a site that randomly rotates state captures one arbitrary variant and misses the defining feature.

- **R11-1 — probe for non-determinism before building.** At init, load the seed URL N≥4 times in fresh contexts and diff `<html>` class, `<body>` class, key computed tokens, section count, **and a hash of the RENDERED VIEWPORT after the §0 Check-1 settle**. If they vary, the reference is non-deterministic (random theme, A/B layout, rotating content, live counters); record the variant axis in `recon.md`, naming which signal varied — a DOM-token axis and a pixel-only axis have different reproduction strategies. A scaffold from a SINGLE load of such a site is invalid. **The pixel signal is not optional:** DOM-token equality alone reports `deterministic: true` for an infinite text rotator or logo marquee — every label is in the DOM at every load, so no token changes while the rendered pixel is time-dependent. Whether the settle pipeline happens to freeze such motion at a repeatable phase is a *separate* measured question (§6 self-pair), never an inference from this probe.
- **R11-2 — reproduce the randomization as a feature.** If the variation is intrinsic, reproduce the mechanism (all variants + selection/persistence logic), not one hardcoded variant. Extract ALL variants (e.g. all theme-class token blocks) + the selector script.
- **R11-3 — variant-matched scoring.** Score ref and local on the SAME variant. If the reference variant is uncontrollable, capture the reference first, READ its rendered variant (`document.documentElement.className`), then pin LOCAL to that same variant before capturing. Never score a fixed-variant local against a random-variant reference. Live counters/clocks/per-request data are neutralized separately (constants on both sides).

### R12 family — unified interaction crawler (one BFS over the combined graph)

> Fuses route discovery (R10) and in-page state exploration (§3d) into ONE breadth-first crawl over a combined graph where **node = (route URL + in-page state-path)** and **edge = any interaction** (click/hover/focus/keyboard), navigating or state-mutating. Tool: `rdea interaction-crawler` → `interaction-ledger.json` + `route-graph.json`.

- **R12-1 — BFS, explicit frontier queue.** FIFO queue (`shift`), NOT recursion (DFS starves siblings when a deep branch caps). Dedup by URL (routes) and view signature (states). Crawl until the frontier empties (transitive closure); log `converged` + `unreached`. **Navigation/reach MUST use `domcontentloaded`+settle, never `networkidle`** — animated/WebGL/RSC-streaming/polling sites never go idle (false `unreached`, near-empty crawl).
- **R12-2 — trigger every interactive element by its affordance; count ALL of it.** For each element (handler/role/tabindex/cursor:pointer/`<a><button><input>`): hover, focus, click — observe the effect. Coverage counts everything including no-ops (a no-op is evidence, not an untested element). Hover/focus states are detected by element-screenshot buffer diff (catches CSS `:hover` colour/transform an innerHTML diff misses). Locate every element by a STABLE STAMPED HANDLE (set `data-crawl-id`; read aria-label/title for icon-only buttons) and trigger by that id — NOT by visible text (text-only locating silently skips icon buttons).
- **R12-3 — links are routes, harvested uncapped; caps apply only to non-link controls.** A distinct `href` is a distinct route — always enqueue, never drop to a per-page cap or same-class sampling. Pass 1: harvest every href (cheap). Pass 2: expensive triggers (hover/focus/click) on non-link controls, where `--maxEls` and same-class sampling legitimately apply.
- **R12-4 — safety + boundary at every depth.** Destructive controls recorded never triggered (R10-3/R10-9); external-origin targets recorded never crawled (R10-4); authed crawls reuse the stored session (CDP/storageState, with the storageState-headless fallback).
- **R12-5 — interaction_coverage metric + gate.** `interaction_coverage = (elements triggered − unreached) / elements`, with `uncovered.json` listing anything not reached/triggered (no silent gaps). Every discovered route + state-edge is a build target; the build is incomplete while reachable interactions remain unbuilt. Run by DEFAULT on every clone, before build, and again after build to verify local reproduces the same edges.

### R13 family — interaction parity (does local match live behavior?)

> Static-pixel scoring + route coverage verify STRUCTURE, not BEHAVIOR. A clone can score ~99 while collapse-toggles, hover-tilt cards, and interactive heroes are silently static.

- **R13-1 — symmetric crawl + diff.** Run the R12 crawler on BOTH live and local over the same routes, producing two ledgers. Diff per element (matched by route-path + text + class, origin-ignored): every effect the live element exhibits that local does NOT = a parity gap (an actionable "wire X to do Y"). Tool: `rdea interaction-parity`.
- **R13-2 — interaction_parity metric + gate.** `interaction_parity = reproduced_live_effects / total_live_effects` (+ `parity-report.json`, no silent misses). Graduation requires `interaction_parity = 1.0` over the in-scope routes — not just static ≥99.
- **R13-3 — affordance model must cover continuous/pointer-driven interactions.** Binary hover misses pointer-POSITION-driven effects (mouse-follow tilt/parallax, magnetic buttons, spotlight, drag, scroll-linked transforms — JS pointermove/scroll handlers CSS can't express). Detection: grid pointer probe — `scrollIntoView` FIRST then read bbox, move the cursor across a grid over the bbox, screenshot at each position. Three guards: **temporal** (two shots at the same parked position; if they differ the element animates over TIME → mark `animated`, don't claim pointer-follow), **settle** (~320ms per position so a transition finishes before the shot), **A-B-A determinism** (re-shoot the first position; pointer-follow only if the re-shot equals the original). *Known limitation:* an element BOTH time-animated AND pointer-follow is classified `animated` only (temporal guard short-circuits) — refinement: for `animated` elements ALSO sample the computed TRANSFORM (DOM property, not screenshot) across pointer positions; deterministic rotateX/Y variation by position = pointer-follow.
- **R13-4 — transition frames, not just end-states.** A collapse/expand/open/close has an ANIMATION; capture frames at fixed timestamps (the motion lane, see C.4) on both sides and parity-check the motion, not just the final DOM.

Pipeline placement: R13 runs AFTER build and re-runs each loop (build → R12 crawl(local) → R13 parity vs live → gaps become next-loop targets → repeat until parity = 1.0). Authed targets reuse the stored session.

### R26 family — interaction reconstruction + lift-fidelity + per-control ledger

> The static pixel score is fully blind to all of these: a clean multi-route target scored 94–99 across every route while EVERY interactive control was dead.

- **★ R26 — interactive components must be RECONSTRUCTED with state, never shipped as a single-state verbatim lift; the verification sweep must TRIGGER each control.** A hydrated-DOM lift captures one state and carries no `"use client"`/handlers, so the control is frozen (the recurring #1 functional defect, hidden behind a 99 static score). **(build)** Every toggle/disclosure — top-nav dropdown/mega-menu, mobile/hamburger menu, accordion/FAQ, cookie/consent dismiss (persist the choice), "show more/less", custom select/menu, tabs, modal/command-palette — must actually open/close/persist; capture BOTH states; keep the closed-state visuals pixel-identical to the lift. Implementation may be per-component client state or a single delegated client activator keyed on the lifted stable class names. **(verify)** The R18 sweep must, for each control, actually click/hover and ASSERT the state change (height/opacity/aria/visible panel) AND that links revealed by the control reach BUILT routes ("page built but not linked" is usually a frozen connector). Genuinely irreproducible interactive features are a recorded boundary (P5), not a silent omission.
- **R26-2 — duplicated components across verbatim fragments must ALL be wired; sweep one page per build-family.** Each verbatim `#__next` fragment embeds its own copy of shared chrome — wiring only the shared React component leaves every fragment copy frozen. Prefer a single delegated client activator keyed on lifted stable class names (mounted globally); if a shared component also renders the control, ensure exactly one mechanism drives it. The sweep must trigger each control on at least one page of EACH build family, never only home.
- **R26-3 — hover/focus states (D8) are part of the sweep.** Hover/focus each element with a REAL pointer (synthetic events don't fire CSS `:hover`) and assert the live visual change reproduces. Missing hover styling: (a) runtime-injected `:hover` (styled-components/emotion → R27 CSSOM extraction), or (b) a JS shared-layout element (Framer-Motion `layoutId` moving background) → reproduce the END-STATE (static `:hover` equivalent matching color/shape/box; the slide is an acceptable minor boundary). Verify via FULL-RENDER comparison (screenshot diff or all-descendant style snapshot), NOT a single property — hover commonly changes DESCENDANTS.
- **R26-4 — scroll-driven active states are an interaction sub-case.** Scroll-spy / reading-progress active states are JS (IntersectionObserver / scroll handler), absent from a static lift. Structure present (anchors + heading ids) is NOT sufficient; wire the active-state JS and verify the active indicator advances with scroll. Distinct from D17 (pinned/3D scroll-scene) — this is content-reading active-state.
- **★ R26-5 — interaction/animation parity is judged VISUALLY, never by non-visual signals.** Verifying by `data-active`/`aria-expanded`/single-element computed style/`getAnimations()` count/clipboard-payload/class-presence produces FALSE results in BOTH directions (false positive: a logo-variant tab whose underline + payload switch but whose preview SVG never swaps; false negative: a guessed selector missing a working hover-reveal). The verdict comes from a screenshot of the AFFECTED RENDER REGION, local-vs-live, in each state — exactly as R23. **Content-swap controls:** screenshot the PREVIEW region per state and confirm the displayed content actually swaps. **The affected region may be FAR from the control** — a card/chip/tab often swaps a preview panel elsewhere on the page (a left-hand demo, a sibling column). Do NOT probe only the control's own text/aria/adjacent DOM — that yields false "no-op"/false-negative verdicts. Find the change by DIFFING a full-viewport (or whole-section) screenshot before vs after the click, locate the region that actually changed, then vision-compare THAT region local-vs-live. Verified n=3 on one target (hero tabs → use-case chips → feature-card preview-swap), every one missed by text/signal probes and caught only by screenshot-diff. **Continuous-animation:** never apply an effect by class alone (a sibling sharing a class may be STATIC on live); measure per-element in-view and confirm each element's resting transform equals its lifted inline value before driving it.
- **★ R26-6 — interactions must be explored to FULL DEPTH and recorded in a per-control LEDGER; revealed links feed link-integrity.** **(a)** Trigger ALL states/depths, not just the first — open the menu AND hover/click each tab/sub-item/nested panel; expand every accordion; cycle every carousel/tab group. **(b)** Enumerate the full revealed set AT EACH DEPTH and diff against LIVE's same control — count AND targets (a local menu revealing 4 where live reveals 6 is a defect). Mega-menu/dropdown panels are frequently JS-mounted and NOT in the captured static DOM — re-capture the OPEN state from live and reconcile. **(c)** Feed every revealed internal link into the R31 link-integrity sweep (hover/JS-revealed links bypass the static `<a href>` crawl — a primary route-undercount source). **(d)** NEVER disguise an unbuilt internal route as an external URL (pointing an internal-on-live menu item at the live absolute URL makes it silently "work" and hides the gap — build the page, link it locally). **(e)** RECORD a per-control interaction ledger (`interaction-ledger.json`): per control — states triggered, depth reached, full revealed set vs live (with deltas), build-status of every revealed link, and EXPLICITLY what was NOT explored and why. An empty/absent ledger blocks graduation just like a failing sweep (P5).

### R33 / §4' — functional verification (real-input sweep)

> §4 inventories interaction *candidates* (static pre/post screenshots); §4' is the **active** counterpart — it proves the built clone RESPONDS TO REAL INPUT. A clone that looks identical but can't scroll or click is not a clone (the functional analogue of R32). Two failures, both undetected by every prior lane:

1. **Scroll frozen by an injected smooth-scroll lib.** If the build injects Lenis/Locomotive (or carries the live `lenis`/`has-scroll-smooth` class + CSS) onto a static snapshot, the lib hijacks wheel/touch input and never applies the scroll transform → frozen page. Pixel pairs miss this (full-page capture uses `window.scrollTo`, which bypasses the smooth-scroll lib). **Rule: never inject a smooth-scroll lib onto a static snapshot; strip the live smooth-scroll html class.**
2. **Interactivity dead — scripts stripped, no hydration.** A static-mirror build serving post-hydration DOM with every `<script>` removed never hydrates → buttons/dropdowns/modals/tabs/accordions/forms have no handlers. Native `<a href>` nav still works; everything JS-driven is inert. For a JS-driven target the static mirror is **functionally dead** and must be reconstructed in the original stack (real hydration) or augmented with re-implemented interaction JS.

Verified by `scripts/functional-verify.mjs <url> <out>` → `loop-NNN/functional-verification.json`: `wheel_scroll.ok` (real `mouse.wheel` moves the page or page is not scrollable), `nav.ok` (a visible internal `<a href>` navigates), `interactivity.ok`/`ratio` (sampled visible controls change DOM/aria/`data-state`/open-count on a real click), `page_errors` zero. `pass` = scroll ok + nav not-failing + controls reacting + zero page errors. Failing blocks review-ready (Completion gate item 16).

## C.4 — Motion-reproduction

### R7-2 / §9 — Animation extraction (tier-1 source-config first)

> §7 *measures* motion fidelity; §9 *extracts* the animation definitions the build must reproduce. **Core principle: extract from the authoritative source config, not from observed behavior** — frame capture cannot distinguish a 0.4s ease-out from a 0.45s low-bounce spring; the page's own config carries the exact values.

Extraction priority (strict — try Tier 1 first):

- **Tier 1 — source config parsing (authoritative).** Platform-conditional *parser*, constant principle: **Framer** = variant tables + `transition` object literals in the JS bundle (minified, not obfuscated — anchor on verbatim strings to map config→component); **Webflow** = IX2 JSON config (`data-w-id` + `Webflow.push` array); **Pure CSS / CSS-in-JS** = `@keyframes` + `transition`/`animation` declarations; **Next.js / custom React** = `framer-motion` variants/transition props, `react-spring` configs in the bundle.
- **Tier 2 — `getAnimations()` runtime snapshot (fallback)** when the source config can't be located. Precise for WAAPI-exposed keyframes, blind to layout-driven motion.
- **Tier 3 — frame capture (last resort)** when 1 and 2 are blocked. Recovers macro motion only; fine timing/easing lost; hard fidelity ceiling ~80% — the floor, not the target.

> **Supersedes any earlier framing.** An earlier draft framed R7-2 as "transition frame capture" — wrong: frame capture is Tier 3 only. Source-config parsing is the method. (Test evidence on a Framer target: source-config 97.9 vs runtime-snapshot 89 vs frame-capture 80.)

Output `verification/animation-extraction.json` (one entry per animation: id, source-tier used, spec, trigger, target selectors). Every entry records its tier; any Tier-3 fallback justifies in `METHOD_LOG.md` why tiers 1–2 were unavailable. **Multi-breakpoint (R8-4):** breakpoint-conditional animations are extracted at every breakpoint where active; each entry carries a `breakpoints` array; single-breakpoint extraction that misses mobile-only animations is a §9 gap.

### R14 family — dynamic-fidelity scoring (quantitative, not just presence)

> R13 verifies an interaction is PRESENT (boolean); R14 verifies it matches in MAGNITUDE/CURVE. A membership-card tilt passed static (≥99) and R13 presence while reproduced INVERTED — only a quantitative scorer caught it.

- **R14-1 — measure dynamic fidelity, don't just detect presence.** Tool: `rdea dynamic-fidelity`. **tilt:** sample rotateX/rotateY across a 9-point pointer grid on both sides; `tilt_fidelity = 100 − meanAbsError(deg)·4` (probe the CARD's bbox, not the perspective wrapper; poll for async elements). **intro/transition** (`rdea transition-probe`): trigger on both sides, screenshot the affected REGION at fixed timestamps (60/120/200/300/450/700ms), compare diff-vs-t0 curves (PIL pixel mean, NOT raw PNG bytes); scroll the element into view and clip after scrolling; repeat ≥3 runs; region-scope the clip to the control. **shader** (designed): compare color-histogram/palette statistics over a time window, not exact frames (animated regions aren't phase-locked across sites).
- **R14-2 — dynamic-fidelity in the graduation gate.** A dynamic interaction is "validated" only when its fidelity score clears threshold (tilt_fidelity ≥ ~90), not when R13 says it exists. Presence (R13) + parity (R13) + fidelity (R14) are three separate gates; build inexactness on a measured dynamic dimension fails the gate like a static pair < 99.
- **R14-3 — deterministic WebGL/Three.js shader extraction (not guess).** WebGL shaders must be EXTRACTED, never approximated. Tools: `rdea extract-webgl-shader`, `rdea extract-webgl-uniforms`. Before navigation, monkey-patch the WebGL/WebGL2 context: wrap `shaderSource` to capture exact GLSL, `getUniformLocation`+`uniform*`/`uniform*v` to capture every uniform NAME→VALUE. Uniform names reveal the library/shader (e.g. `u_colorBack,u_colorFront,u_shape,u_type,u_pxSize,u_scale,u_rotation` = `@paper-design/shaders` `Dithering`); the `.d.ts` enum maps int values to props. Reproduce with the SAME library component + extracted props. **Verification = uniform parity, not pixels:** run the same extraction on local; every uniform must equal live (deterministic, exact — superior to histogram/frame comparison for library shaders).
- **R14-4 — smoothness requires TRAJECTORY, not magnitude.** A diff-vs-t0 magnitude curve cannot distinguish a SLIDE from a TELEPORT+FADE — both produce similar change-magnitudes, but the eye sees stutter. Measure the moving element's POSITION over time: (a) changed-pixel x-centroid per frame, and best (b) in-page rAF sampling of the element's `getBoundingClientRect().x` → exact x(t) at 60fps (`rdea xcurve-probe`). Fit the live x(t) numerically and implement the SAME motion (translateX transition with fitted easing), not an equivalent-magnitude effect.
- **R14-5 (measurement) — block ALL third-party runtime widgets, not just cookies.** Auto-injected external overlays the clone has no equivalent for are measurement noise (D14): consent banners, sales-chat messengers (auto-opening iframes over pages), Intercom, etc. Block their scripts/iframes by domain in the capture route (deterministic). Detection: a band spike that screenshots as a chat/popup widget with a third-party iframe src. (If the LOCAL fragment also shipped a static placeholder of the widget, hide it too so the block is symmetric.)
- **R14-6 — reproduce live 3D by shipping the real assets + a standard/OSS renderer, not by reimplementing an engine.** (1) network-capture the 3D asset loads during canvas render (`.glb/.gltf/.spz/.ply/.ksplat/.drc/.bin/.ktx2` + decoder `.wasm`); (2) download them; (3) render with the matching standard lib (three GLTFLoader+DRACOLoader for glb; Spark.js for `.spz`; Rive for `.riv`); (4) match camera/lighting/framing/animation to live. A site's custom line-art/NPR ShaderMaterial is extracted GLSL (R14-3) vs default PBR — also reproducible. (Origin: an "unclonnable, proprietary" Three.js hero turned out to load STANDARD assets + the site's own OSS renderer — it didn't run only because static clones strip all JS, and for a WebGL hero the JS *is* the content.)

### R30 / D19 — MOTION REPRODUCTION is a build mandate, not just a verification lane

> ★ A verbatim lift + FIX_ANIM freezes every entrance/scroll/loop animation to its END-STATE — the clone is static where live animates. FIX_ANIM's freeze is a static-scoring INTERMEDIATE only; the deliverable must restore the motion while keeping the settled end-state pixel-identical (set initial → animate → same end, so static scores don't regress). The static metric is fully blind to this (a frozen end-state scores ~99), so nothing forces it back unless this rule does.

Proven pipeline (extract → distill → replay):

- **Extract from the LIVE RUNTIME, not the stripped bundle.** Capture actual animations via the Web Animations API: poll `document.getAnimations()` over the first ~2.5s after load (entrances), after each scroll increment (whileInView reveals — record trigger fraction), and on real `.hover()` (micro-animations); record per animation `effect.getKeyframes()`, `effect.getTiming()`, and a stable target key. Lib-agnostic (Framer Motion / GSAP / CSS).
- **Classify by keyframe DIRECTION — replay only true entrances.** Keep fade-IN (0→1) entrances; exclude mount-time fade-OUT transients (e.g. "Copied!" tooltips). ALSO exclude transform-only loops whose LAST keyframe is non-identity (a diagonal sheen `translateX(100%)→translateX(-100%)`): replaying them as an entrance forces `transform:none` and FLATTENS the element. Rule: an entrance settles to identity (`opacity:1; transform:none`); anything settling to a non-identity transform is a loop → handle as continuous. When scaling across routes, match by className TOKEN-SUBSET with a parent-class fallback.
- **Replay via WAAPI `element.animate(keyframes, timing)`** — no need to re-introduce the original library. Trigger by load / IntersectionObserver (at the captured fraction) / hover. Match lifted elements by a stable fingerprint (className + text + stagger order; DOM index is NOT portable); report match rate, log unmatched.
- **Continuous / interactive animations are NOT a skip-by-default boundary — they must be REIMPLEMENTED.** rAF/JS-driven loops and interactive effects (rotation/bob/pulse, cursor-tracking, physics, drag) mutate `transform` per frame and are INVISIBLE to `getAnimations()` — keyframe-replay can't reproduce them and a WAAPI-only sweep won't even detect them (often the dominant share of a design-forward page's motion). DETECT by per-frame sampling (computed `transform` over time, no interaction; frame-to-frame change = continuous) — but per-frame change is necessary NOT sufficient: the element must ALSO be VISIBLE (opacity > 0, in-viewport) for the motion to be real (a `opacity:0` skeleton shimmer that "ticks" is invisible on live's settled page — reproducing it visible is a REGRESSION). Gate the mover count on visibility; confirm against live's SETTLED visible state. CHARACTERIZE + MEASURE each (rotation: period+direction+easing; oscillation: amplitude+period; cursor-tracking: pointer→transform mapping with clamp/range) — measure, don't guess. REIMPLEMENT: CSS `@keyframes` (infinite) for determinate loops, rAF/pointer handler for interactive; honor `prefers-reduced-motion`. Only a genuinely irreproducible effect (after an honest attempt) may be a documented boundary.
- **Verify:** `getAnimations()` > 1 during load and growing on scroll (vs static ~1); a PER-FRAME mover count approaching live's (the only check that catches continuous animations); an interaction probe for cursor-tracking; load-sequence screenshots (0/0.4/1/2s) progressing and settling to the live end-state; settled end-state unchanged from the static build; R23 vision. → dimension **D19**.

### R28 — animated/count-up numerics

Count-up / animated-number components (e.g. `<number-flow>`-style) start empty and fill via JS; a pre-settle snapshot captures empty elements, and FIX_ANIM can promote opacity but cannot invent missing text. Extract must take a SETTLED capture (fixed settle timeout) or a dynamic-value table; Build bakes the captured final value as static text and flags it as a live-data field. Residual live-data drift between two captures is a known boundary (R20), not a defect.

## C.5 — Asset & CSS

### R7-1 / §3b — Resource download

(Defined in C.1 above — every byte the page references, every state, every type, manifest with zero undocumented gaps.)

### §3c — Asset reference tiering (study vs registry promotion)

`templates/<target>/` is a **study tier**:

| Tier | Direct CDN ref of live's branded asset | Self-made equivalent | Generic placeholder |
|---|---|---|---|
| `templates/<target>/` (study) | **Allowed** (comment marks source + TODO for promotion) | Allowed | Allowed, not preferred |
| `templates/<target>-proxy/` (ceiling lane) | Required (it IS the proxy) | n/a | n/a |
| `registry/components/` (promotion) | Not allowed | Required | Allowed |

In study tier, the canonical pattern references the local §3b download (with the original URL recorded for traceability), marked `// SOURCE: <cdn-host>/… // TODO(promotion): replace with self-made equivalent`. This avoids inventing self-authored SVG mockups during study when the honest downloaded reference is faster and not commercially deployed. Self-made assets remain required for promotion / marketing pages.

### R32 / §3b' — Self-containment & offline-render

> R32 extends "local only" from the target's own assets (§3b) to **every external host**: the clone must render with byte-equal fidelity when the original site AND every third-party host is unreachable — font CDNs (`fonts.googleapis.com`, `fonts.gstatic.com`), script/lib CDNs (`jsdelivr`, `unpkg`, `cdnjs`, `ajax.googleapis.com`), texture/asset hosts, analytics, anything.

**Self-hosting a third-party font/CSS means parity, not approximation.** Replicate the EXACT CSS link(s) the live page references (all of them, same `<link>` order), download every `url()` they resolve to with a real-browser UA, rewrite to local paths — so the local `@font-face` cascade selects the SAME font files the live browser renders. Re-requesting a different css2 query yields a different gstatic file and drifts small-text rasterization (a gap, not a self-host).

**Scope — render-time assets only.** An external **hyperlink destination** reached on user navigation (e.g. a "Book a call" link to `cal.com`) is genuine behavior, never fetched during render — allowed. The only permitted render-time external dependency is one genuinely impossible to self-host (a live-data iframe, a DRM-gated stream); it must be listed in `METHOD_LOG.md` under the **same strict platform-impossibility definition** used for graduation. "Looked fine online" is a gap.

**Verification (machine-checkable):** a Playwright pass aborting every request whose host ≠ local origin, loads to `networkidle` + settle, asserts (1) zero aborted render-time requests except listed platform-impossibility exceptions; (2) zero console errors and zero page errors; (3) key render markers present — every `document.fonts` family used on visible text is `status === 'loaded'`, hero + primary interactive component(s) rendered. Emit `loop-NNN/offline-render.json`. Failing blocks review-ready (Completion gate item 15).

### R15 family — asset integrity (collect ALL referenced assets, zero broken)

> A clone shipped with broken images: build agents preserved verbatim `<img src>` paths correctly, but the asset-gathering step had only downloaded fonts + a handful of files. 42 content images were referenced but never fetched → silent 404s, invisible to static-pixel + height scoring.

- **R15-1 — exhaustive asset collection.** Harvest EVERY asset reference, not just fonts/CSS: scan all captured DOMs for `src`/`href` ending in image/media extensions (png/jpg/jpeg/svg/webp/gif/avif/mp4/webm) AND scan all shipped CSS for `url(...)`. Download every one, preserving its path under `public/` (decode URL-encoding like `%28`→`(` for the filesystem path; try both raw and encoded URLs when fetching). Content images live in their own path trees, not with fonts/CSS.
- **R15-2 — broken-image gate (separate from pixel score).** After build, load each route headless and assert ZERO failed image responses (4xx/failed) AND ZERO `<img>` with `naturalWidth===0`. Its own pass/fail gate: `broken_assets == 0` for graduation. Re-run after any asset change.
- **R15-3 — agents preserve paths; the harness supplies files.** Build agents keep verbatim asset `src` paths (do not invent/rename). It is the extraction/asset step's job to ensure every referenced file exists locally. If an agent flags a missing asset, fetch it — never substitute or drop silently.

### R27 — CSS-in-JS runtime extraction

When recon detects a CSS-in-JS runtime (styled-components / emotion / goober …), extract the runtime CSSOM, not just the DOM + compiled bundles. Such libraries inject rules via `CSSStyleSheet.insertRule` into an empty `<style>` that never serializes to captured HTML and is in no compiled `/_next/static/css/*` bundle; an Approach-B verbatim-CSS lift silently drops them, and layout-critical rules (grid containers, sticky positioning) vanish → gross height/layout drift. Extract: walk `document.styleSheets` on the live page (recurse `@media`/`@supports`, skip already-captured real `.css` files, dedupe), emit to a static artifact, link it. No-op for targets without a CSS-in-JS runtime (gate on recon).

## C.6 — Builder-branches

### R22 — upfront dynamic-discovery pass (stop discovering reactively)

> ★ Across targets the cloner kept discovering dynamic behaviors REACTIVELY — only after the user pointed at them. ROOT CAUSE: extraction captured STATIC DOM only; all dynamic dimensions were discovered post-build. The fix: FRONT-LOAD a comprehensive dynamic-discovery pass that runs EVERY probe at EXTRACTION time and emits a build-spec.

Before ANY build, produce `source/public-artifacts/dynamic-manifest.json` covering EVERY dimension, by RUNNING the probes on live (not reading static DOM): (1) **scroll-states (D17)** — scroll-probe every distinct-template route at N fractions, record whether the scene changes; (2) **interactions (D5–D8)** — self-verify/interaction-crawl every route (desktop+mobile), list every click/hover/toggle/dropdown/tab/accordion/menu effect + end-state; (3) **3D/WebGL (D9, R14-6)** — network-capture 3D asset loads + shaderSource interception (R14-3), list every scene, assets, renderer, bindings; (4) **videos/media** — capture runtime-injected video srcs; (5) **time-animation (D7/D9)** — entrance/cycler/marquee inventory; (6) **breakpoint-conditional (D10)** — responsive DOM-swaps per route. The manifest is the BUILD CONTRACT: a build that doesn't cover a manifest entry is incomplete BY DEFINITION. gate-audit checks coverage against it. NO build agent is dispatched until the manifest exists.

### R25 — detect the builder, apply its known protocol upfront

> Builder identity is detectable at recon, so its known failure modes must become an UPFRONT protocol, not reactive rediscovery. Framer sites recurred as the hardest, lowest-completion class.

At recon, classify the builder and apply its playbook before building. Detect via `<meta name="generator">`, asset hosts, runtime globals: Framer (`generator=Framer`, framerusercontent.com, `__framer`), Webflow (`w-mod-js`, webflow.js), Next.js (`/_next`, `__NEXT_DATA__`), Astro (`_astro/`, astro-island), Nuxt (`__NUXT__`), Vite (module assets). Next/Astro/clean-React = straightforward verbatim extraction (98–99 typical).

**FRAMER PLAYBOOK (apply ALL upfront when generator=Framer):**
1. **Responsive multi-DOM variants** — Framer ships SEPARATE breakpoint subtrees (Desktop/Tablet/Phone), client-swapped at its breakpoints (commonly 1200/810/390). Capture the hydrated DOM at EACH breakpoint per route, and CSS-swap fragments (`display:none` the off-width variant) at the live breakpoints.
2. **CSS is inline + per-page** — Framer inlines CSS in `<style>` (500KB+) AND ships per-page sheets carrying section heights. Inject the global inline CSS AND every route's own sheet; missing per-page CSS collapses pages to half height.
3. **Assets** — framerusercontent.com images/videos → `/_cdn`; self-host ALL fonts (framerusercontent + gstatic, often 200+ woff2); rewrite `@font-face`.
4. **WebGL canvas effects** (Unicorn Studio / Framer gradient) — relocate the canvas to a fullscreen overlay + clip-screenshot the live frame (toDataURL is blank without preserveDrawingBuffer) → ship as a background image (desktop+mobile). Classify canvases by stable `data-us-project` id, not brittle dimensions.
5. **Framer Motion interactions** — carousel/slideshow (transform-track + autoplay+drag), accordion (VARIANT-SWAP: closed item has NO answer DOM — extract answers from the live OPENED-variant DOM), hover variants. Wire as client islands bound to pointerdown/pointerup (Framer ignores synthetic clicks; R18-5).
6. **Appear effects** — elements with inline `opacity:0` + transform are Framer appear-animations whose JS we strip → set to visible end-state or content is invisible.
7. **Fragment wrappers = `display:contents`** — Framer's flex layout breaks if injected fragments add a sizing wrapper; use `display:contents` so wrappers are transparent to layout.
8. Expect a lower static ceiling (~97 vs 98–99) from hashed-class subpixel + carousel autoplay phase (R20); rely on R23 vision for the real verdict.

(Webflow = IX2 interactions JSON; Three.js/custom WebGL = R14-6 live render or R24 verbatim-mirror the canvas.)

### R24 family — reconstruction is PRIMARY; verbatim-mirror is a minimal embedded last resort

> The deliverable is an EDITABLE reconstruction (a reusable design basis), not a hosted copy. (P1.)

- **R24-1 — reconstruct everything; never mirror a whole route or page.** Layout, text, sections, styles, standard interactions, and ALL routes are rebuilt from extraction (editable code). A route-level or page-level verbatim mirror is FORBIDDEN as an end state.
- **R24-2 — verbatim-mirror ONLY the irreproducible component, at minimum surface.** When a single component is a custom real-time renderer that reconstruction provably can't make pixel-identical (custom multi-pass NPR/WebGL/3D after ~2–3 honest passes), embed JUST THAT COMPONENT (the canvas/widget) as an isolated verbatim unit (iframe/element clipped to its bounds), surrounded by RECONSTRUCTED chrome. The mirror surface = only the canvas, never the hero's text/layout/nav. Mark the embedded unit as a non-editable origin black box.
- **R24-3 — the mirror is quarantined.** Surrounding chrome, nav, and all sibling routes are the rebuild; internal-link clicks from any mirror unit hard-navigate to reconstructed routes; the mirror's hosted assets are namespaced (e.g. `/origin-<component>/`) so they never replace reconstructed assets.

Decision test: try reconstruction first (always). Only if a specific COMPONENT's internal renderer can't be reproduced pixel-identical do you embed that one component verbatim — minimized to its canvas, everything around it rebuilt.

---

# Part D — Verification harness & graduation

## D.0 — Target startup contract

Before implementation work starts, create or verify:

```txt
targets/<id>/
  README.md
  COMPARE.md
  METHOD_LOG.md
  ARTIFACT.md
  source/notes.md
  verification/capture-config.json
```

`COMPARE.md` begins unchecked. Do not pre-check a line without evidence paths.

## D.1 — §0 Measurement integrity (R8-1)

No downstream score — static pairs, §8 content coverage, visual-diff inspection — is valid until these checks pass. A loop whose measurement pipeline has not been validated by §0 produces numbers, not evidence. (P2.)

- **Check 1 — Settled-state capture.** Before any full-page screenshot: scroll the full document height in steps (e.g. 200px / 150ms settle) to trigger `whileInView` IO callbacks, lazy-load thresholds, scroll-activated animations; return to top; wait for all animation handles to settle (zero active WAAPI, no pending RAF with visible layout change); only then screenshot. Post-capture state must satisfy: elements with computed `opacity < 0.05` (after decorative effects) ≤ a small count (e.g. ≤5); lazy resources loaded (no `loading="lazy"` still pending). Log `loop-NNN/capture-settled-state.json`.
- **Check 2 — Live-vs-live self-comparison (scorer self-test).** Feed the same reference image through the scorer compared to itself; it must return its maximum (100/1.0). If not, the scorer has a bug — stop, fix, recapture. Record `loop-NNN/scorer-self-test.json`. (This is P2's metric-self-faithfulness as a runtime gate; R8-2 is its design-time counterpart.)
- **Check 3 — First-loop human/vision sanity.** At loop 001 of any new target and after any capture-pipeline change, at least one capture PNG is eyeballed by a human or vision model and confirmed "this depicts the live page as a browser renders it." Record in `METHOD_LOG.md` under `§0 sanity`. Once per target initialization, not every loop.
- **Check 4 — Ground-truth text completeness (R9-1).** After each §3a extraction, assert every entry in `loop-NNN/text-content-canonical.json` appears in the freshly extracted `text-content.json` for the matching breakpoint. The canonical file is built once per target at init — known-visible strings eyeballed/vision-verified from live (every section heading, sub-heading, primary CTAs, footer block headings). Missing entries mean the extractor under-reports; fix and re-run before the loop proceeds. Record `loop-NNN/text-content-completeness.json`. Blocks Stage 4 exit.

Graduation dependency: Stage 4 exit requires `capture-settled-state.json`, `scorer-self-test.json`, and `text-content-completeness.json` (R9-1) all present and passing.

## D.2 — Evidence lanes

### §1 — Visible browser lane

When the runtime can display a browser, open reference and local pages in a visible browser at least once per loop. Record in `METHOD_LOG.md` (reference URL, local URL, viewports, human-visible mismatch, evidence paths). Headless screenshots are still required but do not replace the visible pass.

### §1' — Annotated visual diff inspection

The automated counterpart to §1: read the diff PNGs the score pipeline already generates and emit a human-readable difference list. For each `(ref, local, diff)` triplet: binarize above noise floor; find connected regions and classify — `local` empty + `ref` populated = **MISSING_LOCAL** (build gap), `ref` empty + `local` populated = **EXTRA_LOCAL** (overbuild), both differ = **MISMATCH** (value drift); for each region record bounding box, area, category, proximate selector. Emit `loop-NNN/visual-diff-inspection.md` — each entry is an actionable build instruction. **Graduation rule:** zero MISSING_LOCAL and zero MISMATCH across every captured pair.

### §2 — Computed-style lane

For the current lowest-scoring visual gap, collect one focused computed-style sample before guessing CSS (selector path, bounding rect, font family/size/weight/line-height/letter-spacing, colors/backgrounds/borders/radius/shadow, transform/filter/animation/transition when relevant, why the finding changes the reusable component). Original side: read it from the `rdea capture` outputs (`hydrated-dom/<bp>/<slug>/computed-styles-tree.json`, `box-table.json`, `cssom.css`, `hover-rules.json`) or a guarded `rdea` lane; never attach DevTools, Chrome DevTools MCP or an ad-hoc browser script to the live original (that bypasses the network guard). Clone side: DevTools or `getComputedStyle` on localhost.

### §3 — Public artifact reverse-tracing lane

For public websites, fetch (through `rdea capture`, never an unguarded fetch) and classify browser-delivered artifacts under `source/public-artifacts/` (assets.json, asset-summary.json, live-classification.json, INSPECTION.md). Record presence of: HTML snapshot, CSS/JS chunk list, source-map check, fonts, raster/vector/media assets, media/canvas/SVG/animation classifier output. (Extraction lanes §3a–§3d and §9 are in Part C.)

### §4 — Interaction-state matrix lane

Do not mark visible-control coverage complete without an interaction matrix (`verification/interaction-candidates.json`, `verification/interaction-matrix.json`). Per safe candidate: selector/text/role; type; pre-state screenshot; post-action screenshot when state changes; DOM/class/style/aria/data-state delta; baseline/regression/releasable classification; structural parity status. A checklist may sample repeated duplicate links, but the inventory must explain the sampling. (The active counterpart is R33/§4' in Part C; route discovery is R10 §4'.)

### §5 — Structural parity lane

A control/section is not complete because text matches. Record for the current lowest-scoring state: icon presence + family, hierarchy/nesting, grid/card/column composition, spacing/padding/gap/density, emphasis + affordance placement, hover/active/expanded appearance.

### §6 — Exact ceiling lane (5-loop regression rule)

Create a local exact/public-artifact mirror or proxy lane where possible; use it to compute `ceiling_score` and normalize reusable-template scores. If no exact lane exists, `normalized_score` must still be recorded with an explicit `ceiling_basis`. A provisional `ceiling_basis` is allowed only with a `METHOD_LOG.md` entry that names the specific blocker, links the evidence proving it, and files a follow-up to revisit once a proxy lane is feasible. **A provisional ceiling that persists past 5 loops without any proxy-lane attempt is a methodology regression — the loop must pause and address the ceiling before further iteration.** (P2 — iterating against an unmeasured ceiling makes `normalized_score` meaningless.)

### §7 — Motion evidence lane

When the target uses any visible animation, scroll-linked transform, or stateful transition, motion must be measured, not assumed (the rubric weights Motion 20%, unsatisfiable by static screenshots). Required (≥1 sample per distinct motion family): `verification/motion-inventory.json` (selector, type, trigger, viewport), frame-level captures at fixed timestamps (e.g. 0/120/240/480/900ms) for ref and local, a `getAnimations()` snapshot for at least the lowest-scoring motion section. Motion scoring contributes via dynamic/frame pairs (`kind:"frame"`/`"state"`). If no meaningful motion exists, document it with the classifier output (`live-classification.json` `animated: []`). (Extraction is R7-2/§9; reproduction is R30; this lane scores how well the build matched.)

### §8 — Content coverage lane (R8-2 symmetric inner_blocks)

A clone with high pixel similarity on the visible region can still be visually incomplete (cropped-overlap scoring + lenient height penalty). This lane measures content presence directly.

**R8-2 — metric self-faithfulness test.** Every metric here (and any new metric anywhere in this gate) must pass: at true visual identity (live vs live, or a known-perfect clone) the metric returns its maximum (1.0/100). An asymmetric metric (counts differently for live vs local due to platform-specific DOM) is structurally biased and must be rewritten as symmetric before use. (P2.)

Required sub-metrics → `verification/content-coverage.json`:
- **`section_count_parity`** = `local_main_sections / live_main_sections` (main sections via semantic landmarks or framework markers; match by name where possible).
- **`section_density_avg`** = mean over present sections of `(local_inner_block_count / live_inner_block_count)`. **`inner_blocks` symmetric platform-neutral definition (R8-2):** count of descendant elements that are media (`img`,`video`,`button`,`a`,`svg`) OR whose direct child text nodes concatenate to ≥5 chars. Apply identically to live and local — never count platform-specific wrapper elements on one side only; the same selector query runs against both.
- **`asset_count_parity`** = `local_real_assets / live_real_assets` (real images excluding empty placeholders, video sources, custom fonts, named icons).
- **`multi_route_parity`** = mean over live routes of each route's content-fidelity ratio (R7-6) — NOT route existence; a stub scores 0 for that route; a route absent locally scores 0. **Existence ≠ completion.**
- **`height_ratio`** = legacy `structural_height_ratio`, kept as composite indicator only.

Hard rules (block the completion gate): `section_count_parity < 0.5` → cannot claim site-level completion, `weighted_score` capped at 60; `asset_count_parity < 0.1` → scorecard auto-tagged `"scaffold": true`, not review-ready; `multi_route_parity < 1.0` → deficient routes listed in `COMPARE.md` with per-route content-fidelity scores, cannot mark "site-level" complete; `height_ratio < 1.0` → full-page pair scores capped by a graded penalty `cap = 50 + (height_ratio − 0.5) × 100`, clamped `[0,100]`.

Composite: include `content_coverage_score` (recommended weight ≥0.15; suggested `0.3×section_count + 0.3×section_density + 0.2×asset_count + 0.1×multi_route + 0.1×height_ratio`; tune per target if a sub-metric is structurally unattainable). **Multi-breakpoint (R8-4):** the sub-metrics + static-pair captures run per-breakpoint × per-route; report a nested `breakpoints → routes` map plus a `rollup` (mean across breakpoints × routes, used by hard rules + completion gate). Single-breakpoint coverage is a methodology gap. **Dynamic scaffold weight:** when `asset_count_parity < 0.1` fires, raise `content_coverage_score` weight to **0.50** so the composite reflects absence rather than averaging a well-built hero with an empty body (the 0.15 default applies to non-scaffold loops only).

### Ledgers (the closure artifacts — P5)

A graduation-blocking ledger exists for each closure concern: **route closure** (`route-graph.json` + `external-links.json`, R10/R16/R31), **link integrity** (R31/R16-2), **interaction depth** (`interaction-ledger.json`, R26-6), **interaction coverage** (`uncovered.json`, R12-5), **motion** (`brand-motion-spec.json` + load-seq PNGs, R30/D19), **static-pair scoring** (scorecard pairs), **vision** (`visual-gap-report.json`, R23). An absent or empty ledger blocks graduation.

## D.3 — Vision-judged comparison (R23)

> ★ The static-pair MAE metric is BLIND to animated/3D/scroll fidelity (P3). For any manually-built, animated, 3D, scroll-driven, or interaction-heavy target an AUTOMATED PIXEL SCORE IS INSUFFICIENT — the methodology MUST open BOTH original and clone in a browser and compare them as a viewer would.

Per target (mandatory when any of D7/D9/D17/3D/WebGL/scroll apply; recommended always):
1. **Capture matched states** of original vs clone at the SAME conditions: each route × breakpoint × scroll-fraction (D17) × post-interaction state (D5/D6) → `visual-compare/<state>_{live,local}.png`.
1b. **Load-sequence capture (flash/hydration):** also snap each route at 0.4s/1s/2s after navigation (not just settled) — catches transient flashes, fallback→canvas swaps, and wrong post-hydration states (a faithful FIRST paint that degrades on hydration is a real bug).
2. **Vision judgment** (a vision-capable agent, or the main loop reading the pairs): per pair, describe what a viewer sees on each side and rate the match on dimensions the metric misses — layout, color/palette, shading/render-style, motion presence, content correctness, 3D scene identity. Output `visual-gap-report.json` (per-pair `{state, verdict: match|minor|major, what_differs}`).
3. **Gaps drive the loop:** every `major`/`minor` becomes a build target; re-run after fixes.
4. **No graduation without a clean vision pass:** the static score can be 99 and the clone visibly wrong (or 89 and faithful) — the vision verdict, not the MAE, gates done-ness for animated/3D targets. Harness: `rdea visual-compare` + a vision agent pass.

## D.4 — Functional 3D-identity lane (R20)

The static-pair metric is BLIND to live-animated 3D (a faithful live render scores the same as a frozen PNG, ~89). For animated 3D/WebGL, verify FUNCTIONALLY: same asset (glb/splat hash), same renderer, same camera framing (silhouette bbox within tol), animation present (inter-frame delta > 0) — NOT pixel equality. Record this lane in the scorecard; do not let a static ~89 imply low fidelity when the 3D is actually live and correct. (P3; pairs with R14-6 reproduction.)

**D17/R21 — scroll-progress is first-class; the static fullPage pair is BLIND to it.** A GSAP-pinned / scroll-jacked section occupies scroll-space in which the scene CHANGES (camera dolly, 3D morph, splat-world transitions); a single fullPage screenshot flattens all states into one composite and can score ~89 "passing" while the entire scroll-narrative is unbuilt. Recon detects the signal (`pin-spacer`, `position:sticky/fixed` on a tall section, ScrollTrigger) — that signal MUST bind to a scroll-probe lane (R19-2): sample the section at N scroll fractions (0,0.1,…,1.0) on live and local, screenshot the pinned region at each, compare. When recon finds a pin/scroll-jack, never render it merely at-rest — instrument the scroll-states and build each.

## D.5 — Self-verification sweep (R18) — the user's eye, automated

> ★ Through many targets, every interaction/motion gap was first found by the USER browsing the clone and pointing. R18 replaces human pointing with an executable sweep that runs per target, post-build, inside the loop.

- **R18-1 — the sweep (`rdea self-verify`).** For every interactive element on every distinct-template route, apply the SAME trigger to live and local and machine-compare: (a) EFFECT CLASS (route/state/noop must match, route destinations equal); (b) MOTION ENERGY E(t) — rAF-sampled Σ|Δrect|+|Δopacity| over the trigger's section for 700ms (catches teleport-vs-slide, missing tweens, wrong durations without knowing which element animates); (c) HOVER (real-mouse element-region diff both sides). Element identity = same inventory run on both DOMs (clone DOMs are near-identical; index+tag+label matching is reliable — unlike cross-layout parity matching, a candidate-generator only).
- **R18-2 — gap-report drives the loop.** Output `gap-report.json`: every mismatch is an actionable build target. Loop = build → sweep → fix gaps → re-sweep until gaps = 0/justified. Residuals must be DIAGNOSED, not gamed.
- **R18-3 — sweep EVERY breakpoint.** Interactive inventories are viewport-dependent: mobile-only controls (hamburger, mobile accordions) are `display:none` at desktop width → excluded by the visibility filter → never verified. Run at desktop AND mobile (`--viewport mobile`). Detect with REAL mouse clicks at coordinates (hit-testing), not synthetic `el.click()`.
- **R18-4 — END-STATE visual comparison (designed ≠ implemented).** "It opens" is not "it opens THE SAME": after each state-trigger, screenshot the full post-trigger viewport on BOTH sides and compare (coarse in-sweep flag + saved PNG pairs for PIL-grade diff). (Caught: a mobile menu that "opened" on both sides while live was a fullscreen sheet with a collapsible accordion + bottom-pinned CTA and local was a flat header dropdown — invisible to effect/motion/hover dimensions.) Meta: audit promised dimensions against implemented ones — a designed-but-unimplemented clause is a silent hole.
- **R18-5 — top-layer / synthetic-click false-negatives.** `el.click()` + section-scoped motion-energy reports false `EFFECT noop` for (a) `<dialog showModal()>` and other TOP-LAYER overlays (render outside the triggered section → section E(t)≈0) and (b) handlers needing a real pointer. When the sweep flags noop on a menu/dialog/overlay trigger, CONFIRM with a real Playwright locator click + assert the opened artifact (`dialog[open]`, link count) before treating it as a gap. (Symmetric to "trust the user over brittle checks": also distrust brittle checks that under-report.)

(Note: **R14-5** — block ALL third-party runtime widgets during capture — is documented in Part C.4 as a measurement rule that pairs with this sweep.)

## D.6 — Mandatory per-target execution checklist (R17)

> Rules that live only in prose get skipped under build momentum. This checklist is the execution contract: EVERY item must be RUN and its result RECORDED in `verification/gate-checklist.json` before any "done/near-graduation" claim. An unchecked item = the claim is false. Items may be N/A only with a recorded reason.

1. **R11 probe** — N≥4 loads, variance axes recorded (`deterministic: true|axes`).
2. **R16 route closure** — discovery UNCAPPED to convergence; total + in/out-of-scope split (`routes_total/in_scope/built`).
3. **R15 asset integrity** — all DOM+CSS refs harvested + downloaded; post-build broken-image probe = 0 (`broken_assets: 0`).
4. **R16 link integrity** — post-build internal-link scan; broken = 0, out-of-scope exclusions listed (`broken_links: 0 + excluded[]`).
5. **R12 interaction crawl** — crawler RUN on live (home + every distinct template min), state edges recorded (`live_state_edges: N`).
6. **R13 interaction parity** — every live state edge has a local behavioral 1:1 verification; parity % is a candidate-generator, the GATE is the per-edge behavioral check (`edges_verified: N/N + unimplemented[]`).
7. **§0 measurement determinism** — animations/videos/clocks frozen on both sides; live self-consistency spot-check (`measurement_deterministic: true`).
8. **Static pairs** — all routes × breakpoints scored; heights exact; scores recorded.
9. **Dynamic fidelity (R14)** — for each pointer-follow/shader/intro found in (5): quantitative probe run (`dynamic_probes: []`).
10. **Visual side-by-side** — worst-3 pairs eyeballed (band-diff + crops); no unexplained region.

The checklist is the definition of done.

## D.7 — Internal-link integrity + CMS-aware route closure (R31, R16)

### R16 family — uncapped route closure

- **R16-1 — route discovery must reach CLOSURE, never a fixed cap.** Run §4'/R12 with no premature `--max` (or a cap far above the discovered count, then re-run higher if hit). Verify convergence (frontier empty). A cap that's actually reached = under-discovery — treat a hit cap as incomplete, raise and re-run. Report total routes + whether the cap bound the result.
- **R16-2 — link-integrity gate (separate from pixel score).** After build, collect every internal `href` across all built pages and assert each resolves to a built page (200), not a 404. `broken_internal_links == 0` required for graduation — INVISIBLE to pixel/height scoring (the linking page looks perfect; the destination is missing). Classify routes in-scope (marketing/content → build) vs out-of-scope (auth/app/dynamic → excluded + recorded; their links may legitimately leave scope).
- **R16-3 — scope the true route count up front.** Before estimating effort, get the FULL converged route count (not a sample). A content site's long tail (blog/news/changelog/author pages) can be 5–10× the "core" pages — surface the real count so build scope is a deliberate decision, not a silent truncation by an extraction cap.

### ★ R31 — internal-link integrity is a MANDATORY validate-phase gate (D4); route discovery (R16) must be CMS-collection-aware

The recurring "click a nav item / a card → 404" defect comes from two lanes that exist but were not RUN per clone: (a) R16 discovery undercounting the route space, and (b) the D4 link-integrity sweep never executing. Both are mandatory:

- **(discovery, R16) Enumerate CMS collections exhaustively, not just home-linked routes.** Builder CMS systems (Webflow Collections, etc.) expose collection INDEX pages whose ITEMS are often NOT linked from home/nav. Discovery must: find every collection index, crawl EACH index for ALL item links (follow load-more/pagination), AND re-harvest every internal `<a href>` from every already-discovered page; probe each candidate on LIVE; include all 200s. **Discovery must be a FIXPOINT, not a single pass** (P4): CMS detail pages hide MULTI-LEVEL (catalog index → item detail → further detail). Re-crawl every NEWLY discovered/built page for its internal `<a href>`, extend the route set, repeat until a full pass adds zero new live-200 routes (link-closure). Use the R31 internal-link sweep itself as the termination test: when it reports 0 new internal targets, discovery is closed.
- **(verify, D4) Run an internal-link-integrity sweep every clone; zero internal 404s BLOCKS graduation.** Crawl every BUILT page's internal `<a href>`, assert each resolves 200 locally. Any internal link that 404s locally is a defect UNLESS it also 404s on live (a faithful repro of a live dead link — keep it, log it). This single sweep catches BOTH causes of "link goes nowhere": a target route never built (R16 miss) AND a frozen connector control that can't be reached (R26). Cheap, deterministic, gates every done-claim — a clone with dangling internal links is not "one cycle complete."

## D.8 — Stage exit criteria (Stage 1–5)

Each loop runs 5 stages (Extract → Analyze → Build → Measure → Report). A stage **exits** when every criterion is a verified `true`; the orchestrator advances only then. **Design constraints:** every criterion is a machine-checkable boolean (no human judgment), target-agnostic phrasing, quality expressed via a mechanical proxy.

**Stage 1 — Extract.** Every artifact in the extractor's own manifest exists and is non-zero-byte. State-space: each strategy's catalogue exists with `captured + failures == discovered` (no silent drops). Resource download (R7-1): manifest exists; every entry resolves to a local file or a `failure` with a non-empty `reason`; zero undocumented gaps. `summary.json` (R7-4) exists with a `section_order` array + per-section target-height map.

**Stage 2 — Analyze.** Visual-diff-inspection output exists with every captured pair classified. Build-plan exists with exactly one spec block per declared section. Quality proxy: `grep` over the build-plan for deferral phrases (`builder must inspect`, `need lookup`, `TBD`, `needs confirmation`, `unresolved`) returns 0 outside resolution-log tables. Every spec block has all required fields non-empty. Every asset ref resolves to a path in the resource manifest. Every animation ref resolves to an ID in §9 `animation-extraction.json` (or the platform animation artifact); every SVG ref resolves to a local file.

**Stage 3 — Build.** `typecheck` exits 0; `build` exits 0. Every component file the plan declares exists and is imported into the page root. Page-root section render order `==` live section order (from `summary.json` `section_order`). Quality proxy: build-deviation log exists; every entry's `reason` is `boundary` (§3c) or `platform-impossibility`; zero entries `time`/`approximation`/unclassified.

**Stage 4 — Measure.** §0 gate (R8-1): `capture-settled-state.json` + `scorer-self-test.json` exist and pass (if either fails, stop and fix the pipeline). Every capture/score script exits 0. Scorecard JSON exists with every required metric populated (no `null` in required fields). Every live route has its own capture set + score at every breakpoint (R8-4); `multi_route_parity` (R7-6) computed as the mean of per-route content-fidelity across all breakpoints. `content-coverage.json` includes the per-breakpoint × per-route map (R8-4). Scorecard metadata includes `capture_run_id` matching §3a `extraction-manifest.json` (R8-5). Visual-diff-inspection re-run for this loop, output for every route × breakpoint. **Stage 4 exit ≠ high score — exit = measurement completed; the score is the output of this stage, not its gate.**

**Stage 5 — Report.** METHOD_LOG has a new entry for this loop. Comparison report exists (loop N−1 vs N). Graduation check evaluated: every criterion has an explicit PASS/FAIL. Quality proxy: if all-PASS, the report explicitly flags `requires human visual confirmation` and does NOT auto-declare graduation.

**Stage exit ≠ loop done ≠ graduation:** Stage exit = one stage's criteria all `true`; Loop complete = all 5 stages exited (execution correct); Graduation = a loop whose Stage 4 measurement meets the graduation criterion AND a human has visually confirmed it. A loop can complete all 5 stages and the clone still be far from done — stage exit gates execution correctness, graduation gates fidelity.

## D.9 — Mandatory score dimensions

A clone scorecard must be machine-readable JSON and summarized in `COMPARE.md`. Minimum fields: `version`, `loop`, `weighted_score`, `ceiling_score`, `normalized_score`, `passed`, `lowest_scoring_gap`, `blocking_pairs`, `pairs`. Each visual pair: `name`, `viewport`, `kind` (hero/full-page/route/state/frame), `weight`, `rms`, `score_approx`, `mae`, `mae_score`, `pixel_tolerance.within_5/10/20/35`, `threshold`, `passed`, `ref`, `local`, `diff`.

**Required static pair set:** desktop hero, desktop full, mobile hero, mobile full, route-specific hero/full for important routes. **Required dynamic/state pair set** (when the target has any stateful UI): top nav/menu states, section tabs/content swaps, FAQ/accordion states, modal/drawer/video states, scroll checkpoints or frame timestamps when motion matters. A target with stateful UI cannot reach completion using only static pairs; skipping the dynamic set requires a `METHOD_LOG.md` entry stating the target has no meaningful stateful UI, justified against `verification/interaction-candidates.json`. Each dynamic/state pair uses `kind:"state"` or `kind:"frame"` and the same metric shape.

## D.10 — Completion gate

A clone target is not review-ready unless all are true:

1. `COMPARE.md` names the latest loop and links to scorecard JSON.
2. Latest scorecard includes `weighted_score` and `normalized_score`.
3. Latest scorecard includes pair/state-level metrics, not only manual category scores.
4. `METHOD_LOG.md` records which evidence lanes were run and which were skipped with reasons.
5. `interaction-matrix.json` records actual pre/post screenshot paths for each meaningful candidate (a `null` capture for an entry that should have one is an unfinished inventory, not evidence). If no meaningful stateful controls, `COMPARE.md` explains this against the candidate inventory.
6. Motion evidence lane (§7) completed: ≥1 frame-pair set + 1 `getAnimations()` snapshot, or absence-of-motion documented with classifier output.
7. `ceiling_basis` is a real exact/proxy mirror, or a provisional value with a documented blocker + follow-up (§6). Provisional ceilings older than 5 loops without revisit halt the loop.
8. The current lowest-scoring gap is explicit and matches the scorecard.
9. Typecheck/build/runtime smoke checks pass for the local template.
10. The reusable asset boundary is documented: copied for study, generalized, must-replace-before-production.
11. Content coverage lane (§8) completed: `content-coverage.json` with all 5 sub-metrics measured. Targets with `section_count_parity < 0.5`, `asset_count_parity < 0.1`, or `multi_route_parity < 1.0` are blocked unless explicitly tagged `"scaffold": true`. `multi_route_parity` is content fidelity (R7-6), not route count.
12. Resource download lane (§3b, R7-1) completed: `resource-manifest.json`; every referenced resource (every state, every type, incl. `.riv`/`.lottie`/`.json`) resolves to a local file or documented `failure`; build references local paths only.
13. Animation extraction lane (§9, R7-2) completed when the target has motion: `animation-extraction.json` with each animation's source tier; any Tier-3 fallback justified against unavailable tiers 1–2.
14. Every live route built as a full page and measured (R7-5); no route a stub; deficient routes listed in `COMPARE.md`.
15. Self-containment lane (§3b', R32) completed: `loop-NNN/offline-render.json` exists and passes — zero render-time external requests (except documented platform-impossibility exceptions), zero page errors, all used-font + key-component render markers true. Third-party fonts/CSS self-hosted with live-parity link replication.
16. Functional verification lane (§4', R33) completed: `loop-NNN/functional-verification.json` exists and passes — real wheel scroll moves the page, primary nav navigates, sampled controls react to real clicks, zero page errors. No smooth-scroll lib injected onto a static snapshot.

## D.11 — Methodology graduation criterion (binary)

A clone methodology is **graduated** when at least one target achieves **100% visual identity to its live reference** at study tier (CDN asset references allowed per §3c). A site is not one page — the criterion applies **per route, for every route** (R7-5). A clone where home is 100% but `/pricing` is a stub is **not graduated**.

| Surface | Pass condition (per route × per breakpoint) |
|---|---|
| Every static-pair | uncapped pair_score ≥ 99 (1-pt rendering-noise tolerance) + visual-diff-inspection clean |
| Every state-pair (§3d) | pre and post both pair_score ≥ 99 vs ref counterparts |
| Every scroll-checkpoint pair | pair_score ≥ 99 vs ref |
| Every responsive breakpoint | all breakpoints the live site defines (R8-4) pass the above |
| `multi_route_parity` | 1.0 — every live route built and content-matched (R7-6) |
| Every route's page content | measured with §8 sub-metrics vs its live counterpart; no route a stub |
| `visual-diff-inspection.md` | zero MISSING_LOCAL, zero MISMATCH across all pairs of every route × breakpoint |
| §0 measurement integrity | `capture-settled-state.json` + `scorer-self-test.json` present and passing |
| Build deviations log | zero "approximation due to time" — only §3c boundary or genuine platform-impossibility |

Below this bar the methodology is "in progress" — partial scores (75/80/85/90) are milestones, not validation evidence. The 99 (not 100) threshold accounts for irreducible rendering noise (font subpixel, video frame timing, CDN cache variance). Until graduation on ≥1 target, no claim of methodology generalization is valid; generalization to N+1 targets is tested *after* graduation on target N, never as a substitute.

**`platform-impossibility` — strict definition (P2/P5).** A build deviation is `platform-impossibility` ONLY when reproduction is genuinely impossible — the live behavior depends on something that cannot be obtained or rebuilt at all (a private backend API behind auth, a server-rendered response with no public contract, a proprietary runtime with no extractable definition). It is NOT a label for "the tooling was not set up." A downloadable, renderable resource is reproducible by definition — skipping it is a build gap classified `time`. **Rive (`.riv`) and Lottie (`.lottie`/`.json`) are NEVER platform-impossibility** — downloadable payloads with open-source players; "we didn't install the runtime" is a `time` setup gap. Classifying a not-yet-set-up tool as `platform-impossibility` launders a build gap into an exemption — a methodology violation.

**Why binary, not gradient.** Partial fidelity has no utility: promoted to registry → ships wrong patterns; used as visual reference → encodes drift; used as study material → teaches inexact versions.

## D.12 — Auto-progression policy (north star: zero human intervention)

The methodology's ultimate destination is fully autonomous full-loop execution — input: target URL; output: graduated 100% visual-identity clone, no human in loop except initial URL + final review. Current user-checkpoints are interim safety mechanisms with explicit removal conditions.

| Gate | Auto-progress? | Reason / removal condition |
|---|---|---|
| Extract default DOM (§3a) | Auto | Deterministic |
| Extract state-space (§3d) | Auto | Deterministic |
| Visual diff inspection (§1') | Auto | Deterministic |
| **Gap synthesis (Phase 2)** | **User checkpoint (interim)** | Defines next-loop direction. Removal: synthesizer ≥95% agreement with human-curated gap-list across ≥3 targets. |
| Per-component build (Phase 3) | Auto | Each component = atomic pass with typecheck/build verification + verbatim rule + deviation logging |
| Measure (Phase 4) | Auto | Deterministic |
| Report (Phase 5) | Auto | Deterministic |
| **Continue or graduate (post-loop)** | **User checkpoint (interim)** | Resource + graduation decision. Removal: graduation auto-evaluation matches human judgment across ≥5 consecutive loops on the same target. |

**Interrupt protocol:** on `stop`/`cancel`, allow the in-flight atomic pass to finish (no force-kill mid-build/extract/capture), halt all queued downstream gates, report current state, do not auto-resume — wait for explicit direction. **Path to full autonomy:** until both removal conditions are met, both checkpoints remain mandatory; once satisfied, the methodology graduates from "semi-autonomous with user steering" to "fully autonomous within domain" (user involvement = initial URL + final review). Every new gate/lane/rule should be designed to eventually be auto-executable; rules requiring perpetual human judgment are red flags (incomplete extraction or incomplete operationalization).

## D.13 — Fresh-build assertion (R29)

Assert a FRESH build before every scoring capture. Killing the dev/prod server by a wrong process name leaves the old server bound to the port; a new start fails to bind and the STALE build keeps serving → byte-identical scores against old output and a false "still broken" reading. Before capture the harness must: kill by the real process name + free the port, then verify the served build identity (BUILD_ID / build mtime / an injected build-hash header) is current. Treat a stale-build capture as an invalid measurement.

## D.14 — Gate-integrity audit (R19-2) and loop behavior

**R19-2 — design must bind to execution.** A rule/dimension that exists only as prose is a silent hole. Per target, an audit must verify mechanically: each D# row → (a) the probe FILE exists, (b) it RAN against this target (artifact file exists, fresh), (c) its result is in the scorecard/checklist. Tool headers/docs claiming dimensions they don't implement = audit failure. (This generalizes §0's scorer-self-test to the whole gate.)

**Loop behavior.** The loop may not complete a clone task by satisfying only `weighted_score` / `normalized_score`. It must prove the score came from the full evidence lattice (Parts B–D) or explicitly mark the target incomplete.

---

# Appendix — Changelog, status flags, case-study origins

Source-of-truth for "when/why a rule was added." Rule bodies above carry only the normative requirement; their dated origin and PROVISIONAL/locked status live here.

## Status flags

| Status | Meaning |
|---|---|
| PROVISIONAL | Derived from one validation target; locked as universal only after holding on a second, structurally different target. |
| UNIVERSAL | Validated on ≥2 structurally-different targets. |

## Changelog (rule-id → when-added → origin, one line)

| Rule / Dimension | When | Status | Origin (one-line) |
|---|---|---|---|
| R4 | early | — | "Generic SaaS equivalents" syndrome (Round 4): build invented values when exact values were extracted. |
| R5 / §3d | 2026-05-19 | — | Parallel-by-type state-space extraction: consolidated 196s → parallel 61.9s (3.17×), Modal agent found +2 CTAs. |
| R7-1 / §3b | early | PROVISIONAL | Clone referenced live CDN URLs at runtime → not offline-stable; download the actual bytes. |
| R7-2 / §9 | early | PROVISIONAL | An earlier draft framed R7-2 as "transition frame capture" — wrong; source-config parsing is the method (97.9 vs 89 vs 80). |
| R7-4 (summary.json) | study-tier loop | — | `computed-styles-tree.json` at 333 KB but only 2–3 values drove the build → high-leverage compact extract. |
| R7-5 | early | — | A site is not one page; every route is a build + measure target. |
| R7-6 | early | — | `multi_route_parity` is content-fidelity, not route existence; stubs score 0. |
| R8-1 / §0 | first target | PROVISIONAL | Measurement integrity: no score trusted until settled-capture + scorer self-test + sanity pass. |
| R8-2 | first target | PROVISIONAL | Asymmetric §8 metric couldn't reach 1.0 at true identity → metric self-faithfulness test. |
| R8-3 | first target | PROVISIONAL | Compiled-DOM verbatim failure (Round 8): copying absolute-positioned Framer DOM yields empty boxes. |
| R8-4 | first target | PROVISIONAL | Single-breakpoint miss (Round 8): desktop read high while mobile entirely broken. |
| R8-5 | first target | PROVISIONAL | Mixed extraction provenance (Round 8): artifacts from different capture runs. |
| R9 / R9-1 / R9-2 / R9-3 | loop-004 on site L | PROVISIONAL | A section h2 (39 missed fragments): extractor false-negative + `curl+grep` misread `ssr-variant hidden-*`. |
| R10 (R10-1…R10-9) | 2026-06-08 | PROVISIONAL | site A shipped 3 of ~26 routes; href-only discovery missed JS-router nav; "upgrade" mis-denylisted. |
| R11 (R11-1…R11-3) | 2026-06-08 | PROVISIONAL | site C rotates 22 editor themes/load; single-load scaffold captured one variant, avg 22. |
| R11-1 (pixel signal) | 2026-07-23 | PROVISIONAL | site D: probe returned `deterministic: true` while home band 1 ran an infinite 11-label text rotator + a 51-logo marquee — all labels live in the DOM at every load, so no DOM token varies while the rendered pixel is time-dependent. Signature extended with a post-settle rendered-viewport hash. |
| R12 (R12-1…R12-5) | 2026-06-09 | PROVISIONAL | site A missed deep click→state→route chains; unified BFS converged site B to full 32-route graph. |
| R13 (R13-1…R13-4) | 2026-06-09 | PROVISIONAL | site A static 98.54 while sidebar-collapse, hover-tilt, hero cards silently static; parity surfaced 4 gaps. |
| R14 (R14-1, R14-2) | 2026-06-10 | PROVISIONAL | site A membership-card tilt reproduced INVERTED; passed static + presence, only quantitative scorer caught it. |
| R14-3 | 2026-06-10 | PROVISIONAL | site A shader cloned as a GUESS (`<Warp>`) vs live `<Dithering>`; deterministic uniform extraction. |
| R14-4 | 2026-06-10 | PROVISIONAL | site E pill: matched magnitude but teleport+fade; x(t) trajectory probe exposed it. |
| R14-5 | 2026-06 | — | A third-party sales-chat iframe over /pricing & home was measurement noise; blocking lifted home 97.5→98.95. |
| R14-6 | 2026-06-15 | — | site F Three.js hero falsely called "proprietary"; loads standard glb/spz/riv + the site's OSS Spark.js. |
| R15 (R15-1…R15-3) | 2026-06-11 | PROVISIONAL | site G shipped 42 unfetched content images → silent 404s invisible to pixel/height scoring. |
| R16 (R16-1…R16-3) | 2026-06-11 | PROVISIONAL | site G `--max 50` hid ~80% of 219 routes → models-page card click 404'd. |
| R17 | 2026-06-12 | — | THIRD repeat of "gate exists but not executed" (site A/site G/site E) → mandatory per-target checklist. |
| R18 (R18-1…R18-5) | 2026-06-12 | — | Every interaction/motion gap was found by the USER pointing; automate that eye. site E: 26 gaps, 0 pointing. |
| R19 (R19-1…R19-3) | 2026-06-12 | — | A gap surviving 6 loops is a DESIGN problem; taxonomy + gate-integrity audit fix the loop's design. |
| R20 | 2026-06-15 | — | site F: faithful live 3D scores same as a frozen PNG (~89); functional 3D-identity lane. |
| R21 / D17 | 2026-06-15 | — | site F scroll-pinned 3D narrative scored home 89 while NONE of the scroll-states existed. |
| R22 | 2026-06-15 | — | Recurring reactive discovery; front-load a dynamic-manifest build-contract at extraction time. |
| R23 | 2026-06-15 | — | Real fidelity gaps were always caught by the user's eye in a browser; formalize vision-judged comparison. |
| R24 (R24-1…R24-3) | 2026-06-15 | — | Deliverable clarified as editable reusable design; reconstruction primary, verbatim-mirror minimal/quarantined. |
| R25 | 2026-06-16 | — | Framer sites recurred as hardest class (site L 32 loops; site I 96.72); builder playbooks upfront. |
| R26 (R26, R26-2…R26-6) | 2026-06-17 | mandatory | Clean Next.js target scored 94–99 while EVERY interactive control was dead; full-depth ledger added. **ENFORCED (not a deferrable lane) — user-flagged as the chronic gap: every clone matched pixels while JS nav dropdowns stayed dead, so sub-pages were unreachable by nav.** site H proof: JS-mounted Framer nav mega-menus are absent from the static hydrated lift (R26-6(b)) → re-captured the live open-state, reconstructed as an editable **client-component with hover state** (`components/NavDropdowns.tsx`) that renders the menu under each located trigger and wires every revealed sub-page link; closed-state pixels unchanged (hover-only, no regression: 99.65). The R26 interaction-reconstruction + R26-6 ledger is a graduation blocker on EVERY target — no more deferring. |
| R27 | 2026-06-17 | PROVISIONAL | CSS-in-JS (styled-components/emotion) rules injected via insertRule never serialize → layout drift. |
| R28 | 2026-06-17 | PROVISIONAL | `<number-flow>`-style count-ups render BLANK pre-settle; capture settled value and bake it. |
| R29 | 2026-06-17 | PROVISIONAL | Wrong `pkill` name left a stale server bound → byte-identical scores, false "still broken." |
| R30 / D19 | 2026-06 | PROVISIONAL | Verbatim lift + FIX_ANIM freezes motion to end-state; static scores ~99 force nothing back. ~35 continuous SVG movers vs 0 in keyframe-only build. |
| R31 | from site M | mandatory | "Click a nav item/card → 404" from R16 undercount + D4 sweep never run; CMS-aware fixpoint discovery. Verified n=3 (site M, site N, site O). |
| R32 / §3b' | 2026-06-22 | UNIVERSAL | site J (Webflow) fetched Google Fonts at runtime; site K (Next.js) needed next/font self-host + analytics strip. Two stacks, same failure → locked universal. |
| R33 / §4' | 2026-06-23 | PROVISIONAL | site K pixel-faithful clone "doesn't scroll and clicks do nothing": injected smooth-scroll froze input; stripped scripts left it inert. |
| b1–b5 | 2026-06-17 | — | Lift-fidelity closes from a clean multi-route Next.js target (p3 misrender, FIX_ANIM over-promotion, multi-bundle CSS, unoptimized-image 404, discovered-route integrity). |
| D1–D14 | 2026-06-12 | — | Enumerable dimension taxonomy so new lessons extend a probe instead of becoming a new category. |
| D15, D16 | 2026-06-12 | excluded | A11y tree and network/error states deliberately NOT instrumented — recorded exclusions. |
| D17 | 2026-06-15 | — | Scroll-progress scene state (site F). |
| D18 | 2026-06-17 | — | Interaction liveness (R26 trigger-and-assert sweep). |
| D19 | 2026-06 | — | Motion reproduction (R30). |
