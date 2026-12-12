// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));

async function fixture(t) {
  const cwd = await mkdtemp(join(tmpdir(), "sentra-init-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return {
    cwd,
    run: (...args) => execFileSync(process.execPath, [cli, ...args], { cwd, stdio: "pipe" }),
  };
}

test("init starters build and run without deployment", async (t) => {
  const { cwd, run } = await fixture(t);
  async function load(name, ...args) {
    run("init", name + ".ts", ...args);
    const out = join(cwd, name + ".mjs");
    run("build", name + ".ts", "--out", out);
    return (await import(pathToFileURL(out).href)).default;
  }
  const echo = await load("basic");
  assert.deepEqual(await echo({ input: false }), { received: false });
  const interactive = await load("wait", "interactive");
  assert.deepEqual(await interactive({ emit() {}, nextSteer: async () => "ok" }), { reply: "ok" });
  const model = await load("ask", "model");
  await assert.rejects(model({ model: { configured: false } }), /model_socket/);
  assert.equal(await model({ input: "hi", model: {
    configured: true, chat: async ([message]) => ({ text: message.content }),
  } }), "hi");
});

test("init rejects unknown templates and never replaces files", async (t) => {
  const { cwd, run } = await fixture(t);
  assert.throws(() => run("init", "a.ts", "constructor"));
  assert.throws(() => run("init", "a.txt"));
  assert.deepEqual(await readdir(cwd), []);
  run("init", "a.js");
  assert.throws(() => run("init", "a.js", "model"), /Refusing to overwrite/);
  assert.match(await readFile(join(cwd, "a.js"), "utf8"), /received/);
});
