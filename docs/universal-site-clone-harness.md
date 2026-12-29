# Universal site clone harness

Goal: make high-fidelity site cloning repeatable across arbitrary public sites by forcing a source-backed evidence loop before Ralph implementation.

## Lesson from two early targets

- The first succeeded because the clone loop accumulated public artifacts, exact/proxy lanes, interaction probes, pair-level scorecards, and normalized scoring.
- The second plateaued because the loop allowed synthetic React/CSS reconstruction of a hero that was actually Framer image-layer composition.
- Therefore the general tool must classify the live substrate before implementation.

## Non-negotiable invariant

A clone loop is invalid if it starts by visually guessing CSS. It must first create a target packet and run evidence lanes:

1. Reference capture
2. Public artifact classification
3. Computed-style sample for the current lowest gap
4. Structural/substrate strategy
5. Interaction candidate inventory and matrix
6. Implementation of the smallest source-backed fix
7. Pair/state scorecard with ceiling/normalized score
8. Build/typecheck and artifact boundary notes

## Tool surface

Installed skill: `site-clone-harness`

Bootstrap command:

```bash
python3 ~/.codex/skills/site-clone-harness/scripts/bootstrap_clone_target.py --target targets/<id> --url <source-url>
```

## Completion standard

A Ralph loop may only report completion when:

- `COMPARE.md` points to the latest scorecard,
- scorecard contains pair/state metrics and lowest gap,
- interaction matrix exists or is explicitly out of scope,
- source-backed strategy matches the live substrate,
- build/typecheck passes,
- remaining deltas are documented as accepted limits or next evidence needs.


## 2026-05-10 update — dimension gate

A stricter loop on the second target exposed that full-page pixel scoring by cropped overlap can still hide a scope miss: the hero can pass while the local page height is only ~8–9% of the live page height. The harness now treats dimension/section extent as a blocker for full-page completion.

Evidence from that target:
- Hero scorecard passes: desktop 92.40, mobile 91.06.
- Full-site completion is blocked: desktop live/local height ratio 0.0833, mobile 0.0874.

Method update: every arbitrary-site clone needs a structural extent gate alongside RMS/MAE/pixel-tolerance metrics. If a result is hero-only, it must be labelled hero-only and cannot be called a full-site clone.
