# Route an agent's model calls

Use this SDK feature when one OpenAI-compatible model socket serves several
model IDs. For example, route summaries to a smaller model and reserve a
larger context or higher quality score for reviews. The selection runs
locally in the agent before one call to `ctx.model.chat`.

## Preview a decision without a provider

From the SDK directory after installing its dependencies, run

```sh
node src/cli.js route explain examples/routing-policy.json examples/routing-request.json
node src/cli.js route simulate examples/routing-policy.json examples/routing-trace.json
```

The example names, scores, latencies and prices are fictional. The first
request requires code support and quality 85. The smaller model fails both
checks. The larger model qualifies at an estimated 3,000 micro-USD ($0.003).
The second command evaluates three requests. Two select the larger model,
one selects the smaller model, and the combined estimate is 12,760 micro-USD.

Both commands emit JSON. Exit 0 means all requests fit. Exit 2 means at
least one rejection. Exit 1 means invalid input or a file error. Previews
read only the two local files. Pass request metadata without prompts, API
keys or URLs. A simulation accepts 1–10,000 requests.

## Build and deploy

1. Edit [the catalog](examples/routing-policy.json) for model IDs served by
   your socket. Use your own measurements and current contracted prices.
2. Adapt [the agent](examples/routed-agent.ts). The build includes the JSON
   catalog. Rebuild and deploy when the policy changes.
3. Configure a model endpoint, a host allowlist and an existing credential
   grant. Replace the example values with your deployment settings.

```sh
node src/cli.js build examples/routed-agent.ts --out /tmp/routed-agent.mjs
node src/cli.js deploy examples/routed-agent.ts \
  --name routed-agent --template node22-agent \
  --model-base-url https://models.example/v1 --model-name lab/small \
  --allow-host models.example --credential inference --model-credential inference
```

The base URL excludes the /chat/completions suffix. The credential is the
name of a host-side grant. Omit both credential flags for an unauthenticated
endpoint. Private destinations still require explicit network permission.
Model flags never grant network access or add vault credentials.

Use a session input like `{"task":"summary","text":"Summarize this paragraph."}`.
The other supported task is `code`. If no model qualifies the example fails
before a model call. A caller can handle this by reducing the request size
or asking an operator to review the catalog.

## Selection rules

[routeModel](src/routing.js) returns the selected model, ranked eligible
models and excluded IDs with reasons. Use simulateRoutes for aggregate
projections and routedChat for a real call. See [SDK types](src/routing.d.ts).

| Input | Interpretation |
| --- | --- |
| models | 1–128 distinct model profiles. Set enabled to false to drain one |
| inputTokens | Estimated prompt tokens, including system messages, history and any injected memory |
| maxTokens | Positive output reservation, also sent to the provider as max_tokens |
| contextTokens | Must fit the estimated input plus the full output reservation |
| outputLimit | Model-specific maximum generation length |
| requires | All requested labels must exist in the model's capabilities |
| minQuality | Inclusive threshold against a locally assigned score of 0–100 |
| maxLatencyMs | Inclusive threshold against the profile's latencyMs estimate |
| maxCostMicros | Per-call estimate ceiling. The stricter of policy and request applies |

Cost uses integer micro-USD per thousand tokens for both input and output.
Multiply each rate by its token count, add, divide by 1,000 and round up
once. A zero rate is valid. Totals exclude rejected requests. Check the
rejection count before comparing two catalogs.

| Strategy | First choice | Tie breakers |
| --- | --- | --- |
| cost (default) | Lowest estimate | Higher quality, then lower latency |
| quality | Highest quality | Lower cost, then lower latency |
| latency | Lowest latency | Lower cost, then higher quality |

Exact ties preserve catalog order. All strategies apply the same hard
filters first. Token counts are integers up to 100 million. Each rate is
an integer from zero through 80 million micro-USD per thousand tokens.
Use the provider's tokenizer in production. The example uses a byte count
and fixed overhead for demonstration.

## Operational boundaries

The SDK uses operator-supplied estimates. It does not measure live load,
enforce billing or authenticate model capabilities. Host budget checks,
credential injection and network rules remain in force. Keep the policy
in trusted code. Treat user-provided task metadata as untrusted.

Selection emits model.route.selected with the requested ID, strategy and
estimate. Rejection emits model.route.rejected with the strategy. Neither
event includes prompt text. The SDK makes no retries. The optional deploy
flag --model-chain selects an existing operator fallback chain. The broker
may serve a different model after failure, so consult host audit records for
actual attempts and usage. Check that every fallback is acceptable for the
data and workload before enabling a chain.
