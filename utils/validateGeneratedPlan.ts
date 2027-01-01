import { sportAllowed } from './sportAvailability.ts';
import { addDays, formatISO, isValid, parseISO } from 'date-fns';
import type { GeneratedPlan, UserParams, WeekJson } from '@/types/plan';

export type PlanValidationResult = {
  ok: boolean;
  score: number;
  errors: string[];
  warnings: string[];
  stats: {
    expectedWeeks: number;
    actualWeeks: number;
    totalSessions: number;
    emptyWeeks: number;
  };
};

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

type Sport = 'swim' | 'bike' | 'run' | 'strength' | 'other';

function isoDate(date: Date) {
  return formatISO(date, { representation: 'date' });
}

function normalizeDayName(value?: string | null) {
  if (!value) return null;
  const cleaned = value.trim().toLowerCase();
  const match = DAY_NAMES.find((day) => day.toLowerCase() === cleaned);
  return match ?? null;
}

function dayNameFromISO(dateISO: string) {
  const parsed = parseISO(dateISO);
  if (!isValid(parsed)) return null;
  return DAY_NAMES[parsed.getDay()] ?? null;
}

function canonicalWeekDates(startDateISO: string) {
  const start = parseISO(startDateISO);
  if (!isValid(start)) return [];
  return Array.from({ length: 7 }, (_, index) => isoDate(addDays(start, index)));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function safeDays(week: WeekJson): Record<string, unknown[]> {
  if (!isRecord(week?.days)) return {};
  return Object.fromEntries(
    Object.entries(week.days).map(([date, items]) => [date, Array.isArray(items) ? items : []])
  );
}

function itemText(item: unknown): string {
  if (typeof item === 'string') return item;
  if (isRecord(item)) {
    const title = typeof item.title === 'string' ? item.title : '';
    const details = typeof item.details === 'string' ? item.details : '';
    const sport = typeof item.sport === 'string' ? item.sport : '';
    return [sport, title, details].filter(Boolean).join(' ');
  }
  return '';
}

function isTrainingSession(item: unknown): boolean {
  const text = itemText(item).toLowerCase();
  if (!text.trim()) return false;
  if (/race day|\brace\b/.test(text)) return true;
  if (/\b(rest|day off|off day|complete rest)\b/.test(text)) return false;
  if (/\brecovery\b/.test(text) && !/swim|bike|ride|run|strength|gym/.test(text)) return false;
  return true;
}

function structuredSport(item: unknown): string | null {
  if (!isRecord(item)) return null;
  const value = item.sport;
  return typeof value === 'string' ? value.trim().toLowerCase() : null;
}

function hasSport(item: unknown, sport: Sport | 'brick') {
  const explicitSport = structuredSport(item);

  // For structured sessions, the sport field is source-of-truth. This prevents
  // Brick Run details like "off the bike" from being misread as a bike session.
  if (explicitSport) {
    if (sport === 'brick') return explicitSport === 'brick';
    if (sport === 'other') return !['swim', 'bike', 'run', 'strength'].includes(explicitSport);
    return explicitSport === sport;
  }

  const text = itemText(item).toLowerCase();
  if (sport === 'bike') return /\b(bike|ride|cycling|ftp)\b/.test(text);
  if (sport === 'run') return /\b(run|running|jog|tempo|threshold|interval|off the bike)\b/.test(text);
  if (sport === 'swim') return /\b(swim|css|pool|open water)\b/.test(text);
  if (sport === 'strength') return /\b(strength|gym|core|mobility)\b/.test(text);
  if (sport === 'brick') return /\bbrick\b/.test(text);
  return false;
}

function objectSportValue(item: unknown): string | null {
  return structuredSport(item);
}

function structuredType(item: unknown): string | null {
  if (!isRecord(item)) return null;
  const value = item.type;
  return typeof value === 'string' ? value.trim().toLowerCase() : null;
}


function structuredDurationMinutes(item: unknown): number | null {
  if (!isRecord(item)) return null;
  const value = item.durationMinutes;
  const minutes = typeof value === 'number' ? value : Number.parseFloat(String(value ?? ''));
  return Number.isFinite(minutes) && minutes > 0 ? minutes : null;
}

function isUnsupportedDbSportValue(item: unknown): string | null {
  const sport = objectSportValue(item);
  if (!sport) return null;
  const supported = new Set(['swim', 'bike', 'run', 'strength', 'other']);
  if (sport === 'brick') return 'brick';
  return supported.has(sport) ? null : sport;
}

function parseDurationMinutes(text: string): number | null {
  const lower = text.toLowerCase();
  const hourMinMatch = lower.match(/(\d+(?:\.\d+)?)\s*h(?:ou?r)?s?\s*(\d+)?\s*m?/i);
  if (hourMinMatch) {
    const hours = Number(hourMinMatch[1]);
    const mins = hourMinMatch[2] ? Number(hourMinMatch[2]) : 0;
    if (Number.isFinite(hours) && Number.isFinite(mins)) return Math.round(hours * 60 + mins);
  }

  const minMatch = lower.match(/(\d+)\s*(?:min|mins|minutes|m)\b/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    if (Number.isFinite(mins)) return mins;
  }

  return null;
}


function itemHasDuration(item: unknown): boolean {
  if (structuredDurationMinutes(item) !== null) return true;
  const text = `${rawDetailsText(item)} ${itemText(item)}`.trim();
  return parseDurationMinutes(text) !== null;
}

function sessionMinutes(item: unknown): number | null {
  return structuredDurationMinutes(item) ?? parseDurationMinutes(`${rawDetailsText(item)} ${itemText(item)}`);
}

function looksLikeLongRide(item: unknown) {
  if (!hasSport(item, 'bike')) return false;

  const type = structuredType(item);
  if (type === 'long_ride') return true;

  // For structured sessions, only the title/type should classify the long ride.
  // Details may mention "long ride" for context and should not move detection to that day.
  const title = rawTitleText(item).toLowerCase();
  if (/^long\s+ride$/.test(title) || /^bike\s+long\s+ride$/.test(title)) return true;

  if (isRecord(item)) return false;

  const text = itemText(item).toLowerCase();
  const minutes = parseDurationMinutes(text);
  if (/\blong\s+ride\b/.test(text)) return true;

  return minutes !== null && minutes >= 90 && !/brick\s+run|long\s+run/.test(text);
}

function looksLikeLongRun(item: unknown) {
  if (!hasSport(item, 'run')) return false;

  const type = structuredType(item);
  if (type === 'long_run') return true;
  if (type === 'brick_run' || type === 'run_easy' || type === 'run_quality') return false;

  const title = rawTitleText(item).toLowerCase();
  if (/^long\s+run$/.test(title) || /^run\s+long\s+run$/.test(title)) return true;
  if (isBrickRun(item)) return false;

  if (isRecord(item)) return false;

  const text = itemText(item).toLowerCase();
  const minutes = parseDurationMinutes(text);
  if (/\blong\s+run\b/.test(text)) return true;

  return minutes !== null && minutes >= 60;
}

function isBrickRun(item: unknown) {
  if (hasSport(item, 'run')) {
    const type = structuredType(item);
    if (type === 'brick_run') return true;

    const title = rawTitleText(item).toLowerCase();
    if (/^brick\s+run$/.test(title) || /\bbrick\s+run\b/.test(title)) return true;
  }

  if (isRecord(item)) return false;

  return /\bbrick\s+run\b|\brun\s+off\s+the\s+bike\b|\boff\s+the\s+bike\b/i.test(itemText(item));
}

function isShortStrengthOrMobility(item: unknown) {
  if (!hasSport(item, 'strength')) return false;
  const minutes = sessionMinutes(item);
  return minutes === null || minutes <= 35;
}

function isAllowedSameDayPairingWhenTwoADaysDisabled(trainingItems: unknown[]) {
  if (trainingItems.length <= 1) return true;
  if (trainingItems.length > 2) return false;

  const [first, second] = trainingItems;
  const hasBike = trainingItems.some((item) => hasSport(item, 'bike'));
  const hasBrickRun = trainingItems.some(isBrickRun);
  const hasShortStrength = trainingItems.some(isShortStrengthOrMobility);
  const hasEnduranceSession = trainingItems.some((item) => hasSport(item, 'swim') || hasSport(item, 'bike') || hasSport(item, 'run'));

  // A bike + short brick run is one race-specific workout, not a problematic two-a-day.
  if (hasBike && hasBrickRun) return true;

  // Short strength/mobility paired with one endurance session is acceptable when athletes decline true two-a-days.
  if (hasShortStrength && hasEnduranceSession && (isShortStrengthOrMobility(first) || isShortStrengthOrMobility(second))) return true;

  return false;
}

function isHardBike(item: unknown) {
  return hasSport(item, 'bike') && /\b(threshold|ftp|interval|tempo|vo2|hard|90-?95|100%)\b/i.test(itemText(item));
}

function isHardRun(item: unknown) {
  return hasSport(item, 'run') && /\b(threshold|interval|tempo|hard|race pace|5k|10k)\b/i.test(itemText(item));
}

function hasLeadingTitleJunk(item: unknown) {
  const text = itemText(item).trim();
  return /^[\s—–\-:•*]+/.test(text);
}


function rawTitleText(item: unknown): string {
  if (typeof item === 'string') {
    const withoutEmoji = item.replace(/^\s*[\p{Extended_Pictographic}\u200d\ufe0f]+\s*/u, '').trim();
    const parts = withoutEmoji.split(/\s*[—–]\s*/g).map((part) => part.trim()).filter(Boolean);
    if (parts.length >= 2 && /^(swim|bike|ride|run|strength|gym|brick)$/i.test(parts[0])) return parts[1];
    return parts[0] ?? withoutEmoji;
  }

  if (isRecord(item)) {
    return typeof item.title === 'string'
      ? item.title
      : typeof item.session_title === 'string'
        ? item.session_title
        : typeof item.name === 'string'
          ? item.name
          : '';
  }

  return '';
}

function rawDetailsText(item: unknown): string {
  if (typeof item === 'string') {
    const withoutEmoji = item.replace(/^\s*[\p{Extended_Pictographic}\u200d\ufe0f]+\s*/u, '').trim();
    const parts = withoutEmoji.split(/\s*[—–]\s*/g).map((part) => part.trim()).filter(Boolean);
    const hasSportPrefix = parts.length >= 2 && /^(swim|bike|ride|run|strength|gym|brick)$/i.test(parts[0]);
    return (hasSportPrefix ? parts.slice(2) : parts.slice(1)).join(' — ');
  }

  if (isRecord(item)) {
    return typeof item.details === 'string'
      ? item.details
      : typeof item.description === 'string'
        ? item.description
        : '';
  }

  return '';
}

function titleLooksVerbose(item: unknown): boolean {
  const title = rawTitleText(item).trim();
  if (!title) return false;
  if (title.length > 42) return true;
  if (/\b\d+(?:\.\d+)?\s*(?:min|mins|minutes|mi|miles|km|m|yd|yards|h|hr|hrs|hour|hours)\b/i.test(title)) return true;
  if (/\b\d+\s*[x×]\s*\d+/i.test(title)) return true;
  if (/\b\d{1,2}:\d{2}\s*(?:\/\s*(?:mi|mile|km|100m))?\b/i.test(title)) return true;
  if (/\b(?:including|focused on|focusing on|with|at)\b/i.test(title)) return true;
  return false;
}

function missingUsefulDetails(item: unknown): boolean {
  const text = itemText(item).toLowerCase();
  if (!isTrainingSession(item)) return false;
  if (hasSport(item, 'strength')) return false;
  const details = rawDetailsText(item).trim();
  if (details.length >= 12) return false;
  return hasSport(item, 'swim') || hasSport(item, 'bike') || hasSport(item, 'run');
}

function isRaceWeek(week: WeekJson, raceDate?: string) {
  if (!raceDate) return false;
  return canonicalWeekDates(week.startDate).includes(raceDate);
}

function isTriathlonPlan(userParams: UserParams): boolean {
  const race = String(userParams.raceType ?? '').toLowerCase();
  return /triathlon|sprint|olympic|70\.3|half ironman|ironman|140\.6/.test(race);
}

export function raceFamilyForValidation(raceType: string): 'sprint' | 'olympic' | 'half' | 'ironman' | 'triathlon' {
  const lower = raceType.toLowerCase();
  if (lower.includes('70.3') || lower.includes('half iron')) return 'half';
  if (lower.includes('ironman') || lower.includes('140.6')) return 'ironman';
  if (lower.includes('olympic')) return 'olympic';
  if (lower.includes('sprint')) return 'sprint';
  return 'triathlon';
}

function experienceTierForValidation(experience: unknown): 'beginner' | 'intermediate' | 'advanced' {
  const text = String(experience ?? '').toLowerCase();
  if (text.includes('beginner') || text.includes('new')) return 'beginner';
  if (text.includes('advanced') || text.includes('competitive') || text.includes('experienced')) return 'advanced';
  return 'intermediate';
}

export function expectedPeakFloors(userParams: UserParams) {
  const family = raceFamilyForValidation(userParams.raceType);
  const tier = experienceTierForValidation(userParams.experience);
  if (family === 'sprint') return { longRide: tier === 'advanced' ? 70 : 50, longRun: tier === 'advanced' ? 45 : 30, brickRun: 8 };
  if (family === 'olympic') return { longRide: tier === 'advanced' ? 105 : tier === 'intermediate' ? 90 : 70, longRun: tier === 'advanced' ? 60 : 50, brickRun: 12 };
  if (family === 'half') return { longRide: tier === 'advanced' ? 180 : tier === 'intermediate' ? 150 : 120, longRun: tier === 'advanced' ? 90 : tier === 'intermediate' ? 75 : 65, brickRun: tier === 'advanced' ? 20 : 15 };
  if (family === 'ironman') return { longRide: tier === 'advanced' ? 270 : tier === 'intermediate' ? 240 : 210, longRun: tier === 'advanced' ? 120 : tier === 'intermediate' ? 105 : 90, brickRun: 15 };
  return { longRide: 90, longRun: 60, brickRun: 10 };
}

function shouldExpectBrickRun({
  week,
  weekIndex,
  userParams,
}: {
  week: WeekJson;
  weekIndex: number;
  userParams: UserParams;
}): boolean {
  if (!isTriathlonPlan(userParams)) return false;
  if (isRaceWeek(week, userParams.raceDate)) return false;

  const phase = String(week.phase ?? '').toLowerCase();
  const race = String(userParams.raceType ?? '').toLowerCase();

  if (phase.includes('taper') || phase.includes('recovery')) return false;

  if (/70\.3|half ironman|ironman|140\.6/.test(race)) {
    return phase.includes('build') || phase.includes('peak') || weekIndex % 2 === 0;
  }

  if (/sprint|olympic/.test(race)) {
    return phase.includes('build') || phase.includes('peak') || weekIndex % 3 === 0;
  }

  return phase.includes('build') || phase.includes('peak') || weekIndex % 2 === 0;
}

export function readinessWarning(warning: string) {
  return /Peak long (?:ride|run) is only|Peak brick run is only|missing Brick Run|no brick runs|not a race-ready promise|longer timeline|best-effort plan/.test(
    warning,
  );
}

export function validateGeneratedPlan({
  plan,
  expectedWeeks,
  userParams,
  opening,
}: {
  plan: GeneratedPlan;
  expectedWeeks?: number;
  userParams: UserParams;
  // Server-only evidence captured immediately before trimming the delivered calendar.
  opening?: { eligibleFrom: string; beforeTrim: WeekJson['days'] };
}): PlanValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const weeks = Array.isArray(plan?.weeks) ? plan.weeks : [];
  const expected = expectedWeeks ?? weeks.length;
  let totalSessions = 0;
  let emptyWeeks = 0;

  if (!Array.isArray(plan?.weeks)) {
    errors.push('Plan is missing a weeks array.');
  }

  if (expected && weeks.length !== expected) {
    errors.push(`Expected ${expected} weeks, received ${weeks.length}.`);
  }

  const restDay = normalizeDayName(userParams.restDay);
  const unavailableDays = new Set((userParams.unavailableDays ?? []).map(normalizeDayName).filter(Boolean));
  const preferredLongRideDay = normalizeDayName(userParams.preferredLongRideDay);
  const preferredLongRunDay = normalizeDayName(userParams.preferredLongRunDay);
  const twoADaysAllowed = userParams.twoADaysAllowed !== false;

  let expectedBrickWeeks = 0;
  let actualBrickWeeks = 0;
  let maxLongRideMinutes = 0;
  let maxLongRunMinutes = 0;
  let maxBrickRunMinutes = 0;

  weeks.forEach((week, weekIndex) => {
    const label = week?.label || `Week ${weekIndex + 1}`;
    const canonicalDates = canonicalWeekDates(week?.startDate ?? '');
    let weekSessionCount = 0;
    let weekStrengthCount = 0;

    if (!week || typeof week !== 'object') {
      errors.push(`${label} is not a valid week object.`);
      return;
    }

    if (canonicalDates.length !== 7) {
      errors.push(`${label} has an invalid startDate (${week?.startDate ?? 'missing'}).`);
      return;
    }

    const days = safeDays(week);
    if (!isRecord(week.days)) {
      errors.push(`${label} is missing a valid days object.`);
      return;
    }

    const allTrainingItems: Array<{ date: string; item: unknown }> = [];
    const skipLongSessionChecks = isRaceWeek(week, userParams.raceDate) || /taper|recovery/i.test(String(week.phase ?? ''));
    const expectBrickRunThisWeek = shouldExpectBrickRun({ week, weekIndex, userParams });
    if (expectBrickRunThisWeek) expectedBrickWeeks += 1;

    for (const date of canonicalDates) {
      const items = Array.isArray(days[date]) ? days[date] : [];
      const trainingItems = items.filter(isTrainingSession);
      weekSessionCount += trainingItems.length;
      totalSessions += trainingItems.length;
      trainingItems.forEach((item) => {
        allTrainingItems.push({ date, item });
        const minutes = sessionMinutes(item);
        if (minutes) {
          if (looksLikeLongRide(item)) maxLongRideMinutes = Math.max(maxLongRideMinutes, minutes);
          if (looksLikeLongRun(item)) maxLongRunMinutes = Math.max(maxLongRunMinutes, minutes);
          if (isBrickRun(item)) maxBrickRunMinutes = Math.max(maxBrickRunMinutes, minutes);
        }
      });

      const requestedRace = (item: unknown) =>
        isRecord(item) && item.type === 'race_day' &&
        (date === userParams.raceDate || date === userParams.secondaryEvent?.raceDate);
      const ordinaryTraining = trainingItems.filter((item) => !requestedRace(item));
      for (const item of ordinaryTraining) {
        const sport = objectSportValue(item);
        if (sport && !sportAllowed(date, sport, userParams.sportAvailability)) errors.push(label + ': ' + sport + ' violates sport availability on ' + date);
      }
      const dayName = dayNameFromISO(date);
      if (dayName && unavailableDays.has(dayName) && ordinaryTraining.length > 0) {
        warnings.push(`${label}: training scheduled on unavailable day ${dayName}.`);
      }

      if (dayName && restDay && dayName === restDay && ordinaryTraining.length > 0) {
        warnings.push(`${label}: training scheduled on selected rest day ${restDay}.`);
      }

      if (!twoADaysAllowed && ordinaryTraining.length > 1 && !isAllowedSameDayPairingWhenTwoADaysDisabled(ordinaryTraining)) {
        warnings.push(`${label}: ${dayName ?? date} has ${ordinaryTraining.length} separate sessions even though two-a-days are disabled.`);
      }

      if (trainingItems.length > 3) {
        warnings.push(`${label}: ${dayName ?? date} has ${trainingItems.length} sessions; this is likely overloaded.`);
      }

      const bikeItems = trainingItems.filter((item) => hasSport(item, 'bike'));
      const runItems = trainingItems.filter((item) => hasSport(item, 'run'));
      const strengthItems = trainingItems.filter((item) => hasSport(item, 'strength'));
      weekStrengthCount += strengthItems.length;

      if (bikeItems.length > 1) {
        warnings.push(`${label}: ${dayName ?? date} has ${bikeItems.length} bike sessions; merge or remove duplicate bike work.`);
      }

      const nonBrickRuns = runItems.filter((item) => !isBrickRun(item));
      if (nonBrickRuns.length > 1) {
        warnings.push(`${label}: ${dayName ?? date} has ${nonBrickRuns.length} run sessions; this is likely duplicate run work.`);
      }

      if (strengthItems.length > 1) {
        warnings.push(`${label}: ${dayName ?? date} has ${strengthItems.length} strength sessions; strength should not duplicate on one day.`);
      }

      const hasLongRide = bikeItems.some(looksLikeLongRide);
      if (hasLongRide && bikeItems.some((item) => !looksLikeLongRide(item))) {
        warnings.push(`${label}: ${dayName ?? date} stacks extra bike work on long ride day.`);
      }

      const hasLongRun = runItems.some(looksLikeLongRun);
      if (hasLongRun && (bikeItems.some(isHardBike) || runItems.some((item) => isHardRun(item) && !looksLikeLongRun(item)))) {
        warnings.push(`${label}: ${dayName ?? date} stacks intensity with the long run.`);
      }

      for (const item of items) {
        if (hasLeadingTitleJunk(item)) {
          warnings.push(`${label}: session title begins with punctuation (${date}).`);
        }

        if (titleLooksVerbose(item)) {
          warnings.push(`${label}: session title is too verbose or contains workout details (${date}).`);
        }

        if (missingUsefulDetails(item)) {
          warnings.push(`${label}: session is missing useful details (${date}).`);
        }

        if (isTrainingSession(item) && !hasSport(item, 'strength') && !itemHasDuration(item)) {
          warnings.push(`${label}: session is missing duration (${date}).`);
        }

        const unsupportedSport = isUnsupportedDbSportValue(item);
        if (unsupportedSport) {
          warnings.push(`${label}: session uses unsupported sport value "${unsupportedSport}" (${date}).`);
        }
      }
    }

    if (weekStrengthCount > 3) {
      warnings.push(`${label}: has ${weekStrengthCount} strength sessions; cap strength at 3 short sessions/week.`);
    }

    if (weekSessionCount > 10 && !String(week.phase ?? '').toLowerCase().includes('peak')) {
      warnings.push(`${label}: has ${weekSessionCount} sessions; this is dense for a normal training week.`);
    }

    if (weekSessionCount === 0 && !isRaceWeek(week, userParams.raceDate)) {
      const elapsedOpening = weekIndex === 0 && opening &&
        week.startDate === canonicalDates[0] && dayNameFromISO(week.startDate) === 'Monday' &&
        canonicalDates.indexOf(opening.eligibleFrom) > 0 &&
        [opening.beforeTrim, week.days].every(calendar =>
          Object.keys(calendar).length === 7 && canonicalDates.every(date => Array.isArray(calendar[date]))) &&
        canonicalDates.every(date => week.days[date].length === 0 &&
          (date < opening.eligibleFrom || opening.beforeTrim[date].length === 0)) &&
        canonicalDates.some(date => date < opening.eligibleFrom &&
          opening.beforeTrim[date].some(item => isTrainingSession(item) && (sessionMinutes(item) ?? 0) > 0));
      if (!elapsedOpening) {
        emptyWeeks += 1;
        errors.push(`${label} has no training sessions.`);
      }
    }

    if (!skipLongSessionChecks) {
      const longRides = allTrainingItems.filter(({ item }) => looksLikeLongRide(item));
      const longRuns = allTrainingItems.filter(({ item }) => looksLikeLongRun(item));

      if (!userParams.sportAvailability && preferredLongRideDay && longRides.length) {
        const badRide = longRides.find(({ date }) => dayNameFromISO(date) !== preferredLongRideDay);
        if (badRide) {
          warnings.push(`${label}: long ride appears on ${dayNameFromISO(badRide.date) ?? badRide.date}, expected ${preferredLongRideDay}.`);
        }
      }

      if (!userParams.sportAvailability && preferredLongRunDay && longRuns.length) {
        const badRun = longRuns.find(({ date }) => dayNameFromISO(date) !== preferredLongRunDay);
        if (badRun) {
          warnings.push(`${label}: long run appears on ${dayNameFromISO(badRun.date) ?? badRun.date}, expected ${preferredLongRunDay}.`);
        }
      }

      if (expectBrickRunThisWeek) {
        const longRideDate = !userParams.sportAvailability && preferredLongRideDay
          ? longRides.find(({ date }) => dayNameFromISO(date) === preferredLongRideDay)?.date
          : longRides[0]?.date;

        if (longRideDate) {
          const hasSameDayBrickRun = allTrainingItems.some(
            ({ date, item }) => date === longRideDate && hasSport(item, 'run') && isBrickRun(item)
          );

          if (hasSameDayBrickRun) {
            actualBrickWeeks += 1;
          } else {
            warnings.push(`${label}: missing Brick Run on long ride day.`);
          }
        }
      }
    }
  });

  if (expectedBrickWeeks > 0 && actualBrickWeeks === 0 && isTriathlonPlan(userParams)) {
    warnings.push('Triathlon plan has no brick runs. Every triathlon plan should include bike + run brick practice.');
  }

  if (isTriathlonPlan(userParams)) {
    const floors = expectedPeakFloors(userParams);
    if (maxLongRideMinutes > 0 && maxLongRideMinutes < floors.longRide) {
      warnings.push(`Peak long ride is only ${maxLongRideMinutes}min; expected at least ${floors.longRide}min for this race/experience profile.`);
    }
    if (maxLongRunMinutes > 0 && maxLongRunMinutes < floors.longRun) {
      warnings.push(`Peak long run is only ${maxLongRunMinutes}min; expected at least ${floors.longRun}min for this race/experience profile.`);
    }
    if (expectedBrickWeeks > 0 && maxBrickRunMinutes > 0 && maxBrickRunMinutes < floors.brickRun) {
      warnings.push(`Peak brick run is only ${maxBrickRunMinutes}min; expected at least ${floors.brickRun}min for this race/experience profile.`);
    }
  }

  if (totalSessions === 0) {
    errors.push('Plan produced zero training sessions.');
  }

  // Readiness shortfalls stay visible. Repeating them must not fail an otherwise safe plan.
  const structuralWarnings = warnings.filter((warning) => !readinessWarning(warning));
  const readinessCount = warnings.length - structuralWarnings.length;
  const penalty = errors.length * 20 + structuralWarnings.length * 3 + (readinessCount ? 3 : 0) + emptyWeeks * 10;
  const score = Math.max(0, Math.min(100, 100 - penalty));

  return {
    ok: errors.length === 0 && score >= 70,
    score,
    errors,
    warnings,
    stats: {
      expectedWeeks: expected,
      actualWeeks: weeks.length,
      totalSessions,
      emptyWeeks,
    },
  };
}
