// SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
import { Fabric } from "@zyvor/sentra-agent";
import { runWorkflow, type Workflow } from "@zyvor/sentra-agent/workflow";

// Supply a configured Fabric client and a private checkpoint path.
export async function review(client: Fabric, revision: string, checkpoint: string, resume = false) {
  const plan: Workflow = {
    concurrency: 2,
    steps: [
      { id: "review", agent: "reviewer", input: { revision } },
      { id: "tests", agent: "tester", input: { revision } },
      { id: "report", agent: "writer", needs: ["review", "tests"], collect: ["review"] },
    ],
  };
  const { jobs } = await runWorkflow(client, plan, { checkpoint, resume });
  const report = jobs.find(job => job.id === "report");
  if (report?.status !== "completed") throw new Error("Report unavailable: " + report?.status);
  return report.value;
}
