# Changelog

## Unreleased

### Added
- **GenAI spans in the OTLP export.** Finished model calls and MCP tool calls are sent as `chat <model>` and `execute_tool <tool>` spans with the OpenTelemetry GenAI attributes (model, token counts, tool name, session as conversation id), on the session's trace. They add the model id, token counts and tool name to what leaves the host, never content; `ZYVOR_AGENT_OTLP_GENAI=0` turns them off. See `docs/merion/design/otlp-export.md`.
- **Scheduled evidence packs.** With `ZYVOR_AGENT_EVIDENCE_DIR` set (and the recording key), the runtime writes a signed pack there every `ZYVOR_AGENT_EVIDENCE_EVERY_HOURS` (default 24, 0 off), back to back with the previous one, and deletes packs older than `ZYVOR_AGENT_EVIDENCE_KEEP_DAYS` (default 90, 0 keeps all). The endpoint and the schedule build the pack the same way. See `docs/merion/design/session-recording.md`.
- **Spend in the evidence pack.** The pack now has a `spend` section: model calls that completed and failed, prompt and completion tokens, and a cost total with a breakdown by model and by agent. Cost uses the operator price file (`ZYVOR_AGENT_MODEL_PRICES_FILE`) and counts only calls on a priced model whose reply reported tokens; every other call is counted as `unpriced_calls`, never as free, and with no price file `cost` is null. The pack format is unchanged (`sentra.evidence/1`, a new field), so older packs still verify.
- **Shadow runs.** `POST /v1/agents/{name}/shadow {version, limit}` (admin; 1 to 20 runs, default 10) takes the inputs of the agent's recent finished runs on other versions, runs each again on the chosen stored version, and compares: still finishes, no longer finishes, now finishes, answer changed (word overlap under 90%), cost ratio. `GET /v1/shadow-runs[?agent=]` and `/v1/shadow-runs/{id}` read the results. Replays are marked as shadow sessions and the egress broker refuses their writes, so a replay cannot repeat a past side effect; a tool that must write (every MCP `tools/call`) shows as not finishing. The registry has a **Replay recent runs** button per version and a results table.
- **Guardrails on responses.** An agent manifest takes `guardrails: {"injection": "off|flag|block", "pii": "off|flag|redact"}`. On text responses brokered for the agent (JSON, XML, HTML, plain text, up to 1 MiB, not compressed), `injection` looks for common prompt-injection phrases ("ignore all previous instructions", role resets, chat-template tokens, "do not tell the user") and either journals the match (`guardrail.flag`) or refuses the response with 403 (`guardrail.block`). `pii` finds email addresses, US social security numbers and Luhn-valid card numbers and either journals them or replaces each with `[redacted:<kind>]` (`guardrail.redact`). Only the names of what matched are journaled. Both are heuristics, not a guarantee.
- **Per-tool rules on MCP servers.** A server registration takes `rules` (`{"tool": "delete_*", "action": "deny" | "require_justification"}`, exact name or a trailing `*`). `deny` refuses the call with 403; `require_justification` refuses it unless `params._meta.justification` gives a reason of 10 to 300 characters, which is written to the audit log. Deny beats require_justification. With `"dry_run": true` the rules never block: calls they would have refused go through and are journaled as `would_deny` / `would_require_justification`, and `GET /v1/mcp/servers/{name}/dry-run` (gateway: `/api/agent/tool-servers/{name}/dry-run`, admin) reports what would have been blocked, per tool.
- **Evidence pack.** `GET /v1/evidence?from=&to=` (admin, at most 366 days, default the last 30) returns one signed export of what the agents did: sessions by status and agent, every approval and how it was decided, every refusal the runtime made, emergency stops, agents and their owners, and the audit-chain check with the last hash of the period. Counts and identifiers only, no prompts, results or request bodies. It is signed with the recording key (`ZYVOR_AGENT_RECORDING_KEY`; 404 without it) and `POST /v1/recordings/verify` checks it. Governance has an **Evidence pack** card with a date range and a Download button.
- **Agent owner.** An agent manifest takes `owner` (1 to 120 characters of plain text, such as a team or an email). The registry shows it ("No owner set" otherwise) and `session.created` events carry it as `agent_owner`, so every run in the audit trail names who answers for the agent.
- **Emergency stop.** `POST /v1/halt` stops every agent: new sessions are refused with `423` (people, schedules and triggers alike) and running ones are cancelled, unless `cancel_running` is false. `DELETE /v1/halt` resumes. `POST|DELETE /v1/agents/{name}/pause` does the same for one agent. The state is stored on disk, so it survives a restart, and each change is written to the audit log. Admin only; anyone signed in can read `GET /v1/halt`. Governance has an **Emergency stop** card.
- **Tool-call limit.** `sequence.max_tool_calls` in an agent manifest refuses every brokered request (any method, MCP calls included) past that count in one session with `429` and records `egress.tool_budget` in the audit log.
- **Rate a run, then keep it as a regression test.** `POST /v1/sessions/{id}/feedback` takes a rating, a note and a correction. An admin can call `POST /v1/sessions/{id}/save-as-eval` to copy the run into an eval set: the run must finish, a correction becomes a `contains` check, and a good run may not cost more than twice what it did. A completed run rated down needs a correction. Eval sets can run nightly (`PATCH /v1/evals/{id}` with `nightly`). The run page has the rating form; Evals has a "Run nightly" switch.

### Fixed
- **A fresh build of Machina Desktop (`integrations/machina/desktop`) no longer fails on a Tauri version mismatch.** `@tauri-apps/api` is pinned to the 2.12 line and `package-lock.json` is committed.
- **Cloud-init requests that fail no longer change the VM.** The ISO is generated before the hostname, keys, packages, commands and files are stored; a nested-alias `user_data` document is now refused with `400` instead of being accepted as "not YAML" and clearing the stored packages, commands and files.
- **The Docker image ships `genisoimage` and `procps`.** Every cloud-init request and `GET /api/system/processes` failed with `500` without them.
- **`GET`/`DELETE /api/vm-pools/{name}` and pool claim return `503`** when FluxVM is unreachable (they returned `404` and `409`).
- **Create VM wizard created the VM before the review step.** The second "Next" click turned into a submit.
- **`fabricctl start|stop|restart|delete` reported success when the daemon refused.** A missing VM or a missing token printed "VM 'x' deleted" and exited 0. `info`, `create` and `direct-uplink` now show the daemon's error instead of a decoding error.
- `fabricctl version` exists (root help listed it), root help lists the 15 commands it left out, `-o json|yaml` no longer prints a sentence ahead of the response, and `completions/fabricctl.bash` now loads the generated completions instead of an outdated command list.
- **Console create forms that always failed with 422**: certificate authority, DRS affinity rule, lifecycle baseline, replication site and configuration, recovery plan and content library. The affinity rule and recovery plan tables crashed the page when data existed. The DRS settings controls now save. Ids, timestamps and initial state are optional in those request bodies.
- Backup Scheduler no longer crashes when a VM power schedule exists.
- A single failed `/api/auth/me` (daemon restart, proxy 502, a quick reload) no longer signs the console out.
- Python SDK: default URL is port 9095, and the certificate, fault-tolerance disable, DRS config and pool admission calls use existing routes.

### Security
- **Validate cloud-init instance identifiers and output paths.** `POST /api/vms/{name}/cloud-init` accepts an `instance_id` of 1-128 characters from `[A-Za-z0-9._-]` that starts with a letter or digit and has no `..` (`400` otherwise), answers `404` for a VM that does not exist, and writes below `<storage.path>/cloud-init/<vm name>/<instance_id>/`. The returned `iso_path` changes accordingly.
- **Stricter file name, path and sync target checks.** Content library item names are validated (`400`), only image file extensions are kept (anything else becomes `.img`) and an existing file is never overwritten. Replication sync requires a plain `[user@]host` target and a valid VM name (`400`). Container group volume backups store symlinks as links instead of following them, and allowed host path prefixes are matched on whole path components.
- **YAML that expands by alias is refused.** A size cap alone did not bound `serde_yaml`: one large anchor referenced many times (or a `%TAG` directive with a long prefix) turned a 256 KiB document into gigabytes of memory, and deeply nested `{` cost tens of seconds of CPU per parse (more than 10,000 `{` are now refused). Cloud-init `user_data` (`POST /api/vms/{name}/cloud-init`, now `400` when too large instead of silently clearing the stored packages, commands and files) and `merion.policy.yaml` (`PUT /v1/agents/{name}/policy`) are now checked against an expansion budget before parsing.
- `POST /api/ai/admit` with an `AdmissionReview` refuses a `spec.gpus` or `spec.context_tokens` that is not a whole 32-bit number; large values used to truncate (2^32 became 0, under every tenant cap) and other types fell back to the default.
- **Helm upgrades replace an unusable JWT secret.** An existing `jwt-secret` that is a public placeholder (as stored by older chart versions) or shorter than 16 characters is regenerated on `helm upgrade`, which signs everyone out; restart the fabricd DaemonSet afterwards. Chart and daemon now refuse the same list of documented example values and secrets shorter than 16 characters (`ZYVOR_FABRICD_ALLOW_INSECURE_JWT_SECRET=1` still permits them for development). `make helm-install` generates a random secret.
- Dependencies: `cross-spawn` 7.1.2 in `web` (Dependabot #92) and `curve25519-dalek` 5.1.0 in `agent-runtime` (RUSTSEC-2026-0620).

### Added
- **Snapshot hygiene report.** `GET /api/snapshots/hygiene[?max_age_hours=&max_chain=]` (read-only) flags snapshots older than 72 hours (VMware KB 318825 guidance), chains deeper than 3 (critical above the supported 32) and broken parents per VM, with the most space that could be reclaimed (stale snapshots tagged `keep` are listed but not counted). `fabricctl snapshot-hygiene` and a Snapshot Hygiene page.
- **VM ownership, notes and lease expiry.** `GET/PUT/DELETE /api/vms/{name}/ownership` store owner, contact, purpose, notes and an optional `expires_at` (bounded, audited), `POST .../ownership/extend` moves the lease forward, and `GET /api/ownership/report` lists expired, expiring and unowned VMs. Reports only: an expired lease stops and deletes nothing. The record is removed with the VM. `fabricctl ownership show|set|clear|extend|report` and a VM Ownership page.
- **Reclaim report.** `GET /api/reclaim/report[?stopped_days=&snapshot_age_hours=]` (read-only) ranks VMs worth cleaning up: stopped or failed VMs unchanged for 30 days and VMs with an expired lease, with provisioned disk and stale snapshot bytes. Fabric does not record when a VM stopped, so idle time is measured from the VM record's last change. `fabricctl reclaim` and a Reclaim page. Research: `docs/RESEARCH-wave9.md`.
- **VM configuration history and "what changed since last known good".** Every create, clone, template deploy, declarative apply and edit of tags, port forwards, direct uplink, cloud-init, boot, display, CPU model, watchdog or serials records a redacted, bounded, content-hashed revision of the VM's configuration (secrets, cloud-init commands and file contents, SSH keys and kernel arguments are stored only as salted hash markers). Each revision writes a `VM_CONFIG_REVISION` audit event through the hash-chained audit writer and keeps its id, seq and hash; revisions also chain per VM, `[config_history] max_revisions` (default 100) caps them per VM and never evicts the newest or last known good one. `GET /api/vms/{name}/history`, `/history/{rev}`, `/history/diff?from=&to=` (field-level, operator-language explanations, risk flags for CPU/memory/disk shrink, disk removal or bus change, NIC model/MAC, firmware/machine type, boot order), `/history/since-good` (ranked likely culprits and a one-paragraph summary) and `POST /history/{rev}/mark-good`. A revision becomes good automatically when the VM stayed Running (lifecycle events, not guest health) for `good_after_minutes`, or when an operator marks it. Read-only for the VM; no auto-revert. `fabricctl vm history|diff|since-good|mark-good` and a History tab on the VM page. See `docs/config-history.md` and `docs/RESEARCH-config-history.md`.
- **CPU inventory and compatibility check.** `PUT /api/hosts/{id}/cpu-inventory` records a host's CPU vendor, model and flags (explicitly, or `{"from_local":true}` to read the daemon host's `/proc/cpuinfo`, bounded and validated), `GET /api/cpu/inventory` lists host CPUs, VM CPU models and the per-cluster baseline model, and `GET /api/vms/{name}/cpu-compat` says whether a VM's stored CPU model can run on each host (compatible, unknown or incompatible with the missing features). The drain planner now rejects targets with the reason `cpu_incompatible` (hosts without an inventory are allowed with a warning and ranked after verified ones) and the start preflight reports the Blocker `cpu.incompatible` for a `custom` model the host cannot provide. Only a curated set of guest-visible ISA features is compared; a VM with no stored CPU document has no requirement. The FluxVM driver does not consume the stored CPU document today. `fabricctl cpu-inventory|cpu-report|cpu-compat` and a CPU Compatibility page.
- **Bulk VM operations.** `POST /api/vms/bulk` selects VMs by tags, labels, names or name prefix and plans start, stop, snapshot, tag-add or tag-remove per VM: dry run by default with a SHA-256 plan hash, applied only with the matching hash (409 if the plan changed), capped at `max_vms` (default 10, hard limit 50), one run at a time, per-VM results, stop on first failure unless `continue_on_error`, and `BULK_*` audit entries. It reuses the guarded start (preflight), stop, snapshot and tag code. `fabricctl vm-bulk` and a Bulk VM Operations page.
- **Host drain plan.** `POST /api/hosts/{id}/drain-plan` (read-only, never moves or stops anything) plans where a host's VMs would go before maintenance: live `migrate` for running VMs, cold `relocate` for stopped ones, `stop`, or `blocked` with reasons (`vcpu`, `memory`, `rule:<name>`, `pinned`, `no_target_hosts`). Targets are connected hosts in the same cluster; DRS affinity rules are honoured (required rules are hard, preferred rules steer); per-VM label `fabric.zyvor.dev/eviction` selects `migrate`, `migrate-if-possible`, `stop` or `pin`. VMs belong to a host through the label `fabric.zyvor.dev/host`. The result is ordered and carries a SHA-256 `plan_hash`. `fabricctl drain-plan <host>` and a Host Drain Plan page. Research and rejected ideas: `docs/RESEARCH-wave8.md`.
- **Snapshot health scoreboard.** `GET /api/snapshots/health[?default_rpo_secs=]` (read-only) rates each VM `healthy`, `at_risk`, `breached` or `no_snapshots` by newest snapshot age against its policy interval (cron: gap between runs; no policy: the default), lists snapshots whose parent is missing, flags disabled policies and failed policy runs, and forecasts 30-day snapshot usage (capped by `keep_last`). `fabricctl snapshot-health` and a Snapshot Health page.
- **Snapshot tag editing.** `PUT /api/vms/{name}/snapshots/{id}/tags` replaces a snapshot's tags (so `keep` can be set or cleared after creation), audited as `SNAPSHOT_TAGS_SET`; `fabricctl snapshot-tags <vm> <id> [--keep|--no-keep|--tag T...]`.
- **Snapshot policy editor in the web console.** The VM Snapshots tab now has a policy editor with validation, a dry-run preview (what would be created and pruned) and the next and last run times; snapshots show tag chips with a Keep/Unkeep toggle. `GET`/`PUT /api/vms/{name}/snapshot-policy` now also return `next_run`.
- **Audit export, tamper evidence and retention.** `GET /api/audit/export?from&to&actor&action&format=ndjson|csv` streams filtered events (admin or read-only auditor; tenant-scoped tokens see only their tenant's or their own events; bounded by `[audit] max_export_events`, 413 beyond it; CSV cells that could run as spreadsheet formulas are neutralised; each export is itself audited). New opt-in `[audit] chain = true` hash-chains each new event (`seq`, `prev_hash`, `hash`) and `GET /api/audit/verify` reports the first broken link (modified, removed, reordered, truncated or stripped events), treating pre-chain events as unchained rather than broken. `POST /api/audit/retention?dry_run=` prunes by `max_age_days` / `max_events` (config or query); it previews by default, writes an `AUDIT_RETENTION` event before deleting anything, never prunes the newest event, keeps the chain verifiable through a retention anchor, and refuses with 409 when the chain is already broken unless `force=true`. `fabricctl audit export|verify|retention [--dry-run]`. The Audit Logs page has export (NDJSON/CSV) and Verify integrity controls with the result shown. See `docs/audit-export.md`. The hashes are unkeyed: this is tamper evidence, not protection against someone who can rewrite the whole store.
- **Snapshot policies and retention.** `GET/PUT/DELETE /api/vms/{name}/snapshot-policy` store a per-VM schedule (`interval_secs` or a 5-field UTC `cron`) with retention (`keep_last` >= 1 and/or `max_age_secs`; a snapshot is kept if either rule keeps it). `POST /api/vms/{name}/snapshot-policy/run?dry_run=true|false` takes one snapshot now and prunes, or previews both. Pruning only touches snapshots named `<name_prefix>-...` (default `auto`), never the newest one and never one tagged `keep`; a future-dated snapshot counts as age 0 and a `last_run` in the future is treated as just-run, so a clock stepped back deletes nothing. Snapshots now carry `tags` (accepted on create). A real run needs admin (it deletes); a dry run needs write. New opt-in `[snapshots]` config (`enabled = false`, `tick_secs = 60`) starts the scheduler; `fabricctl snapshot-policy show|set|delete|run [--dry-run]`; audit events `SNAPSHOT_POLICY_SET`, `SNAPSHOT_POLICY_DELETE`, `SNAPSHOT_POLICY_RUN` and `SNAPSHOT_PRUNE`. There is no pre-snapshot quiesce because the driver has no filesystem-freeze support.
- **Autostart reconciliation.** `POST /api/vms/autostart/reconcile?dry_run=true|false` and `fabricctl autostart reconcile [--dry-run]` compare each VM tagged `autostart` (or labelled `autostart=true`) with its actual state and start the ones that should be running, lowest `autostart.order` first with an optional delay between starts, using the pre-flight check so unsupported VMs are reported as skipped, not started. The structured report lists started, skipped (with a code and reason) and failed VMs. A new `[autostart]` config section (`enabled`, `startup_delay_secs`, `start_delay_secs`, `max_delay_secs`) runs the same pass once at daemon start; it is off by default, so existing behaviour is unchanged.
- **Autostart reconcile is asynchronous.** A live `POST /api/vms/autostart/reconcile` now returns `202` with a run id instead of holding the request open through the start delays; `GET /api/vms/autostart/reconcile/{id}` reports per-VM status as it happens and the final report, and `GET /api/vms/autostart/reconcile` lists the last 20 runs (in memory; the startup pass is recorded too). `dry_run=true` stays synchronous and the single-live-run `409` guard is unchanged. `fabricctl autostart reconcile` polls until done by default (`--wait`) or returns the run id with `--no-wait`. New Autostart Runs page in the web console (list and per-VM detail). Clients that read the report from the live POST response must now follow the run id.
- **Capacity what-if.** `POST /api/capacity/whatif` (read-only, never reserves anything) places a list of prospective VMs on the host with first-fit-decreasing and reports which fit and which do not (vCPU, memory or disk), with headroom after placement; overcommit applies only when the policy is enabled. Disk is checked only when `disk_gb_total` is supplied. A "What if I add..." form on the Capacity Planning page; the same maths in `web/src/lib/capacity.ts`, tested against shared fixtures.
- **Audit insights.** An Insights panel on the Audit Logs page flags bursts by one actor, failed sign-in streaks, privileged actions outside working hours and newly seen actors or addresses, computed on the entries currently loaded (so it follows the active filters).
- **Pre-flight start check.** `POST /api/vms/{name}/preflight` (read-only) reports blockers, warnings and a `can_start` answer before a VM is started: backend capability limits taken from what the FluxVM driver actually rejects (TPM, Secure Boot, vsock, directory shares, extra drives, bind users, credentials, SMBIOS, more than 255 vCPUs), memory above the host, and, as warnings, missing images or NICs and quota overruns. A "Pre-flight check" panel was added to the VM details page.
- **Declarative apply plan.** `?dry_run=true` on `POST /api/vms/apply` and the new `POST /api/vms/plan` show what an apply would do (create, update with per-field before/after, noop, unmanaged; delete only with `prune:true`, advisory) with a stable `plan_hash` and secrets redacted; an apply can carry `expected_plan_hash` and is refused with 409 if the live plan differs (not atomic with the apply). `fabricctl apply -f <file> --dry-run [--detailed-exitcode] [--expected-plan-hash]` works for `kind: vm-spec`. A plan only lists changes apply really performs: image, CPU, memory, disk, hostname and tag changes on an existing VM are reported as not applied.

### Fixed (acceptance run)
- **Docker image starts again.** `Dockerfile` built on `rust:1.100-slim` (newer Debian) and ran on `debian:bookworm-slim`, so the binary failed with `GLIBC_2.38/2.39 not found`; the build stage is now `rust:1.100-slim-bookworm`.
- **Default Helm/k8s installs no longer ship a public JWT secret.** The chart generates a random `jwt-secret` (and keeps it, and the generated admin password, across upgrades via `lookup`) when `security.jwtSecret` is empty, and fails on the old placeholder `zyvor-fabric-lab-jwt-change-me` (and similar). The daemon refuses to start with a known placeholder JWT secret unless `ZYVOR_FABRICD_ALLOW_INSECURE_JWT_SECRET=1` (development only). `k8s/base/secret.yaml` now carries `REPLACE_ME` (rejected by the daemon). Chart default `cors_origins` is now `[]` (was `["*"]`); set explicit origins if a cross-origin client needs them. `scripts/check-helm-secrets.sh` is run in CI.
- **Consistent API errors.** Empty 401/403 and axum's plain-text 400/415/422 (e.g. malformed login JSON) on `/api`, `/scim` and `/ws` paths are now JSON error bodies; `/api/vm-pools*` returns 503 JSON when FluxVM is unreachable instead of 500; `/openapi.json` and `/swagger.json` are no longer served the SPA HTML (JSON 404 -- the daemon has no OpenAPI document), and `/healthz` answers `OK` like `/health`.

### Changed
- **Major dependency upgrades.** Rust: `rcgen` 0.13 to 0.14 (agent-runtime; the egress CA is now an `Issuer`), `ed25519-dalek` 2 to 3 and `p256` 0.13 to 0.14 (agent-runtime; tests use `rand_core` 0.10 with `getrandom` 0.4 and the `Generate` trait), `tokio-tungstenite` 0.26 to 0.30 (zyvor-fabricd and agent-runtime), `zbus` 5 to 6 (unused workspace entry), plus compatible `tokio` 1.54, `uuid` 1.29, `toml` 1.2, `clap_complete` 4.6 and `kube` 5.1. Web console: compatible bumps only (React, Vite plugin, ESLint, Tailwind, lucide-react). `.docs-tools`: `marked` 15 to 18. Machina desktop: React 18 to 19, Vite 6 to 8 (minify is now `true`, esbuild is no longer bundled), `@vitejs/plugin-react` 4 to 6, TypeScript 5 to 6 (adds `src/vite-env.d.ts`), Tauri CLI and API 2.12. CI: `actions/setup-python` v5 to v7, Python 3.12 to 3.14, Node 20/22 to 24; the agent-runtime and operator Dockerfiles use `rust:1.100`.
- **Held back (major upgrades not taken).** `openraft` stays at `=0.9.26`: 0.10 removes the `storage-v2` feature and rewrites the log storage, state machine and network traits (about 200 compile errors in `api/ai/raft.rs`), which is a consensus-layer rewrite, not a bump. `typescript` stays at 6.0.x in web/: 7.x is rejected by `typescript-eslint` 8.73 (peer range `<6.1.0`). `playwright-core` stays at exactly 1.49.1 in `agent-runtime/templates/browser-agent` and the Merion bake script because it is tied to the browser baked into guest images. Debian `bookworm-slim` runtime images stay (a base-OS move needs an image build and smoke test). The Go pins in workflows and `go.mod` files (1.22/1.23 vs 1.26) stay because no Go toolchain was available to verify them.
- **A failed snapshot delete now keeps the record and reports the failure.** Before, a failed QMP or `qemu-img snapshot -d` delete was only logged (a non-zero `qemu-img` exit and a running VM without a control socket were not even detected) and the record was removed anyway, leaving a snapshot on the disk that the API no longer listed. `DELETE /api/vms/{name}/snapshots/{id}` now returns 500 with the reason and keeps the record; a tag already missing from the image still counts as deleted. Policy pruning reports such snapshots in `delete_failed`/`errors` (audit `SNAPSHOT_PRUNE` with status `FAILURE`) and retries them on the next run. Clients that relied on delete always returning 204 must handle the error.
- **Policy snapshot names now include milliseconds.** `auto-20260301T030000123Z` instead of `auto-20260301T030000Z`, with a `-2`, `-3`... counter if the name is taken, so two runs in the same second no longer collide. Existing names keep working; the `<prefix>-` managed-name rule is unchanged.
- **OpenStack-compatible API: mutating routes now require a live token.** Before, no mutating route checked the token (server, network, subnet, port, volume and image creates, deletes and actions only read it to pick a project and fell back to the admin project). They now return 401 for a missing, bad or expired token; token issuance and version discovery stay open and reads are unchanged. Clients that call mutating routes without `X-Auth-Token` will get 401. `docs/openstack-compat.md` now has a per-route auth table and corrected limitations.
- Starting a VM with options its backend cannot run (for example TPM or Secure Boot on FluxVM) now returns a 400 naming the problem before the VM is marked Starting, instead of a generic driver error later.
- Compatible dependency updates (`cargo update` for the backend, operator and agent-runtime; `npm update` for the web console, website and agent-runtime SDK).

### Fixed
- **Audit events written by most of the daemon were invisible in the audit log.** `routes::audit` and the AI audit helper stored a different shape (`user_id`, `resource`) from the one `GET /api/audit/logs`, `/api/audit/stats` and the legacy export read, so those events were skipped. All writers now go through one function that stores the normal shape, and older stored events are still read.
- CSV export escaping now also neutralises a leading tab or carriage return and quotes fields containing a carriage return.
- **The backend compiles again with `jsonwebtoken` 12.** The 11 to 12 bump (#558) changed `EncodingKey::from_secret` and `DecodingKey::from_secret` to return a `Result`; the security crate and one test were not updated, so `cargo build` failed on main. The call sites now propagate the error.
- The user guide no longer claims vTPM and Secure Boot work on every backend.
- **Capacity Planning metric cards work against a real daemon.** They now map the `/api/system/capacity` response (`physical/effective/allocated/available`) instead of the nonexistent `metrics`/`resources` fields; a VM density and overcommit panel was added (commit ratios against the policy limit, headroom, warnings). The daemon reports no disk or growth trend, so there is no Storage card and trend shows 0.

## 0.5.1 - 2026-11-19

### Fixed
- **The release workflow can sign the image.** The signing job had no registry login, so `cosign sign` failed with UNAUTHORIZED and the `v0.5.0` release stopped before it created the GitHub release; it now logs in to GHCR first.
- **A manual release run (workflow_dispatch) tags the image.** Tags came only from the git ref, so a dispatch from `main` had none and the image push failed with "tag is needed"; the tag you pass in is now used (as `vX.Y.Z` and `X.Y.Z`; `latest` stays tag-push only).

## 0.5.0 - 2026-11-04

### Added
- **The accessibility gate fails pages that scroll sideways** (on a phone or desktop), and 14 pages that did on phones are fixed: tab bars and header button rows now wrap, the VM Dataplane sub-tabs scroll inside their bar, and the system cards sit two per row.
- **VM details tabs** sit on one row on wide screens (12 across), two even rows of six on mid widths and four rows of three on phones, instead of an uneven wrap; the running VM's action buttons wrap on phones instead of making the page scroll sideways. A **degraded** storage pool now shows in the warning colour (and a failed one in the danger colour) instead of the muted grey of an inactive one.
- **Storage pages are checked with data** (pools and volumes seeded in the mock). Fixed low-contrast state and usage text on the storage page and pools page in both themes.
- **The accessibility gate checks VM details for a stopped and a paused VM** as well as the running one (12 tabs each). No app change was needed.
- **VM details is covered by the accessibility gate** (all 12 tabs). Fixed: 14 selects with no accessible name, low-contrast danger and
  amber text, and two tabs that crashed against the mock. The "active toggle" look (link-blue text on a link-coloured tint, 11 uses
  in VM details, the VM list and create VM) now uses the theme's ink colour, which passes contrast in both themes.
- **The accessibility gate clicks through the tabs of 16 pages** (it was Network only) and fails on a stale tab label or a tab that
  crashes the page. That found and fixed unnamed terminal editors and selects, dark-theme text on cards, a light-theme packet-flow
  panel with near-white text on white, and three mock gaps that had been hiding tabs behind a crash.
- **Network map: physical NICs are always drawn, and `up` counts as up.** On a host with no bonds, VLANs or taps the map used to show
  no lines and an empty Interfaces column; it now draws the physical NICs (up to 12). Bridges, VXLANs and network files report
  state as `up` or `down`, not networkd's `routable` or `carrier`, so a working interface was drawn grey; both vocabularies are
  recognised now.
- **The accessibility gate now covers the last eight pages** (certificates, compliance, DRS, federation, lifecycle, migration report,
  replication, site recovery), with seeded data, so every console page that has a plain route is checked. Populating them fixed
  low-contrast progress bars, an unlabelled slider, an unreadable dark-theme panel, white text on theme-coloured chips, and table
  headers on a tinted row (all tables' header text is now slightly darker in light theme).

- **The accessibility gate covers 82 console pages, up from about 25**, and runs the two themes in parallel. Widening it fixed
  low-contrast green, amber and red text across 55 files, unlabelled sliders and selects on the cost estimator and event stream,
  and two chips that failed contrast in dark theme. Eight pages that cannot render against the empty mock are listed as not covered.
- **Network page: a map of how it connects.** Interfaces, bonds, VLANs, VXLANs, macvtaps, bridges and taps in four columns, joined
  where the configuration joins them, outlined by link state, with a line that moves only when both ends are up. The Network
  tabs' "Create" buttons all use the one primary colour, and their low-contrast text and an unlabelled sort control are fixed.
  The accessibility gate now clicks through a page's tabs (Network first) instead of seeing only the one that loads open.
- **Virtual Machines page.** A proportional status bar with a count per state replaces the text line (which left failed VMs out
  and drew stopped red), running VM cards show live CPU and memory bars, a failed VM's card has a red edge, and the empty state
  has an illustration. The dashboard and this page share one place for the load maths.
- **Five more console pages are covered by the accessibility gate** (backups, analytics, audit, system, migrations), with seeded mock
  data. That found and fixed low-contrast text on the audit page, an unlabelled time-range select on analytics, and a badge that
  failed contrast in dark theme.
- **Product, Platform and Security pages redesigned.** A hero with the aurora, a picture for each feature (the fleet map, a
  network and a storage diagram, the sealed-cell pipeline, four ways in around one daemon), the feature lists as pills, and
  the same call-to-action band as the home page. The copy is unchanged apart from the new call-to-action lines. The sealed-cell
  pipeline no longer forces a sideways scroll on a phone.
- **Sign-in and marketing home.** The marketing home shows a picture of the real console (the fleet map, donut and load bars on
  example data) in place of a grey placeholder, with the aurora behind the hero and the second call-to-action row centred. The
  sign-in page has a faint fleet map behind the credentials card on wide screens. See `docs/merion/design/ux-bold.md`.
- **Dashboard redesign.** The hero graphic shows the real fleet (a node per VM in its state colour, running ones animated), a
  Fleet donut sits beside the charts, and the VM table shows live CPU and memory bars per running VM. A stopped VM is now drawn
  grey, not red (only a failed one is red). First-run guidance has an illustration and icons; the active sidebar item has a brand
  edge. See `docs/merion/design/ux-bold.md`.
- **Merion replay, history and home.** The replay has a scrubber (a marker per step coloured by outcome, play and pause, the
  current step in words, a signature chip). The history page shows audit phases and approval statuses as chips, and the Merion
  home shows the run as a four-step sealed-cell pipeline with a drop zone. Home, history and the audit/approval colours use the
  contrast-safe tokens. See `docs/merion/design/ux-bold.md`.
- **Merion session page redesign.** Two columns with the approval first; the 0 CONNECT proof is a seal that never claims
  "sealed" when no count was reported; the changeset diff has a proportional change bar and shows what is replayed next to what
  is only recorded; the model budget is a set of meters; the run is a timeline that words every outcome (a failed apply is
  Failed, not Held). The accessibility gate now fails a page that renders the error boundary, and the Deny button and the
  failed-apply text were fixed for contrast. See `docs/merion/design/ux-bold.md`.
- **Bold UX foundation (console).** Dark is now the default theme for a first visit (a stored choice still wins). New tokens (brand
  orange, shadow and glow scale, state text colours), a small set of primitives (`GlowCard`, `AuroraBackdrop`, `StatusPulse`,
  `AnimatedNumber`, `Donut`, `FlowLine`, `Illustration`) and a `/app/ui-kit` gallery. The dev mock now serves seed data, so pages
  and the accessibility gate see populated lists. With it the gate found and we fixed contrast failures in the VM cards and the
  dashboard percentages. No page is redesigned yet. See `docs/merion/design/ux-bold.md`.
- **Model budget status.** The session cockpit (`GET /v1/sessions/{id}/cockpit`, `merionctl cockpit`) now carries a `budget`
  object: calls and cost used against each cap that is set (24 hours, run, goal) and whether the next call would be refused.
  The console shows it as a "Model budget" card. It counts the same journal rows as the refusal. Read-only.
  It warns (`warn`, an amber line in the card) from 80% of a cap; `warn_at` in a budget sets another share, above 0 and at most 1.
  The warning never refuses a call.
- **Per-user model budgets.** `user_budgets` and `default_user_budget` in the operator's prices file cap one person's model
  calls and cost over a rolling 24 hours across every agent they run (`max_calls_per_day`, `max_cost_per_day`, `warn_at`).
  A call past the cap is refused with 429 naming the user, before anything is sent. A session with no `user_id` is not capped.
  The cockpit budget gets a `user` scope. See `docs/merion/design/model-budgets.md`.
- **Failed applies are visible and retryable.** An approved changeset that FluxVM could not apply now shows in the
  console's Merion session page as "Approved, but not applied" with the error and a Retry button
  (`POST /v1/approvals/{id}/retry-apply`, `merionctl retry-apply <id>`). A person asks for each retry; it checks the
  changeset's state first, so an applied one is not applied twice. Tested against a fake FluxVM only.
- **`decided_by` on approvals.** An auto-approval records `policy:<id>:v<n>`; the audit entry carries it too.
  A per-user cap of 120 auto-approvals per hour (all of a user's sessions) sits above the per-session 30.

### Changed
- Keep's plain FluxVM reads time out after 30 s (`ZYVOR_AGENT_FLUXVM_READ_TIMEOUT_SECS`, 1 to 600); creates, execs and
  snapshots keep the 180 s limit.
- `POST /api/vms/{name}/balloon` refuses a `balloon_mib` above the VM's configured memory with a 400.

## 0.4.0 - 2026-10-17

### Changed
- **Sign-in page.** It now uses the console's design tokens, so the dark theme works, the accent is the console blue,
  and the show-password button is a 44px target. The hint no longer prints the lab default login. Behind the card
  there is a slow aurora and a faded grid, and the card is frosted glass; the motion is off under reduced-motion.
  Looked at in a browser on a deployed host in light and dark at one desktop size, first and second step. The a11y
  gate (`npm run a11y`) was not re-run for the backdrop, the animation was not watched, and phone width was not seen.
- **Replay view and refusal rows.** The console's Merion session page has a Replay card: load the signed recording,
  see whether its signature is valid, scrub through the steps and download the JSON. The Fabric daemon proxies
  `GET /api/sessions/{id}/recording` (owner only) and `POST /api/recordings/verify`. A model call refused by a budget
  now writes its own `model.budget_refused` journal row. Console unit tests and the runtime suite pass; the replay
  card and the daemon proxy were not run against a live host.
- **UX pass.** Console: a skip link, one keyboard focus ring, one easing curve for hover and press, and a short page
  fade-in. Site: the same focus ring, selection tint and easing. Headings balance their lines on both. All motion is
  off under reduced-motion. Not reviewed page by page; signed-in console pages were not seen. Design:
  `docs/merion/design/ux-pass.md`.

### Added
- **Signed run webhook.** With `ZYVOR_AGENT_RUN_WEBHOOK` (https, or http for loopback) and
  `ZYVOR_AGENT_RUN_WEBHOOK_SECRET` set, one `run.finished` event is POSTed when a session first reaches a final status,
  signed like the approval webhook (`x-zyvor-signature: sha256=<HMAC-SHA256>`). The body names the run and its status,
  never the error, input or user. Best effort, two retries, lost if the runtime restarts with one queued. Unit test
  with a local receiver. Design: `docs/merion/design/run-webhooks.md`.
- **Model-call caps per run and per goal.** In the operator's prices file, an agent budget can now carry `run` and
  `goal` limits (`max_calls`, `max_cost`) beside the daily ones. A run is one session; a goal is every session started
  for it (its steps and its planner). A call past the cap is refused with 429 before anything is sent, on both model
  paths. Off unless the file sets them. Unit tests with a local stub provider. Design:
  `docs/merion/design/model-budgets.md`.
- **Delegated versus autonomous, in the journal.** Every `egress.http` row now carries `identity`: `autonomous` (no
  credential), `delegated` (a person's own connection, with `acting_for` naming them) or `service` (a credential the
  operator holds for the whole host). A per-person OAuth credential can set `oauth.audience`, sent as `resource`
  (RFC 8707) so the provider can issue a token for one API. `identity` is also in the OTLP and recording allowlists.
  Unit tests with a local token server. Not RFC 8693 token exchange or sender-constrained tokens. Design:
  `docs/merion/design/on-behalf-of.md`.
- **Session recording.** `GET /v1/sessions/{id}/recording` returns a masked, ordered, Ed25519-signed bundle of a session's
  journal rows, events and approvals; `POST /v1/recordings/verify` checks one. Journal rows keep only the OTLP allowlist
  of scalar fields; event data and approval text are never included (events carry a length and SHA-256). Off unless
  `ZYVOR_AGENT_RECORDING_KEY` (32-byte hex seed) is set; each export is journaled with a count. Unit tests; the console
  replay view is not built yet. Design: `docs/merion/design/session-recording.md`.
- **MCP gateway and registry.** An operator registers tool servers (`PUT /v1/mcp/servers/{name}`: URL, optional vault
  credential, allowed tools, calls per minute); a cell calls `POST /v1/mcp/{server}` on the broker port. Only listed
  tools and the core MCP methods are relayed; each call is journaled by name (never arguments) and then goes through
  the ordinary egress broker, so host rules, DLP, taint, the write limit and approvals still apply. Unit tests and a
  local stub server; not a real MCP server. Design: `docs/merion/design/mcp-gateway.md`.
- **Write limit per session.** `sequence.max_writes` in an agent manifest or signed policy holds every brokered write
  past the Nth (any method but GET and HEAD) for a person's decision; the count is kept on the session. Off by default;
  the CONNECT proxy is not counted. Unit tests with a local stub upstream. Design: `docs/merion/design/sequence-policy.md`.
- **Timed auto-approve grants.** A changeset policy can carry `ttl_minutes` (1 to 1440); the runtime turns it into
  `expires_at`, and after that the policy approves nothing and a person decides. Clients cannot set `expires_at`. A
  policy without `ttl_minutes` behaves as before. Tested with unit tests only. Design: `docs/merion/design/auto-approve-changesets.md`.
- **Merion for Android (`integrations/android-merion`).** `merionkit` is a plain-JVM library for the `merion-approval-v1` protocol:
  the exact signed text, P-256 signing and verifying, and an API client; its tests read the runtime's own
  `docs/merion/mobile/test-vectors.json`. `app` is a small Compose app with an Android Keystore key (StrongBox when present, a
  biometric check per signature). `merionkit`'s 6 tests pass on JDK 17. The app module has never been built or run; no push, chat, goals or Done list yet.

- **Federation: one inventory across several Fabric daemons.** An admin registers peer daemons (`/api/federation/peers`);
  `GET /api/federation/overview` returns each peer's hosts and VM total, asked in parallel with a short timeout and per-peer
  isolation (a down peer, a refused token or a redirect shows in its own row). Host maintenance on a peer is forwarded with the
  caller's own bearer token, so the peer's RBAC decides; no stored admin credential. New **Federation** page in the console. Peer
  read tokens are held in memory (re-set after a restart). The web tests and 5 Rust tests passed (Rust on Linux, 2026-10-27); no real second daemon was used yet. Docs: `docs/federation.md`.

- **Slack and Teams approval messages.** Set `ZYVOR_AGENT_SLACK_WEBHOOK` and/or `ZYVOR_AGENT_TEAMS_WEBHOOK` (and optionally
  `ZYVOR_AGENT_CONSOLE_URL` for a link) and each new approval is posted there with its kind, subject, agent and id, never the
  agent's prompt or the request preview. Slack gets Allow and Deny buttons only when `ZYVOR_AGENT_SLACK_SIGNING_SECRET` and
  `ZYVOR_AGENT_SLACK_USERS` are set and the approval does not need a phone signature; the click
  (`POST /v1/chatops/slack/interact`, Slack signature checked, five-minute window) goes through the normal user-token decision path
  and only for the session's owner. Teams gets a card with a link, no buttons. Tested against fakes, not a real workspace.
  Design: `docs/merion/design/chatops-approvals.md`.

- **OpenTelemetry export (OTLP/HTTP, JSON).** Set `OTEL_EXPORTER_OTLP_ENDPOINT` (https, or http on loopback), and optionally
  `OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_SERVICE_NAME`; every journal row is sent as an OTLP log record and every decided approval
  as a span, with one trace id per session. Only an allowlist of scalar fields leaves the host: never the error or output text, the
  approval prompt, a preview, a request body, or the subject (opt in with `ZYVOR_AGENT_OTLP_INCLUDE_SUBJECT=1`). Delivery is best
  effort through a bounded queue and never blocks a request. No new dependencies; gRPC and protobuf are not spoken. Tested against a
  local fake collector, not a real one. Docs: `docs/merion/design/otlp-export.md`.
- **Verify command and snapshot restore for the run report.** `verify_command` runs after an applied changeset and shows as a check.
  `snapshot_before_apply` snapshots the cell first; an operator can then restore it (`POST /v1/sessions/{id}/changesets/{cs}/restore`,
  confirmed, latest change only, never for end users). The report shows `undo_available` or `restored_from_snapshot`.
- `merionctl report <session-id> [--json]` prints the run report as text.
- **Model reply cache** (`ZYVOR_AGENT_MODEL_CACHE_SECS`, off by default) for the use-case `model` step: per person, in memory, never across
  people, and only while the vault and the first-use approval still allow the endpoint.
- **Prices and per-agent budgets for model calls.** `ZYVOR_AGENT_MODEL_PRICES_FILE` adds `cost` to `GET /v1/model-usage` and a rolling
  24-hour call and cost budget per agent (429 before anything is sent). The `model_socket` path now journals `model.call` rows.
- **Failover for the agent's `model_socket`.** `model_socket.fallback_chain` names the same operator-written chain; the egress
  broker retries the agent's chat call against it on a connect error, 429 or 5xx, each attempt through the full policy and vault
  path. Docs: `docs/merion/MODEL.md`.
- **Run report.** `GET /v1/sessions/{id}/report` says what a session did, what the host actually checked (exit code, every file
  kept, the applied changeset is the approved one, the service accepted the request), what it did not check, what is still
  waiting, and what can be undone: nothing to undo, applied with no automatic undo, unknown, or cannot be undone (it left the
  cell). Built only from approvals, the journal and receipts; an agent's own claims are never counted. Design:
  `docs/merion/design/run-report.md`.
- **Model fallback chains.** A use case's `model` step may name an operator-written chain (`fallback_chain`,
  `ZYVOR_AGENT_MODEL_CHAINS_FILE`); on a connect error, 429 or 5xx the host tries the next endpoint, each one vault-checked and
  approved by a person on first use, with a circuit breaker and `model.failover` journal rows. `GET /v1/model-usage` sums calls,
  failures, tokens and latency per endpoint. Design: `docs/merion/design/model-gateway.md`.
- **Auto-approve policies for speculate (off by default).** An operator can set a bounded policy per user and agent
  (`/v1/users/{id}/changeset-policies/{agent}`); a changeset inside it is approved and applied without a click, journaled with
  the policy id and version. Operator-only writes, per-session hourly cap of 30, and a required phone signature always wins.
  See `docs/merion/design/auto-approve-changesets.md`. End-to-end checks are now 85.

### Changed (breaking)
- **Keep is now Merion in every identifier.** Wire and config names moved: `X-Keep-*` headers are now `X-Merion-*` with **no compatibility**
  (a client still sending the old header is ignored); `merion.policy.yaml`; `.merionpack.json` (`merionpack/1`; saved `.keeppack.json`
  bundles are refused); `/app/merion`, `/merion`, `/api/merion/status`; audit actions `keep.*` → `merion.*` for new rows. `MERION_*` env
  vars win and `KEEP_*` still work as a fallback. Swift: Keychain services `dev.zyvor.merion.*` (old items are read once and moved), iOS bundle id
  `dev.zyvor.merion.phone` (**phones must re-enroll**), `MerionKit`, `MerionPhone`. Helm: chart `charts/zyvor-merion`, values key `merion:`, label
  domain `merion.zyvor.dev` (**a new release**; move values from `keep.*`). AG-UI `CUSTOM` event names stay `keep.*` unless the caller sends
  `forwardedProps.eventNames: "merion"`.
  Also renamed: the browser network identity `keep-browser/{tenant}/{session}` → `merion-browser/…` (match it in any FluxVM policy), and the HMAC label that
  derives user-token signing keys from the operator token, so **user tokens minted from the operator token stop verifying and must be reissued** (an explicit
  `ZYVOR_AGENT_USER_TOKEN_SECRET` is unaffected).
- **One approval signing format.** The host verifies only `merion-approval-v1` (the first line of the signed text); `keep-approval-v1` is refused and `sign.formats` is gone. **Phones and clients built before the rename must update** and sign `merion-approval-v1`. The SDK reference phone, `MerionKit` and the test vectors (`cases`, no `cases_merion`) follow.

### Added
- **Auto-approve, stage one (dry run).** `ZYVOR_AGENT_CHANGESET_POLICY_DRYRUN_FILE` names an operator policy file; each speculate then journals
  `changeset.policy.dry_run` saying whether the policy *would* have approved the changeset, and why not. It never decides: the approval stays pending.
  The evaluator (`changeset_policy.rs`) matches on what FluxVM measured (paths, kinds, file count, size from `staged`, exit code), refuses tainted
  sessions, unstaged changes, egress, non-replayable side effects and unknown change kinds, and keeps a deny floor (`.ssh`, `.pem`, `.key`, `.env`,
  dotfiles) that a policy can extend but not remove. `Changeset` now deserializes `staged`. Design: `docs/merion/design/auto-approve-changesets.md`.
- **Keep: speculative execution behind an approval.** `POST /v1/sessions/{id}/speculate` runs a command in an isolated
  copy of the cell and opens a `changeset` approval carrying the diff. A person's approve makes FluxVM approve then apply;
  a deny rejects it. The agent cannot approve. `paths` is required (FluxVM needs existing guest directories for a VM).
  `merionctl speculate` / `merionctl decide`, a diff view in the console's Keep session page, and e2e coverage against the
  FluxVM stub. Run live against a real FluxVM microVM on KVM: speculate, approve (apply) and deny (reject), checked inside the guest.
- **Keep: FluxVM credential grants.** `/v1/sessions/{id}/grants` (POST, GET, DELETE) forward to FluxVM's broker, only for
  credentials whose Keep limits a grant can keep: an `Authorization` header, no approval, method, path or per-user limits,
  hosts inside the credential's host. The secret is sent once and never returned or audited.
- **`fluxvm-client`:** `Idempotency-Key` on create and delete, fork, snapshot, restore, snapshot list and delete,
  `?ready=exec` timing, guest exec `policy` with the guest's `enforcement` result (Keep's `process_confined` helper refuses a result without full enforcement; no Keep route calls it yet
  when the guest did not enforce what was asked), balloon and PSS memory, CD-ROM eject, and `BackendKind::Vz`.
- **`fabricctl live-fork`, `fabricctl memory`, `fabricctl balloon`** and the fabricd routes behind them
  (`POST /vms/{name}/live-fork`, `GET /vms/{name}/memory`, `GET|POST /vms/{name}/balloon`). Balloon is Beta: FluxVM lists
  it as not live-verified. `live-fork` needs the `flux-vm` backend on the KVM engine; the existing
  `POST /vms/{name}/fork` is a separate disk clone.
- **Demos:** `scripts/record-demos.sh` and `scripts/demo/cast.py` render real command runs (and clearly labelled
  illustrative replays) to GIF, MP4 and WebM under `docs/assets/demos/`. `docs/use-cases.md` says which part to use for
  which problem. `docs/FLUXVM-FABRIC-BOUNDARY.md` lists every FluxVM route Fabric uses and whether it was run live.
- **Design note:** `docs/merion/branching-design.md` explains why Keep sessions are not branched with fork yet.

### Fixed
- The website build failed with "Can't find any doc with ID keep/KEEP": the docs category now points at `merion/MERION`.
- `scripts/lib/deploy-common.sh` printed `s: unbound variable` after every deploy.
- The website lockfile no longer carries the Trivy findings (`tinypool` is overridden to 2.x).
- `zyvor-fabricd` registered `POST /vms/{name}/fork` twice during one commit window on `main`, which panicked at
  startup; the new route is `/vms/{name}/live-fork`.

## 0.3.0

### Changed
- **`zyvorctl` is now `fabricctl`.** The Fabric CLI binary, its Rust crate (`backend/fabricctl`), the bash completion
  (`/etc/bash_completion.d/fabricctl`), the CI workflow and the docs use the new name, matching the product and `merionctl`.
  There is no `zyvorctl` alias. `make install`, `scripts/install.sh`, `setup.sh`, `scripts/dist-install.sh`,
  `scripts/deploy-remote.sh` and the uninstallers remove a leftover `zyvorctl` and its completion. The Python SDK
  package and its console script are renamed too (`import fabricctl`, command `fabricctl`), which breaks existing
  imports. Environment variables (`ZYVOR_FABRIC_URL`, `ZYVOR_FABRIC_TOKEN`, and the `FABRIC_*` fallbacks) are unchanged.
  If branch protection requires the old `zyvorctl` CI check, repoint it to `fabricctl`.
- **`fabricctl` finds a TLS daemon without `--server`.** With no `--server`, `ZYVOR_FABRIC_URL` or `FABRIC_URL`, it tries
  `https://localhost:9095` when that port answers a plain-HTTP request like a TLS listener does (a default install serves
  self-signed TLS there), and otherwise uses `http://localhost:9095` (the Docker config). The detection sends no
  credentials and does not touch certificate validation. Before, the plain-`http` default failed against a TLS daemon with
  `invalid HTTP version parsed`. An explicit server is used as given.

### Fixed
- **Use-case cells were not confined on the host.** The runtime looked for the guest's default gateway right after
  creating the cell, before the guest had booted, and skipped the network policy without saying so when it found none,
  so the cell ran with FluxVM's default-allow policy (seen on a lab host: `default_allow: true` for a running cell).
  A use-case cell needs no IP networking, so it now gets a deny-all policy applied by the host, needing no gateway,
  and the run fails closed and deletes the cell if the policy cannot be applied. The "0 CONNECT" a run reports counts
  connections through the egress broker; it is not, by itself, evidence that the cell had no network.
- **A use-case run left its cell alive for 30 minutes.** The run's session stayed "Running" and its cell held
  memory until the sandbox's own lifetime ended, so a busy host filled with idle cells (a lab host stopped answering
  after about 25 runs in 35 minutes). A finished run now ends its session and the terminal-session cleanup loop
  deletes the cell at once; a cell frozen for touching the network is kept for inspection.

### Added
- **Seven more everyday use cases**: `payslip-text`, `kindle-highlights`, `android-call-log`, `insurance-claim-mail`, `takeout-my-activity` (each with a synthetic sample, asserted in `demos-ci.sh` from the real engine's output) and the OCR photo packs `fuel-receipt-photo` and
  `school-fee-receipt-photo` (the fuel pack tested on a generated image; school-fee deploys only). The Kindle ranking first put the `==========` separator above the books; it now reads the title line before each clipping. Catalogue and gallery groups updated.
- **`scripts/merion-chat.py`, a small web chat for a Keep agent over AG-UI.** One static page and one proxied route: the token stays server-side, the agent is fixed by `--agent`, `127.0.0.1` only, foreign Host/Origin refused. Streams the reply, starts a new thread when the agent finished the last, shows approval
  requests as notices and cannot approve. 8 proxy tests, a `demos-ci.sh` check, and the page driven in a real browser. `merion-demo-local.sh` now deploys `echo-agent` (so the chat works out of the box) and always does an incremental build, so it never runs a runtime older than the checkout.
- **`echo-agent`**, an agent with no model, credentials or network, to try `POST /v1/agui` end to end; AG-UI now also passes on events an agent emits with `ctx.emit` as `CUSTOM` `keep.event`. Docs record a real-host finding: agent sessions need IP
  networking on the host (`ZYVOR_AGENT_EGRESS_ADVERTISE_HOST` or tap+netns); on the use-case-only lab host the run ended with the runtime's refusal delivered as a valid `RUN_ERROR`, so only AG-UI's error path is verified on a real cell.
- **`scripts/merion-watch.sh`, page-change tracking with no new server capability.** Fetches a public page on the user's own machine (http/https, 2 MiB, 30 s, no credentials in the URL), reads it with a use case in a cell, and
  reports the runtime's own diff against the last run: BASELINE, UNCHANGED, or CHANGED with the lines (exit 3), `--match TEXT` to alert only when text newly appears, `--notify`, and escalation to exit 4 after repeated failures.
  Tested against a real runtime in `demos-ci.sh` (127 checks); cron, launchd and notifications not run. Recipe in `docs/merion/RECIPES.md`.
- **`POST /v1/agui`, an AG-UI endpoint over Keep sessions.** A chat client that speaks the AG-UI protocol can start an agent in a sealed cell and stream its events; later messages on a thread steer the same session. Through
  the same session code as `/v1/sessions`, so scopes, quotas and tenancy apply (a user token needs `run`; threads are per user). **It cannot approve or deny anything**: an approval request is shown as a `CUSTOM` event and is decided on
  the user's device. The stream is validated against the official `@ag-ui/core` 1.0.0 schemas in `demos-ci.sh` (129 checks) with 8 unit tests and authz tests; no tool-call or state events yet, and not tried with a real chat client.
  `model-agent` also accepts `input.message`. See `docs/merion/AGUI.md`.
- **`merionctl init <name>`**, a one-command start for a new use-case pack: scaffolds a valid pack (rules, a synthetic sample, a README) from `docs/merion/pack-template`, refuses to overwrite and refuses bad names. Tested in `demos-ci.sh`: the scaffold
  deploys and passes its own sample with no edits.
- **`scripts/merion-demo-local.sh`, a two-minute local demo that is honest about what it is.** Starts the FluxVM simulator (`agent-runtime/tests/sandbox_stub.py`) and the runtime on loopback with no KVM, Docker or root, mints a 1-day
  user token and prints how to try a use case and how to connect Solvor. It is **not sealed**: the simulator marks its sandboxes `simulated`, and the runtime then reports `badge.evidence: "simulated"`,
  `badge.sealed: false` and an honesty line that starts `SIMULATED, not sealed` (never the software-test wording). Solvor shows an amber "Simulated, not sealed" pill instead of the proof pill, the console shows a warning,
  and `merion-demo.sh` says so. Tested: runtime unit tests for the badge, a demos-ci check that every simulator run is labelled, a KeepKit test (55 tests) and `merion-demo-local.sh` run end to end on a Mac.
- **`scripts/merion-up.sh`, a one-command Keep host.** Run on a Linux machine: preflight (Linux, x86_64, KVM, systemd, memory, disk, tools; refuses honestly), FluxVM check
  or `--install-fluxvm` (experimental, from source), the Keep runtime via the new `deploy-merion.sh local`, the cell template, then a scoped 1-7 day user token and the exact Solvor
  settings. `deploy-merion.sh` gains a `local` target and no longer requires fabricd. Tested with fake facts and a fake curl (6 checks); not yet run on a clean machine.
- **Bank operations packs.** Six declarative packs for a bank's operations teams: `neft-rtgs-returns`,
  `nach-return-report`, `recon-exceptions`, `upi-dispute-mail`, `loan-sanction-letter` and `rbi-circular-brief`, each
  with a README and (except the two PDF ones) a synthetic sample, plus `docs/merion/BANK-OPERATIONS.md`. Declarative, so
  no runtime change; extractive, with no OCR and no compliance claim.
- **OCR for photos and screenshots.** A new `ocr` extractor reads `.png`, `.jpg` and `.tif` with `tesseract` (English) inside the cell, and two packs use it: `receipt-photo`
  and `bill-photo`. The `node22-agent` template gains `tesseract-ocr`; a template baked earlier refuses an image run with a clear message instead of failing. Quality depends
  on the picture (check amounts against the original); scanned PDFs, HEIC and other languages are not read. Verified with real tesseract through the runtime (a generated
  receipt image and a blank one), not yet in a real FluxVM cell.
- **Solvor**, the Mac app, (`integrations/macos-keep`): a native SwiftUI client. `KeepKit` (API client, Keychain token store, Secure Enclave approval
  signing checked against the runtime's test vectors, secret scan, folder rules, pack catalogue; 33 unit tests, 4 live tests passed against a real
  host) and the app (use cases, runs and compare, approvals, watch folders, menu bar, Services entry, Shortcuts intent, `keep://`). Ad-hoc signed,
  local build only. Verified: connect and list, the client against real cells, and a watched folder running a file end to end; the Shortcuts/Siri
  intent, Services entry, menu bar and URL scheme are built but not exercised. Redesigned with the Zyvor mark, a generated app icon, Liquid Glass on
  macOS 26 and system-accent buttons. **Read an email from the browser** (on click, with a redaction preview; the `.eml` pipeline and routed packs ran in
  real cells; the Apple Events reader is not verified against a real webmail page) and **Talk to Solvor** plus Siri App Shortcuts (voice can never approve,
  deny, send or delete; microphone, Speech, Translation and Siri not run here). 54 unit tests. `docs/merion/MACOS-APP.md`.
- **Eighteen developer-tool, browser and desktop-app use cases**, plus **recipes** for calling Keep from Siri Shortcuts, macOS,
  Windows and other agents. Packs: `github-prs`, `github-issues`, `github-actions-log`, `dependabot-alerts`, `git-log-digest`,
  `xcodebuild-log`, `xcode-crash-log`, `vscode-extensions`, `vscode-settings-audit`, `bookmarks-digest`, `browser-history-takeout`,
  `mac-apps-inventory`, `mac-launch-items`, `windows-services`, `windows-scheduled-tasks`, and three Excel sheets
  (`sales-register-sheet`, `inventory-sheet`, `attendance-sheet`); `chat-export-digest` now also reads WhatsApp's iPhone
  export layout. Declarative and extractive, no runtime change. GitHub, `git log`, `launchctl` and `system_profiler` samples follow
  real output; the others follow documented layouts and are not verified against a real export. `docs/merion/RECIPES.md` documents
  the two calls (run a use case, read the artifact) with a Shortcut, a macOS script, a PowerShell script and webhook triggers.
- **Four office use cases.** `receivables-ageing` and `reimbursement-claims` (from a mail export), `po-line-items` (a PO as
  text) and `employee-ledger` (a CSV), for the paperwork around invoices, POs, staff and claims. Extractive; they list and
  count, and are not books of account, tax validation or payroll.
- **Eight Mac and Windows use cases.** Packs for files exported from those machines: `mac-system-report`,
  `homebrew-audit`, `mac-log-triage`, `mac-update-history`, `windows-systeminfo`, `windows-hotfixes`,
  `windows-installed-software` and `windows-event-log`, each with a README and a sample. Declarative, extractive, no runtime
  change; run live in real cells with `0` outbound connections. The macOS samples follow real command output; the Windows
  samples follow the commands' documented layouts and are not verified against a real Windows export. Serial numbers, host
  names and IP addresses are not echoed. Keep does not connect to or drive the machine.
- **Eight phone-user use cases.** Packs for what a person exports from a phone: `chat-export-digest`,
  `bank-sms-ledger`, `card-statement`, `calendar-week`, `contacts-audit`, `travel-itinerary`, `subscription-finder`
  and `receipt-pdf`, each with a README and (except the PDF one) a sample. Declarative, so no runtime change; they are
  extractive, and one-time codes are not echoed. Run live in real cells with `0` outbound connections. They are listed
  in `docs/merion/SCENARIOS.md` and on the phone-makers page of the GitHub Pages site. Photos and screenshots are not
  covered (no OCR).
- **Keep for phone makers, pictured.** A `/keep/phones` page on the GitHub Pages site (architecture, a user's day
  with a phone mock-up, the phone-signed approval handshake, per-user isolation, the measured benchmark, and a
  built / reference / not-built status list) and five diagrams in `docs/assets/merion/` that the docs embed too.
  `VENDORS.md`, `TENANCY.md` and the mobile guide now show them, and `VENDORS.md` states that phone-signed
  approvals have not yet been run with a waiting agent on a real cell. The Zyvor website is not changed.
- **`scripts/merion-live-tenancy.sh`**: two users, a phone-signed approval and the reference gateway against a
  live shard in real cells (29 checks pass on the lab host).
- **A blueprint and a reference gateway for phone vendors.** `docs/merion/VENDORS.md` (architecture, who runs
  what, what to claim and not claim, questions for counsel), `reference/vendor-gateway` (vendor login in,
  placement by region, scoped user tokens, device enrolment behind a strong login, push relay with adapters,
  per-user rate limit, usage rollup; 12 tests, no dependencies), `scripts/merion-bench.sh` (cold-start and
  concurrency, with a memory guard; first numbers from a lab host are in the doc), and Simplified Chinese
  strings for the navigation, headings and buttons of the Keep pages.
- **The model is the vendor's choice.** A manifest's `model_socket` now works: agents call
  `ctx.model.chat()` (an OpenAI-compatible endpoint, through the egress broker with the vault credential),
  and OpenAI-compatible CLI agents are pointed at it. Deploy checks the URL and that the credential is
  granted. Recipes for Qwen, DeepSeek, GLM and local servers, and a `model-agent` example pack.
  Docs: [MODELS.md](docs/merion/MODELS.md).
- **Phone-signed approvals.** The operator enrols a phone's public key per user (ECDSA P-256 as Android
  Keystore holds it, or Ed25519); the phone signs an exact text naming the approval, the decision, a digest of
  the planned action and a server challenge, and the runtime refuses any decision whose signature does not
  verify (flipped, replayed, forged or late). Mandatory per credential or globally for user tokens. Approvals
  push to each device through a vendor-run relay. Node reference client `keep-phone`, cross-language test
  vectors. Docs: [docs/merion/mobile](docs/merion/mobile/README.md).
- **Many users on one Keep shard.** Operator-minted, per-user, stateless **user tokens**
  (`POST /v1/user-tokens`, scopes `read` / `run` / `approve`, revocable per user) reach only that
  user's sessions, approvals, artifacts and audit rows; everything else is 403 by default and
  another user's objects are 404. Per-user quotas (429) and `GET /v1/usage`, `GET /v1/inbox`.
  fabricd now filters approvals and audit by session ownership for non-admins and adds
  `POST /api/agent-tokens`. Docs: [TENANCY.md](docs/merion/TENANCY.md).
- **`scripts/merion-live-scenarios.sh`** runs the built-ins, the scenario packs, batch, zip, a webhook trigger and
  history against a live runtime in real cells (18 checks).
- **The cell template and seven scenario packs, in the repo.** `agent-runtime/templates/node22-agent/`
  (Ubuntu 24.04, Node 22, poppler, the guest agent) with a one-command bake,
  `./scripts/merion-bake-node22-agent.sh` (`--dry-run` shows what is missing). New use-case packs under
  `examples/merion-agents/`: `status-page-watch`, `mailbox-triage`, `api-facts`, `expense-sheet`,
  `nda-review`, and two model-assisted ones, `invoice-model-brief` and `meeting-notes-model`. Docs:
  [SCENARIOS.md](docs/merion/SCENARIOS.md).
- **Model-assisted use cases.** A use case can declare one `model` step: after the cell
  extracts the text, the host sends it to a single OpenAI-compatible endpoint and adds the
  reply to the artifact. The cell stays offline (0 CONNECT); the vault decides whether the
  endpoint is reachable, the first use needs an out-of-band approval, every call is audited
  (sizes and a digest, never the text or the key), and the reply is sanitised. New
  `GET/DELETE /v1/model-grants`, `merionctl grants`. Docs: [MODEL.md](docs/merion/MODEL.md).
- **More Keep file types and rules.** Use cases can read `.docx`, `.xlsx` (first sheet),
  `.html`, and `.eml` / `.mbox` (fixed Node scripts run in the cell), and a zip upload fans
  out to one cell per accepted file. New rules: `regex_extract` (linear-time `regex`),
  `json_path`, `table`. A scanned PDF now says plainly that Keep does no OCR. Docs:
  [PACKS.md](docs/merion/PACKS.md).
- **Keep triggers and batch.** `POST /v1/demos/{id}` takes several files (one cell each,
  one `batch_id`, 207 when some fail). Signed webhook triggers
  (`POST /v1/triggers/{id}/hook`) and watched-folder triggers (under
  `ZYVOR_AGENT_WATCH_ROOT`) start a use case without an upload. `merionctl run` takes
  several files and `merionctl trigger list|add-webhook|add-folder|rm|fire`; the console
  uploads several files and has a Triggers tab. Docs: [TRIGGERS.md](docs/merion/TRIGGERS.md).
- **Keep run history.** Artifacts can carry `ttl_seconds` (hidden at once, swept on
  the next write); `GET /v1/artifacts` filters by `use_case` and `since`;
  `GET /v1/artifacts/{a}/diff/{b}` returns a line diff of two runs. The approval
  webhook also sends `run.finished` / `run.failed`. New `merionctl`
  `list | run | artifacts | diff | audit | approvals`, fabricd `GET /api/artifacts`
  and `/api/artifacts/{a}/diff/{b}` (admin), and a console page at
  `/app/keep/history` (Runs with diff, Audit with the hash-chain check, Approvals).
- **Keep use cases you build yourself.** A declarative `pack.json` (an extractor
  plus bounded summary rules, no code) is deployed from the console
  (`/app/keep` → **Deploy your own use case**) or with `merionctl deploy`;
  TypeScript agent packs deploy in one command, signed with Node's Ed25519
  (byte-compatible with `keep_sign_policy`). New `merionctl bundle` / `doctor`,
  console **Deploy an agent pack**, `POST /v1/demos` + `DELETE /v1/demos/{id}`,
  `GET /v1/merion/status`, fabricd `POST /api/packs` (admin, signed bytes forwarded
  untouched). Docs: [PACKS.md](docs/merion/PACKS.md),
  [Tutorial 19](docs/tutorials/19-build-your-own-use-case.md).
- **Six more one-click use cases**, table-driven: contract clauses, security
  questionnaire, meeting actions, log triage, SBOM summary, CSV cleanup (with
  spreadsheet-formula neutralisation). `GET /v1/demos`, `POST /v1/demos/{id}`,
  `./scripts/merion-demo.sh`. Docs: [demos/README.md](docs/merion/demos/README.md),
  [Tutorial 18](docs/tutorials/18-merion-use-cases.md).
- **`./scripts/deploy keep user@host`.** Installs Fabric and the Keep runtime on a
  host that already runs FluxVM, registers only the author's public signer key,
  and smoke-tests the CSV cleanup (the PDF demos also need pdftotext in the template).
- **Demos e2e in CI** (`agent-runtime/tests/demos-ci.sh`) against the real runtime
  and the FluxVM stand-in.

### Fixed
- `deny_udp` is carried through the driver-core `VmNetworkPolicy` (the fluxvm
  driver stopped compiling once the client gained the field) and is part of the
  policy fingerprint.
- The Agent Runtime `sessions` job passes again: `session-ci.sh` no longer collides
  with the default CONNECT proxy port and the FluxVM stand-in answers the guest-agent
  ping the runtime now sends. Keep workflow clippy passes (`browser::driver_call`
  visibility).

### Added (earlier)
- **Keep Browser 0.3.** Split-sight `agent_paused_reason`, origin taint lattice,
  trajectory-as-code (`browse-script` artifact), goal-bound tabs, honesty badge,
  profile inspect, SNI-identity label. Docs: [BROWSER-0.3.md](docs/merion/browser/BROWSER-0.3.md).
- **Keep host eBPF via FluxVM (no PacketWolf).** Confinement posts
  `deny_udp` + gateway-only ports + deny metadata/DNS CIDRs; cockpit shows
  `egress_connects` + FluxVM `drop_reasons`; `ebpf_deny` freezes the cell.
  Docs: [confine.md](docs/merion/confine.md).
- **One-click PDF → brief demo.** Pack `examples/merion-agents/pdf-brief/`,
  `POST /v1/demos/pdf-brief`, fabricd `/api/demos/pdf-brief`, console
  `/app/keep` **Brief this PDF**, `./scripts/merion-demo-pdf.sh`. Expect 0 CONNECT.
  Tutorial: [17-keep-pdf-brief.md](docs/tutorials/17-merion-pdf-brief.md).
- **Brokered Keep browser (Chromium + Playwright a11y).** Guest `browser-agent`
  template with loopback CDP `:9222` + driver `:9230`; MCP `browser_*` tools;
  `POST …/browser/fill-secret`; `merionctl browser tabs|shot`; policy `browser:`
  block; bake + CI smoke scripts. Docs: [DRIVER.md](docs/merion/browser/DRIVER.md).
- **Keep 0.2 soft scaffold follow-through.** Cockpit/vault read FluxVM
  `GET /v1/security/capabilities` for `snp_launch_verified` /
  `tdx_launch_verified`; user-held complete fail-closes until verified, then
  grants a vault lease via key-broker stub (wrapped disk key still not
  implemented). Browser screencast WS + screenshot links on cockpit;
  fabricd proxies screencast (`/ws/sessions/{id}/browser/screencast`) and
  vault user-held routes; `scripts/merion-bake-browser-agent.sh`.
- **Keep guest vsock fix (lab).** Musl-static `fluxvm-guest-agent` in `node22-agent`
  image (glibc host binary failed with `GLIBC_2.39 not found`); QEMU and
  Firecracker (`node22-fc` flat rootfs) guest vsock healthy.
- **Vault software unwrap ceremony.** Optional `ZYVOR_AGENT_VAULT_UNWRAP_REQUIRED=1`
  with `POST /v1/vault/unwrap-tokens`, `POST /v1/vault/unwrap`, `GET /v1/vault/status`
  (`secret_backend: host-env` honesty). `merionctl unwrap-token|unwrap|vault-status`.
- **Keep console browser listing.** `/app/keep/:sessionId` polls tab listing;
  fabricd proxies `GET /api/sessions/{id}/browser/view`.
- **Keep 0.1 pilot gate.** Live FluxVM e2e requires a registered agent template
  (no soft-pass); `./scripts/merion-pilot-gate.sh` runs happy + deny paths and
  archives logs under `docs/merion/pilot-runs/`; console Keep view at
  `/app/keep/:sessionId` (goal → evidence → approval → outcome); fabricd proxies
  `GET /api/sessions/{id}/cockpit`. Non-broker approvals can be decided after a
  session ends. Docs: [docs/merion/PRODUCTION.md](docs/merion/PRODUCTION.md),
  [docs/merion/STATUS.md](docs/merion/STATUS.md).
- **Signed agent deployments in Keep mode.** `POST /v1/agents` requires
  `X-Merion-Manifest-Signature` over the exact JSON body when
  `ZYVOR_AGENT_MERION_MODE=1`; `merionctl create --signature` / `policy sign agent.json`.
- **Keep packaged agents (infra, migration, deploy).** Goals/plans/artifacts API
  (`/v1/goals`, `/v1/artifacts`, advance → `/v1/approvals`); cockpit `active_goal` /
  `recent_artifacts`; shared `_fabric` client + `fabric-api` credential/policy
  recipes; packs `infra-ops`, `migration-op`, `deploy-op` under
  `examples/merion-agents/`; demo `./scripts/merion-pack-demo.sh`. Docs:
  [docs/merion/goals](docs/merion/goals/README.md), Tutorial 16 appendix, STATUS.
- **Keep 0.1 live proof.** Fail-closed Keep mode (`ZYVOR_AGENT_MERION_MODE=1`) requires
  trusted policy signers at startup and refuses unsigned `merion.policy.yaml` updates;
  `CredentialVault::authorize_resolve` allowlists host/method/path/user before
  host-env secret injection; operator browser live view
  (`GET /v1/sessions/{id}/browser/view`, `/keep/browser`); cockpit reports
  `evidence_class: software-test` and measured `security_profile`; lab gate
  `./scripts/merion-live-lab.sh` / `MERION_E2E_FLUXVM=1 ./scripts/merion-e2e.sh`.
  Product page at console `/keep`. Docs: [docs/merion/PRODUCTION.md](docs/merion/PRODUCTION.md),
  [Tutorial 16](docs/tutorials/16-merion-workstation.md).
- **Inner containment, always-on workstations and a browser tab view.**
  `inner_container: strict` runs the worker unprivileged in a bubblewrap container
  (fails closed); `persistent: true` plus `PUT /v1/workstations/{agent}/{user_id}`
  keeps a user's session running with backoff restarts; `browser_port` plus
  `/browser/view` give operators a read-only live tab listing; screenshot +
  read-only screencast (`WS …/browser/screencast`) via FluxVM CDP bridge (input
  takeover not implemented).
- **Confidential VMs when the host has them.** `confidential: auto|required` asks
  FluxVM (`feat/sandbox-resources`, `GET /v1/host/confidential`) for a
  hardware-encrypted sandbox and falls back to a normal VM (`auto`) or refuses
  (`required`), recording the outcome on the session. Launch on SEV-SNP/TDX hardware
  is not implemented yet, so today `auto` always falls back.
- **Agent containment.** `confinement: strict` drops all sandbox traffic except to
  the egress broker and proxy (FluxVM eBPF policy, fails closed); approvals are
  pushed to `ZYVOR_AGENT_APPROVAL_WEBHOOK` (HMAC-signed) so a person sees them,
  and a credential can require a per-request `send`/`purchase` approval; per-host
  `egress_rules`, `dlp` secret scanning, and per-session `taint` (tainted sessions
  need approval to write and cannot be auto-allowed by Sentinel;
  `POST /v1/sessions/{id}/untaint`). `fabric-agent deploy` has flags for each.
- **`fabric-agent deploy` flags for the newer manifest fields** (egress mode, home
  volume, per-user home, sandbox size, skills) and `user_id` in the SDK types.
- **Per-user agent VMs.** `home_volume.per_user` gives each `user_id` its own volume
  and its own one-at-a-time session slot, so one deployed agent serves many users;
  `resources` sets vCPUs and memory per sandbox (FluxVM `feat/sandbox-resources`,
  operator ceilings `ZYVOR_AGENT_MAX_VCPUS`/`_MAX_MEMORY_MIB`). Volumes still have no
  size quota.
- **HTTPS CONNECT proxy for browsers.** Sandbox browsers reach the internet through
  the same allowlist, `ask`/`sentinel` review, private-network gate and journal as
  brokered requests (`ZYVOR_AGENT_PROXY_LISTEN`, default `:18083`), and
  `agent-runtime/templates/browser-agent` is a Debian + Node + Chromium template
  recipe. Only effective for guests with no direct route out.
- **Sentinel egress review.** `egress_mode: "sentinel"` has an operator-configured
  reviewer model (`ZYVOR_AGENT_SENTINEL_URL`, `_MODEL`) screen requests to unlisted
  hosts before an operator is asked. It can deny, or escalate to the existing
  approval flow (which is also what happens on any error or when unconfigured); it
  can release a single request only with `ZYVOR_AGENT_SENTINEL_CAN_ALLOW=1`, and
  never grants a session-wide approval. Verdicts are journaled.
- **Agent skills with scoped mounts.** Immutable, content-addressed skill bundles
  (`/v1/skills`, `zyvorctl skill`) that agents pin at deploy time via manifest
  `skills` and mount per session: base skills at `/opt/zyvor/skills`, scoped skills
  at `/opt/zyvor/skills-scoped` only when the operator's
  `ZYVOR_AGENT_SKILL_SCOPES_FILE` policy allows the agent's `skill_scope`. The
  daemon proxies `/api/skills`.
- **Persistent agent home volume.** A manifest `home_volume` mounts a named FluxVM
  volume (default `/home/agent`) that survives sandbox replacement and new agent
  versions. It needs a QEMU-backed FluxVM template, `max_concurrent_sessions: 1`, and
  no warm pool or idle hibernation; a second session while the volume is attached
  gets `409`. Requires FluxVM sandbox volumes (`zyvorai/fluxvm` `feat/sandbox-volumes`).
- **Agent approvals and a tamper-evident action journal** in the agent runtime.
  Approvals now carry a `kind`, `subject`, and `planned_action`; approvals and
  brokered egress calls are appended to a SHA-256 hash-chained `audit.jsonl`
  (`GET /v1/audit`). Agents can opt into `egress_mode: "ask"`: a request to a host
  outside the allowlist is held while an operator approves it once or for the
  session (`zyvorctl approval approve --scope session`), and is refused on denial,
  timeout, or session end. The daemon proxies `/api/approvals` and
  `/api/audit/agent-actions`; `zyvorctl approval` and `zyvorctl agent-audit` read
  them.
- **AI Workloads are Beta on a single cluster** (multi-site HA store stays
  Preview; this is not GA). The control plane now
  records revisioned rolling, canary, and blue/green rollouts; content-addressed
  model jobs with format scanning and derived artifacts; hierarchical gateway
  request and token windows, plus in-flight stream caps; optional HTTPS or mTLS to
  replicas; batch jobs that stay queued until a ready replica is claimed; GPU
  temperature and ECC filters on reported fields; an HMAC secret file; inference JWTs
  whose audience is `fabric-inference`; a Janus inventory path that does not call
  the NVIDIA driver (`FLUXVM_AI_JANUS_URL`, optional `FLUXVM_AI_JANUS_API_KEY`);
  an admission webhook that stays off until enabled; key rotation with an overlap; deploy-hour policy;
  a token-budget alert; and a SHA-256 audit chain. `highest_throughput` and
  `lowest_failure` are Maglev strategies. Terraform can manage an AI site.
  Known runtimes (vLLM, TensorRT-LLM, Triton, llama.cpp, TEI) launch by default;
  `FLUXVM_AI_DENY_RUNTIMES` blocks a name and `FLUXVM_AI_ALLOW_RUNTIMES` is an
  optional strict allowlist. One process is one Raft voter when `FLUXVM_AI_RAFT_ID`,
  `FLUXVM_AI_RAFT_PEERS`, and `FLUXVM_AI_RAFT_TOKEN` are set; unset peers leave
  placement unchanged, and `FLUXVM_AI_CONSENSUS=external` is only a label. A Linux
  heartbeat reads `nvidia-smi` temperature, power, and ECC when the binary is on
  `PATH`, and leaves those fields unchanged when it is not. PCI MIG create runs
  `nvidia-smi mig` when `FLUXVM_AI_PCI_MIG=1` (inventory-only with
  `FLUXVM_AI_PCI_MIG_RECORD_ONLY=1`); without the flag a PCI parent still returns
  400. Janus MIG records stay driver-free. `AiSite.peer_url` streams a verified
  model digest and stays pending until the peer returns 201. Inference
  `Upgrade: websocket` is bridged to the selected upstream. `FLUXVM_AI_OTEL_ENDPOINT`
  exports one gateway span. The operator watches an AI CRD only when that CRD is
  installed. Rate counters and the audit tip stay in the local file until Raft
  peers are set; then the leader applies them and a follower forwards instead of
  keeping a second count.
  GitHub Actions `ai-workloads.yml` covers unit tests, dry-run smoke, the
  admit webhook Helm templates, and Agent Runtime credential tests.
  Maglev accepts an IP hostport from a Janus replica and skips the upsert
  when every ready replica is a Janus or `dry-run-*` device so the gateway
  can proxy alone. Lab k3s can enable the InferenceDeployment admit webhook
  against host fabricd with the chart `admissionWebhook` values. The console
  Nodes tab and `zyvorctl ai node list` list Janus inventory; MIG slice create
  and delete are `zyvorctl ai node mig-create|mig-delete`.
  `scripts/smoke-ai-janus-lab.sh` covers health, chat, MIG, and admit on a
  Janus-enabled lab. Remote deploy also refreshes `/usr/local/bin/zyvorctl` so
  lab PATH does not keep a stale binary. Operator docs include Tutorial 15
  (`docs/tutorials/15-ai-workloads.md`) and the website manual page
  `/docs/zyvor-fabric-manual/ai-workloads`.
  See [docs/ai-workloads.md](docs/ai-workloads.md).
- **zyvorctl Cilium-style CLI UX** — grouped colorful `--help` (Basic / Dataplane /
  Networking / Meta, with emoji section markers), `--color auto|always|never`,
  `--server` / `--token`, meta commands `status` / `config` / `completion`
  (bash/zsh/fish), and table-mode output that no longer dumps JSON for object
  responses. Hubble `--style` defaults to color on TTY.
- **Deploy Agent from the web console** — the Agents page can now deploy a
  new agent directly (upload a bundle built with the new `fabric-agent
  build` CLI subcommand, set template/credentials/egress hosts/warm pool
  etc.), instead of requiring the agent-runtime CLI. New credential-free
  `ops-agent.ts` example alongside the existing LLM-calling one, and
  [Tutorial 13](docs/tutorials/13-deploy-agent-from-console.md) walking
  through the whole flow. `sdk/agent-runtime`'s CI now smoke-builds both
  examples through the real `fabric-agent build` command.
- Weekly + on-demand CI smoke test for NousResearch/hermes-agent's
  installer, as a candidate real-world agent workload for Fabric-hosted
  VMs/sandboxes ([.github/workflows/hermes-agent.yml](.github/workflows/hermes-agent.yml)).
- **Agent sessions in CI** — `.github/workflows/agent-runtime.yml` starts
  the runtime against a FluxVM stand-in and runs a real session: ops
  health check, MCP, cron, signed webhooks, a one-run loop, delegation,
  a fake Claude approval, and a Go agent that returns its source and
  prints `hello`. No model provider is called.
- **Lab deploy workflow** — a push to `main` runs
  [`.github/workflows/lab-deploy.yml`](.github/workflows/lab-deploy.yml),
  which rebuilds `zyvor-fabricd` on the lab host and runs
  `--e2e --verify-apis`. Login uses the `LAB_DEPLOY_KEY` secret.
- **Coding-agent harness, schedules, and MCP** — an agent version can
  run the `claude`, `codex`, or `gemini` CLI inside the sandbox with
  keys still injected by the host broker. Operators approve a
  `ZYVOR_APPROVAL` line, sessions can delegate to another agent, and
  the runtime accepts cron, HMAC webhooks, bounded loops, and MCP
  `list_agents` / `list_executions` / `chat_with_agent`.

### Fixed
- **The Alerts page's CPU/memory/disk rules never actually fired** — `GET
  /api/system/alerts` only ever returned live bandwidth alerts from
  `net_monitor`; the `cpu-high`/`mem-high`/`disk-high` rules shown on the
  same page under "Alert Rules" were seeded into the store once and then
  just echoed back verbatim by `/api/system/alerts/rules` — nothing ever
  read a real CPU/memory/disk value and compared it against them. A host
  pinned at 100% CPU for a week would never produce a "High CPU usage"
  alert. `get_system_alerts` now also evaluates each enabled rule against
  the same `/proc`-derived metrics `/api/system/metrics` already exposes,
  and both alert sources are normalized into the one shape the frontend
  actually reads (`id`/`severity`/`title`/`message`/`value`/`timestamp`) —
  bandwidth alerts previously serialized with none of those field names
  (`triggered_at` instead of `timestamp`, no `message`/`title` at all), so
  a bandwidth alert firing would have rendered as a badge with no text.
  5 new tests. Verified live: real cpu/memory/disk metrics on a running
  host correctly produce no alerts while under threshold, and the same
  evaluation path (exercised with a trivially low threshold) correctly
  fires against the real live metric.
- **agent-runtime**: a "Run session" could get stuck showing `creating`
  forever, with no error, no matter how it was retried. `create_session`
  awaited the whole guest-provisioning flow (boot wait, health-check
  retries, bundle push — which can legitimately take minutes) inline,
  before responding to the HTTP request that started it. Any upstream
  timeout shorter than that — the browser, or `zyvor-fabricd`'s own reverse
  proxy — closed the connection first, and axum then dropped the
  in-flight handler future outright, skipping every line of the
  failure-handling code that would have marked the session `Failed` and
  released its sandbox. The session was left in `creating` with its
  `updated_at` identical to its `created_at`: nothing ever touched it
  again. Provisioning now runs in a detached `tokio::spawn` task; the
  initial response returns as soon as the sandbox is admitted, and the
  eventual `session.running`/`session.failed` outcome is always recorded
  regardless of what the original caller does. Every individual FluxVM
  call inside that provisioning flow (`process`/`fs_write`/`guest_request`)
  is now also independently bounded by a 15s timeout — the existing 120s
  admission-time timeout only ever gets checked *between* retry-loop
  iterations, so a single hung call could previously block the loop from
  ever reaching its own deadline, no matter how short that deadline was.
  The web console's session detail view now polls every 2s while a
  session is non-terminal, since the backend fix means that transition is
  genuinely asynchronous and the page previously only ever fetched once.
- Backend integration tests hardcoded FluxVM's real default port (7788)
  for the test driver, so a host that also runs a real, auth-enabled
  FluxVM instance there got a genuine 401 instead of the expected
  connection-refused. Now uses an OS-assigned ephemeral port.
- **agent-runtime**: session creation held a single *global* lock across
  the entire sandbox resume/create flow, including the outbound FluxVM
  HTTP call. A hung FluxVM call permanently blocked session creation for
  every agent until the process was restarted. The lock is now scoped
  per agent name, and the FluxVM call is bounded by a 120s
  `tokio::time::timeout`, so a hang becomes a bounded, lock-releasing
  error instead of blocking forever. Verified live: a genuinely-hung
  attempt was cut off at exactly 120001ms with the service staying
  responsive throughout.

### Security
- The daemon secrets manager now encrypts values at rest with AES-256-GCM
  (random nonce per value, secret id bound as associated data) instead of a
  hard-coded XOR key. Set `ZYVOR_SECRETS_KEY` to a base64 32-byte key to keep one
  key across restarts; an invalid value stops startup. Without it, each process
  uses a random key, and the store is in-memory only.
- Bumped `rustls` 0.23.44 → 0.23.45, fixing RUSTSEC-2026-0285 (rustls
  accepted TLS 1.3 handshake messages sent at the wrong encryption level
  when packed into the same record as a key-changing message — the
  handshake transcript stays authenticated, so this couldn't be used to
  alter or complete a handshake, but a peer's plaintext messages weren't
  being rejected the way RFC 8446 §5.1 requires). Found blocking `main`'s
  `cargo-deny` gate while checking release readiness — newly published,
  unrelated to any other change in this release. `cargo deny check
  advisories` clean afterward.
- Removed `web-legacy/`, the pre-consolidation dashboard superseded in
  May 2026 and unreferenced by any build/CI since — resolved ~20 open
  Dependabot alerts in dead code rather than patching it.
- Patched the unmaintained `users` crate (pulled in transitively via
  `pam`) to `uzers`, its actively maintained fork, via a small local
  shim crate (`backend/vendor/users-shim`).
- Upgraded `website/`'s vulnerable transitive deps (`qs`, `uuid`,
  `serialize-javascript`, `image-size`) via npm `overrides`, and
  `integrations/machina`'s `serde_with`. `image-size` (pulled in
  transitively via `@docusaurus/mdx-loader`, used only at site build time
  against our own docs content) had two high-severity infinite-loop DoS
  advisories (GHSA-w3rx-r6r6-pgpr, GHSA-5p2g-fcmc-qvqq) against `<= 2.0.2`;
  fixed upstream in `2.0.4`, published after the advisories despite
  Dependabot not yet showing a `first_patched_version` for either.
- `integrations/machina/desktop/src-tauri`'s `glib` (0.18.5, pulled in
  transitively via `gtk`/`webkit2gtk`/`wry` for the Linux Tauri build) has
  an open medium-severity soundness advisory (GHSA-wrw7-89jp-8q8g,
  `VariantStrIter`'s `Iterator`/`DoubleEndedIterator` impls) fixed in
  `glib 0.20.0` — left unpatched for now: Tauri 2.11.5 (already the latest
  published 2.x release) and the whole gtk-rs stack it pulls in are still
  on the 0.18.x generation, and the `gtk` crate itself hasn't published a
  release past 0.19.0 yet, so there is no compatible upgrade path without
  either a breaking gtk-rs major-version jump across a dozen crates or
  waiting on upstream Tauri/wry/tao/muda to move first.
- **Agent Runtime** — standalone component (`agent-runtime/`, `sdk/agent-runtime/`)
  for deploying durable TypeScript agent sessions, each in its own FluxVM
  sandbox: immutable content-addressed agent deployments, durable event
  journal with resumable SSE, mid-run steering/cancellation, checkpoint+pause
  hibernation, a host-side egress broker that injects provider credentials
  only after a request leaves the guest, idempotent session creation
  (`request_id`), per-agent concurrency caps, safe waiting-only
  auto-hibernation, method/path/port credential scopes, and single-use
  prewarmed FluxVM pools for low-latency starts. See
  [agent-runtime/README.md](agent-runtime/README.md).
- **Container Groups** — Kubernetes-style Pod-group workload backed by
  FluxVM Secure Containers: tenant scoping + audit trail, image pull
  secrets, per-tenant namespace isolation, liveness/readiness probes,
  Kubernetes NetworkPolicy, quota/billing wiring, hostPath backup/restore,
  CRD/Helm packaging, `zyvorctl` CLI commands, and a web UI page. See
  [docs/container-groups.md](docs/container-groups.md).
- **Service Fabric remote-backend lifecycle v2** — weighted drain handoff
  (`POST …/remote-backends/…/drain`), optional `vip` multi-VIP Maglev match,
  inject Ready + active Draining remotes (expired drains skipped),
  `list_services` reconcile path; Geneve/VXLAN tunnels still N/A.
- **Service Fabric full mesh datapath v1 (remote backends)** — durable
  `RemoteBackend` catalog + `/api/dataplane/remote-backends` CRUD/reconcile;
  merges same-domain Ready peer backends into FluxVM Maglev service upserts
  on owning-domain nodes (local backends preserved; tunnels still N/A).
- **Service Fabric remote identity directory (minimal ClusterMesh)** — durable
  `RemoteIdentity` catalog + `/api/dataplane/remote-identities` CRUD/reconcile;
  fans CIDRs into FluxVM `POST /v1/network/ipcache/remote` on owning-domain nodes;
  policy apply can soft-merge same-domain remote IDs before fan-out.
- **Service Fabric multi-site fencing** — optional `site_id` / `route_domain` on service
  intent and edge leases; anycast advertise + policy fan-out scoped to owning domain.
- **Service Fabric pressure proxy** — `POST /api/dataplane/services/pressure/reconcile`.
- **Service Fabric v6** — transactional multi-node service identity/L7 policy APIs proxied to FluxVM.

### Removed
- **machinectl / systemd-machined surface** — deleted `/api/machines` and the
  Machines UI (`/app/machines`); systemd unit no longer waits on
  `systemd-machined`; deploy/selftest/ctl checks dropped; migration target
  start uses `zyvorctl` (not `machinectl`); HA Level-2 machinectl fence
  removed. Use FluxVM-backed **Virtual Machines** (`/app/vms`, `/api/vms`).

### Added
- FluxVM CEP endpoints + MicroVM metrics in Fabric: `GET /api/dataplane/endpoints`
  (`identity_source`), Edge Dataplane **Endpoints** tab,
  `GET /api/dataplane/microvm-metrics`, Prometheus job `fluxvm-microvm` (`:9108`),
  `zyvorctl dataplane endpoints`, and ROADMAP sync with FluxVM Phase 2b/3c.
- Observe-all ops pack: `dataplane-follow` / `doctor` / `bundle` / `timers` /
  `chaos-failclosed` scripts, GitOps + Terraform dataplane examples, and
  `policy_control` helpers (management lockout, fingerprint, flow filter,
  Guard timers) ([docs/dataplane-observe-all.md](docs/dataplane-observe-all.md)).
- Observe pack on `policy_control`: explain, dry-run Guard, templates
  (open/guard/web/dns-only/no-world), drop-reason catalog;
  `GET …/dataplane/explain`, `GET …/dry-run`, `GET /api/dataplane/templates`,
  `zyvorctl dataplane explain|dry-run`
  ([docs/dataplane-observe-pack.md](docs/dataplane-observe-pack.md)).
- Per-VM Cilium-style packet-flow controls: Guard / Audit / Open / Invert /
  Block / Allow in the VM Dataplane Policy tab, Block-from-flow in the Flows
  view, `POST /api/vms/{name}/dataplane/policy/control`, and
  `zyvorctl dataplane policy guard|audit|open|invert|block|allow`.
- Hubble-style packet flow in the Fabric console: Edge Dataplane **Packet flow**
  tab and VM Dataplane Flows view with Colorful / Normal themes, hop path
  (guest → tap → tc/eBPF → uplink → peer), `GET /api/dataplane/hubble/flows`,
  and `zyvorctl dataplane hubble --style color|plain|json` (`--style` avoids
  clashing with global `-o/--output` table|json|yaml).
- DevOps pack: probe contract with FluxVM (`docs/contracts/fabric-fluxvm-readyz.json`), `scripts/devops-gate.sh`, GitHub/GitLab/GitOps/Terraform/Ansible examples under `examples/devops/`, and `docs/DEVOPS.md`.
- Proven-infra pack for issues #14–#17: `benchmarks/` harness (health / readyz / inventory / concurrent p50/p99), chaos qualification script, `scripts/upgrade-rollback.sh` N→N+1 snapshot/rollback/verify, and docs under `docs/proven-infra/` (compatibility matrix, SLOs, chaos, upgrade).
- `backup` crate is a workspace member with create/restore/delete and corrupt-archive fail-closed tests.
- Quorum majority tests in `fault-tolerance` and heartbeat window tests in `ha`.
- Lab verify scripts: `scripts/test-proven-infra.sh`, `scripts/test-lab-verify.sh`
  (devops units + live gate + proven-infra suites + edge dataplane e2e with lab
  auth fallbacks; stdin closed for SSH-safe runs).
- DevOps gate TLS: `scripts/devops-gate.sh` uses `curl -k` and auto-picks Fabric
  HTTPS then HTTP when `FABRIC_URL` is unset; `make test` runs `test-devops`.

### Changed
- Docs refreshed for JWT `tenant` claim enforcement, `driver.fluxvm_token` when
  FluxVM auth is on, compose `/readyz` healthchecks, and optional
  `network.hubble_ui_url` ([hubble-ui.md](docs/guides/operations/hubble-ui.md)).
- Docs and tutorials refreshed for `/readyz`, VM `tenant`, and FluxVM production
  alignment (first-VM, security, edge-dataplane series, install/k8s/docker,
  monitoring, API reference, billing).
- Drop remaining `ssahani/` GitHub and Terraform Registry namespaces in favor of `zyvorai/` (`zyvorai/fabric`, `zyvorai/zyvor-fabricd`).
- Docs refreshed for FluxVM Network Fabric **schema v4** edge dataplane (groups,
  CNP, effective, health/ipcache/FQDN) across operator guides, user pages, and
  tutorials ([09-edge-dataplane.md](docs/tutorials/09-edge-dataplane.md),
  [edge-dataplane/](docs/tutorials/edge-dataplane/README.md)).

### Added
- Edge Dataplane **Open Hubble** button when `network.hubble_ui_url` is set;
  [ROADMAP-DENSITY.md](docs/ROADMAP-DENSITY.md) for Cilium CEP / density phases.
- Project-production alignment with FluxVM: unauthenticated `GET /readyz`
  (store + FluxVM `/readyz`), VM `tenant` on create + `GET /api/vms?tenant=`,
  FluxVM client `tenant` / `readyz` / `list_vms_by_tenant`, label→tenant
  inheritance on VM start.
- JWT `tenant` claim (from user DB) with FluxVM-style create/list/get/mutate
  scoping; `network.hubble_ui_url` surfaced via `/api/capabilities`.
- `zyvorctl create --tenant`, Create VM UI tenant field, fabric-doctor
  `/readyz` checks (`--fabric-ready-url` / `--fluxvm-ready-url`), and k8s
  readiness probes (`fabricd` → `/readyz`; FluxVM → `/healthz` + `/readyz`).
- Docker Compose healthchecks require both `/health` and `/readyz`.
- Fabric proxy of FluxVM schema v4: `/api/dataplane/*`, VM `…/dataplane/effective`,
  Edge Dataplane console (`/app/edge-dataplane`), `zyvorctl dataplane` group/cnp/…
  commands, and `scripts/test-edge-dataplane-e2e.sh`.
- Tutorial 08: drive Fabric with OpenStack clients (`docs/tutorials/08-openstack-clients.md`) — Keystone token, Nova/Glance/Neutron/Cinder via `openstack` CLI and curl, public URL setup, Terraform/Ansible outline.
- `openstack-compat` crate and `/identity` `/compute` `/image` `/network` `/volume` routes: experimental OpenStack wire-protocol façade (Keystone/Nova/Glance/Neutron/Cinder) on the same daemon port as Fabric. Catalog URLs come from `daemon.public_url` / `ZYVOR_FABRICD_PUBLIC_URL` (or listen + TLS). See [docs/openstack-compat.md](docs/openstack-compat.md).
- `host-lifecycle` crate: deterministic host maintenance evacuation planner and async job manager — preflight blockers, capacity-aware target selection, live/cold migration policy, bounded-parallel execution, and failure semantics that leave a partially evacuated host cordoned rather than guessing. Not yet wired into the scheduler or server routes (see [docs/host-lifecycle.md](docs/host-lifecycle.md) for the intended follow-up integration).
- `enterprise-identity` crate and `/api/identity/scim/*` + `/scim/v2/*` endpoints: SCIM 2.0 lifecycle provisioning and group-to-role sync for Entra ID / Okta on top of Fabric's existing OIDC/SAML/LDAP auth providers. Dedicated, hashed, constant-time-compared provisioning bearer tokens; deprovisioning takes effect on next login. See [docs/scim-identity.md](docs/scim-identity.md).
- Redesigned the sign-in page (`/login`) with the Zyvor Z mark and Apple-style visual polish (depth, spacing, focus states).

### Fixed
- `jsonwebtoken` 11 login panics: enable the `aws_lc_rs` crypto backend so Fabric JWT encode/decode works after the Dependabot bump.
- Running-VM snapshots ignored `snapshot_type`: both Disk and Full used QMP `snapshot-save` (memory dump), so UI "Disk Only" still timed out under load / the 60s HTTP layer. Disk now uses `blockdev-snapshot-internal-sync`; Full keeps `snapshot-save` with a 300s poll budget; HTTP timeout raised to 330s; Snapshots tab defaults to Disk.
- Live snapshot create now waits/retries for QMP readiness (409 when still starting); UI retries on 409; Snapshot Manager gained Disk/Full picker; FluxVM HTTP client timeout raised to 180s; auto-healer skips VMs updated within 90s to avoid restart storms after start.
- Workspace-wide clippy lint drift across ~24 crates that had accumulated under current stable Rust (mostly `new_without_default`, `derivable_impls`, and small iterator/idiom lints) — `cargo clippy -- -D warnings` is green again.
- `fault-tolerance`'s test-only `MockDriver` was missing `get_cgroup_path`, a method `driver-core::VMDriver` gained since the mock was last updated — a real compile error in test code, not just a lint.
- Agent Runtime cold-start race: the guest's vsock channel isn't up the instant `create_sandbox()` returns, so the first guest-agent call after a cold create routinely failed with "connecting to vsock proxy socket ... No such file or directory." Found by deploying against a real FluxVM host with real KVM — nothing in CI exercises this path yet. Now retries until the channel comes up or `guest_start_timeout_secs` elapses.
- `fabric-agent deploy` (the actual CLI, not just its CI smoke build) couldn't resolve `@zyvor/fabric-agent` in an agent's own `import` — the package isn't published to npm yet, so every real deploy failed. `esbuild`'s `alias` option now points at the SDK's own local source.
- `api-audit` CI smoke test: TLS defaults to enabled with cert/key paths under root-owned `/etc/zyvor-fabricd/tls`, and self-signed cert generation is fatal on startup — the smoke script never disabled it even though it only ever talks plain HTTP. `[tls] enabled = false` in the generated config.
- 8 pre-existing e2e failures (VM clone, VM delete, bridge creation): the FluxVM HTTP stub's generic response didn't match the shape `fluxvm-client` deserializes, clone needs a real disk somewhere findable, and bridge creation needs `CAP_NET_ADMIN` the daemon process didn't have in CI. All reproduced live on a real host before fixing; `e2e` is fully green (153/153) for the first time.

## 0.2.1

### Fixed
- Fixed a mislabeled command in the installation guide (`# Using zyvorctl` headed a `zyvor-fabricd-ctl` example — a different binary).

### Added
- Real test coverage for the Kubernetes operator (`operator/`), previously zero: serde default-fallback behavior, error formatting, and the `reconcile()` loop itself end-to-end against a mocked fabric API and a mocked Kubernetes API client.

## 0.2.0

### Added
- Docker/Podman deployment support — the existing Dockerfile/compose now actually work, wired up against FluxVM.
- Hybrid Apple-style web UX (marketing + `/app` console), replacing the terminal UI (`zyvorctl-tui` removed).
- Collapsible, icons-only sidebar with per-viewer persistence.

### Fixed
- Memory limit/usage endpoints (`PUT`/`GET /api/vms/:name/memory/{limit,usage}`) 404'd on every real VM — they looked up cgroups by VM name, a convention FluxVM's UUID-keyed cgroups never match. Now resolved through the driver's real cgroup path.
- Memory, disk, and NIC hotplug could fail with "Device not found" on a fresh QMP reconnect between `object-add`/`blockdev-add` and the following `device_add`.
- Snapshot creation and the autoscaler's CPU/memory hotplug path reconnected to the QMP monitor on every single call — under contention this could wedge the monitor for both the request itself and unrelated connections.
- QMP's read timeout (10s) was too short for `snapshot-save`'s vmstate dump, which can legitimately run well past that under disk contention; raised to 300s.
- VNC canvas silently rendering at 0x0.
- WebSocket console-open failures were swallowed instead of surfacing to the browser.
- `generate-page-index.mjs` had regressed the `/app` route prefix and marketing section.
- A dead link and a wrong brand mark in the user guide index.
- Stale `vmspawnd`/`vmctl-tui` references and a wrong Ansible API port in docs.
- zyvorctl CLI examples throughout the user feature guide and README used a nonexistent `zyvorctl vm <subcommand>` pattern, a `--name` flag, and a `4G` memory suffix — none of which the real CLI supports. Corrected to match the actual flat command surface.
- GPU passthrough docs described vGPU/Intel GVT-g support, GPU-specific REST endpoints, and a `zyvorctl gpu` CLI subcommand — none of which exist. Rewritten to describe the real capability: generic PCI/VFIO passthrough.
- Fictional etcd-clustering and memory-based live-migration content removed from docs.

### Changed
- Renamed the Ephemera VM driver integration to FluxVM (crates, config keys, docs, scripts).
- Relicensed to Apache License 2.0; removed proprietary legal docs and audited dependency licenses.
- Internal `vmspawnd_*` identifiers renamed; fictional Prometheus metrics corrected or flagged.

## 0.1.0

- Initial release.
