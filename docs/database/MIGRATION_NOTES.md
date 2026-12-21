# Migration notes

The initial reviewed inventory is in [INITIAL_AUDIT.md](INITIAL_AUDIT.md). The source-specific archives and their IDs are preserved. Incremental application writes use the current Rev.04 gateway, with dry run, staged approval and immutable source fingerprints. The existing archive migration is additive and leaves the legacy index in place by default.

The master command initializes declared auth, archive and gateway indexes, inserts immutable manifests and a versioned Scento reference, and optionally processes the reviewed ABO file. It performs in-place read checks against Atlas. Calls that fail after a completed catalogue transaction can be safely repeated with identical source bytes.

If an application rollback is needed, the additive collections can remain. The deployed app still reads its registered DTO and version keys. The existing administrator withdrawal action is the reversible option for a newly disputed product record. Preserve referenced look IDs and source evidence.
