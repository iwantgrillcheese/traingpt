import { clock } from './fitness';

type Activity = {
  sport_type?: string | null;
  start_date?: string | null;
  distance?: number | null;
  moving_time?: number | null;
  average_heartrate?: number | null;
  average_watts?: number | null;
  weighted_average_watts?: number | null;
};
export function evidence(rows: Activity[], now: number) {
  const runs: { date: string; meters: number; seconds: number; age: number; hr: number }[] = [];
  const rides: number[] = [];
  for (const row of rows) {
    const age = (now - Date.parse(row.start_date ?? '')) / 86400000;
    const seconds = Number(row.moving_time),
      meters = Number(row.distance);
    if (!(age <= 365 && age >= 0 && seconds > 0 && Number.isFinite(seconds))) continue;
    if (
      /^(run|virtualrun|trailrun)$/i.test(row.sport_type ?? '') &&
      meters / seconds >= 1 &&
      meters / seconds <= 7
    ) {
      runs.push({
        age,
        date: String(row.start_date).slice(0, 10),
        meters,
        seconds,
        hr: Number(row.average_heartrate),
      });
    }
    if (
      /^(bike|ride|virtualride|cycling|gravelride|mountainbikeride)$/i.test(row.sport_type ?? '') &&
      age <= 90 &&
      seconds >= 1800
    ) {
      const watts = Number(row.average_watts);
      if (watts >= 40 && watts <= 600) rides.push(watts);
    }
  }
  const best = [5000, 10000, 21097.5, 42195].flatMap((distance) => {
    const r = runs
      .filter((r) => r.meters >= distance && r.meters <= distance * 1.015)
      .sort((a, b) => a.seconds - b.seconds)[0];
    return r
      ? [
          {
            km: distance / 1000,
            date: r.date,
            movingTime: clock(r.seconds),
            perKm: clock((r.seconds * 1000) / r.meters),
          },
        ]
      : [];
  });
  const recent = runs.filter((r) => r.age <= 56 && r.seconds >= 1500 && r.seconds <= 5400);
  const median = (xs: number[]) => xs.sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  const withHR = recent.filter((r) => r.hr >= 70 && r.hr <= 220);
  const bpm = median(withHR.map((r) => r.hr));
  const matched = withHR.filter((r) => Math.abs(r.hr - bpm) <= 5);
  const sample = (part: typeof matched) =>
    part.length >= 2 ? clock(median(part.map((r) => (r.seconds * 1000) / r.meters))) : null;
  return {
    bestRecordedRuns: best,
    recentRunCount: recent.length,
    recentRideCount: rides.length,
    bestRideAverageWatts30minPlus: rides.length ? Math.round(Math.max(...rides)) : null,
    comparableRunPaces:
      matched.length >= 4
        ? {
            bpm,
            prior28DaysPerKm: sample(matched.filter((r) => r.age > 28)),
            last28DaysPerKm: sample(matched.filter((r) => r.age <= 28)),
          }
        : null,
  };
}
