# From a GitHub issue to a reviewed draft PR

This Node SDK example connects a GitHub.com issue to four Sentra deployments.
It supports small, dependency-free Node.js projects with existing .mjs modules
and .test.mjs tests. It cannot add or delete files, edit the tests, change
file modes or install dependencies.

The operator supplies an explicit file list. The CLI fetches those files
from one Git commit. It runs a planner, an implementer, then separate test
and review agents in parallel. A successful run stops locally. An operator
reviews the exact edits and supplies the approval digest to publish a draft.

## 1. Deploy the four roles

Run the examples from sdk/agent-runtime after installing SDK dependencies.
Set FABRIC_AGENT_URL and FABRIC_AGENT_TOKEN for your runtime. Substitute a
trusted template, model socket and host-side grant. The three model agents
send selected repository content and issue text to that socket. Check any
provider fallback settings before using private data.

```sh
for role in plan implement review
do
  node src/cli.js deploy "examples/github/$role.js" \
    --name "issue-$role" --template node22-agent \
    --allow-host models.example --credential inference \
    --model-base-url https://models.example/v1 \
    --model-credential inference --model-name lab/large
done

node src/cli.js deploy examples/github/check.js \
  --name issue-test --template node22-agent --confinement strict
```

Use a fresh disposable guest for the test role. Give it no credentials,
network grants, shared storage or persistent home. It executes proposed
code and existing tests. Never run this role in a trusted host process on
unreviewed input. The runner uses Node's built-in test command with an
empty child environment, a 60-second timeout and a 256 KiB output limit.
The guest boundary provides isolation. A passing test report is evidence
for the reviewer, not proof of safety.

## 2. Choose a scope and prepare

Copy [project.json](examples/github/project.json) and edit the repository,
open issue number, base branch and paths. List all local modules imported by
the selected tests. Put tests under tests and editable sources under files.
Allowed paths use plain ASCII directory names and end in .mjs. Hidden paths,
links, executable files, node_modules and truncated repository trees are
rejected. The limits are 20 files, 64 KiB per file, 192 KiB total and a
32 KiB issue body. Use smaller inputs when the model context requires it.

For private repositories, provide SENTRA_GITHUB_READ_TOKEN with repository
contents and issues read access. Keep the publishing credential out of the
preparation environment. All GitHub requests use api.github.com. The guest
receives no GitHub tokens from this integration.

```sh
node src/cli.js github prepare project.json ./issue-run
node src/cli.js github review ./issue-run
```

Use a new directory for each attempt. The CLI creates a private source
snapshot and [workflow checkpoint](WORKFLOWS.md) on the operator machine.
Both contain sensitive plaintext. Use a trusted private directory, avoid
committing it and delete it after the review and recovery window.

A transport interruption can leave sessions running. Reconnect with the
same runtime and principal using `node src/cli.js github resume ./issue-run`.
Completed steps are retained. A hard kill may leave a sessions.json.lock
file. Verify the runner has stopped before clearing a stale lock. If the
checkpoint was never created, prepare a new directory. Check runtime
records before starting another billable run.

## 3. Review and publish

Review prints JSON with the target repository, base commit, original issue,
plan, agent session IDs, test count, review summary, complete before/after
text and approval digest. Treat the issue, model output and source as
untrusted. Inspect the edits and session records. A rejection or incomplete
run yields a status report without an approval digest. Address the reason
and prepare a fresh run. Never edit a checkpoint to mark work complete.

The test and review agents compute the same SHA-256 digest over the ordered
source and test paths and contents. The CLI checks both digests and binds
the approval to the snapshot, changes, plan, sessions and results. A digest
identifies the reviewed data. It is not a signature or a separate identity
check. Restrict access to the publishing credential to the human reviewer,
or use a protected manual CI environment. Do not pipe review output directly
into publish.

Only at publication time, provide SENTRA_GITHUB_WRITE_TOKEN with repository
contents and pull requests write access and issues read access. Replace the
placeholder with the 64-character approval digest you reviewed.

```sh
node src/cli.js github publish ./issue-run --approve REVIEWED_DIGEST
```

The CLI checks the issue and base again, reads the pinned files back, builds
a tree of approved edits and creates a commit on a new sentra/issue- branch.
It rechecks both refs before opening a draft. Only fixed metadata goes into
the PR body. No issue comments, merges, force pushes or base updates occur.

GitHub writes are separate operations. If a request fails, inspect the
remote branch and drafts before retrying with the same digest. An exact
existing branch and matching open PR can be reused. Conflicting branches,
closed PRs and stale input stop publication. A race can leave a branch or a
draft behind. The CLI never deletes those resources. Keep branch protection,
required checks and repository review rules in force.

## Local checks

```sh
node --test test/github.test.js
npm test
npm run lint
```

These tests use a fixed arithmetic fixture, compile all four bundles and run
real passing and failing Node tests. They simulate GitHub, model replies and
Sentra session transport and make no live repository writes.
