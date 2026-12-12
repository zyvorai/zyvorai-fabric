# Agent governance

Open /app/governance from the Governance navigation group. The page uses
the existing runtime APIs and takes a snapshot on load. Refresh to update
session status, policy, approvals and usage. Missing sources are listed.

## Read the snapshot

- Your execution quotas always refer to the signed-in account. Runs and
  model calls cover the last 24 hours. Stored results use all-time usage.
  Selecting someone else's session does not switch the quota subject.
- The queue shows the oldest five pending decisions. The age count flags
  requests waiting at least one hour. Use Approvals for a decision.
- Filter sessions by agent, owner, status or ID. The delegation path follows
  visible parent sessions. Missing or cyclic links produce a warning.
- The timeline combines requests and decisions with matching events from
  the latest 250 visible audit rows. These records can overlap. The chain
  verdict is reported by the server. Use the audit journal for further review.
- Deployment limits describe the current live version. An earlier session
  may have used different limits. This view does not edit quota settings
  or require multiple reviewers.

## Timed changeset grants

An administrator can select a deployed agent's session with an identified
owner. Review the owner and agent carefully. A grant applies across that
pair's sessions. This is a real change to automatic approval behavior.

The editor creates only timed policies for additions within a subdirectory
of /work. It requests exit code zero, a file and byte ceiling per changeset,
and exclusions for hidden paths, .key and .pem files. The server evaluates
eligibility and enforces expiration. Existing policies must be reviewed and
removed separately before creating another grant. Removing a policy does
not undo changes already applied.

The UI re-reads the stored version and timestamp before submitting a change.
If another operator changed the policy, inspect the new version. Reads and
writes are separate requests. Coordinate concurrent edits because the API
does not offer an atomic conditional write.

## Test locally

Run npm test and npm run build from web. Run node governance-smoke.mjs
with Chrome available to Puppeteer. The browser fixture uses simulated
policies and validates creation, a concurrent revision and explicit removal
at desktop and phone widths.
