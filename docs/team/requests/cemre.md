# Cemre integration requests

## Runway and revision handoff, 20 December 2026

Berra, please confirm the following interface for PR #1. Runway can forward its existing `camera` value to `GarmentPreview` as `camera={camera}`. The component also reads the existing mannequin wrapper preset through CSS. Use portrait by default, wide for a smaller frame and detail for a closer crop. The framing applies to the 3D canvas and the 2D fallback independently of manual zoom. Keep one visible silhouette. The platform schematic covers loading and renderer failure, and Material covers WebGL fallback once mounted.

The saved 1.0.0 revision carries the pattern, colors, scale, repeat, angle, structure and weave. Physical repeat in millimetres and calibration are outside this schema. Preview offsets are local to the draft. A future shared schema needs agreed units, calibration source and compatibility rules before these values can round-trip across devices. Camera framing is a view preference.

- Platform owner, confirm a shared strategy to enforce permitted fiber IDs and positive percentages in every FabricSpec write, including direct calls to shared design routes. Studio already validates through its authenticated material preflight.
- Platform owner, align Wardrobe and Passport provenance copy with the Fabric Lab modified-blend label. Studio retains the original snapshot and computes the label by comparing the current composition with that snapshot.
- Platform and consumer owners, review a versioned extension for physical repeat dimensions and calibration, phase, source metadata, width, density, finish and referenceable render asset metadata. Until then those extra dimensions remain local, renderer scale is visual and canonical saves use the 1.0.0 DTO.
- Platform owner, consider registering the material browser config in CI after Platform merges. The current root Playwright configuration is scoped to Berra's integration directory.
- Platform owner, update the owned-path rule before moving the completion report, handoff and traceability files to `docs/CEMRE_COMPLETION_REPORT.md`, `docs/handoffs/CEMRE.md` and `docs/traceability/CEMRE.md`. The branch uses the existing allowlisted documentation paths.
- Vision, Ghost Cut, Dorota and Climate owners, review the producer and consumer payloads in [Material Studio API and handoff](../../api/material-ui.md).
