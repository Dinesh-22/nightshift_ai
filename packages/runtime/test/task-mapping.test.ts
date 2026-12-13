import { taskV1 } from "@nightshift/contracts";
import { expect, it } from "vitest";
import { toSchedulingTask } from "../src/index.js";

it("maps validated wire defaults without exposing the private goal to scheduling", () => {
  const spec = taskV1.parse({
    schemaVersion: 1,
    id: "fix",
    projectId: "demo",
    title: "Correct integer addition",
    operation: "edit",
    goal: "private task description",
    fileIds: ["sum"],
    acceptance: ["sum.regression"],
    timeoutMs: 60_000,
    policyProfile: "offline",
  });
  const task = toSchedulingTask(spec);
  spec.acceptance.push("unreviewed");
  expect(task).toEqual({
    id: "fix",
    projectId: "demo",
    operation: "edit",
    priority: 50,
    dependsOn: [],
    requiredChecks: ["sum.regression"],
  });
});
