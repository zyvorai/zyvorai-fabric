// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

// Exercise the packaged CLI, SDK auth, JSON requests, and event stream parser
// across fresh processes. The stub retains sessions across client failures.
async function setup(t, mode) {
  const cwd = await mkdtemp(join(tmpdir(), "workflow-cli-"));
  const sessions = new Map();
  const requests = [];
  let droppedStreams = 0;
  const server = createServer(async (req, res) => {
    const json = value => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (req.headers.authorization !== "Bearer local-fixture") {
      res.writeHead(401).end();
      return;
    }
    requests.push(req.method + " " + req.url);
    if (req.method === "POST" && req.url === "/v1/sessions") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const request = JSON.parse(body);
      const existing = sessions.get(request.request_id);
      if (existing) return json(existing);
      const session = { ...request, id: String(sessions.size + 1) };
      sessions.set(request.request_id, session);
      if (mode === "lost-create") {
        mode = "";
        res.destroy();
        return;
      }
      return json(session);
    }
    const [, , , id, stream] = req.url.split("/");
    const session = [...sessions.values()].find(item => item.id === id);
    if (!session) return res.writeHead(404).end();
    if (!stream) return json(session);
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = event => res.write("data: " + JSON.stringify(event) + "\n\n");
    send({ seq: 1, kind: "progress", data: {} });
    if (mode === "lost-events" && id === "2") {
      if (++droppedStreams === 2) mode = "";
      res.end();
      return;
    }
    send({ seq: 2, kind: mode === "failed" ? "session.failed" : "session.result", data: "sensitive-output" });
    res.end();
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    server.close();
    await rm(cwd, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    FABRIC_AGENT_URL: "http://127.0.0.1:" + server.address().port,
    FABRIC_AGENT_TOKEN: "local-fixture",
  };
  await writeFile(join(cwd, "plan.json"), JSON.stringify({ steps: [
    { id: "a", agent: "reader", input: "sensitive-input" },
    { id: "b", agent: "writer", needs: ["a"], collect: ["a"] },
  ] }));
  const run = (...args) => new Promise(resolve => {
    execFile(process.execPath, [cli, "workflow", ...args], { env, cwd, timeout: 15000 },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
  });
  return { cwd, run, requests, sessions };
}

test("a lost POST response reuses the original request ID across CLI invocations", async t => {
  const { cwd, run, sessions, requests } = await setup(t, "lost-create");
  const plan = await run("validate", "plan.json");
  assert.equal(plan.code, 0, plan.stderr);
  assert.deepEqual(JSON.parse(plan.stdout).layers, [["a"], ["b"]]);
  assert.equal(requests.length, 0);
  assert.equal((await run("run", "plan.json", "run.json")).code, 1);
  assert.equal(sessions.size, 1);
  const status = await run("status", "run.json");
  assert.equal(JSON.parse(status.stdout).jobs[0].status, "starting");
  const resumed = await run("resume", "plan.json", "run.json");
  assert.equal(resumed.code, 0, resumed.stderr);
  assert.equal(sessions.size, 2);
  assert.equal(requests.filter(item => item.startsWith("POST")).length, 3);
  const [first, second] = sessions.values();
  assert.match(first.request_id, /^workflow:[a-f0-9-]+:a$/);
  assert.deepEqual(second.input, { input: null, results: { a: "sensitive-output" } });
  assert.doesNotMatch(resumed.stdout, /sensitive-|local-fixture/);
  assert.doesNotMatch(await readFile(join(cwd, "run.json"), "utf8"), /local-fixture|sensitive-input/);
  const count = requests.length;
  const again = await run("resume", "plan.json", "run.json");
  assert.equal(again.stdout, resumed.stdout);
  assert.equal(requests.length, count);
});

test("stream failure preserves completed results and reconnects to the known session", async t => {
  const { run, requests } = await setup(t, "lost-events");
  // Two clean EOFs cause a recoverable failure, including the one journal replay.
  const started = await run("run", "plan.json", "run.json");
  assert.equal(started.code, 1);
  const status = await run("status", "run.json");
  assert.deepEqual(JSON.parse(status.stdout).jobs.map(job => job.status), ["completed", "running"]);
  const before = requests.length;
  const resumed = await run("resume", "plan.json", "run.json");
  assert.equal(resumed.code, 0, resumed.stderr);
  assert.deepEqual(requests.slice(before), ["GET /v1/sessions/2", "GET /v1/sessions/2/events?after=0"]);
});

test("terminal failures yield exit 2 and skip children", async t => {
  const { run, sessions } = await setup(t, "failed");
  const result = await run("run", "plan.json", "run.json");
  assert.equal(result.code, 2, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).jobs.map(job => job.status), ["failed", "skipped"]);
  assert.equal(sessions.size, 1);
});
