export const MAX_UTC_MS = 8_640_000_000_000_000;

export function isUnsignedInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

export function checkedAdd(left: number, right: number): number | null {
  if (!isUnsignedInteger(left) || !isUnsignedInteger(right)) return null;
  const sum = left + right;
  return isUnsignedInteger(sum) ? sum : null;
}

export function isUtcMs(value: number): boolean {
  return isUnsignedInteger(value) && value <= MAX_UTC_MS;
}

export function deadlineFrom(start: number, durationMs: number): number | null {
  const deadline = checkedAdd(start, durationMs);
  return isUtcMs(start) &&
    durationMs > 0 &&
    deadline !== null &&
    isUtcMs(deadline)
    ? deadline
    : null;
}
