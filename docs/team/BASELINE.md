# Foundation baseline

Human review and authorization for the initial publication were confirmed on 2026-12-12. GitHub `main`, `dev/integration` and `baseline-v1` were published in that order and all verified at `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`.

Order: reviewed local scaffold → authorized first main push → create dev/integration from the same SHA → publish baseline-v1 and share the SHA. Official feature branches originate from the reviewed integration reference. Confirm a fresh clone with npm ci, npm run check, Mongo replica-set health and auth smoke.

The original scaffold is `b2a4602aa88aa2e5efe2b8f2f688ac3b6d7ad3ac`. Its MongoDB lockfile still contained the audited critical driver versions. The published starting point is `e87cb51c91c4a6dee922d55b48842d05bc49ce9d`. It updates the server driver to 7.9.1 and the test driver to 7.10.0. [Driver advisory 1](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c) · [Driver advisory 2](https://github.com/advisories/GHSA-77w5-j825-v4qm)

On 2026-12-10 the candidate passed clean `npm ci --no-audit --no-fund --prefer-offline --fetch-retries=1` (520 packages), `npm run check` (3 MongoDB and auth tests, 3 contract tests, lint and build), and `npm run test:e2e -- --trace retain-on-failure` (2 Edge scenarios). Both `npm audit --omit=dev --audit-level=high` and `npm audit --audit-level=high` reported zero vulnerabilities. The test environment used Node 22.22.0 and an isolated MongoDB 8.0.12 replica set. The official `feat/berra-platform` branch starts from the reviewed `dev/integration` SHA above and merges local platform draft `dc97db5fac34d5dd562f3d8b047d5a089aa8326f`.

## Rev.04 candidate

The existing local commits are preserved. The migration review candidate is the WALDORF 6.0 commit on draft/berra-platform. Its parent was `fbe37cab5d73084439f412b9ef8e1719ddc01d81`. The foundation and platform test results are recorded separately. [Rev.04 production evidence](../evidence/catalogue-release.md) governs acceptance of the first feature PR.
