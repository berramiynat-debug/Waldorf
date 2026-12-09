# Validation report

| Check | Result |
| --- | --- |
| Live Atlas baseline and final inventory | Connected to the replica set, compared archive references and inventoried all collections and indexes. |
| Fashion data | Passed the count-and-diversity data gate with 32,801 eligible styles, 3 brands, 23 clothing categories and 12 fibers after the approved ABO import. |
| Product search | GB first and last pages, a brand filter, unknown query, item lookup and indexed query plan passed on live data. |
| Material DNA | All 25,667 eligible GB rows were scanned and the known composition returned score 100. Measurements after the cursor change were 8,491 and 8,932 ms, down from 22,969 ms. Both exceed the two-second target and a compliant deployment p95 is unverified. |
| Scento | 1,479 active perfumes, 420 notes, 160 houses, matched profiles/aliases and a graph of 420 nodes and 11,270 edges. Reversing input order produced the same graph hash. |
| Master replay | The same ABO publication job and Scento reference were reused. The replay total remained 189,221. A reused job returns its original creation receipt. |
| Import rejection | Deliberately wrong Zenodo bytes failed the fingerprint check. Missing and invalid composition totals were rejected. The isolated gateway tests cover rights, stage approval, concurrency, lease recovery and duplicates. |
| Weather and AI infrastructure | Live forecast miss followed by cache hit with one successful free call. Isolated tests exercised cache expiry, upstream errors, quota, cross-instance lease and owner-private AI caching rules. |
| Application regression | ESLint, 23 unit/integration tests, 3 contract tests, Vite build and 6 Edge scenarios passed against isolated data. |
| Forensics input | Three original photos and original COCO labels were validated and downloaded to the local test cache. The annotations retain source coordinates and do not establish physical calibration. |

The provider-off live checks and isolated tests are recorded as distinct environments. See the raw measurements, full graph fingerprint and inventory in [MASTER_ATLAS_VERIFICATION.json](MASTER_ATLAS_VERIFICATION.json).
