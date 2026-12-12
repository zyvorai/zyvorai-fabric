# Agent insights

Open **Agent insights** under the agent navigation at `/app/agent-insights`.
The page reads visible sessions and, for administrators, aggregate model
usage. Loading or exporting the page does not launch any sessions.

## Investigate a change

1. Select the agent and a rolling window of 24 hours, 7 days or 30 days.
   The previous figures use the immediately preceding window of equal length.
2. Focus or tap a bar for its start time and outcome counts. Each interval
   spans one hour in the 24-hour view and 24 hours in the longer views.
   Displayed times use the browser's time zone.
3. Sort agent versions by run count, failures or p95 elapsed time. Inspect
   the number of timed runs alongside p95. Select two rows to open their
   latest visible examples in Run Compare. Those runs can differ in inputs,
   runtime configuration and workload.
4. Follow the most recent example in a failure group to confirm the cause.
   Categories are suggestions derived from status and error wording.
5. Use Refresh for a new snapshot or enable 30-second refresh while the
   tab is visible. A failed session refresh leaves the last snapshot marked
   stale. A successful refresh resets comparison selections.

## Interpret the measurements

- Sessions are grouped by creation time. The start boundary belongs to the
  newer interval. Invalid and future starts are counted separately. The
  results cover records returned by the session API and can be affected by
  retention and permissions.
- Success is completed divided by completed plus failed plus expired.
  Cancelled and active work are shown separately. A dash means no sample.
- Elapsed time is the difference between creation and last update on
  completed records with valid timestamps. It can include waiting or
  updates after execution. Values use nearest rank. For 20 observations
  the p95 value is the nineteenth shortest elapsed time.
- Export summary downloads JSON with window boundaries in Unix milliseconds,
  outcome totals, time bins, agent/version aggregates and failure counts.
  It omits session IDs, owners, inputs, raw error text and model usage.
  The file still contains internal deployment names and versions.

## Estimate model costs

The administrator planner reads the complete model journal exposed by
the usage endpoint. Session filters do not narrow this data. Select one
host/model pair or all endpoints and enter planned successful calls per
day and a horizon of 1–365 days.

Projected spend equals known spend divided by priced successful calls,
multiplied by planned successful calls per day and days. This weights
models by historical call volume. For example, a total of 8 USD over
40 fully priced successful calls gives 600 USD for 100 daily calls over
30 days. Failed calls are excluded from the denominator. Provider charges
for failures and infrastructure costs are outside the calculation.

If any successful call lacks pricing coverage, the projection is withheld.
Select an endpoint with complete coverage or check token reporting and the
operator price configuration. An explicit zero cost with complete coverage
is valid. Changes in model mix, token counts and rates can change actual
costs. Editing a scenario has no effect on runtime budgets.

## Verification

From web run npm test, npm run build and node insights-smoke.mjs. The browser
fixture exercises both screen sizes, compares runs, filters agents and
checks incomplete and complete price coverage using mock API data.
