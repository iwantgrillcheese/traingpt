import {athleteRecord,paths,planBuild,supportMinutes,transitionMinutes,progress,design,critique,reviewDisposition} from '@/utils/coachV2';
import {applySessionTargets} from '@/utils/sessionTargets';
import { parseRunHrZones } from '@/utils/runHrZones';
import { constrainedPlanOffer, deliveredLoad, raceBuildGaps, recommendedBuildWeeks } from '@/utils/constrainedPlan';
import {parseNumbers} from '@/mobile/src/utils/planReview';
import {assessPlan,applyBaseline,recentLongest,restriction} from '@/utils/planAssessment';
import {calibrate} from '@/utils/calibration';
import {evidence} from '@/mobile/src/utils/athleteEvidence';
import {current,history as testHistory,clock} from '@/mobile/src/utils/fitness';
import { applyStrategy, recentLoad, periodize } from '@/utils/coachStrategy';
import { requestCoachStrategy } from '@/utils/requestCoachStrategy';
import { validateConfirmedContext, resolveAthleteContext } from "@/utils/athleteContext";
import { AthleteContextConflict, assertAthleteContextHonored } from "@/utils/scheduleAthleteContext";
import { normalizeSecondaryEvent, integrateSecondaryEvent } from '@/utils/secondaryEvent';
import { normalizeSportAvailability, SchedulingConflict } from '@/utils/sportAvailability';
import { NextResponse } from "next/server";
import {
  addWeeks,
  differenceInCalendarWeeks,
  formatISO,
  isLeapYear,
  isValid as isValidDate,
  parseISO,
  startOfWeek,
} from "date-fns";

import type {
  DayOfWeek,
  GeneratedPlan,
  PlanType,
  UserParams,
  WeekJson,
  WeekMeta,
} from "@/types/plan";
import {
  AuthError,
  assertSameUser,
  createRouteSupabaseClient,
  requireUser,
} from "@/lib/supabase/server";
import { convertPlanToSessions } from "@/utils/convertPlanToSessions";
import { enforceTriathlonScheduleConstraints } from "@/utils/enforceTriathlonScheduleConstraints";
import { enforceTriathlonTimeBudget } from "@/utils/enforceTriathlonTimeBudget";
import { repairGeneratedPlan } from "@/utils/repairGeneratedPlan";
import { validateGeneratedPlan, expectedPeakFloors, raceFamilyForValidation, readinessWarning } from "@/utils/validateGeneratedPlan";
import { buildRunningPlanScaffold } from "@/utils/buildRunningScaffold";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PLAN_WEEKS = 60;
const MIN_WEEKLY_HOURS = 2;
const MAX_WEEKLY_HOURS = 30;

function safeDateISO(date: Date): string {
  const copy = new Date(date);
  if (copy.getMonth() === 1 && copy.getDate() === 29 && !isLeapYear(copy)) copy.setDate(28);
  return formatISO(copy, { representation: "date" });
}

function buildPlanMeta(totalWeeks: number, startDateISO: string): WeekMeta[] {
  const start = startOfWeek(parseISO(startDateISO), { weekStartsOn: 1 });
  const peakWeeks = Math.min(2, Math.max(0, totalWeeks >= 10 ? 2 : totalWeeks >= 8 ? 1 : 0));
  const taperWeeks = Math.min(2, Math.max(1, totalWeeks >= 10 ? 2 : 1));
  const remaining = Math.max(0, totalWeeks - peakWeeks - taperWeeks);
  const baseWeeks = Math.max(1, Math.round(remaining * 0.5));
  const buildWeeks = Math.max(0, remaining - baseWeeks);
  const phases: Array<"Base" | "Build" | "Peak" | "Taper"> = [
    ...Array(baseWeeks).fill("Base"),
    ...Array(buildWeeks).fill("Build"),
    ...Array(peakWeeks).fill("Peak"),
    ...Array(taperWeeks).fill("Taper"),
  ];

  return Array.from({ length: totalWeeks }, (_, index) => {
    const phase = phases[index] ?? "Base";
    return {
      label: `Week ${index + 1}`,
      phase,
      startDate: safeDateISO(addWeeks(start, index)),
      deload: (phase === "Base" || phase === "Build") && index > 0 && (index + 1) % 4 === 0,
    };
  });
}

function secondsToHMM(totalSec: number): string {
  const safe = Number.isFinite(totalSec) ? Math.max(0, Math.floor(totalSec)) : 0;
  return `${Math.floor(safe / 3600)}h ${String(Math.floor((safe % 3600) / 60)).padStart(2, "0")}m`;
}

function secondsToPacePerKm(totalSecPerKm: number): string {
  if (!Number.isFinite(totalSecPerKm) || totalSecPerKm <= 0) return "unknown";
  const total = Math.round(totalSecPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")} / km`;
}

type StravaHistoryRow = {
  sport_type: string | null;
  moving_time: number | null;
  distance: number | null;
  start_date: string | null;
  average_heartrate?: number | null;
  max_heartrate?: number | null;
  weighted_average_watts?: number | null;
  average_watts?: number | null;
  average_speed?: number | null;
};

function recentRows(rows: StravaHistoryRow[], days: number) {
  const cutoff = Date.now() - days * 86_400_000;
  return rows.filter((row) => {
    const ms = new Date(row.start_date ?? "").getTime();
    return Number.isFinite(ms) && ms >= cutoff;
  });
}

function inferAbilityFromStrava(rows: StravaHistoryRow[]): "beginner" | "intermediate" | "advanced" | null {
  const recent = recentRows(rows, 56);
  if (!recent.length) return null;
  const hoursPerWeek = recent.reduce((sum, row) => sum + Number(row.moving_time ?? 0), 0) / 3600 / 8;
  if (hoursPerWeek >= 9) return "advanced";
  if (hoursPerWeek >= 4.5) return "intermediate";
  return "beginner";
}

function buildStravaHistorySummary(rows: StravaHistoryRow[]) {
  const bySport = rows.reduce<Record<string, { count: number; seconds: number }>>((acc, row) => {
    const key = String(row.sport_type ?? "Other");
    acc[key] = acc[key] ?? { count: 0, seconds: 0 };
    acc[key].count += 1;
    acc[key].seconds += Number(row.moving_time ?? 0);
    return acc;
  }, {});
  const totalSeconds = rows.reduce((sum, row) => sum + Number(row.moving_time ?? 0), 0);
  const sports = Object.entries(bySport)
    .sort((a, b) => b[1].seconds - a[1].seconds)
    .map(([sport, stats]) => `${sport}: ${stats.count} activities, ${secondsToHMM(stats.seconds)}`)
    .join("; ");
  return rows.length
    ? `${rows.length} Strava activities in the last year, ${secondsToHMM(totalSeconds)} total. Sport balance: ${sports}.`
    : "No recent Strava history available.";
}

function normalizeDayName(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const map: Record<string, string> = {
    mon: "Monday", monday: "Monday", tue: "Tuesday", tuesday: "Tuesday",
    wed: "Wednesday", wednesday: "Wednesday", thu: "Thursday", thursday: "Thursday",
    fri: "Friday", friday: "Friday", sat: "Saturday", saturday: "Saturday",
    sun: "Sunday", sunday: "Sunday",
  };
  return map[value.trim().toLowerCase()];
}

function normalizeStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).map((item) => item.trim())
    : [];
}

function buildConstraintsSummary(args: {
  preferredLongRideDay?: string;
  preferredLongRunDay?: string;
  unavailableDays: string[];
  swimComfort?: string;
  twoADaysAllowed?: boolean;
  athleteNotes: string;
  coachingPriorities: string[];
}) {
  const parts = [
    args.preferredLongRideDay ? `Preferred long ride day: ${args.preferredLongRideDay}` : null,
    args.preferredLongRunDay ? `Preferred long run day: ${args.preferredLongRunDay}` : null,
    args.unavailableDays.length ? `Unavailable days: ${args.unavailableDays.join(", ")}` : null,
    args.swimComfort ? `Swim comfort: ${args.swimComfort}` : null,
    typeof args.twoADaysAllowed === "boolean" ? `Two-a-days allowed: ${args.twoADaysAllowed ? "yes" : "no"}` : null,
    args.coachingPriorities.length ? `Coaching priorities: ${args.coachingPriorities.join(", ")}` : null,
    args.athleteNotes ? `Athlete notes: ${args.athleteNotes}` : null,
  ].filter(Boolean);
  return parts.length ? parts.join(". ") : "No additional constraints provided.";
}

function normalizePlanType(value: unknown): PlanType {
  return value === "running" ? "running" : "triathlon";
}

type PaceUnit = "mi" | "km";

function parsePaceSeconds(value: unknown): number | null {
  const match = String(value ?? "").match(/(\d{1,2})\s*:\s*(\d{2})/);
  if (!match) return null;
  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (!Number.isFinite(minutes) || !Number.isFinite(seconds) || seconds >= 60) return null;
  return minutes * 60 + seconds;
}

function explicitPaceUnit(value: unknown): PaceUnit | null {
  const text = String(value ?? "").toLowerCase().replace(/\/\s+/g,"/");
  if (text.includes("/km") || text.includes("per km")) return "km";
  if (text.includes("/mi") || text.includes("/mile") || text.includes("per mile") || text.includes("per mi")) return "mi";
  return null;
}

function normalizePaceUnit(value: unknown): PaceUnit | undefined {
  return value === "km" || value === "mi" ? value : undefined;
}

function normalizeRunMetric(rawRunPace: unknown, rawPaceUnit: unknown, inferredRunPace?: string) {
  const selectedRaw = typeof rawRunPace === "string" && rawRunPace.trim() ? rawRunPace.trim() : inferredRunPace;
  if (!selectedRaw) return { runPace: undefined as string | undefined, paceUnit: normalizePaceUnit(rawPaceUnit) ?? ("mi" as PaceUnit) };
  const seconds = parsePaceSeconds(selectedRaw);
  const textUnit = explicitPaceUnit(selectedRaw);
  const requestedUnit = normalizePaceUnit(rawPaceUnit);
  const unit: PaceUnit = textUnit ?? requestedUnit ?? (seconds !== null && seconds < 330 ? "km" : "mi");
  const cleaned = selectedRaw.replace(/\s*(?:\/\s*(?:km|mi|mile)|per\s+(?:km|mi|mile))\s*$/i, "").trim();
  return { runPace: cleaned ? `${cleaned} / ${unit}` : selectedRaw, paceUnit: unit };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeWeekDays(value: unknown): Record<string, any[]> {
  if (!isPlainRecord(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([key, items]) => [String(key), Array.isArray(items) ? items.filter((item) => typeof item === "string" || isPlainRecord(item)) : []])
  );
}

function normalizeGeneratedWeek(raw: unknown, meta: WeekMeta): WeekJson {
  const source = isPlainRecord(raw) ? raw : {};
  const rawStartDate = typeof source.startDate === "string" ? source.startDate : "";
  const parsedStartDate = rawStartDate ? parseISO(rawStartDate) : null;
  return {
    label: typeof source.label === "string" && source.label.trim() ? source.label : meta.label,
    phase: typeof source.phase === "string" && source.phase.trim() ? source.phase : meta.phase,
    startDate: parsedStartDate && isValidDate(parsedStartDate) ? rawStartDate : meta.startDate,
    deload: typeof source.deload === "boolean" ? source.deload : meta.deload,
    days: normalizeWeekDays(source.days) as Record<string, string[]>,
    debug: typeof source.debug === "string" ? source.debug : undefined,
  };
}

function flattenWeekDays(weeks: WeekJson[]): Record<string, any[]> {
  return weeks.reduce<Record<string, any[]>>((acc, week) => {
    Object.entries(week.days).forEach(([date, sessions]) => { acc[date] = sessions; });
    return acc;
  }, {});
}

function applyTriathlonGuards(weeks: WeekJson[], userParams: UserParams) {
  const scheduled = enforceTriathlonScheduleConstraints({
    weeks,
    raceDate: userParams.raceDate,
    secondaryRaceDate: userParams.secondaryEvent?.raceDate,
    restDay: userParams.restDay,
    unavailableDays: userParams.unavailableDays,
    sportAvailability: userParams.sportAvailability,
    preferredLongRideDay: userParams.preferredLongRideDay,
    preferredLongRunDay: userParams.preferredLongRunDay,
    twoADaysAllowed: userParams.twoADaysAllowed ?? false,
    athleteContext: userParams.athleteContext,
  });
  const budgeted = enforceTriathlonTimeBudget({
    weeks: scheduled.weeks,
    maxHours: Number(userParams.maxHours),
    raceDate: userParams.raceDate,
  });
  return {
    weeks: budgeted.weeks,
    movedSessions: scheduled.movedSessions,
    droppedSessions: scheduled.droppedSessions,
    adjustedWeeks: budgeted.adjustedWeeks,
  };
}

export async function POST(req: Request) {
  const startedAt = Date.now();

  try {
    const body = await req.json();
    const {
      raceType, raceDate, experience, maxHours, restDay, bikeFtp, bikeFTP, runPace, swimPace,
      planType, preferencesText, preferredLongRideDay, preferredLongRunDay, unavailableDays,
      swimComfort, twoADaysAllowed, athleteNotes, athleteContext, coachingPriorities, paceUnit, clientUserId,
    } = body ?? {};

    const supabase = await createRouteSupabaseClient(req);
    const user = await requireUser(supabase);
    const userId = user.id;

    if (typeof clientUserId !== "string" || !clientUserId) {
      return NextResponse.json({ ok: false, error: "Auth handshake missing. Refresh the app and try again." }, { status: 401 });
    }
    assertSameUser({ authenticatedUserId: userId, requestedUserId: clientUserId, routeName: "finalize-plan" });
    const earlyNotes = [body.athleteNotes, body.finishGoal, body.preferencesText, ...(Array.isArray(body.coachingPriorities) ? body.coachingPriorities : [])]
      .filter((part) => typeof part === 'string')
      .join(' ');
    const priorContext = body.athleteContext && typeof body.athleteContext === 'object' ? body.athleteContext : undefined;
    const knownRestriction = restriction([earlyNotes, typeof priorContext?.sourceNotes === 'string' ? priorContext.sourceNotes : '', priorContext ? JSON.stringify(priorContext) : ''].join(' '));
    if (body.coachingReview?.safety === 'hold' || knownRestriction) {
      return NextResponse.json({
        ok: false,
        code: 'REVIEW_REQUIRED',
        error: 'Plan on hold. Your notes or review indicate a training restriction. Resolve it before planning. Your existing schedule is unchanged.',
      }, { status: 422 });
    }

    if (typeof raceType !== "string" || !raceType.trim()) {
      return NextResponse.json({ ok: false, error: "Choose a race type." }, { status: 400 });
    }

    const raceDateParsed = parseISO(String(raceDate ?? ""));
    if (!isValidDate(raceDateParsed)) {
      return NextResponse.json({ ok: false, error: "Choose a valid race date." }, { status: 400 });
    }
    // The server may be in UTC while the athlete is still on the previous
    // calendar day. Preserve the legacy server-local behavior if omitted.
    let todayISO = formatISO(new Date(), { representation: "date" });
    if (body.timeZone !== undefined) {
      try {
        if (typeof body.timeZone !== 'string' || body.timeZone.length > 100 ||
          !/^(?:UTC|[A-Za-z_][A-Za-z0-9_+\-]*(?:\/[A-Za-z0-9_+\-]+)+)$/.test(body.timeZone))
          throw new RangeError('Invalid time zone');
        const localParts = new Intl.DateTimeFormat('en-US', {
          timeZone: body.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        }).formatToParts(new Date());
        const part = (type: string) => localParts.find(value => value.type === type)?.value;
        todayISO = `${part('year')}-${part('month')}-${part('day')}`;
      } catch {
        return NextResponse.json({ ok: false, error: "Choose a valid time zone." }, { status: 400 });
      }
    }
    if (String(raceDate) < todayISO) {
      return NextResponse.json({ ok: false, error: "Race date must be today or later." }, { status: 400 });
    }

    const weeklyHours = Number(maxHours);
    if (!Number.isFinite(weeklyHours) || weeklyHours < MIN_WEEKLY_HOURS || weeklyHours > MAX_WEEKLY_HOURS) {
      return NextResponse.json({ ok: false, error: `Weekly training time must be between ${MIN_WEEKLY_HOURS} and ${MAX_WEEKLY_HOURS} hours.` }, { status: 400 });
    }

    const explicitFtp = bikeFTP ?? bikeFtp;
    if (explicitFtp != null && String(explicitFtp).trim() !== "") {
      const ftp = Number(explicitFtp);
      if (!Number.isFinite(ftp) || ftp < 50 || ftp > 600) {
        return NextResponse.json({ ok: false, error: "Bike FTP looks invalid. Enter a value between 50 and 600 watts, or leave it blank." }, { status: 400 });
      }
    }

    const secondaryEvent = normalizeSecondaryEvent(body.secondaryEvent, { raceType, raceDate: String(raceDate), maxHours: weeklyHours });
    if (secondaryEvent && secondaryEvent.raceDate < todayISO) return NextResponse.json({ ok: false, error: 'Secondary race date must be today or later.' }, { status: 400 });
    const horizonDate = secondaryEvent && secondaryEvent.raceDate > raceDate ? secondaryEvent.raceDate : String(raceDate);
    const startDate = startOfWeek(parseISO(todayISO), { weekStartsOn: 1 });
    const totalWeeks = Math.max(1, differenceInCalendarWeeks(parseISO(horizonDate), startDate, { weekStartsOn: 1 }) + 1);
    if (totalWeeks > MAX_PLAN_WEEKS) {
      return NextResponse.json({ ok: false, error: `That race is more than ${MAX_PLAN_WEEKS} weeks away. Build the race-specific plan when you are closer.` }, { status: 400 });
    }
    const startDateISO = formatISO(startDate, { representation: "date" });
    const primaryWeeks = Math.max(1, differenceInCalendarWeeks(raceDateParsed, startDate, { weekStartsOn: 1 }) + 1);
    const primaryMeta = buildPlanMeta(primaryWeeks, startDateISO);
    let weekMeta: WeekMeta[] = totalWeeks === primaryWeeks ? primaryMeta : Array.from({ length: totalWeeks }, (_, index) => primaryMeta[index] ?? {
      label: 'Week ' + (index + 1), startDate: safeDateISO(addWeeks(startDate, index)),
      phase: index < primaryWeeks + 2 ? 'Recovery' : 'Build', deload: index < primaryWeeks + 2 || (index + 1) % 4 === 0,
    });

    const v2=body.engine==='v2';
    const useStravaHistory = body.useStravaHistory === true;
    const all:StravaHistoryRow[]=[];
    let historyWarning: string | undefined;
    if(v2 && useStravaHistory){
      for(let offset=0; ;offset+=500){
        const {data,error}=await supabase.from('strava_activities')
          .select('sport_type,moving_time,distance,start_date,average_heartrate,average_watts')
          .eq('user_id',userId).order('start_date',{ascending:false}).order('id',{ascending:false})
          .range(offset,offset+499).abortSignal(AbortSignal.timeout(7000));
        if(error||!data){
          all.length = 0;
          historyWarning = 'Strava history could not be loaded. This plan uses your entered information only and is not Strava-calibrated.';
          break;
        }
        all.push(...data);
        if(data.length<500)break;
        if(offset>=99500)return NextResponse.json({ok:false,error:'History exceeds the supported import size.'},{status:422});
      }
    }
    const stravaSinceISO = new Date(Date.now() - 365 * 86_400_000).toISOString();
    const { data: stravaRowsRaw, error: stravaRowsError } = !useStravaHistory ? { data: [], error: null }
      : v2 ? {data:all.filter(r=>r.start_date&&r.start_date>=stravaSinceISO),error:null} : await supabase
      .from("strava_activities")
      .select("sport_type,moving_time,distance,start_date,average_heartrate,max_heartrate,weighted_average_watts,average_watts,average_speed")
      .eq("user_id", userId)
      .gte("start_date", stravaSinceISO)
      .order("start_date", { ascending: false })
      .limit(1000)
      .abortSignal(AbortSignal.timeout(5_000));
    if (stravaRowsError) console.error("[finalize-plan] Strava history lookup failed; continuing without calibration", stravaRowsError);

    const stravaHistoryRows = (Array.isArray(stravaRowsRaw) ? stravaRowsRaw : []) as StravaHistoryRow[];
    const tests=testHistory(user.user_metadata?.fitness_tests_v1,todayISO);
    const run=current(tests,'run',todayISO), swim=current(tests,'swim',todayISO);
    const inferredAbility = inferAbilityFromStrava(stravaHistoryRows);
    const stravaHistorySummary = stravaHistoryRows.length ? buildStravaHistorySummary(stravaHistoryRows)+' Recorded efforts, not thresholds or official PRs: '+JSON.stringify(evidence(stravaHistoryRows,Date.now())) : undefined;

    const preferredLongRideDayResolved = normalizeDayName(preferredLongRideDay);
    const preferredLongRunDayResolved = normalizeDayName(preferredLongRunDay);
    const unavailableDaysResolved = normalizeStringArray(unavailableDays).map(normalizeDayName).filter((day): day is string => !!day);
    const athleteNotesResolved = typeof athleteNotes === "string" ? athleteNotes.trim() : "";
    const swimComfortResolved = typeof swimComfort === "string" && swimComfort.trim() ? swimComfort.trim() : undefined;
    const coachingPrioritiesResolved = normalizeStringArray(coachingPriorities);
    const twoADaysAllowedResolved = typeof twoADaysAllowed === "boolean" ? twoADaysAllowed : undefined;
    const constraintsSummary = buildConstraintsSummary({
      preferredLongRideDay: preferredLongRideDayResolved,
      preferredLongRunDay: preferredLongRunDayResolved,
      unavailableDays: unavailableDaysResolved,
      swimComfort: swimComfortResolved,
      twoADaysAllowed: twoADaysAllowedResolved,
      athleteNotes: athleteNotesResolved,
      coachingPriorities: coachingPrioritiesResolved,
    });

    const normalizedPlanType = normalizePlanType(planType);
    if(body.coachingReview!==undefined){
      const metrics=parseNumbers({ftp:String(explicitFtp??''),pace:String(runPace??''),css:String(swimPace??''),unit:paceUnit==='km'?'km':'mi'},normalizedPlanType==='running');
      if(metrics.error)return NextResponse.json({ok:false,error:metrics.error},{status:400});
    }
    const blockedDays = new Set([normalizeDayName(restDay), ...unavailableDaysResolved].filter(Boolean));
    if (blockedDays.size === 7) {
      return NextResponse.json({ ok: false, error: "Choose at least one available training day." }, { status: 400 });
    }
    const finalBikeFtp = explicitFtp != null && String(explicitFtp).trim() !== ""
      ? Number(explicitFtp)
      : current(tests,'bike',todayISO)?.value;
    const { runPace: finalRunPace, paceUnit: finalPaceUnit } = normalizeRunMetric(runPace, paceUnit, run ? secondsToPacePerKm(run.value) : undefined);
    const finalExperience = typeof experience === "string" && experience.trim() ? experience.trim() : inferredAbility ?? "Intermediate";

    let confirmedContext;
    try { confirmedContext = validateConfirmedContext(athleteContext, athleteNotesResolved); }
    catch { return NextResponse.json({ ok: false, error: "Review and confirm valid rules for your current comments." }, { status: 400 }); }
    const userParams: UserParams = resolveAthleteContext({
      finishGoal: typeof body.finishGoal === "string" ? body.finishGoal.trim().slice(0,60) : undefined,
      raceType: raceType.trim(),
      raceDate: String(raceDate),
      experience: finalExperience,
      maxHours: weeklyHours,
      restDay: normalizeDayName(restDay),
      bikeFTP: finalBikeFtp,
      bikeFtp: finalBikeFtp,
      runPace: finalRunPace,
      swimPace: typeof swimPace === "string" && swimPace.trim() ? swimPace.trim() : swim ? clock(swim.value)+" / 100m" : undefined,
      planType: normalizedPlanType,
      preferencesText: typeof preferencesText === "string" && preferencesText.trim() ? preferencesText.trim() : constraintsSummary,
      constraintsSummary,
      preferredLongRideDay: preferredLongRideDayResolved as DayOfWeek | undefined,
      preferredLongRunDay: (normalizedPlanType === "running" && blockedDays.has(preferredLongRunDayResolved)
        ? undefined : preferredLongRunDayResolved) as DayOfWeek | undefined,
      unavailableDays: unavailableDaysResolved as DayOfWeek[],
      sportAvailability: normalizeSportAvailability(body.sportAvailability),
      secondaryEvent,
      swimComfort: swimComfortResolved,
      twoADaysAllowed: twoADaysAllowedResolved,
      athleteNotes: athleteNotesResolved,
      coachingPriorities: coachingPrioritiesResolved,
      paceUnit: finalPaceUnit,
      runHrZones: parseRunHrZones(body.runHrZones),
      stravaHistorySummary,
      athleteContext: confirmedContext,
    });

    const history = recentLoad(stravaHistoryRows, Date.now());
    const assessed=assessPlan(userParams,todayISO,history,tests,body.coachingReview);
    if('error' in assessed)return NextResponse.json({ok:false,code:'REVIEW_REQUIRED',error:assessed.error},{status:422});
    const {assessment}=assessed;
    userParams.assessment=assessment;
    const longCourse = normalizedPlanType === 'triathlon' &&
      ['half','ironman'].includes(raceFamilyForValidation(userParams.raceType));
    // Missing minutes are uncertainty, not a questionnaire gate. Explicit zero
    // stays distinct in assessment.baseline and sources. Paths and applyBaseline
    // already open from a conservative introduction without inventing pace or FTP.
    const record=athleteRecord(all,Date.now());
    let route:ReturnType<typeof paths>={}, coach:Awaited<ReturnType<typeof design>>|null=null;
    let memories:unknown[]=[];
    if(v2){
      if (!body.coachingReview) return NextResponse.json({ok:false,error:'Review your starting point first.'},{status:422});
      try {route=paths(userParams,record,body.coachingReview.longest);}
      catch(e){return NextResponse.json({ok:false,error:e instanceof Error?e.message:'Check your durations.'},{status:422});}
      if(body.coachingReview.recall===true){
        const {data}=await supabase.from('plans').select('plan,created_at').eq('user_id',userId).order('created_at',{ascending:false}).limit(1);
        const prior=data?.[0];
        if(prior?.plan){
          const previous=prior.plan.metadata?.coachingMemory;
          memories=[{date:prior.created_at,race:prior.plan.params?.raceType,notes:prior.plan.params?.athleteNotes?.slice(0,800),goal:prior.plan.params?.finishGoal},...(Array.isArray(previous)?previous:[])].slice(0,4);
        }
      }
      try{coach=await design(userParams,record,route,primaryWeeks,memories,all);}
      catch{return NextResponse.json({ok:false,error:'Pip could not prepare a strategy. Your schedule is unchanged. Please retry.'},{status:503});}
    }
    const strategy=coach??await requestCoachStrategy(userParams, primaryWeeks, history);
    if (strategy && !secondaryEvent) weekMeta = periodize(weekMeta, strategy, finalExperience, history, weeklyHours);
    const targets=coach?planBuild(weekMeta,userParams,route,record,coach):{};
    if(coach)weekMeta=weekMeta.map(w=>({...w,plannedLong:{bike:targets[w.startDate]?.bike?.limit,run:targets[w.startDate]?.run?.limit}}));
    let generatedWeeksRaw: WeekJson[];
    let scaffoldFirst = false;

    if (normalizedPlanType === "triathlon") {
      const { buildTriathlonWeekScaffold } = await import("@/utils/buildTriathlonScaffold");
      const scaffoldWeeks = weekMeta.map((meta, index) => buildTriathlonWeekScaffold({ userParams, weekMeta: meta, index, totalWeeks: primaryWeeks }));
      if (scaffoldWeeks.every((week): week is WeekJson => !!week)) {
        generatedWeeksRaw = scaffoldWeeks;
        scaffoldFirst = true;
      } else {
        return NextResponse.json({ ok: false, error: "Choose a supported triathlon race type." }, { status: 400 });
      }
    } else {
      generatedWeeksRaw = buildRunningPlanScaffold({ userParams: secondaryEvent && horizonDate > userParams.raceDate ? { ...userParams, raceDate: horizonDate } : userParams, weekMeta });
      if (secondaryEvent && horizonDate > userParams.raceDate) { const primaryWeek = generatedWeeksRaw.find(week => Object.keys(week.days).includes(userParams.raceDate)); if (primaryWeek) primaryWeek.days[userParams.raceDate] = [{ sport: "other", title: "Race Day", type: "race_day", priority: "anchor", details: `Primary event: ${userParams.raceType}.` }]; }
      scaffoldFirst = true;
    }

    if (strategy && normalizedPlanType === "triathlon" && !secondaryEvent) {
      generatedWeeksRaw = generatedWeeksRaw.map(week => applyStrategy(week, strategy));
    }
    generatedWeeksRaw = integrateSecondaryEvent(generatedWeeksRaw, userParams);
    let generatedWeeks = generatedWeeksRaw.map((week, index) => normalizeGeneratedWeek(week, weekMeta[index]));
    let adjustedWeeks = 0;
    let movedSessions = 0;
    let droppedSessions = 0;

    if (normalizedPlanType === "triathlon") {
      const guarded = applyTriathlonGuards(generatedWeeks, userParams);
      generatedWeeks = guarded.weeks;
      adjustedWeeks = guarded.adjustedWeeks;
      movedSessions = guarded.movedSessions;
      droppedSessions = guarded.droppedSessions;
    }

    if(v2)scaffoldFirst=false;
    const generatedPlan: GeneratedPlan = {
      planType: normalizedPlanType,
      params: userParams,
      weeks: generatedWeeks,
      days: flattenWeekDays(generatedWeeks),
      metadata: {
        coachStrategy: strategy,
        generatedAt: new Date().toISOString(),
        totalWeeks,
        ...(v2?{athleteRecord:record,paths:route,coachingMemory:memories}:{}),
        source: v2?"coach-v2":normalizedPlanType === "running" ? "finalize-plan-running-scaffold" : "finalize-plan-scaffold",
        stravaCalibrated: stravaHistoryRows.length > 0,
        timeBudgetAdjustedWeeks: adjustedWeeks,
        scheduleMovedSessions: movedSessions,
        scheduleDroppedSessions: droppedSessions,
        ...(scaffoldFirst ? { enrichment: { pending: true, enrichedWeeks: [] as number[] } } : {}),
      },
    };

    let planForStorage = generatedPlan;
    let validation = validateGeneratedPlan({ plan: generatedPlan, expectedWeeks: totalWeeks, userParams });

    if (!validation.ok) {
      console.warn("[finalize-plan] generated plan failed validation; repairing", { errors: validation.errors, warnings: validation.warnings });
      const repaired = repairGeneratedPlan({ plan: generatedPlan, userParams });
      let repairedWeeks = repaired.plan.weeks;
      if (normalizedPlanType === "triathlon") {
        const guarded = applyTriathlonGuards(repairedWeeks, userParams);
        repairedWeeks = guarded.weeks;
        adjustedWeeks += guarded.adjustedWeeks;
        movedSessions += guarded.movedSessions;
        droppedSessions += guarded.droppedSessions;
      }
      planForStorage = {
        ...repaired.plan,
        weeks: repairedWeeks,
        days: flattenWeekDays(repairedWeeks),
        metadata: {
          ...(repaired.plan.metadata ?? {}),
          timeBudgetAdjustedWeeks: adjustedWeeks,
          scheduleMovedSessions: movedSessions,
          scheduleDroppedSessions: droppedSessions,
        },
      };
      validation = validateGeneratedPlan({ plan: planForStorage, expectedWeeks: totalWeeks, userParams });
      if (!validation.ok) {
        console.error("[finalize-plan] repaired plan still failed quality gate", { errors: validation.errors, warnings: validation.warnings });
        return NextResponse.json({ ok: false, code: "PLAN_QUALITY_GATE_FAILED", error: "We could not build a plan that met Brick's quality checks. Your existing plan was not changed. Please try again.", issues: validation.errors.slice(0, 5) }, { status: 422 });
      }
    }

    const observedAnchors = recentLongest(stravaHistoryRows, Date.now());
    const confirmedLongest = body.coachingReview?.longest;
    const anchorCap = (sport: 'run' | 'bike') => {
      const raw = confirmedLongest?.[sport];
      return raw !== undefined && raw !== '' && /^\d{1,3}$/.test(String(raw)) ? Number(raw) : observedAnchors[sport];
    };
    const adjustments=coach?progress(planForStorage.weeks,targets):applyBaseline(planForStorage.weeks,assessment,{run:anchorCap('run'),bike:anchorCap('bike')});
    planForStorage.metadata={...planForStorage.metadata,adjustments,restrictions:assessment.restrictions};
    if (normalizedPlanType === 'triathlon') {
      const { alignHalfPrescriptions } = await import("@/utils/buildTriathlonScaffold");
      alignHalfPrescriptions(planForStorage.weeks, userParams);
    }
    calibrate(planForStorage.weeks, userParams, todayISO, history, {
      bike: explicitFtp ? todayISO : current(tests,'bike',todayISO)?.date,
      run: runPace ? todayISO : run?.date,
      swim: swimPace ? todayISO : swim?.date,
    },assessment.eligible);
    applySessionTargets(planForStorage.weeks,userParams,stravaHistoryRows,Date.now());
    // Keep Monday-based scaffolding and full-week limits through repair and
    // calibration. Discard elapsed slots without refilling the freed budget.
    const opening = {eligibleFrom:todayISO, beforeTrim:{...planForStorage.weeks[0]?.days}};
    for (const week of planForStorage.weeks) {
      for (const date of Object.keys(week.days)) {
        if (date < todayISO) week.days[date] = [];
      }
    }
    planForStorage.days=flattenWeekDays(planForStorage.weeks);
    // Week 1 can be a partial calendar week. Surface the date and delivered
    // minutes rather than pretending the first weekend represents a full week.
    const firstWeek = planForStorage.weeks[0];
    if (firstWeek && todayISO > firstWeek.startDate) {
      const eligibleDates = Object.keys(firstWeek.days).filter(date => date >= todayISO);
      planForStorage.metadata = { ...planForStorage.metadata, openingWeek: {
        partial: true, eligibleFrom: todayISO, eligibleDays: eligibleDates.length,
        plannedMinutes: Object.values(firstWeek.days).flat().reduce((sum, item) =>
          sum + (typeof item === 'object' && item.type !== 'race_day' ? item.durationMinutes ?? 0 : 0), 0),
      } };
    }
    let checked = validateGeneratedPlan({plan: planForStorage,expectedWeeks: totalWeeks,userParams,opening});
    function qualityFailure() {
      const issues = [...checked.errors, ...checked.warnings];
      const structural = checked.warnings.filter((issue) => !readinessWarning(issue));
      const missing = issues.filter(issue => issue.includes('missing Brick Run on long ride day')).length;
      console.warn('[finalize-plan] schedule rejected', {
        score: checked.score, errors: checked.errors.length, warnings: checked.warnings.length, missing,
      });
      const detail = checked.errors[0] || structural[0] || (missing
        ? 'The schedule is missing a run after the long ride in ' + missing + ' weeks. Review recent run volume and training availability.'
        : checked.warnings[0] || 'The schedule needs review.');
      return NextResponse.json({ok:false,code:'PLAN_QUALITY_GATE_FAILED',
        error:detail+' Your existing plan was not changed.',issues:issues.slice(0,5)},{status:422});
    }
    if (checked.errors.length) return qualityFailure();
    let sessions = convertPlanToSessions(userId, userId, planForStorage as any);
    // Conversion can remap noncanonical keys to empty calendar dates.
    if (sessions.some(session => session.date < todayISO)) {
      return NextResponse.json({ok:false,code:'PLAN_QUALITY_GATE_FAILED',error:'The schedule contains elapsed dates. Your existing plan was not changed.'},{status:422});
    }
    if (!sessions.length) {
      return NextResponse.json({ ok: false, code: "NO_SESSIONS", error: "The generated plan did not produce a usable schedule. Your existing plan was not changed." }, { status: 422 });
    }

    // Check actual calendar rows after scaling, calibration and conversion.
    // A taper-only window is not a full race build. Never count the race or a
    // later secondary event as evidence of preparation for the primary race.
    if (checked.ok) assertAthleteContextHonored(planForStorage.weeks, userParams);
    let constrainedAccepted = false;
    let projectedWeeks: number | undefined;
    let constrainedPlanToken: string | undefined;
    let readinessGaps: ReturnType<typeof raceBuildGaps> | undefined;
    const readinessWarnings: string[] = [];
    const recommendedWeeks = recommendedBuildWeeks(userParams.raceType);
    if (primaryWeeks < recommendedWeeks) {
      readinessWarnings.push(
        'A typical build for this event is about ' + recommendedWeeks + ' weeks. Your selected race date is unchanged. This shorter timeline is readiness guidance, not a race-ready promise.',
      );
    }
    if (longCourse) {
      const floors = expectedPeakFloors(userParams);
      const gaps = raceBuildGaps(sessions, userParams.raceDate, floors);
      if (gaps.length) {
        readinessGaps = gaps;
        // Both short anchors are explicit zeros. A swim does not prove bike or run readiness.
        // Show the timeline estimate, but don't offer a constrained override.
        const needsLongerBuild = v2 && gaps.length === 2 &&
          gaps.every(g => assessment.sources[g.sport] === 'athlete' && assessment.baseline[g.sport] === 0);
        const offer = needsLongerBuild ? undefined : constrainedPlanOffer({
          userId, params: userParams, startDate: startDateISO, v2, gaps,
          coachingReview: body.coachingReview,
          useStravaHistory,
        }, sessions, checked, body.acceptConstrainedPlanToken);
        // Only project the load envelope. A different event still needs a new
        // schedule, availability checks and independent review before saving.
        if (coach && !secondaryEvent && !userParams.sportAvailability && !confirmedContext) {
          for (let n = primaryWeeks + 1; n <= MAX_PLAN_WEEKS; n++) {
            const projected = { ...userParams, raceDate: safeDateISO(addWeeks(raceDateParsed, n - primaryWeeks)) };
            const meta = buildPlanMeta(n, startDateISO);
            const envelope = planBuild(meta, projected, route, record, coach);
            const loading = meta.filter(w => !w.deload && w.phase !== 'Taper' && envelope[w.startDate]);
            const reaches = (sport:'bike'|'run', goal:number) => loading.some(w => {
              const t = envelope[w.startDate][sport];
              return t && Math.min(t.limit, t.cap - (sport === 'run' ? transitionMinutes : 0)) >= goal;
            });
            if (reaches('bike', floors.longRide) && reaches('run', floors.longRun) &&
              loading.every(w => {
                const {bike,run} = envelope[w.startDate];
                return bike && run && bike.limit + run.limit + supportMinutes <= weeklyHours * 60;
              })) {
              projectedWeeks = n;
              break;
            }
          }
        }
        const estimate = projectedWeeks
          ? ' At your current starting point, the progression needs roughly '+projectedWeeks+' weeks instead of '+primaryWeeks+' to reach both targets.'
          : ' Review your training availability and race timeline.';
        constrainedPlanToken = offer?.token;
        if (offer?.accepted) {
          constrainedAccepted = true;
          planForStorage.metadata = { ...planForStorage.metadata,
            constrainedPlan: { accepted: true, gaps, projectedWeeks } };
        }
        readinessWarnings.push(gaps.map(g=>g.title+' peaks at '+g.peak+' min (plan target '+g.target+' min).').join(' ')+estimate+
          (needsLongerBuild
            ? ' A longer timeline is recommended. Your selected race date is unchanged. This is a cautious introductory plan, not a race-ready promise.'
            : ' This is a conservative best-effort plan for the selected date, not a race-ready promise.'));
      }
    }
    if (readinessWarnings.length) {
      planForStorage.metadata = { ...planForStorage.metadata, readinessWarnings };
    }
    // Final delivered rows, after repair, calibration, trim and conversion.
    // Race events are not training load. This does not depend on an offer token.
    const weeklyCap = Math.round(Number(userParams.maxHours) * 60);
    const load = deliveredLoad(sessions, [userParams.raceDate, userParams.secondaryEvent?.raceDate || ''], startDateISO, weeklyCap);
    if (load.invalid) {
      return NextResponse.json({ ok: false, code: 'PLAN_QUALITY_GATE_FAILED', error: 'The schedule has an invalid duration. Your existing plan was not changed.' }, { status: 422 });
    }
    const overCap = load.over;
    const structuralBreach = checked.warnings.some((warning) =>
      /training scheduled on (unavailable|selected rest) day|two-a-days are disabled/.test(warning),
    );
    if (overCap || structuralBreach) {
      return NextResponse.json({
        ok: false,
        code: 'PLAN_QUALITY_GATE_FAILED',
        error: (overCap
          ? 'The schedule exceeds the weekly training time.'
          : 'The schedule breaks a selected rest day, unavailable day, or two-a-day limit.') +
          ' Your existing plan was not changed.',
      }, { status: 422 });
    }

    // Readiness gaps are warnings. Structural and unsafe failures still block.
    // A review note about missing recordings does not shrink a budget-valid template.
    if (!checked.ok) return qualityFailure();
    if(v2 || constrainedAccepted){
      try {
        // Legacy generation only loads the shared recent rows, not V2's full history or paths.
        const reviewRecord = v2 ? record : athleteRecord(stravaHistoryRows, Date.now());
        const review = await critique(userParams, planForStorage.weeks, reviewRecord, v2 ? route : undefined);
        if (review.approved === true) {
          planForStorage.metadata={...planForStorage.metadata,review:{...review,independentApproval:true}};
        } else {
          const disposition = reviewDisposition(review.summary);
          if (disposition === 'block' || disposition === 'reject') {
            return NextResponse.json({ok:false,code:'COACH_REVIEW',error:review.summary+' Your plan is unchanged.'},{status:422});
          }
          planForStorage.metadata={...planForStorage.metadata,review:{
            approved:false,independentApproval:false,adjusted:false,summary:review.summary,
          }};
        }
      } catch {
        planForStorage.metadata={...planForStorage.metadata,review:{
          approved:false,
          independentApproval:false,
          unavailable:true,
          summary:'Independent review was unavailable. This schedule was checked deterministically and was not independently approved.',
        }};
      }
    }
    if (historyWarning) {
      planForStorage.metadata = { ...planForStorage.metadata, historyWarning, stravaCalibrated: false };
    }
    const { data: persisted, error: persistError } = await supabase.rpc("replace_plan_and_sessions", {
      p_user_id: userId,
      p_race_date: String(raceDate),
      p_race_type: raceType.trim(),
      p_plan: planForStorage,
      p_sessions: sessions,
    });

    if (persistError) {
      console.error("[finalize-plan] atomic plan persistence failed", persistError);
      return NextResponse.json({ ok: false, error: "Plan generation finished, but we could not safely save it. Your previous plan is still intact." }, { status: 500 });
    }

    const persistedRow = Array.isArray(persisted) ? persisted[0] : persisted;
    const planId = persistedRow?.plan_id;
    const sessionsCreated = Number(persistedRow?.sessions_created ?? sessions.length);
    if (!planId) {
      console.error("[finalize-plan] atomic persistence returned no plan id", persisted);
      return NextResponse.json({ ok: false, error: "Plan could not be confirmed after saving. Please try again." }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      plan: planForStorage,
      planId,
      sessionsCreated,
      stravaCalibrated: stravaHistoryRows.length > 0,
      enrichmentPending: scaffoldFirst,
      totalWeeks,
      validationScore: checked.score,
      validationWarnings: checked.warnings.length
        + (Array.isArray(planForStorage.metadata?.readinessWarnings) ? planForStorage.metadata.readinessWarnings.length : 0)
        + (historyWarning ? 1 : 0)
        + (isPlainRecord(planForStorage.metadata?.review) && planForStorage.metadata.review.independentApproval === false ? 1 : 0),
      restrictions: assessment.restrictions,
      readinessWarnings: planForStorage.metadata?.readinessWarnings ?? [],
      ...(historyWarning ? { historyWarning } : {}),
      projectedWeeks,
      ...(readinessGaps?.length ? { gaps: readinessGaps } : {}),
      ...(constrainedPlanToken ? { constrainedPlanToken } : {}),
      ...(isPlainRecord(planForStorage.metadata?.review) && planForStorage.metadata.review.independentApproval === false
        ? { reviewWarning: planForStorage.metadata.review.summary }
        : {}),
      timeBudgetAdjustedWeeks: adjustedWeeks,
      scheduleMovedSessions: movedSessions,
      scheduleDroppedSessions: droppedSessions,
      durationMs: Date.now() - startedAt,
    });
  } catch (error) {
    if (error instanceof SchedulingConflict) return NextResponse.json({ok:false, code:'SCHEDULE_CONFLICT', error:error.message},{status:422});
    if (error instanceof AthleteContextConflict) return NextResponse.json({ ok: false, code: error.code, error: error.message }, { status: 422 });
    if (error instanceof AuthError) {
      console.error("FINALIZE_PLAN_ERROR Unauthorized", error);
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: error.status });
    }
    console.error("FINALIZE_PLAN_ERROR", error);
    return NextResponse.json({ ok: false, error: "Failed to generate plan" }, { status: 500 });
  }
}
