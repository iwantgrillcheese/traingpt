// Shared by plan creation, Pip and the native calendar. Store pace in seconds, never formatted text.
export type Sport = 'bike' | 'run' | 'swim';
export type TestKind = Sport | 'power20' | 'cssPair';
export type Result = { sport: Sport; value: number; date: string; method: TestKind };
export function clock(seconds: number) {
  const s = Math.round(seconds);
  return (
    (s >= 3600 ? Math.floor(s / 3600) + ':' : '') +
    String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, '0') +
    ':' +
    String(s % 60).padStart(2, '0')
  );
}
function pace(text: string) {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(text.trim());
  return m ? 60 * Number(m[1]) + Number(m[2]) : NaN;
}
function valid(s: Sport, v: number) {
  return (
    Number.isInteger(v) &&
    (s === 'bike'
      ? v >= 50 && v <= 600
      : s === 'run'
        ? v >= 145 && v <= 720
        : s === 'swim' && v >= 45 && v <= 300)
  );
}
export function calculate(
  kind: TestKind,
  a: string,
  b: string,
  unit: 'km' | 'mi',
  date: string,
): Result | null {
  const sport = kind === 'power20' ? 'bike' : kind === 'cssPair' ? 'swim' : kind;
  if (kind === 'cssPair' && !(pace(a) > 2 * pace(b) && pace(a) < 2.75 * pace(b))) return null;
  const value = Math.round(
    sport === 'bike'
      ? /^\d{2,3}$/.test(a.trim())
        ? Number(a) * (kind === 'power20' ? 0.95 : 1)
        : NaN
      : sport === 'run'
        ? pace(a) / (unit === 'mi' ? 1.609344 : 1)
        : kind === 'cssPair'
          ? (pace(a) - pace(b)) / 2
          : pace(a),
  );
  return valid(sport, value) ? { sport, value, method: kind, date } : null;
}
export function history(raw: unknown, today: string): Result[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (r) =>
        r &&
        valid(r.sport, r.value) &&
        typeof r.date === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(r.date) &&
        r.date <= today &&
        Number.isFinite(Date.parse(r.date)),
    )
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 18);
}
export function current(rows: Result[], sport: Sport, today: string) {
  return rows.find(
    (r) => r.sport === sport && r.date <= today && Date.parse(today) - Date.parse(r.date) <= 56 * 86400000,
  );
}
export function displayTest(r: Result, km: boolean) {
  return r.sport === 'bike'
    ? r.value + ' W'
    : r.sport === 'swim'
      ? clock(r.value) + '/100 m'
      : clock(r.value * (km ? 1 : 1.609344)) + (km ? '/km' : '/mi');
}
export function raceGoal(input: unknown) {
  if (typeof input !== 'string') return null;
  const m = /^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(input.trim());
  if (!m) return null;
  const seconds = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0);
  return seconds >= 1200 && seconds <= 86400 ? seconds : null;
}
// Rehearsal scenario, not a finish-time prediction inferred from FTP or CSS.
export function scenario(
  distance: string,
  swim: string,
  bike: string,
  run: string,
  transitions: string,
  km: boolean,
) {
  const course = /140\.6|^Ironman$/i.test(distance)
    ? [3800, 180, 42.195]
    : /70\.3|half iron/i.test(distance)
      ? [1900, 90, 21.0975]
      : /olympic/i.test(distance)
        ? [1500, 40, 10]
        : /sprint/i.test(distance)
          ? [750, 20, 5]
          : null;
  const factor = km ? 1 : 1.609344;
  const speed = Number(bike) * factor;
  if (
    !course ||
    !valid('swim', pace(swim)) ||
    !Number.isFinite(speed) ||
    speed < 8 ||
    speed > 65 ||
    !(pace(run) / factor >= 145 && pace(run) / factor <= 1000) ||
    !/^\d{1,2}$/.test(transitions)
  )
    return null;
  const splits = [
    (course[0] / 100) * pace(swim),
    (3600 * course[1]) / speed,
    (course[2] * pace(run)) / factor,
    Number(transitions) * 60,
  ].map(Math.round);
  return { splits, total: splits.reduce((a, b) => a + b, 0) };
}

// Show only targets that correspond to an explicitly named workout.
export function liveTarget(title: string, rows: Result[], today: string, km: boolean) {
  const bike = current(rows, 'bike', today),
    run = current(rows, 'run', today),
    swim = current(rows, 'swim', today);
  if (bike && /^(Bike Threshold|Bike Endurance|Long Ride|Bike Tempo)$/i.test(title)) {
    const [low, high] = /threshold/i.test(title)
      ? [0.95, 1]
      : /tempo/i.test(title)
        ? [0.82, 0.9]
        : [0.65, 0.75];
    return (
      Math.round(bike.value * low) +
      '–' +
      Math.round(bike.value * high) +
      ' W' +
      (/tempo|threshold/i.test(title) ? ' during work intervals' : ' at endurance effort')
    );
  }
  if (run && /^(Run Threshold|Run Easy|Easy Run|Long Run|Brick Run)$/i.test(title)) {
    const target = (offset: number) => clock((run.value + offset / 1.609344) * (km ? 1 : 1.609344));
    const hard = /threshold/i.test(title);
    return (
      target(hard ? -5 : 75) +
      '–' +
      target(hard ? 10 : 115) +
      (km ? '/km' : '/mi') +
      (hard ? ' during work intervals' : ' or slower at conversational effort')
    );
  }
  if (swim && /^Swim (Technique|Endurance)$/i.test(title))
    return 'CSS reference ' + displayTest(swim, km) + '. Keep easy lengths slower.';
  return null;
}
