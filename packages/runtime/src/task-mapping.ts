import type { TaskV1 } from "@nightshift/contracts";
import type { Task } from "@nightshift/core";

export function toSchedulingTask(spec: TaskV1): Task {
  return {
    id: spec.id,
    projectId: spec.projectId,
    operation: spec.operation,
    priority: spec.priority,
    dependsOn: [...spec.dependsOn],
    requiredChecks: [...spec.acceptance],
  };
}
