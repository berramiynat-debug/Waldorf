# WALDORF 6.0 audit remediation

The audit reviewed `597f7c4e6afcd5b22cda4b3520ae111ee0f38057`. This follow-up records changes to Berra's platform, Discovery, gateway, shared contracts and CI. It records local verification separately from release acceptance.

## Findings

| Finding | Result |
| --- | --- |
| A15 P0 · MongoDB dependencies | Mongoose 9.13.3 resolves MongoDB 7.9.1. The isolated replica-set launcher resolves MongoDB 7.10.0. Both driver revisions contain the two upstream fixes. CI now fails on high or critical npm advisories. [Driver advisory 1](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) · [Driver advisory 2](https://github.com/advisories/GHSA-77w5-j825-v4qm) |
| A01 P0 · Render cost | The Blueprint explicitly selects Free compute and passes the public Render JSON Schema. Account quota and Blueprint activation remain release checks. [Blueprint specification](https://render.com/docs/blueprint-spec) |
| A02 P0 · Bootstrap and review | The GitHub repository returned an empty branch list on 2026-12-10. After human review, `main`, `dev/integration` and `baseline-v1` were published on 2026-12-12 at the same verified SHA, `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`. The official platform PR requires Cemre and another human. [Foundation baseline](../team/BASELINE.md) · [Platform review](../team/berra-platform-pr.md) |
| A03 P1 · Verified match and Reverse transfer | Ranking and transfer require a published shell with valid provenance and complete, positive percentages for known fibers. Browsing continues to expose permitted legacy records. Results without qualifying evidence receive a null score. |
| A04 P1 · PDF evidence | The Passport and Lookbook include stable design and revision IDs, source versions, original archived shell evidence, mass units and source details. Linked inspection, cutting and climate results are labeled unavailable pending the relevant owner contracts. |
| A14 P1 · Gemini policy | Live generation requires explicit approval of the configured free model and disables outbound generation if paid access is enabled. Account-owner evidence for billing and quota, followed by an authorized live test, is pending. [Gemini pricing](https://ai.google.dev/gemini-api/docs/pricing) |
| A16 P1 · Course approval | The instructor's approval and the final academic submission remain pending. [Course mapping](../course/berra-rev04.md) |
| A05–A07 P2 · Fibers, markets and availability | Matching rejects unknown fiber IDs. Discovery and Look Form select a populated fashion market. Catalogue requests return a typed 503 when the database is disconnected, and client requests have a 15-second deadline. |
| A08 P2 · Draft separation | Drafts use tab-local session storage scoped to the verified account. Existing unscoped storage has no ownership metadata and remains unread. The previous account's draft is cleared on sign-out in the active tab. |
| A09–A10 P2 · Technical samples and PDF lookups | The Textile Library presents paginated licensed measurements and null percentages where no verified composition exists. Runway requests scores for at most 20 pinned product IDs per market and labels missing results. [Mendeley publisher record](https://data.mendeley.com/datasets/vs2vjzkw5h/1) |
| A11 P2 · Duplicate registration | The current public 201-with-session and duplicate 409 responses remain distinguishable. A neutral registration flow requires a reviewed change to the shared auth contract and account verification. [Platform auth contract](../api/platform.md) |
| A12 P2 · Durable source evidence | Saved revisions retain the validated original product ID, composition, source and data version through edits and restores. The optional field preserves compatibility with earlier fabric records. |
| A13 P3 · History and Runway | History compares selected and current revision fields. Runway can present an owned saved fabric design directly. |
| A17 P3 · Initial bundle | The shared layout uses a CSS room transition with reduced-motion support. Initial JavaScript fell from 518.46 to 394.42 kB and from 164.68 to 124.17 kB gzip. PDF generation and room components remain lazy-loaded. |

## Verification

Verified code commit `e84e7d00afb88f8b475f4e494b499668218bb689` on 2026-12-10 with Node 22.22.0, MongoDB 8.0.12 in an isolated replica set and Microsoft Edge. The MongoDB binary was supplied with `MONGOMS_SYSTEM_BINARY` and its duplicate postinstall download disabled.

| Command or check | Result |
| --- | --- |
| `npm ci --no-audit --no-fund --prefer-offline --fetch-retries=1` | Clean installation. 520 packages. npm reported the existing ESLint support notice. |
| `npm run check` | ESLint, 25 unit and integration tests, the Vite build and 3 contract tests passed. Vite reported two third-party Zod annotation warnings. |
| `npm run lint` and `npm run test:e2e -- --trace retain-on-failure --output <temporary-directory>` | Lint and all 8 Edge scenarios passed after correcting the revision comparison's test locator. The run covered shared-device draft isolation and guest promotion, the populated-market default, technical measurements, pinned-product scoring across two markets and standalone fabric on Runway. |
| `npm audit --omit=dev --audit-level=high` and `npm audit --audit-level=high` | Both exited 0 with zero reported vulnerabilities. |
| `npm ls mongoose mongodb mongodb-memory-server --all` | Server driver 7.9.1 and replica-set launcher driver 7.10.0. |
| Render JSON Schema and OpenAPI | The Blueprint validates against Render's public schema with `plan: free`. OpenAPI YAML parses and registers the new catalogue market and textile sample paths. |
| `git diff --check`, changed-path review and credential signature scan | No whitespace errors, teammate-owned edits or matching credential signatures. |
| `pdftoppm -r 78 -png` and PyMuPDF extraction | Visually inspected all four pages from the Reverse Passport, Runway Passport and two-page Lookbook. Verified Turkish text, page bounds, stable IDs, the archived shell and source version, and product citations. |

## Release acceptance

The official platform PR, hosted verification and teammate sign-off are pending. Atlas administration confirmed the Free cluster was active. Two read-only API connection attempts from the workstation failed during the Atlas TLS handshake with `MongooseServerSelectionError`. Current catalogue coverage and production timing therefore remain unverified. No Atlas writes or paid provider calls were made during the remediation. [Catalogue acceptance record](../evidence/catalogue-release.md)
