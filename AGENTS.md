# WALDORF 5.0

Use the Rev.03 team contract. One React/Tailwind client, one Express ESM API and one MongoDB replica set. Shared Zod DTOs live in packages/contracts/src. Follow the registered routes in docs/api/openapi.yaml and service/UI exports in docs/api/contracts.md. Preserve field names, enum values, IDs, units and envelopes. Scope changes to docs/team/OWNERS.md. Never reset or force-push teammate work.

Berra owns bootstrap, root and locks. Require human review and authorization before publishing main bootstrap, followed by dev/integration and baseline-v1. Start official feature branches from reviewed integration. Merge in order Berra platform, Cemre, Çağlar, Deniz, Berkan, Berra release, then reviewed integration-to-main PR. A feature PR must merge the latest integration locally, pass own tests and obtain its required human reviewers. No direct main or integration push beyond authorized bootstrap.

Use English code and default UI with UTF-8 and Turkish inputs. Test records remain isolated. Record exact test commands, results, sources, reviewed SHA and blockers. Pending gates do not count as release success.

Read docs/api/data-gateway.md and docs/team/rev03-handoff.md. Berra owns server/src/services/data. Catalogue reads are always database-backed. Weather and AI access uses the common gateway only. Keep provider credentials server-side and scope storage to documented rights. Existing DTOs and owner feature boundaries are stable.
