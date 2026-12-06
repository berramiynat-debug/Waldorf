# Foundation baseline

Publication pending human review, project gate confirmation and explicit remote authorization. The reviewed reference is published through the baseline-v1 tag or a reviewed bootstrap record, so the commit does not need to contain its own SHA.

Order: reviewed local scaffold → authorized first main push → create dev/integration from the same SHA → publish baseline-v1 and share the SHA. Official feature branches originate from the reviewed integration reference. Confirm a fresh clone with npm ci, npm run check, Mongo replica-set health and auth smoke.

Local review candidate: `b2a4602aa88aa2e5efe2b8f2f688ac3b6d7ad3ac`. Local feature work uses draft/berra-platform while the reviewed remote integration ref is pending.
