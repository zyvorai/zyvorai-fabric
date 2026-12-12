// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const policy = "examples/routing-policy.json";
function cli(...args) {
  return new Promise(resolve => {
    execFile(process.execPath, ["src/cli.js", ...args], {
      cwd, timeout: 15000,
      env: { ...process.env, FABRIC_AGENT_URL: "http://127.0.0.1:1", FABRIC_AGENT_TOKEN: "" },
    }, (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
}

test("offline CLI explains selection and reports simulated distribution", async () => {
  const explain = await cli("route", "explain", policy, "examples/routing-request.json");
  assert.equal(explain.code, 0, explain.stderr);
  const decision = JSON.parse(explain.stdout);
  assert.equal(decision.selected.id, "lab/large");
  assert.equal(decision.selected.costMicros, 3000);
  assert.deepEqual(decision.excluded[0].reasons, ["capability", "quality"]);
  const trace = await cli("route", "simulate", policy, "examples/routing-trace.json");
  assert.equal(trace.code, 0, trace.stderr);
  const report = JSON.parse(trace.stdout);
  assert.equal(report.costMicros, 12760);
  assert.deepEqual(report.usage.map(row => row.count), [2, 1]);
});

test("offline CLI separates rejected work from malformed inputs without echoing payloads", async t => {
  const dir = await mkdtemp(join(tmpdir(), "route-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "request.json");
  const denied = { inputTokens: 1000, maxTokens: 100, maxCostMicros: 0 };
  await writeFile(path, JSON.stringify(denied));
  const result = await cli("route", "explain", policy, path);
  assert.equal(result.code, 2);
  assert.equal(JSON.parse(result.stdout).selected, null);
  await writeFile(path, JSON.stringify([denied]));
  const trace = await cli("route", "simulate", policy, path);
  assert.equal(trace.code, 2);
  assert.equal(JSON.parse(trace.stdout).rejected, 1);
  for (const bad of ['{"prompt":"sensitive"}', 'sensitive']) {
    await writeFile(path, bad);
    const failed = await cli("route", "explain", policy, path);
    assert.equal(failed.code, 1);
    assert.doesNotMatch(failed.stdout + failed.stderr, /sensitive/);
  }
});

test("deploy submits a bundled routed agent with explicit host and credential grants", async t => {
  const seen = [];
  const server = createServer(async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    seen.push({ url: req.url, method: req.method, body: JSON.parse(text) });
    res.end(JSON.stringify({ name: "review", version: "v1", digest_sha256: "fixture" }));
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const args = ["deploy", "examples/routed-agent.ts", "--name", "review", "--template", "node22-agent",
    "--url", "http://127.0.0.1:" + server.address().port, "--allow-host", "models.example",
    "--model-base-url", "https://models.example/v1", "--model-name", "lab/small",
    "--model-chain", "regional", "--model-credential", "inference"];
  const blocked = await cli(...args);
  assert.equal(blocked.code, 1);
  assert.equal(seen.length, 0);
  const deployed = await cli(...args, "--credential", "inference");
  assert.equal(deployed.code, 0, deployed.stderr);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "/v1/agents");
  assert.equal(seen[0].method, "POST");
  const { manifest, bundle_base64 } = seen[0].body;
  assert.deepEqual(manifest.model_socket, {
    base_url: "https://models.example/v1", credential: "inference", model: "lab/small", fallback_chain: "regional",
  });
  assert.deepEqual(manifest.egress_allow_hosts, ["models.example"]);
  assert.match(Buffer.from(bundle_base64, "base64").toString(), /lab\/large/);
});
