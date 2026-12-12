# Agent Marketplace

Open Marketplace at /app/marketplace. Templates are bundled with the console
from src/catalog. These six deterministic Node modules run without a model
socket. The catalog does not load executable code from third parties.

## Deploy a template

1. Search for a task or filter by category. Expand Sample input to inspect the text format.
2. Choose Configure and inspect the exact module source. Set a new deployment name and
   an existing FluxVM template that provides the Node worker. The example default is node22-agent.
3. Set a 30–3600 second lifetime and a 1–16 session concurrency cap.
4. Review the settings and choose Deploy agent. The console requests no vault grants,
   no allowed hosts, no private network access and no warm pool.
5. Open the sample in Studio. Review the active deployment and task before starting a run.
   Deployment alone does not start a session.

Deployment uses the same user and administrator roles as Registry. The runtime
enforces authorization. The console rechecks names just before submitting,
but the server API is an upsert. Concurrent operators should coordinate names.
If a submission times out, refresh Deployments before retrying.

## Manage versions

Deployments includes every agent in the visible registry. A matching name
alone does not prove that a deployment came from a particular template.
Compare live version, full deployment digest, reach and recent outcomes.
The runtime digest covers both the executable and manifest. Administrators
can open Version history for the existing evaluation and promotion workflow.
Promoting a previous version changes the live target for new sessions.
History controls are hidden when session statistics are unavailable.

## Verification

Run npm test, node marketplace-check.mjs and npm run build from web.
After building, run node marketplace-smoke.mjs with Chrome configured for
Puppeteer. The browser fixture covers search, category filtering, explicit
confirmation, simulated deployment and transfer to Studio on desktop and phone.
