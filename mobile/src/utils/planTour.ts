type Item = { title?: string; priority?: string; type?: string; durationMinutes?: number };
type Week = { startDate: string; phase: string; deload?: boolean; days: Record<string, (Item | string)[]> };
export type TourPlan = {
  weeks: Week[];
  params?: { raceDate?: string; planType?: string; bikeFtp?: number; runPace?: string; swimPace?: string };
  metadata?: {
    coachStrategy?: {
      goalReview?: string;
      checkpoint?: string;
      base?: { objective: string };
      build?: { objective: string };
      peak?: { objective: string };
    };
  };
};
type Row = { date: string; title?: string | null; duration?: number | null };

// Running LTHR boundaries from Joe Friel's training zones. Combine 5a–5c.
export function runningZones(raw: unknown) {
  const hr = Number(raw);
  if (!Number.isInteger(hr) || hr < 80 || hr > 220) return null;
  const [a, b, c] = [0.85, 0.9, 0.95].map((f) => Math.ceil(f * hr));
  return { threshold: hr, bpm: [`<${a}`, `${a}–${b - 1}`, `${b}–${c - 1}`, `${c}–${hr - 1}`, `${hr}+`] };
}
export function planTour(plan: TourPlan, selected: string, hr: unknown, rows?: Row[]) {
  const p = plan.params || {},
    strategy = plan.metadata?.coachStrategy;
  const weeks = plan.weeks.map((w, i) => {
    const keys: string[] = [];
    let total = 0,
      race = false;
    for (const [date, items] of Object.entries(w.days)) {
      if (date === p.raceDate) race = true;
      for (const item of items) {
        if (typeof item === 'string') continue;
        const row = rows?.find((r) => r.date === date && r.title === item.title);
        const minutes = row?.duration ?? item.durationMinutes ?? 0;
        total += minutes;
        if (item.type === 'race_day') race = true;
        if (
          item.title &&
          (/^(anchor|key)$/.test(item.priority || '') ||
            /benchmark|calibration|threshold|race day/i.test(item.title))
        )
          keys.push(date + ' · ' + item.title + (minutes ? ' · ' + minutes + ' min' : ''));
      }
    }
    const phase = race ? 'Race week' : /taper/i.test(w.phase) ? 'Taper' : w.deload ? 'Deload' : w.phase;
    const objective =
      phase === 'Base'
        ? strategy?.base?.objective
        : phase === 'Build'
          ? strategy?.build?.objective
          : phase === 'Peak'
            ? strategy?.peak?.objective
            : undefined;
    const focus =
      objective ||
      (
        {
          Base: 'Build a rhythm you can repeat. Finish easy sessions feeling like you could do more.',
          Build: 'Protect the key sessions and keep the days between them easy.',
          Peak: 'Rehearse race execution and practice your pacing.',
          Deload: 'Absorb the last block. Keep the lighter days light.',
          Recovery: 'Give yourself time to recover before adding more work.',
          Taper: 'Reduce fatigue and arrive fresh.',
          'Race week': 'Save your energy for the race.',
        } as Record<string, string>
      )[phase] ||
      'Follow the scheduled effort and leave room for recovery.';
    return { week: i + 1, start: w.startDate, phase, focus, keys, total };
  });
  const blocks: { first: number; last: number; phase: string }[] = [];
  for (const w of weeks) {
    const prev = blocks[blocks.length - 1];
    if (prev?.phase === w.phase) prev.last = w.week;
    else blocks.push({ first: w.week, last: w.week, phase: w.phase });
  }
  const index = Math.max(
    0,
    weeks.findIndex((w) => w.start === selected),
  );
  const targets = [
    ['Run threshold', p.runPace],
    ...(p.planType === 'running'
      ? []
      : [
          ['Bike FTP', p.bikeFtp ? p.bikeFtp + ' W' : undefined],
          ['Swim CSS', p.swimPace],
        ]),
  ].map(([label, v]) => ({ label, value: v || 'Not established' }));
  return {
    blocks,
    weeks,
    index,
    targets,
    zones: runningZones(hr),
    checkpoint: strategy?.checkpoint,
    goal: strategy?.goalReview,
  };
}
