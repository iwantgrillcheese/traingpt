import type { WeekJson } from '../types/plan';
import type { SessionRow } from './convertPlanToSessions';

const drills = [
  ['Body position', 'Keep your eyes down and hips near the surface.'],
  ['Breathing', 'Exhale continuously, then rotate to breathe with one goggle in the water.'],
  [
    'Catch',
    'Use loose fists on drill lengths. Open your hands on freestyle lengths and feel the pressure on your forearms.',
  ],
  ['Relaxed recovery', 'Brush your fingertips lightly across the water as your arm swings forward.'],
  ['Rotation', 'Roll your hips and shoulders together. Keep your head quiet.'],
  ['Alignment', 'Enter each hand in line with its shoulder. Avoid crossing the center line.'],
  ['Rhythm', 'Count your strokes on the first length and hold that count at an easy effort.'],
];

function mainBlock(kind: string, sport: string, n: number, week: WeekJson, index: number) {
  const light = week.deload || /recovery|taper/i.test(week.phase);
  const peak = /build|peak/i.test(week.phase) && !light;
  const round = (work: number, easy: number, task: string, reset: string) => {
    const reps = Math.floor(n / (work + easy)),
      extra = n - reps * (work + easy);
    if (!reps) return 'Stay relaxed throughout. ' + task.charAt(0).toUpperCase() + task.slice(1) + '.';
    return (
      reps +
      (reps === 1 ? ' round of ' : ' rounds of ') +
      work +
      ' min ' +
      task +
      ', then ' +
      easy +
      ' min ' +
      reset +
      (extra ? ' Finish with ' + extra + ' min easy.' : '')
    );
  };
  if (kind === 'swim_technique') {
    const [name, cue] = drills[index % drills.length];
    const transfer = peak ? 3 : light ? 1 : 2;
    return (
      name +
      '. ' +
      cue +
      ' ' +
      round(
        1 + transfer,
        1,
        'alternating one drill length with ' +
          (peak ? 'two smooth freestyle lengths' : 'one smooth freestyle length'),
        'of easy swimming or wall rest.',
      )
    );
  }
  if (kind === 'swim_race_prep')
    return round(1, 2, 'smoothly building to race rhythm', 'very easy freestyle.');
  if (sport === 'swim')
    return round(
      light ? 2 : peak ? 6 : 4,
      1,
      'of steady freestyle, holding the same stroke rate',
      'of easy swimming or wall rest.',
    );
  if (sport === 'strength')
    return round(
      4,
      1,
      'cycling through 6 squats, 6 hip hinges, 6 incline push-ups and 6 rows with a light band. Keep each rep controlled',
      'resting before the next circuit.',
    );
  if (kind === 'brick_run')
    return 'Settle into an easy stride off the bike. Keep your steps short and relax your shoulders.';
  if (kind.endsWith('_opener')) return round(1, 2, 'at a smooth race rhythm', 'easy. Stay relaxed.');
  if (!light && (kind === 'bike_quality' || kind === 'run_quality')) {
    const work = kind === 'bike_quality' ? (index % 2 ? 8 : 6) : index % 2 ? 4 : 3;
    return round(
      Math.min(work, Math.max(1, n - 2)),
      2,
      'at the prescribed effort',
      'very easy. Keep the final rep as controlled as the first.',
    );
  }
  if (sport === 'bike')
    return kind === 'long_ride'
      ? 'Ride steadily on terrain similar to your race. Practice your race position and fueling routine. Keep pressure even over the climbs.'
      : round(light ? 3 : 5, 1, 'of smooth aerobic riding', 'in an easier gear, keeping the pedals turning.');
  if (kind === 'long_run')
    return 'Hold a conversational pace throughout. Check your shoulder tension halfway and resist speeding up in the last third.';
  return (
    'Run at a comfortable conversational effort. ' +
    (index % 2
      ? 'Let the pace ease on hills to keep your breathing steady.'
      : 'Keep your hands loose and feet landing under you.')
  );
}

// Convert only final, budget-adjusted slots. The converter retains each original
// object as raw, shared by the week and flattened calendar until serialization.
export function detailTriathlon(
  weeks: WeekJson[],
  rows: Pick<SessionRow, 'date' | 'sport' | 'raw' | 'duration' | 'details' | 'structured_workout'>[],
) {
  const byDate = new Map<string, number>();
  weeks.forEach((w, i) => Object.keys(w.days).forEach((d) => byDate.set(d, i)));
  let swimIndex = 0;
  for (const row of rows) {
    const slot = row.raw,
      kind = String(slot?.type || ''),
      sport = row.sport;
    if (!slot || typeof slot !== 'object' || kind === 'race_day' || sport === 'other') continue;
    const index = byDate.get(row.date),
      total = row.duration;
    if (index === undefined || !total || !Number.isInteger(total) || total < 3)
      throw Error('Missing final workout duration');
    const week = weeks[index];
    const warm = Math.min(15, Math.max(1, Math.floor(total / 5)));
    const cool = Math.min(10, Math.max(1, Math.floor(total / 8)));
    const main = total - warm - cool;
    const opening = {
      swim: 'Swim easy freestyle. Exhale steadily and lengthen your stroke.',
      bike: 'Spin easily in a light gear, gradually raising cadence.',
      run: 'Start with a relaxed jog. Ease into your stride.',
      strength: 'Move through bodyweight squats, hip circles and arm circles.',
    };
    const closing = {
      swim: 'Swim easy, alternating freestyle and backstroke.',
      bike: 'Shift down and spin with light pressure.',
      run: 'Slow to a gentle jog or walk.',
      strength: 'Walk slowly and loosen your hips and shoulders.',
    };
    const task = mainBlock(kind, sport, main, week, kind === 'swim_technique' ? swimIndex++ : index);
    const text = [
      slot.purpose && 'Purpose: ' + slot.purpose,
      'Warm-up: ' + warm + ' min ' + opening[sport],
      'Main set: ' + main + ' min ' + task,
      'Cool-down: ' + cool + ' min ' + closing[sport],
      slot.intensity && 'Intensity: ' + slot.intensity,
    ]
      .filter(Boolean)
      .join('\n');
    slot.details = text;
    row.details = text;
    row.structured_workout = text;
  }
}

// Manual and legacy AI responses must fit the persisted slot. Reject extra
// time instructions inside a block instead of guessing how to add them up.
export const timedFormat = `Use exactly five lines, no markdown. Replace N with a positive whole number of minutes. The three N values must sum to the scheduled minutes. Keep every timing in the prefixes. Do not put additional durations in the instructions.
Purpose: <why this matters>
Warm-up: N min <action>
Main set: N min <specific actions, effort, reps and recovery cues>
Cool-down: N min <action>
Intensity: <preserve the original target>`;

export function fitsSlot(text: unknown, minutes: number, fueling = false): text is string {
  if (typeof text !== 'string' || !Number.isInteger(minutes) || minutes < 3) return false;
  const lines = text
    .trim()
    .split(/\r?\n/)
    .map((v) => v.trim())
    .filter(Boolean);
  if (fueling) {
    if (lines.length !== 6 || !/^Fueling: .+/i.test(lines[5])) return false;
    lines.pop();
  }
  if (lines.length !== 5 || !/^Purpose: .+/i.test(lines[0]) || !/^Intensity: .+/i.test(lines[4]))
    return false;
  let sum = 0;
  const instructions = [lines[0], lines[4]];
  for (const [i, label] of ['Warm-up', 'Main set', 'Cool-down'].entries()) {
    const match = lines[i + 1].match(new RegExp('^' + label + ': ([1-9][0-9]*) min (.+)$', 'i'));
    if (!match) return false;
    sum += Number(match[1]);
    instructions.push(match[2]);
  }
  return (
    sum === minutes &&
    !instructions.some((line) =>
      /\d\s*(?:h(?:ours?|rs?)?|mins?(?:utes?)?|minutes?|s(?:ec(?:ond)?s?)?)\b|\d\s*['′″"]|\d+:\d\d(?!\s*\/)/i.test(
        line,
      ),
    )
  );
}
