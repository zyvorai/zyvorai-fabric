# Agent Studio

Open **Agent Studio** in the agent navigation at `/app/studio`.
Start with parallel review, deployment checks or a single task. Templates
supply example text and dependencies. Choose deployments that accept text
and give them the repository or service context they need.

1. Select a node to edit its ID, deployment and task. IDs must be unique.
2. Use **Add after selected** to create a dependent step. Clear its
   prerequisites to run independently. The editor disables cycles.
3. Choose a parallel limit from 1 to 8. A plan can contain up to 24 steps.
4. Inspect every task before running an imported plan. Each step starts a
   separate potentially billable session with that deployment's permissions.
5. Run and confirm. Use **View run** to open the existing session details
   in another tab for logs, approvals and lifecycle controls.

A dependency means the upstream session must complete successfully. It
does not transfer output. A session that reports a failed test as a normal
result still counts as completed. Use agents that signal failures through
the session status. Failed, expired or cancelled steps skip downstream work.

## Monitoring

Studio polls active sessions every 2.5 seconds. A failed status request
holds new work until status is known. A failed launch pauses scheduling.
Check Runs before retrying. Studio reuses its original request ID while
the plan remains open. Deduplication depends on server session retention.

Pause stops polling and admission. Detaching or navigating away also
discards the in-page queue. Active sessions can continue to accrue costs.
Use the Runs page for any remote cancellation. There is no automatic
recovery after closing the page.

## Transfer a plan

Export JSON saves task text and deployment names locally. Keep sensitive
information out of the plan. Import accepts the Studio subset of SDK
workflows and rejects additional fields to avoid losing settings.
For a separate run with durable local checkpoints, use the
[workflow CLI](../sdk/agent-runtime/WORKFLOWS.md).

```sh
fabric-agent workflow validate studio-workflow.json
fabric-agent workflow run studio-workflow.json state.json
```

## Verification

From web, run `npm test`, `npm run build` and `node studio-smoke.mjs`.
The smoke test uses the repository's browser harness with mock sessions
on desktop and phone. Set PUPPETEER_EXECUTABLE_PATH for system Chrome.
