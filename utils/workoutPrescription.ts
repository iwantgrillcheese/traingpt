/**
 * Render the deterministic plan's final prescription, not an independent AI
 * rewrite. The scheduled minutes and the workout steps must agree. Keep this
 * as plain text with section headings for existing web and native clients.
 */
type Step = { minutes: number; instruction: string };
type Slot = { title?: string; sport?: string; durationMinutes?: number; details?: string; intensity?: string };

function labeled(details: string, label: string): string {
  return details.match(new RegExp('^' + label + ':\\s*(.+)$', 'im'))?.[1]?.trim() ?? '';
}

function parseTimedSteps(workout: string, duration: number): Step[] | null {
  const match = /^(?:\d+h(?:\s+\d+min)?|\d+min)\. (.+)$/i.exec(workout);
  if (!match) return null;
  const parts = match[1].split(' + ').map(part => /^(\d+) min (.+)$/.exec(part));
  if (parts.some(part => !part)) return null;
  const steps = parts.map(part => ({ minutes: Number(part![1]), instruction: part![2].trim() }));
  return steps.every(step => step.minutes > 0) && steps.reduce((sum, step) => sum + step.minutes, 0) === duration
    ? steps : null;
}

function easySteps(duration: number, sport: string): Step[] {
  const movement = sport === 'bike' ? 'spin with comfortable cadence' : sport === 'swim'
    ? 'swim with smooth strokes; pause at the wall when needed' : 'run conversationally; walk if needed';
  const effort = 'RPE 2–3/10';
  if (duration < 15) return [{ minutes: duration, instruction: movement + '; ' + effort }];
  const warm = Math.min(8, Math.floor(duration / 4)), cool = Math.min(5, Math.floor(duration / 5));
  return [
    { minutes: warm, instruction: 'easy warmup; gradually settle in, RPE 1–2/10' },
    { minutes: duration - warm - cool, instruction: movement + '; ' + effort },
    { minutes: cool, instruction: 'easy cooldown, RPE 1–2/10' },
  ];
}

function verifiedSteps(workout: string, duration: number, sport: string, intensity: string): Step[] | null {
  const canonical = parseTimedSteps(workout, duration);
  if (canonical) return canonical;

  // Exact generated patterns used by the baseline limiter and V2 progress.
  // Do not introduce harder work into their deliberately downgraded sessions.
  const easy = /^(\d+)\s*min(?: total)?\s+(?:easy (?:bike|run|swim)(?: including a gentle start and finish)?|comfortable (?:spinning|running)|easy aerobic (?:bike|run|swim)(?:(?:,)? at (?:comfortable|conversational) effort)?|easy spinning|at conversational effort\. Begin and finish gently)[.!]?(?:; use walk breaks as needed\.| Use walk breaks as needed\.)?$/i.exec(workout);
  if (easy && Number(easy[1]) === duration && ['bike', 'swim', 'run'].includes(sport)) return easySteps(duration, sport);

  // Running scaffold's controlled tempo workout.
  const runningTempo = /^(\d+)min total: (\d+)min easy, (\d+)min controlled steady running, (\d+)min easy cooldown\.$/.exec(workout);
  if (runningTempo && Number(runningTempo[1]) === duration && Number(runningTempo[2]) + Number(runningTempo[3]) + Number(runningTempo[4]) === duration) {
    return [
      { minutes: Number(runningTempo[2]), instruction: 'easy warmup, RPE 2–3/10' },
      { minutes: Number(runningTempo[3]), instruction: 'controlled steady running, RPE 6/10; not a threshold test' },
      { minutes: Number(runningTempo[4]), instruction: 'easy cooldown, RPE 2–3/10' },
    ];
  }

  // Progress-quality and calibration replace the original prescription after
  // scheduling. These are deterministic generated protocols, not arbitrary prose.
  const bikeQuality = /^(\d+)min\. Warm up for (\d+) min(?:\.|, then) (?:Ride |ride )?(\d+) × (\d+) min (?:at controlled threshold|near threshold) with (\d+) min easy between\. Cool down(?: easily)? for (\d+) min\.$/i.exec(workout);
  if (bikeQuality && Number(bikeQuality[1]) === duration) {
    const [, , w, n, r, gap, c] = bikeQuality.map(Number);
    if (n > 0 && n <= 10 && w + n*r + (n-1)*gap + c === duration) {
      const steps: Step[] = [{ minutes: w, instruction: 'easy progressive warmup' }];
      for (let i=0;i<n;i++) {
        if (i) steps.push({ minutes: gap, instruction: 'easy spin recovery' });
        steps.push({ minutes: r, instruction: 'controlled threshold, RPE 7/10; ' + intensity });
      }
      steps.push({ minutes: c, instruction: 'easy cooldown' });
      return steps;
    }
  }
  const fieldBike = /^(\d+)min\. On a trainer with power, warm up progressively for 15 min\. Ride 20 min hard and evenly paced\. Cool down easily for (\d+) min\./i.exec(workout);
  if (fieldBike && Number(fieldBike[1]) === duration && 35 + Number(fieldBike[2]) === duration) return [
    { minutes: 15, instruction: 'progressive warmup on a trainer with power' },
    { minutes: 20, instruction: 'hard but even effort, only if rested and familiar with testing; record average watts' },
    { minutes: Number(fieldBike[2]), instruction: 'easy cooldown' },
  ];
  const fieldRun = /^(\d+)min\. Warm up for 10 min\. Run 30 min at a hard, even, sustainable effort on flat ground\. Cool down easily for (\d+) min\./i.exec(workout);
  if (fieldRun && Number(fieldRun[1]) === duration && 40 + Number(fieldRun[2]) === duration) return [
    { minutes: 10, instruction: 'easy warmup on flat ground' },
    { minutes: 30, instruction: 'hard even sustainable effort if rested and familiar with testing; record average pace' },
    { minutes: Number(fieldRun[2]), instruction: 'easy cooldown' },
  ];
  const easyCalibration = /^(\d+)min\. Warm up easily for (\d+) min\. Spend 10 min at conversational effort with breaks as needed\. Cool down easily for (\d+) min\./i.exec(workout);
  if (easyCalibration && Number(easyCalibration[1]) === duration && Number(easyCalibration[2]) + 10 + Number(easyCalibration[3]) === duration) return [
    { minutes: Number(easyCalibration[2]), instruction: 'easy warmup' },
    { minutes: 10, instruction: 'conversational effort, breaks as needed; record distance, effort and HR if available (not a threshold)' },
    { minutes: Number(easyCalibration[3]), instruction: 'easy cooldown' },
  ];
  return null;
}

export function structuredWorkoutFromDetails(slot: Slot): string | null {
  const duration = slot.durationMinutes;
  if (!Number.isInteger(duration) || !duration || duration < 1 || !slot.details || !slot.title || slot.sport === 'other') return null;
  const workout = labeled(slot.details, 'Workout') || slot.details.trim();
  const intensity = labeled(slot.details, 'Intensity') || slot.intensity || '';
  const steps = verifiedSteps(workout, duration, slot.sport || '', intensity);
  if (!steps && slot.sport === 'swim' && /Swim Benchmark/i.test(slot.title) &&
      /^\d+min\. In a supervised metric pool warm up easily\. Swim 400 m hard and evenly, recover fully for at least 5 min, then swim 200 m hard\./i.test(workout)) {
    return ['Workout Title: ' + slot.title, 'Warmup:', '- Easy progressive swim until ready.',
      'Main Set:', '- 400 m hard and evenly paced; record your time.', '- Recover fully, at least 5 min.',
      '- 200 m hard and evenly paced; record your time.', 'Cooldown:',
      '- Easy swim; stay within the ' + duration + ' min session. Skip the test if you cannot recover fully.',
      'Intensity:', '- ' + intensity].join('\n');
  }
  if (!steps) return null; // Unknown/legacy/freeform prescriptions must not receive invented splits.
  const firstWarm = steps.length > 1 && /warmup|warm up|movement prep|off the bike/i.test(steps[0].instruction);
  const lastCool = steps.length > 1 && /cooldown|cool down/i.test(steps[steps.length-1].instruction);
  const bullets = (parts: Step[]) => parts.map(part => '- ' + part.minutes + ' min ' + part.instruction).join('\n');
  const main = steps.slice(firstWarm ? 1 : 0, lastCool ? -1 : undefined);
  return [
    'Workout Title: ' + slot.title,
    ...(firstWarm ? ['Warmup:', bullets(steps.slice(0, 1))] : []),
    ...(main.length ? ['Main Set:', bullets(main)] : []),
    ...(lastCool ? ['Cooldown:', bullets(steps.slice(-1))] : []),
    ...(intensity ? ['Intensity:', '- ' + intensity] : []),
  ].join('\n');
}
