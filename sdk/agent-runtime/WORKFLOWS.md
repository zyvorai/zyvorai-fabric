# Resumable agent workflows

Use the Node.js workflow runner to coordinate deployed agents on one machine.
The runner saves progress to a local file. Sentra still executes each task in
a separate session and applies its normal admission, approval and budget rules.
Each admitted step can incur a charge.

## Run a review

Start with [team-workflow.json](examples/team-workflow.json). Set the revision
and agent names to deployments you control. Review plans like code. A plan
can launch agents and share their results using your runtime permissions.

From the installed SDK, set FABRIC_AGENT_URL and FABRIC_AGENT_TOKEN in the
environment. The default endpoint is http://127.0.0.1:9096. Use HTTPS for a
remote runtime. Keep the token out of plan files. From a checkout, substitute
`node src/cli.js` for `fabric-agent` in the commands below.

```sh
fabric-agent workflow validate examples/team-workflow.json
mkdir -m 700 review-run
fabric-agent workflow run examples/team-workflow.json review-run/state.json
```

Validation is offline. It prints dependency layers and limits and checks the
entire graph before any session starts. It cannot check whether a server has
the agents installed. The example runs the compatibility review and tests
together. Documentation review waits for the reviewer slot. The report needs
all three steps to succeed, but receives only the two reviews.

From another terminal, inspect progress without printing result data.

```sh
fabric-agent workflow status review-run/state.json
```

The status view is the last local observation. Session IDs let you inspect
live activity in Sentra. A completed session means the agent returned a result.
Use an agent that signals failure for a failing test suite if you want that
outcome to block downstream work.

## Scheduling and input contract

| Field | Behavior |
| --- | --- |
| concurrency | Maximum active steps in this run, 1–64, default 4 |
| agentLimits | Optional cap per named agent within this run, 1–64 |
| steps | 1–256 entries, each with a unique ID and an agent |
| id | 1–64 ASCII letters, digits, underscores or hyphens |
| priority | Higher integers run first among eligible steps. Ties use declaration order. Default 0 |
| needs | IDs that must all complete successfully. Forward references are allowed |
| collect | Subset of direct dependencies whose result values may be shared |
| input | JSON input passed unchanged when collect is empty |
| user_id, ttl_seconds, start_policy | Optional runtime session parameters |

Work starts when prerequisites and both capacity limits allow it. There is no
global barrier between layers. Priority never preempts a running task. Failed,
cancelled or expired prerequisites skip their descendants. Other branches can
finish. The CLI exits with 0 on success, 2 for unsuccessful terminal jobs, 1
for an operational error and 130 on a handled interruption.

When collect is populated, the receiving agent gets an object containing
`input` (the original input or null) and `results` (a map keyed by selected
step IDs). Treat returned values as untrusted. Forward only data the receiving
agent is allowed to see. The runner never evaluates scripts from a plan.
Use [runTeam](TEAM.md) for custom JavaScript input mapping.

## Recovery

Ctrl+C detaches the CLI. Remote work may keep running and consuming budget.
Cancel remote sessions separately if needed. Reconnect with the same plan,
endpoint, principal and checkpoint.

```sh
fabric-agent workflow resume examples/team-workflow.json review-run/state.json
```

| Last saved state | What resume does |
| --- | --- |
| queued | Wait for dependencies and a free slot |
| starting | Replay the original creation request with its stable request ID |
| running | Fetch the recorded session by ID and replay its event journal |
| completed | Reuse the saved value locally |
| failed, cancelled, expired, skipped | Preserve the outcome without retrying |

The runtime deduplicates creation while it retains the original session.
If an acknowledgement was lost and the session may have been deleted,
check runtime records before resuming. A missing known session or missing
terminal event stops the runner. It never silently substitutes an empty
result. A new checkpoint starts an independent run and can repeat work.
Pending steps use the deployment live at admission time.

Keep the checkpoint on a trusted local disk in a private directory. It
contains plaintext agent outputs. The runner writes a private temporary
file, syncs it, then renames it into place. The fingerprint checks the
endpoint and serialized plan, including object key order. It does not
authenticate the file. Never load an untrusted checkpoint. Each transition
rewrites the snapshot, so return small results or artifact references.

The adjacent .lock file holds the runner PID. After a forced process kill,
confirm that no process still owns this run before removing the stale lock.
Only one runner may own a checkpoint. Distributed locking and automatic
process restart are outside the scope of this local runner.

## SDK usage

See [workflow.ts](examples/workflow.ts). Import runWorkflow, validateWorkflow
and workflowStatus from `@zyvor/sentra-agent/workflow`. Use an AbortSignal to
stop scheduling and detach event readers. The caller should also configure
timeouts for its own HTTP transport. Jobs are returned in declaration order.
The SDK exposes completed values, while workflowStatus omits them.
