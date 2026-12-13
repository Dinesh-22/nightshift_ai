import { describe, expect, it } from "vitest";
import {
  closeUndispatched,
  conservativeCost,
  markDispatched,
  mayRepair,
  newLedger,
  reserve,
  selectRoute,
  settle,
  totals,
  type BudgetLedger,
  type BudgetRequest,
  type RouteCapability,
  type RoutePolicy,
} from "../src/index.js";

const request: BudgetRequest = {
  requestId: "first",
  route: "api",
  premium: false,
  ceilingMicroUsd: 7,
};
const strict = () =>
  newLedger({
    mode: { kind: "api_strict", limitMicroUsd: 20 },
    maxCloud: 3,
    maxPremium: 1,
  });

function ok(result: ReturnType<typeof reserve>): BudgetLedger {
  if (!result.ok) throw Error(result.code);
  return result.ledger;
}

describe("conservative reservations", () => {
  it("rounds each price dimension upward and admits an exact fit", () => {
    const cost = conservativeCost([
      { quantity: 3, microUsdNumerator: 3, denominator: 2 },
      { quantity: 2, microUsdNumerator: 4, denominator: 1 },
    ]);
    expect(cost).toBe(13);
    const first = ok(reserve(strict(), request));
    expect(
      reserve(first, { ...request, requestId: "second", ceilingMicroUsd: 14 }),
    ).toEqual({ ok: false, code: "BUDGET_LIMIT" });
    const ledger = ok(
      reserve(first, {
        ...request,
        requestId: "second",
        ceilingMicroUsd: cost,
      }),
    );
    expect(totals(ledger)).toEqual({
      cloud: 2,
      premium: 0,
      held: 20,
      measured: 0,
      unknown: 0,
    });
    expect(
      reserve(ledger, { ...request, requestId: "third", ceilingMicroUsd: 1 }),
    ).toEqual({ ok: false, code: "BUDGET_LIMIT" });
    expect(reserve(ledger, { ...request, requestId: "first" })).toEqual({
      ok: false,
      code: "CONFLICT",
    });
  });

  it("never overlaps cloud dispatches even with two reservations", () => {
    const one = ok(reserve(strict(), request));
    const two = ok(reserve(one, { ...request, requestId: "second" }));
    const active = ok(markDispatched(two, "first"));
    expect(markDispatched(active, "second")).toEqual({
      ok: false,
      code: "BUDGET_LIMIT",
    });
    const settled = ok(
      settle(active, "first", { kind: "measured", microUsd: 4 }),
    );
    expect(markDispatched(settled, "second").ok).toBe(true);
  });

  it("rejects invalid rates and overflow", () => {
    expect(conservativeCost([])).toBeNull();
    expect(
      conservativeCost([{ quantity: 1, microUsdNumerator: 1, denominator: 0 }]),
    ).toBeNull();
    expect(
      conservativeCost([
        {
          quantity: Number.MAX_SAFE_INTEGER,
          microUsdNumerator: 2,
          denominator: 1,
        },
      ]),
    ).toBeNull();
    expect(reserve(strict(), { ...request, ceilingMicroUsd: null })).toEqual({
      ok: false,
      code: "POLICY_DENIED",
    });
  });

  it("settles once and freezes conflicting receipts", () => {
    const admitted = ok(reserve(strict(), request));
    expect(
      settle(admitted, "first", { kind: "measured", microUsd: 3 }),
    ).toEqual({ ok: false, code: "CONFLICT" });
    const dispatched = ok(markDispatched(admitted, "first"));
    expect(markDispatched(dispatched, "first")).toEqual({
      ok: false,
      code: "CONFLICT",
    });
    const settled = ok(
      settle(dispatched, "first", { kind: "measured", microUsd: 3 }),
    );
    expect(totals(settled)).toMatchObject({ held: 0, measured: 3 });
    expect(
      ok(settle(settled, "first", { kind: "measured", microUsd: 3 })),
    ).toBe(settled);
    const conflict = ok(
      settle(settled, "first", { kind: "measured", microUsd: 4 }),
    );
    expect(conflict.freeze).toBe("RECEIPT_CONFLICT");
    expect(totals(conflict).measured).toBe(3);
  });

  it("retains a hold on unknown usage and records overrun amounts", () => {
    const dispatched = ok(
      markDispatched(ok(reserve(strict(), request)), "first"),
    );
    const unresolved = ok(
      settle(dispatched, "first", { kind: "estimated", microUsd: 2 }),
    );
    expect(unresolved.freeze).toBe("UNKNOWN_USAGE");
    expect(totals(unresolved)).toMatchObject({
      held: 7,
      measured: 0,
      unknown: 1,
    });
    expect(
      ok(settle(unresolved, "first", { kind: "estimated", microUsd: 2 })),
    ).toBe(unresolved);
    expect(reserve(unresolved, { ...request, requestId: "second" })).toEqual({
      ok: false,
      code: "FROZEN",
    });
    const overrun = ok(
      settle(dispatched, "first", { kind: "measured", microUsd: 8 }),
    );
    expect(overrun.freeze).toBe("COST_OVERRUN");
    expect(totals(overrun)).toMatchObject({ held: 0, measured: 8, unknown: 0 });
  });

  it("keeps invocation counts when a launch is skipped and rejects subscription in strict mode", () => {
    const reserved = ok(reserve(strict(), { ...request, premium: true }));
    const skipped = ok(closeUndispatched(reserved, "first"));
    expect(totals(skipped)).toMatchObject({ cloud: 1, premium: 1, held: 0 });
    expect(
      reserve(skipped, { ...request, requestId: "second", premium: true }),
    ).toEqual({ ok: false, code: "BUDGET_LIMIT" });
    expect(
      reserve(strict(), {
        ...request,
        route: "subscription",
        ceilingMicroUsd: null,
      }),
    ).toEqual({ ok: false, code: "POLICY_DENIED" });
  });
});

describe("route selection", () => {
  const cloud: RouteCapability = {
    id: "engineer",
    kind: "api",
    model: "approved-configured-model",
    effort: "medium",
    destination: "openai",
    operations: ["verify", "edit"],
    available: true,
    isolationVerified: true,
    boundedCancellation: true,
    strictCostBound: true,
    tier: 2,
    premium: false,
  };
  const deterministic: RouteCapability = {
    ...cloud,
    id: "offline",
    kind: "deterministic",
    model: null,
    effort: null,
    destination: "machine",
    operations: ["verify"],
    tier: 0,
  };
  const principal: RouteCapability = {
    ...cloud,
    id: "principal",
    model: "configured-premium",
    tier: 3,
    premium: true,
  };
  const policy: RoutePolicy = {
    allowedRoutes: ["offline", "engineer", "principal"],
    allowedDestinations: ["machine", "openai"],
    preferredCloud: "engineer",
    cloudEnabled: true,
    strictSpend: true,
  };
  const want = {
    operation: "edit",
    nowMs: 10,
    deadlineMs: 20,
    policyRevision: 2,
    currentRevision: 2,
  };

  it("prefers a capable deterministic route and blocks unauthorized data destinations", () => {
    expect(
      selectRoute({ ...want, operation: "verify" }, policy, [
        cloud,
        deterministic,
      ]),
    ).toMatchObject({ ok: true, reason: "deterministic" });
    expect(
      selectRoute(want, { ...policy, allowedDestinations: ["machine"] }, [
        cloud,
        deterministic,
      ]),
    ).toEqual({ ok: false, code: "NO_ELIGIBLE_ROUTE" });
    expect(
      selectRoute(want, policy, [{ ...cloud, strictCostBound: false }]),
    ).toEqual({ ok: false, code: "NO_ELIGIBLE_ROUTE" });
  });

  it("does not silently substitute a model and rechecks policy and time", () => {
    expect(
      selectRoute(want, policy, [{ ...cloud, available: false }, principal]),
    ).toEqual({ ok: false, code: "NO_ELIGIBLE_ROUTE" });
    expect(
      selectRoute({ ...want, currentRevision: 3 }, policy, [cloud]),
    ).toEqual({ ok: false, code: "STALE_POLICY" });
    expect(selectRoute({ ...want, nowMs: 20 }, policy, [cloud])).toEqual({
      ok: false,
      code: "DEADLINE_EXCEEDED",
    });
  });

  it("escalates one approved tier and bounds safe repairs", () => {
    const escalation = {
      from: "engineer",
      to: "principal",
      reason: "verified_failure",
      alreadyEscalated: false,
    } as const;
    expect(
      selectRoute({ ...want, escalation }, policy, [cloud, principal]),
    ).toMatchObject({ ok: true, reason: "verified_failure" });
    expect(
      selectRoute(
        { ...want, escalation: { ...escalation, alreadyEscalated: true } },
        policy,
        [cloud, principal],
      ),
    ).toEqual({ ok: false, code: "ESCALATION_DENIED" });
    const repair = {
      attemptCount: 2,
      maxAttempts: 3,
      nowMs: 10,
      deadlineMs: 20,
      failure: "retryable",
      fingerprint: "lint/digest",
      previousFingerprints: [],
      cleanupConfirmed: true,
    } as const;
    expect(mayRepair(repair)).toBe(true);
    expect(
      mayRepair({ ...repair, previousFingerprints: ["lint/digest"] }),
    ).toBe(false);
    expect(mayRepair({ ...repair, attemptCount: 3 })).toBe(false);
    expect(mayRepair({ ...repair, failure: "uncertain" })).toBe(false);
  });
});
