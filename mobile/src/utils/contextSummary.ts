// Fallback for servers that return only the interpreted rules.
export const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;
export type DayName = (typeof WEEKDAYS)[number];
export const SPORTS = ['swim', 'bike', 'run', 'strength'] as const;
export type ContextSport = (typeof SPORTS)[number];
export const CONTEXT_RACES = [
  'Sprint',
  'Olympic',
  'Half Ironman (70.3)',
  'Ironman (140.6)',
  '5k',
  '10k',
  'Half Marathon',
  'Marathon',
] as const;
export type ConstraintStrength = 'hard' | 'preference' | 'context';
export type RecurringCommitment = {
  day: DayName;
  activity: string;
  intensity?: 'easy' | 'moderate' | 'hard';
};
export type InterpretedAthleteContext = {
  preferredSportDays?: Partial<Record<ContextSport, DayName[]>>;
  sportAvailability?: Partial<Record<ContextSport, DayName[]>>;
  unavailableDays?: DayName[];
  restDay?: DayName;
  preferredLongRunDay?: DayName;
  preferredLongRideDay?: DayName;
  avoidHardTrainingDays?: DayName[];
  recurringCommitments?: RecurringCommitment[];
  twoADaysAllowed?: boolean;
  secondaryEvent?: { raceType: (typeof CONTEXT_RACES)[number]; raceDate?: string | null };
  preferences?: Array<{ text: string; strength: 'preference' | 'context' }>;
  unsupportedRequests?: string[];
};
export function contextSummary(c: InterpretedAthleteContext): string[] {
  const lines: string[] = [];
  for (const sport of SPORTS)
    if (c.sportAvailability?.[sport])
      lines.push(
        `${sport[0].toUpperCase() + sport.slice(1)} only ${c.sportAvailability[sport]!.join(' & ')}`,
      );
  for (const sport of SPORTS)
    if (c.preferredSportDays?.[sport])
      lines.push(`Prefer ${sport} on ${c.preferredSportDays[sport]!.join(' & ')} (other days allowed)`);
  if (c.unavailableDays?.length) lines.push(`No training ${c.unavailableDays.join(' & ')}`);
  if (c.restDay) lines.push(`Rest day ${c.restDay}`);
  for (const r of c.recurringCommitments ?? []) {
    lines.push(`${r.activity} every ${r.day}${r.intensity ? ` (${r.intensity})` : ''}`);
    if (
      r.intensity === 'hard' ||
      (r.intensity !== 'easy' && /soccer|football|basketball|hockey|rugby|tennis/i.test(r.activity))
    )
      lines.push(`Avoid hard lower-body work around ${r.activity} where possible`);
  }
  if (c.avoidHardTrainingDays?.length)
    lines.push(`Avoid hard training ${c.avoidHardTrainingDays.join(' & ')}`);
  if (c.preferredLongRunDay) lines.push(`Long run ${c.preferredLongRunDay}`);
  if (c.preferredLongRideDay) lines.push(`Long ride ${c.preferredLongRideDay}`);
  if (c.twoADaysAllowed !== undefined)
    lines.push(c.twoADaysAllowed ? 'Two-a-days allowed' : 'Prefer one session per day');
  if (c.secondaryEvent)
    lines.push(
      `Secondary goal: ${c.secondaryEvent.raceType}${c.secondaryEvent.raceDate ? ` on ${c.secondaryEvent.raceDate}` : ' — date needed'}. Confirm its date and priority in the event settings to include it in your integrated plan.`,
    );
  lines.push(
    ...(c.preferences ?? []).map((p) => p.text),
    ...(c.unsupportedRequests ?? []).map((p) => `Context only: ${p}`),
  );
  return lines;
}
