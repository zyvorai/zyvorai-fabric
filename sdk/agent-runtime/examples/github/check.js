// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
// Deploy only in a disposable guest with no credentials, mounts or egress.
import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import { candidate, ensure, candidateDigest } from "../../src/github-plan.js";

export default async function check(ctx) {
  const { input, results } = ctx.input;
  const { files } = candidate(input.sources, results.implement);
  const { tests } = input;
  const digest = candidateDigest(files, tests);
  const cwd = await mkdtemp(join(tmpdir(), "sentra-tests-"));
  try {
    for (const { path, content } of [...files, ...tests]) {
      ensure(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.mjs$/.test(path), "invalid test workspace path");
      const output = join(cwd, path);
      await mkdir(dirname(output), { recursive: true });
      await writeFile(output, content, { flag: "wx" });
    }
    const args = ["--test", "--test-reporter=tap", "--", ...tests.map(file => "./" + file.path)];
    const { stdout } = await promisify(execFile)(process.execPath, args, {
      cwd, env: {}, timeout: 60000, killSignal: "SIGKILL", maxBuffer: 256 * 1024,
    });
    const passed = Number(stdout.match(/^# pass (\d+)$/m)?.[1]);
    ensure(passed > 0 && /^# fail 0$/m.test(stdout), "expected a passing test suite");
    return { digest, passed: true, count: passed };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
