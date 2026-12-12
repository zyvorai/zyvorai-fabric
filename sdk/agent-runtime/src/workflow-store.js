// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, renameSync,
  unlinkSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";

export function readState(path) {
  const file = lstatSync(path);
  if (!file.isFile() || (process.platform !== "win32" && (file.mode & 0o077))) {
    throw new Error("checkpoint must be a private regular file");
  }
  const state = JSON.parse(readFileSync(path, "utf8"));
  if (state?.version !== 1 || !Array.isArray(state.jobs) || typeof state.runId !== "string") {
    throw new Error("unsupported workflow checkpoint");
  }
  return state;
}

// Keep state transitions synchronous, so parallel completions cannot flush
// snapshots out of order. The lock covers the entire run, including awaits.
export function lock(path) {
  const name = path + ".lock";
  const fd = openSync(name, "wx", 0o600);
  try {
    writeFileSync(fd, String(process.pid));
  } finally {
    closeSync(fd);
  }
  return () => unlinkSync(name);
}

export function save(path, state) {
  const temp = path + "." + randomUUID() + ".tmp";
  const fd = openSync(temp, "wx", 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(state));
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(temp, path);
  } catch (error) {
    try { unlinkSync(temp); } catch { /* preserve the original error */ }
    throw error;
  }
  if (process.platform !== "win32") {
    const dir = openSync(dirname(path), "r");
    try { fsyncSync(dir); } finally { closeSync(dir); }
  }
}
