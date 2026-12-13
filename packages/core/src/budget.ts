import { isCloud, type RouteKind } from "./routing.js";
import { checkedAdd, isUnsignedInteger } from "./values.js";

export interface PriceComponent {
  readonly quantity: number;
  readonly microUsdNumerator: number;
  readonly denominator: number;
}

export function conservativeCost(
  components: readonly PriceComponent[],
): number | null {
  if (components.length === 0) return null;
  let total = 0n;
  for (const { quantity, microUsdNumerator, denominator } of components) {
    if (
      !isUnsignedInteger(quantity) ||
      !isUnsignedInteger(microUsdNumerator) ||
      !isUnsignedInteger(denominator) ||
      denominator < 1
    )
      return null;
    const d = BigInt(denominator);
    total += (BigInt(quantity) * BigInt(microUsdNumerator) + d - 1n) / d;
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  }
  return Number(total);
}

type SpendMode =
  | { readonly kind: "offline" | "subscription" | "api_best_effort" }
  | { readonly kind: "api_strict"; readonly limitMicroUsd: number };

export interface BudgetPolicy {
  readonly mode: SpendMode;
  readonly maxCloud: number;
  readonly maxPremium: number;
}

export type Usage =
  | { readonly kind: "not_applicable" | "unknown" }
  | { readonly kind: "measured" | "estimated"; readonly microUsd: number };

export interface BudgetRequest {
  readonly requestId: string;
  readonly route: RouteKind;
  readonly premium: boolean;
  readonly ceilingMicroUsd: number | null;
}

type BudgetEntry = BudgetRequest & {
  readonly dispatched: boolean;
  readonly receipt: Usage | null;
};

export interface BudgetLedger {
  readonly policy: BudgetPolicy;
  readonly entries: readonly BudgetEntry[];
  readonly freeze:
    | "UNKNOWN_USAGE"
    | "COST_OVERRUN"
    | "RECEIPT_CONFLICT"
    | "ACCOUNTING_OVERFLOW"
    | null;
}

export function newLedger(policy: BudgetPolicy): BudgetLedger {
  return {
    policy: { ...policy, mode: { ...policy.mode } },
    entries: [],
    freeze: null,
  };
}

export function totals(ledger: BudgetLedger) {
  let cloud = 0;
  let premium = 0;
  let held = 0;
  let measured: number | null = 0;
  let unknown = 0;
  for (const entry of ledger.entries) {
    if (isCloud(entry.route)) {
      cloud++;
      if (entry.premium) premium++;
    }
    if (entry.receipt?.kind === "measured" && measured !== null) {
      measured = checkedAdd(measured, entry.receipt.microUsd);
    } else if (
      entry.receipt?.kind !== "not_applicable" &&
      entry.receipt?.kind !== "measured"
    ) {
      held += entry.ceilingMicroUsd ?? 0;
    }
    if (
      entry.receipt?.kind === "unknown" ||
      (entry.ceilingMicroUsd !== null && entry.receipt?.kind === "estimated")
    )
      unknown++;
  }
  return { cloud, premium, held, measured, unknown };
}

type LedgerResult =
  | { readonly ok: true; readonly ledger: BudgetLedger }
  | {
      readonly ok: false;
      readonly code: "POLICY_DENIED" | "BUDGET_LIMIT" | "CONFLICT" | "FROZEN";
    };

function rejected(
  code: Extract<LedgerResult, { ok: false }>["code"],
): LedgerResult {
  return { ok: false, code };
}
function updated(ledger: BudgetLedger): LedgerResult {
  return { ok: true, ledger };
}

export function reserve(
  ledger: BudgetLedger,
  request: BudgetRequest,
): LedgerResult {
  if (ledger.entries.some((entry) => entry.requestId === request.requestId))
    return rejected("CONFLICT");
  const { mode, maxCloud, maxPremium } = ledger.policy;
  const strict = mode.kind === "api_strict" && request.route === "api";
  if (
    !request.requestId ||
    !isUnsignedInteger(maxCloud) ||
    !isUnsignedInteger(maxPremium) ||
    maxPremium > maxCloud ||
    (mode.kind === "api_strict" && !isUnsignedInteger(mode.limitMicroUsd)) ||
    (request.route === "api" &&
      mode.kind !== "api_strict" &&
      mode.kind !== "api_best_effort") ||
    (request.route === "subscription" && mode.kind !== "subscription") ||
    (strict &&
      (request.ceilingMicroUsd === null ||
        !isUnsignedInteger(request.ceilingMicroUsd))) ||
    (!strict && request.ceilingMicroUsd !== null)
  )
    return rejected("POLICY_DENIED");

  if (isCloud(request.route)) {
    if (ledger.freeze) return rejected("FROZEN");
    const { cloud, premium, held, measured } = totals(ledger);
    if (cloud >= maxCloud || (request.premium && premium >= maxPremium))
      return rejected("BUDGET_LIMIT");
    if (strict && request.ceilingMicroUsd !== null) {
      const committed = measured === null ? null : checkedAdd(held, measured);
      const prospective =
        committed === null
          ? null
          : checkedAdd(committed, request.ceilingMicroUsd);
      if (prospective === null || prospective > mode.limitMicroUsd)
        return rejected("BUDGET_LIMIT");
    }
  }
  return updated({
    ...ledger,
    entries: [
      ...ledger.entries,
      { ...request, dispatched: false, receipt: null },
    ],
  });
}

export function markDispatched(
  ledger: BudgetLedger,
  requestId: string,
): LedgerResult {
  const entry = ledger.entries.find(
    (candidate) => candidate.requestId === requestId,
  );
  if (!entry || entry.dispatched || entry.receipt !== null)
    return rejected("CONFLICT");
  if (ledger.freeze && isCloud(entry.route)) return rejected("FROZEN");
  if (
    isCloud(entry.route) &&
    ledger.entries.some(
      (existing) =>
        isCloud(existing.route) &&
        existing.dispatched &&
        existing.receipt === null,
    )
  )
    return rejected("BUDGET_LIMIT");
  return replaceEntry(ledger, { ...entry, dispatched: true });
}

function replaceEntry(ledger: BudgetLedger, entry: BudgetEntry): LedgerResult {
  return updated({
    ...ledger,
    entries: ledger.entries.map((existing) =>
      existing.requestId === entry.requestId ? entry : existing,
    ),
  });
}

export function settle(
  ledger: BudgetLedger,
  requestId: string,
  usage: Usage,
): LedgerResult {
  const entry = ledger.entries.find(
    (candidate) => candidate.requestId === requestId,
  );
  if (!entry?.dispatched) return rejected("CONFLICT");
  if (entry.receipt) {
    const previous = entry.receipt;
    const same =
      previous.kind === usage.kind &&
      (!("microUsd" in previous) ||
        ("microUsd" in usage && previous.microUsd === usage.microUsd));
    return same
      ? updated(ledger)
      : updated({ ...ledger, freeze: "RECEIPT_CONFLICT" });
  }

  const monetary = "microUsd" in usage;
  if (
    (monetary &&
      (entry.route !== "api" || !isUnsignedInteger(usage.microUsd))) ||
    (usage.kind === "not_applicable" && isCloud(entry.route))
  )
    return rejected("POLICY_DENIED");
  const overflow =
    usage.kind === "measured" &&
    (() => {
      const measured = totals(ledger).measured;
      return measured === null || checkedAdd(measured, usage.microUsd) === null;
    })();
  const freeze = overflow
    ? "ACCOUNTING_OVERFLOW"
    : entry.ceilingMicroUsd === null
      ? null
      : usage.kind !== "measured"
        ? "UNKNOWN_USAGE"
        : usage.microUsd > entry.ceilingMicroUsd
          ? "COST_OVERRUN"
          : null;
  return replaceEntry(
    { ...ledger, freeze: ledger.freeze ?? freeze },
    { ...entry, receipt: { ...usage } },
  );
}

export function closeUndispatched(
  ledger: BudgetLedger,
  requestId: string,
): LedgerResult {
  const entry = ledger.entries.find(
    (candidate) => candidate.requestId === requestId,
  );
  if (!entry || entry.dispatched || entry.receipt !== null)
    return rejected("CONFLICT");
  return replaceEntry(ledger, {
    ...entry,
    receipt: { kind: "not_applicable" },
  });
}
