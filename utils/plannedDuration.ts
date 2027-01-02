// Select a training-session duration inside a real allocation envelope.
// Use five-minute slots by default, never increase the allotted load to round.
// Only preserve a small exact duration when a meaningful five-minute slot
// cannot fit (e.g., the existing eight-minute minimum transition run).
export const PLANNED_DURATION_STEP = 5;

export function plannedDuration(minutes: number, usefulFloor = 0): number {
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  const cap = Math.floor(minutes);
  if (cap < 10) return usefulFloor === 8 && cap >= 8 ? 8 : cap >= 5 ? 5 : cap;
  const rounded = Math.floor(cap / PLANNED_DURATION_STEP) * PLANNED_DURATION_STEP;
  return rounded >= usefulFloor ? rounded : cap;
}

// Reduce within the next useful five-minute slot without crossing a minimum.
// An exact 8-minute brick is allowed only when a constrained budget needs it.
export function reductionStep(current: number, floor: number) {
  if (current <= floor) return 0;
  const next = Math.max(floor, Math.floor((current - 1) / PLANNED_DURATION_STEP) * PLANNED_DURATION_STEP);
  return current - next;
}
