import type { WeekJson } from '../types/plan';
import { editFor, type Stored } from './planCoach';
import { detailTriathlon } from './timedWorkout';

// adaptNextWeek clones the week and only edits slots in place. Compare the
// original slots, since a single workout may be both shortened and renamed.
export function retimeChanges(before: WeekJson, after: WeekJson, rows: Stored[]) {
  const edits: ReturnType<typeof editFor>[] = [];
  for (const [date, items] of Object.entries(after.days)) {
    items.forEach((slot, i) => {
      const old = before.days[date][i];
      if (
        typeof slot === 'string' ||
        typeof old === 'string' ||
        !old ||
        JSON.stringify(old) === JSON.stringify(slot)
      )
        return;
      const found = rows.filter((r) => r.date === date && r.sport === old.sport && r.details === old.details);
      if (found.length !== 1 || !slot.durationMinutes) throw Error('Changed or ambiguous workout');
      const row = found[0];
      if (row.raw?.coach?.easy) throw Error('Previously eased session');
      const changed = slot.type !== old.type;
      const raw = {
        ...slot,
        coach: undefined,
        purpose: changed ? 'Rebuild consistency with an easy aerobic session.' : old.purpose,
        intensity: changed ? 'Easy conversational effort.' : old.intensity,
      };
      detailTriathlon(
        [after],
        [
          {
            date,
            sport: row.sport,
            raw,
            duration: slot.durationMinutes,
            details: null,
            structured_workout: null,
          },
        ],
      );
      Object.assign(slot, raw);
      edits.push(editFor(row, raw, changed ? slot.title : row.title, slot.durationMinutes));
    });
  }
  return edits;
}
