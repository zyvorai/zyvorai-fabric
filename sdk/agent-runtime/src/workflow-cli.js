// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { readFile } from "node:fs/promises";
import { Fabric } from "./index.js";
import { runWorkflow, validateWorkflow, workflowStatus } from "./workflow.js";

export async function workflowCommand(args) {
  const [command, file, checkpoint] = args;
  const print = data => console.log(JSON.stringify(data, null, 2));
  if (command === "status" && args.length === 2) {
    print(workflowStatus(file));
    return 0;
  }
  const validate = command === "validate";
  if (!(validate && args.length === 2) &&
      !(["run", "resume"].includes(command) && args.length === 3)) {
    throw new Error("expected validate PLAN, status CHECKPOINT or run|resume PLAN CHECKPOINT");
  }
  let source;
  const text = await readFile(file, "utf8");
  try { source = JSON.parse(text); } catch { throw new Error("invalid workflow JSON"); }
  if (validate) {
    print(validateWorkflow(source));
    return 0;
  }
  const controller = new AbortController();
  const stop = () => controller.abort();
  const client = new Fabric({
    baseUrl: process.env.FABRIC_AGENT_URL,
    token: process.env.FABRIC_AGENT_TOKEN,
    fetch: (url, init) => fetch(url, {
      ...init, signal: init.signal ?? controller.signal, redirect: "error",
    }),
  });
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  try {
    await runWorkflow(client, source, {
      checkpoint, resume: command === "resume", signal: controller.signal,
    });
    const status = workflowStatus(checkpoint);
    print(status);
    return status.jobs.every(job => job.status === "completed") ? 0 : 2;
  } catch (error) {
    if (controller.signal.aborted) {
      console.error("Detached. Remote sessions may continue. Use workflow resume to reconnect.");
      return 130;
    }
    throw error;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
