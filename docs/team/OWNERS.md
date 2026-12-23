# File ownership

| Owner | Feature scope | Branch | Review |
| --- | --- | --- | --- |
| Berra | platform, discovery, shared contracts, data gateway, root, CI and integration tests | feat/berra-platform | Cemre and another human |
| Cemre | material, including GarmentPreview and renderTexture | feat/cemre-material | Berra |
| Çağlar | forensics and browser-only vision | feat/caglar-forensics-vision | Cemre |
| Deniz | scent-ai, including DorotaPanel | feat/deniz-scent-ai | Berra |
| Berkan | climate | feat/berkan-climate | Deniz |
| Berra | cross-feature integration, E2E and deployment | feat/berra-release | At least one teammate |

A module owns its corresponding client and server paths and individual docs. Berra owns the initial shared stubs. Çağlar can also maintain `docs/CAGLAR_COMPLETION_REPORT.md`, `docs/handoffs/CAGLAR.md` and `docs/traceability/CAGLAR.md`. Proposed dependencies belong in docs/team/requests/ROLE.md. Contracts and lockfile changes require coordination with Berra. Project GitHub handles require confirmation.

Services in server/src/services/data are Berra-owned. Berra owns release corpus reconciliation and publication evidence. Other owners consume the entry points described in the [Rev.04 handoff](rev04-handoff.md).
