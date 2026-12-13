export type RouteKind = "deterministic" | "local" | "subscription" | "api";

export interface RouteCapability {
  readonly id: string;
  readonly kind: RouteKind;
  readonly model: string | null;
  readonly effort: string | null;
  readonly destination: string;
  readonly operations: readonly string[];
  readonly available: boolean;
  readonly isolationVerified: boolean;
  readonly boundedCancellation: boolean;
  readonly strictCostBound: boolean;
  readonly tier: number;
  readonly premium: boolean;
}

export interface RoutePolicy {
  readonly allowedRoutes: readonly string[];
  readonly allowedDestinations: readonly string[];
  readonly preferredCloud: string | null;
  readonly cloudEnabled: boolean;
  readonly strictSpend: boolean;
}

export interface RouteRequest {
  readonly operation: string;
  readonly nowMs: number;
  readonly deadlineMs: number;
  readonly policyRevision: number;
  readonly currentRevision: number;
  readonly escalation?: {
    readonly from: string;
    readonly to: string;
    readonly reason: "capability_gap" | "verified_failure";
    readonly alreadyEscalated: boolean;
  };
}

export function isCloud(kind: RouteKind): boolean {
  return kind === "api" || kind === "subscription";
}

export function selectRoute(
  request: RouteRequest,
  policy: RoutePolicy,
  capabilities: readonly RouteCapability[],
) {
  if (request.policyRevision !== request.currentRevision) {
    return { ok: false, code: "STALE_POLICY" } as const;
  }
  if (request.nowMs >= request.deadlineMs)
    return { ok: false, code: "DEADLINE_EXCEEDED" } as const;
  const ordered = policy.allowedRoutes
    .map((id) => capabilities.find((capability) => capability.id === id))
    .filter((route) => route !== undefined);
  const eligible = ordered.filter(
    (route) =>
      route.available &&
      route.operations.includes(request.operation) &&
      policy.allowedDestinations.includes(route.destination) &&
      route.isolationVerified &&
      route.boundedCancellation &&
      (!isCloud(route.kind) ||
        (policy.cloudEnabled &&
          route.model !== null &&
          route.effort !== null &&
          (!policy.strictSpend ||
            (route.kind === "api" && route.strictCostBound)))),
  );

  for (const kind of ["deterministic", "local"] as const) {
    const route = eligible.find((candidate) => candidate.kind === kind);
    if (route) return { ok: true, route, reason: kind } as const;
  }

  const escalation = request.escalation;
  if (escalation) {
    const prior = ordered.find(
      (route) => route.id === escalation.from && isCloud(route.kind),
    );
    const next = eligible.find(
      (route) => route.id === escalation.to && isCloud(route.kind),
    );
    if (
      prior &&
      next &&
      prior.id === policy.preferredCloud &&
      next.tier === prior.tier + 1 &&
      !escalation.alreadyEscalated
    ) {
      return { ok: true, route: next, reason: escalation.reason } as const;
    }
    return { ok: false, code: "ESCALATION_DENIED" } as const;
  }

  const route = eligible.find(
    (candidate) =>
      candidate.id === policy.preferredCloud && isCloud(candidate.kind),
  );
  return route
    ? ({ ok: true, route, reason: "approved_cloud" } as const)
    : ({ ok: false, code: "NO_ELIGIBLE_ROUTE" } as const);
}

export function mayRepair(input: {
  readonly attemptCount: number;
  readonly maxAttempts: number;
  readonly nowMs: number;
  readonly deadlineMs: number;
  readonly failure: "retryable" | "permanent" | "policy_blocked" | "uncertain";
  readonly fingerprint: string;
  readonly previousFingerprints: readonly string[];
  readonly cleanupConfirmed: boolean;
}): boolean {
  return (
    input.failure === "retryable" &&
    input.cleanupConfirmed &&
    input.nowMs < input.deadlineMs &&
    input.attemptCount >= 1 &&
    input.attemptCount < Math.min(input.maxAttempts, 3) &&
    input.fingerprint.length > 0 &&
    !input.previousFingerprints.includes(input.fingerprint)
  );
}
