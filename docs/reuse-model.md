# Reuse model for source-backed UI extraction

This registry should support everything from a single button to a full site. Treat extracted UI as different artifact sizes, not as one universal component shape.

## Artifact tiers

| Tier | Use when | Output format | Example |
|---|---|---|---|
| `primitive` | Small generic UI element | shadcn registry component | Button, badge, cursor glow |
| `block` | Self-contained section or widget | shadcn registry component | Pricing card, navbar, hero section |
| `composition` | Multiple blocks that work together | shadcn registry item with multiple files | Landing page above-the-fold bundle |
| `template` | Page-level route/layout | app template folder + registry manifest | Marketing landing page |
| `starter` | Whole site/app with config and structure | cloneable project template | Full portfolio/site rebuild |

## Recommended storage

```txt
targets/
  001-example-hero/
    source/                        # original source files, notes, package metadata
    preview/                       # local preview app for this artifact
    COMPARE.md                     # visual/code fidelity notes

registry/
  components/<name>/<name>.tsx     # portable primitives/blocks/compositions (created on first extraction)

templates/
  <name>/                          # page/site templates when registry component is too small

starters/
  <name>/                          # full app/site starter kits
```

## Packaging rule

Default to the smallest portable artifact that preserves the source's value.

- If it can be dropped into any React app as one component, make it `registry:component`.
- If it needs multiple components/hooks/assets but remains page-independent, make it a multi-file registry item.
- If it depends on routing, global layout, metadata, or content structure, promote it to `templates/<name>`.
- If it needs build config, providers, data model, CMS, or several pages, promote it to `starters/<name>`.

## Source-backed extraction workflow

1. Clone or vendor the original source under `_scratch/<repo>`.
2. Copy only the relevant original files into `targets/<id>/source/`.
3. Identify the smallest useful artifact tier.
4. Port to `registry/components`, `templates`, or `starters`.
5. Keep a preview app beside the target so the artifact can be viewed quickly.
6. Run typecheck/build.
7. Only then use visual/browser verification if fidelity matters.

## Dependency policy

Registry items should declare only the dependencies they need and avoid pulling unrelated app dependencies from the source repo.

For example, a source package may include AI SDK dependencies while its 3D hero only needs:

- `react`, `react-dom`
- `three`
- `@react-three/fiber`
- `@react-three/drei`
- `lucide-react`
- Tailwind CSS in the consumer app

## Preview policy

Each target may include a small `preview/` app. The preview is not the distribution artifact; it is just a visual harness.

For registry components, the preview may copy the component into `preview/src` to avoid TypeScript dependency-resolution issues across folder boundaries. The canonical source is the promoted component, or the template copy when nothing has been promoted yet.

## Promotion checklist

Before marking an extraction reusable:

- [ ] Original source URL and local source files are recorded.
- [ ] Artifact tier is explicit: primitive, block, composition, template, or starter.
- [ ] Unused source dependencies are removed.
- [ ] Props/API are generalized without over-abstracting.
- [ ] Typecheck passes.
- [ ] Preview app builds.
- [ ] Visual parity check is done when necessary.
