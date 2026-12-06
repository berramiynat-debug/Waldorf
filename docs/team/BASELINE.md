# Foundation baseline

Publication pending human review, project gate confirmation and explicit remote authorization. The reviewed reference is published through the baseline-v1 tag or a reviewed bootstrap record, so the commit does not need to contain its own SHA.

Order: reviewed local scaffold → authorized first main push → create dev/integration from the same SHA → publish baseline-v1 and share the SHA. Official feature branches originate from the reviewed integration reference. Confirm a fresh clone with npm ci, npm run check, Mongo replica-set health and auth smoke.
