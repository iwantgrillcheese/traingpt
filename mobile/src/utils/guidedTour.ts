import { planTour, type TourPlan } from './planTour';
type Row = { id: string; date: string; title?: string | null; duration?: number | null };
export type Stop = {
  title: string;
  text: string;
  start: string;
  days: number;
  workout?: string;
  lines?: string[];
  targets?: boolean;
};
export type Guide = {
  text: string;
  title: string;
  index: number;
  count: number;
  move: (delta: number) => void;
  skip: () => void;
};
export function guidedTour(plan: TourPlan, rows: Row[], today: string, hr: unknown) {
  const { weeks, blocks, targets, zones } = planTour(plan, '', hr, rows);
  const steps: Stop[] = [];
  if (!weeks.length) return steps;
  const selected = [
    blocks[0],
    blocks.find((b) => /build/i.test(b.phase)),
    blocks.find((b) => /deload|recovery/i.test(b.phase)),
    blocks.find((b) => /taper/i.test(b.phase)),
  ];
  for (const b of blocks.filter((b) => selected.includes(b))) {
    const w = weeks[b.first - 1];
    const label = b.first === b.last ? 'Week ' + b.first : 'Weeks ' + b.first + '–' + b.last;
    steps.push({
      title: label + ' · ' + b.phase,
      text:
        w.focus +
        (w.keys.length
          ? ' Week ' +
            w.week +
            ' priorities include ' +
            w.keys
              .slice(0, 2)
              .map((k) => k.split(' · ')[1])
              .join(' and ') +
            '.'
          : ''),
      start: w.start,
      days: 7 * (b.last - b.first + 1),
      lines: weeks
        .slice(b.first - 1, b.last)
        .map(
          (x) =>
            'Week ' +
            x.week +
            ' · ' +
            x.total +
            ' min' +
            (x.keys.length ? '\n' + x.keys.map((k) => k.split(' · ')[1]).join(' • ') : ''),
        ),
    });
  }
  const future = rows.filter((r) => r.date >= today).sort((a, b) => a.date.localeCompare(b.date));
  const key = future.find((r) =>
    weeks.some((w) => w.keys.some((k) => k.split(' · ')[0] === r.date && k.split(' · ')[1] === r.title)),
  );
  const row = key || future[0];
  if (row)
    steps.push({
      title: key ? 'A key session' : 'Your next session',
      text:
        [row.title, row.duration ? row.duration + ' minutes' : null].filter(Boolean).join(', ') +
        '. ' +
        (key ? 'Protect this session when the week gets busy. ' : '') +
        'Tap the workout for the full instructions.',
      start: row.date,
      days: 1,
      workout: row.id,
    });
  const known = targets.filter((t) => t.value !== 'Not established').map((t) => t.label + ' ' + t.value);
  const lines = targets.map((t) => t.label + ' · ' + t.value);
  if (zones) lines.push(...zones.bpm.map((v, i) => 'Run Z' + (i + 1) + ' · ' + v + ' bpm'));
  steps.push({
    title: 'Your training targets',
    start: row?.date || weeks[0].start,
    days: 1,
    targets: true,
    lines,
    text:
      (known.length
        ? 'Your plan uses ' + known.join(', ') + '. '
        : 'Pace and power benchmarks are still open. Follow the effort cues in each workout. ') +
      (zones ? 'Running zones are estimated from your threshold of ' + zones.threshold + ' bpm. ' : '') +
      'Want to adjust anything before we head to Today?',
  });
  return steps;
}
