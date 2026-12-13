import type { CheckEvidence, Run } from "./run.js";

export interface Clock {
  utcMs(): number;
  monotonicMs(): number;
}

export interface IdSource {
  next(): string;
}

export interface RunStore {
  readRun(id: string): Promise<Run | null>;
  compareAndSetRun(
    expectedVersion: number,
    next: Run,
  ): Promise<"applied" | "conflict">;
}

export interface ExecutionScope {
  readonly attemptId: string;
  readonly deadlineMs: number;
  readonly signal: AbortSignal;
}

export interface WorkspaceRef {
  readonly id: string;
}

export interface Workspace {
  prepare(baseOid: string, scope: ExecutionScope): Promise<WorkspaceRef>;
}

export type ExecutionResult =
  | { readonly outcome: "candidate"; readonly candidateDigest: string }
  | {
      readonly outcome: "failed" | "blocked" | "uncertain";
      readonly code: string;
    };

export interface Provider {
  execute(
    workspace: WorkspaceRef,
    scope: ExecutionScope,
  ): Promise<ExecutionResult>;
}

export interface Verifier {
  check(
    workspace: WorkspaceRef,
    candidateDigest: string,
    checkIds: readonly string[],
    scope: ExecutionScope,
  ): Promise<readonly CheckEvidence[]>;
}
