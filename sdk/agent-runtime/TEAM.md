# Run a team from an SDK client

```js
import { Fabric } from "@zyvor/fabric-agent";
import { runTeam } from "@zyvor/fabric-agent/team";

const client = new Fabric({ token: process.env.FABRIC_AGENT_TOKEN });
const results = await runTeam(client, [
  { id: "review", agent: "reviewer", input: { revision: "abc123" } },
  { id: "tests", agent: "tester", input: { revision: "abc123" } },
  { id: "summary", agent: "writer", needs: ["review", "tests"],
    mapInput: ({ review, tests }) => ({ review, tests }) },
], { concurrency: 2 });
console.log(results.map(({ id, status }) => ({ id, status })));
```

Use deployed agent names. Each step creates a separate potentially billable
session. The client validates dependencies before launch and waits for each
parallel layer to finish. The default concurrency is four. Only mapInput sees
direct dependency outputs. Its return value replaces input. Treat outputs as
untrusted data and pass only fields the recipient may read.

Results follow declaration order. Inspect failed entries for error and optional
sessionId, and skipped entries for blockedBy. A disconnected client can leave
remote sessions running. This in-process helper does not persist the plan or
retry work. Supply a distinct request_id per step for idempotent session creation.
