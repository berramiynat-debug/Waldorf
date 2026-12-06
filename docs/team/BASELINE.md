# Foundation baseline

Publication pending human review, project gate confirmation and explicit remote authorization. The reviewed reference is published through the baseline-v1 tag or a reviewed bootstrap record, so the commit does not need to contain its own SHA.

Order: reviewed local scaffold → authorized first main push → create dev/integration from the same SHA → publish baseline-v1 and share the SHA. Official feature branches originate from the reviewed integration reference. Confirm a fresh clone with npm ci, npm run check, Mongo replica-set health and auth smoke.

Local review candidate: `b2a4602aa88aa2e5efe2b8f2f688ac3b6d7ad3ac`. Local feature work uses draft/berra-platform while the reviewed remote integration ref is pending.

## Rev.04 candidate

The existing local commits are preserved. The migration review candidate is the WALDORF 6.0 commit on draft/berra-platform. Its parent was `fbe37cab5d73084439f412b9ef8e1719ddc01d81`. Record the reviewed common SHA after clean-check evidence and human review. [Rev.04 production evidence](../evidence/catalogue-release.md) governs acceptance of the first feature PR.
