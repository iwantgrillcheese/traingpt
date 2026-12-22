import { contextSummary } from '../utils/contextSummary';
import Slider from '@react-native-community/slider';
import { Button } from '../components/Coast';
import { ui, C, Gradient } from '../components/TrainingUI';
import { Highlights } from '../components/PlanGenerationExperience';
import { Reveal } from '../components/Reveal';
import Feather from '@expo/vector-icons/Feather';
import { useCallback, useEffect, useMemo, useState } from 'react';
import * as ExpoLinking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../auth/AuthProvider';
import { apiFetch } from '../lib/api';
import { enrichPlanInBackground } from '../utils/enrichPlan';
import { PlanGenerationExperience } from '../components/PlanGenerationExperience';

type RaceType = 'Sprint' | 'Olympic' | 'Half Ironman (70.3)' | 'Ironman (140.6)';
type Experience = 'Beginner' | 'Intermediate' | 'Advanced';
type StepKey = 'race' | 'date' | 'experience' | 'hours' | 'strava' | 'notes' | 'review';

type PlanScreenProps = {
  onPlanCreated?: () => void;
};

type StravaHighlight = {
  label: string;
  value: string;
  detail: string;
  tone?: 'wow' | 'signal' | 'steady';
};

type StravaSummary = {
  connected: boolean;
  loading: boolean;
  activityCount: number;
  recentCount: number;
  totalHours: number;
  runCount: number;
  bikeCount: number;
  swimCount: number;
  highlights: StravaHighlight[];
};

type CalendarDay = {
  key: string;
  date: Date;
  inMonth: boolean;
};

const weeklyMinimum: Record<RaceType, number> = {
  Sprint: 4,
  Olympic: 5,
  'Half Ironman (70.3)': 7,
  'Ironman (140.6)': 8,
};
const raceTypes: RaceType[] = ['Sprint', 'Olympic', 'Half Ironman (70.3)', 'Ironman (140.6)'];
const experiences: Experience[] = ['Beginner', 'Intermediate', 'Advanced'];
const weekdays = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

const steps: { key: StepKey; eyebrow: string; title: string; subtitle: string }[] = [
  {
    key: 'race',
    eyebrow: 'Step 1',
    title: 'What are you training for?',
    subtitle:
      'Start with the race distance. TrainGPT will shape the calendar around the demands of the event.',
  },
  {
    key: 'date',
    eyebrow: 'Step 2',
    title: 'Race day',
    subtitle: 'Pick the date. TrainGPT will use it to set your build length, peak timing, and taper.',
  },
  {
    key: 'experience',
    eyebrow: 'Step 3',
    title: 'Where are you starting from?',
    subtitle: 'Choose the level that best reflects your current training background.',
  },
  {
    key: 'hours',
    eyebrow: 'Step 4',
    title: 'How many hours can you train?',
    subtitle: 'Pick a realistic weekly range. A good plan fits your life before it stretches your fitness.',
  },
  {
    key: 'strava',
    eyebrow: 'Step 5',
    title: 'Connect Strava',
    subtitle: 'Import recent swim, bike, and run history so your first week starts from reality.',
  },
  {
    key: 'notes',
    eyebrow: 'Step 6',
    title: 'Any constraints?',
    subtitle:
      'Tell your coach about injuries, travel, weak disciplines, preferred long ride days, or schedule limits.',
  },
  {
    key: 'review',
    eyebrow: 'Step 7',
    title: 'Ready to build',
    subtitle: 'Review the setup. Then TrainGPT will generate the calendar and session structure.',
  },
];

function toDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateKey(value: string) {
  const parsed = new Date(`${value}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function defaultRaceDate() {
  const date = new Date();
  date.setDate(date.getDate() + 16 * 7);
  return toDateKey(date);
}

function generationSteps(hasStrava: boolean) {
  return hasStrava
    ? [
        'Reading your race goal',
        'Analyzing recent Strava activity',
        'Balancing swim, bike, and run',
        'Placing key sessions on the calendar',
        'Assigning session points',
        'Unlocking Race Readiness',
      ]
    : [
        'Reading your race goal',
        'Balancing swim, bike, and run',
        'Choosing a safe starting load',
        'Placing key sessions on the calendar',
        'Assigning session points',
        'Unlocking Race Readiness',
      ];
}

function progressToStep(progress: number, totalSteps: number) {
  const usableRange = 88;
  const rawStep = Math.floor((Math.min(progress, usableRange) / usableRange) * totalSteps);
  return Math.min(totalSteps - 1, Math.max(0, rawStep));
}

function getQueryParam(url: string, key: string) {
  const queryStart = url.indexOf('?');
  const hashStart = url.indexOf('#');
  const query = queryStart >= 0 ? url.slice(queryStart + 1, hashStart >= 0 ? hashStart : undefined) : '';
  const hash = hashStart >= 0 ? url.slice(hashStart + 1) : '';
  const params = new URLSearchParams(`${query}${query && hash ? '&' : ''}${hash}`);
  return params.get(key);
}

function buildCalendarDays(monthDate: Date): CalendarDay[] {
  const first = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - first.getDay());

  return Array.from({ length: 42 }).map((_, index) => {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    return {
      key: toDateKey(date),
      date,
      inMonth: date.getMonth() === monthDate.getMonth(),
    };
  });
}

export function PlanScreen({ onPlanCreated }: PlanScreenProps) {
  const { user, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const initialRaceDate = useMemo(() => defaultRaceDate(), []);
  const [stepIndex, setStepIndex] = useState(0);
  const [raceType, setRaceType] = useState<RaceType>('Half Ironman (70.3)');
  const [raceDate, setRaceDate] = useState(initialRaceDate);
  const [calendarMonth, setCalendarMonth] = useState(() => parseDateKey(initialRaceDate) ?? new Date());
  const [experience, setExperience] = useState<Experience>('Intermediate');
  const [maxHours, setMaxHours] = useState('8');
  const [notes, setNotes] = useState(() =>
    Object.entries(user?.user_metadata?.training_defaults || {})
      .filter(([, v]) => v)
      .map(([k, v]) => k + ' ' + v)
      .join('. '),
  );
  const [generating, setGenerating] = useState(false);
  const [generationComplete, setGenerationComplete] = useState(false);
  const [generationStep, setGenerationStep] = useState(0);
  const [, setGenerationProgress] = useState(0);
  const [connectingStrava, setConnectingStrava] = useState(false);
  const [syncingStrava, setSyncingStrava] = useState(false);
  const [strava, setStrava] = useState<StravaSummary>({
    connected: false,
    loading: true,
    activityCount: 0,
    recentCount: 0,
    totalHours: 0,
    runCount: 0,
    bikeCount: 0,
    swimCount: 0,
    highlights: [],
  });
  const [, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const current = steps[stepIndex];
  const step = current.key;
  const [editing, edit] = useState(false),
    [tags, change] = useState<string[]>([]),
    [reveal, ready] = useState<string | null>(null),
    [showHighlights, show] = useState(false),
    [include, allow] = useState(true);
  const [aiCoach, setCoach] = useState(false);
  const [coachAvailable, setCoachAvailable] = useState(false);
  useEffect(() => {
    let active = true;
    apiFetch('/api/finalize-plan', { method: 'GET' })
      .then(async (response) => response.ok && (await response.json()).aiCoach === true)
      .then((enabled) => {
        if (active) setCoachAvailable(enabled);
      })
      .catch(() => {
        /* Old servers only support POST. */
      });
    return () => {
      active = false;
    };
  }, []);
  const [reading, setReading] = useState(false);
  const [pool, setPool] = useState<string[]>([]);
  const [review, setReview] = useState<{
    source: string;
    context: Record<string, unknown>;
    lines: string[];
    extra: string[];
  } | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const limited = tags.includes('Limited pool access');
  const athleteNotes = [
    ...tags.filter((t) => t !== 'Limited pool access'),
    limited ? 'I can only swim on ' + pool.join(' and ') : '',
    notes.trim(),
  ]
    .filter(Boolean)
    .join('. ');
  const stravaReady = strava.connected && include;
  const magicSteps = generationSteps(stravaReady);
  if (aiCoach) magicSteps.splice(-2, 2, 'Designing your race strategy', 'Personalizing your first two weeks');
  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);

  const moveCalendarMonth = (offset: number) => {
    setCalendarMonth(
      (currentMonth) => new Date(currentMonth.getFullYear(), currentMonth.getMonth() + offset, 1),
    );
  };

  const selectRaceDate = (date: Date) => {
    setRaceDate(toDateKey(date));
    setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
  };

  const loadStravaSummary = useCallback(async () => {
    if (!user?.id) return;
    setStrava((currentState) => ({ ...currentState, loading: true }));

    try {
      const response = await apiFetch('/api/strava/mobile-status');
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Could not load Strava status.');

      setStrava({
        connected: Boolean(payload?.connected),
        loading: false,
        activityCount: Number(payload?.activityCount ?? payload?.recentActivityCount ?? 0),
        recentCount: Number(payload.recentActivityCount ?? Math.min(payload.activityCount || 0, 180)),
        totalHours: Number(payload?.totalHours ?? 0),
        runCount: Number(payload?.runCount ?? 0),
        bikeCount: Number(payload?.bikeCount ?? 0),
        swimCount: Number(payload?.swimCount ?? 0),
        highlights: Array.isArray(payload?.highlights) ? payload.highlights : [],
      });
      return true;
    } catch (error) {
      console.error('[PlanScreen] Strava status failed', error);
      setStrava((currentState) => ({ ...currentState, connected: false, loading: false, highlights: [] }));
    }
  }, [user?.id]);

  useEffect(() => {
    loadStravaSummary();
  }, [loadStravaSummary]);

  const projectedWeeks = useMemo(() => {
    const parsed = new Date(`${raceDate}T00:00:00`);
    if (Number.isNaN(parsed.getTime())) return null;
    const days = Math.ceil((parsed.getTime() - Date.now()) / (1000 * 60 * 60 * 24));
    if (days <= 0) return null;
    return Math.max(1, Math.round(days / 7));
  }, [raceDate]);

  useEffect(() => {
    if (!generating || generationComplete) return undefined;

    const interval = setInterval(() => {
      setGenerationProgress((value) => {
        const increment = value < 25 ? 4 : value < 55 ? 2.5 : value < 78 ? 1.25 : value < 88 ? 0.5 : 0;
        const next = Math.min(90, value + increment);
        setGenerationStep(progressToStep(next, magicSteps.length));
        return next;
      });
    }, 1200);

    return () => clearInterval(interval);
  }, [generating, generationComplete, magicSteps.length]);

  const syncStrava = async (options?: { force?: boolean; showSuccess?: boolean }) => {
    if ((!options?.force && !stravaReady) || syncingStrava) return false;
    setSyncingStrava(true);
    setError(null);

    try {
      const response = await apiFetch('/api/strava_sync', { method: 'POST' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.error || 'Strava sync failed.');
      if (!(await loadStravaSummary())) throw Error('Unable to load Strava history. Try again.');
      allow(true);
      show(true);
      setError(null);
      if (options?.showSuccess !== false) setSuccess('Strava synced. Recent activities are ready.');
      return true;
    } catch (error) {
      console.error('[PlanScreen] Strava sync failed', error);
      setSuccess(null);
      setError(error instanceof Error ? error.message : 'Could not sync Strava right now.');
      return false;
    } finally {
      setSyncingStrava(false);
    }
  };

  const connectStrava = async () => {
    if (connectingStrava) return;
    setConnectingStrava(true);
    setError(null);
    setSuccess(null);

    try {
      const appRedirect = ExpoLinking.createURL('strava/callback');
      const response = await apiFetch('/api/strava/mobile-connect', {
        method: 'POST',
        body: JSON.stringify({ appRedirect }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.url)
        throw new Error(payload?.error || 'Could not start Strava connection.');

      const result = await WebBrowser.openAuthSessionAsync(payload.url, appRedirect);
      if (result.type === 'success') {
        const oauthError = getQueryParam(result.url, 'error');
        const oauthSuccess = getQueryParam(result.url, 'success');
        if (oauthError) throw new Error(oauthError);
        if (oauthSuccess === 'strava_connected') {
          await syncStrava({ force: true, showSuccess: true });
        }
      }
    } catch (error) {
      console.error('[PlanScreen] Strava connect failed', error);
      setSuccess(null);
      Alert.alert(
        'Strava connection failed',
        error instanceof Error ? error.message : 'Could not connect Strava right now.',
      );
    } finally {
      setConnectingStrava(false);
    }
  };

  const generatePlan = async () => {
    if (!user?.id) return;
    const hours = Number(maxHours);
    if (!projectedWeeks || !raceDate || !Number.isFinite(hours) || hours <= 0) {
      setError('Enter a valid race date and weekly training hours.');
      return;
    }

    setGenerating(true);
    setGenerationComplete(false);
    setGenerationStep(0);
    setGenerationProgress(4);
    setError(null);
    setSuccess(null);

    try {
      const response = await apiFetch('/api/finalize-plan', {
        method: 'POST',
        body: JSON.stringify({
          raceType,
          raceDate,
          experience,
          maxHours: hours,
          restDay: 'Monday',
          planType: 'triathlon',
          athleteNotes: athleteNotes || undefined,
          athleteContext:
            athleteNotes && review?.source === athleteNotes && confirmed
              ? {
                  version: 1,
                  sourceNotes: athleteNotes,
                  confirmedAt: new Date().toISOString(),
                  context: review.context,
                }
              : undefined,
          twoADaysAllowed: false,
          clientUserId: user.id,
          useStravaHistory: stravaReady,
          aiCoach,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok || payload?.ok === false) {
        setError(payload?.error || 'Could not generate your plan yet.');
        setGenerating(false);
        return;
      }

      setGenerationProgress(100);
      setGenerationStep(magicSteps.length - 1);
      setGenerationComplete(true);

      if (payload?.enrichmentPending && typeof payload?.planId === 'string') {
        // Plan is fully usable now (scaffold details are complete); the coach
        // detailing pass runs in the background while the app stays open.
        void enrichPlanInBackground({
          planId: payload.planId,
          totalWeeks: Number(payload?.totalWeeks ?? 0),
          userId: user.id,
        });
      }
      setSuccess('Your calendar is ready. Opening Schedule...');
      setTimeout(() => {
        setGenerating(false);
        ready(payload.planId || '');
      }, 1600);
    } catch (err) {
      console.error('[PlanScreen] plan generation failed', err);
      setError('Could not reach TrainGPT. Try again in a moment.');
      setGenerating(false);
    }
  };

  const highlights = strava.highlights.filter((h) => h.label && h.value).slice(0, 5);
  if (strava.activityCount && !highlights.length)
    highlights.push({
      label: 'Activities imported',
      value: String(strava.activityCount),
      detail: strava.totalHours + ' hours in the latest ' + strava.recentCount + ' activities',
    });
  if (showHighlights && highlights.length)
    return <Highlights count={strava.recentCount} items={highlights} finish={() => show(false)} />;
  if (reveal !== null) return <Reveal id={reveal} finish={() => onPlanCreated?.()} />;
  if (generating)
    return (
      <PlanGenerationExperience
        currentStep={generationStep}
        steps={magicSteps}
        complete={generationComplete}
        race={raceType}
        weeks={projectedWeeks || 1}
      />
    );
  const titles = [
    'What are you training for?',
    'When is race day?',
    'Where are you starting from?',
    'How much time can you commit?',
    'Bring your training history with you.',
    'Anything else we should know?',
    'Ready to build your plan?',
  ];
  const busy = connectingStrava || syncingStrava || reading;
  const select = (label: string, sub: string, chosen: boolean, press: () => void) => (
    <Pressable
      key={label}
      onPress={press}
      style={[
        ui.box,
        ui.row,
        {
          borderColor: chosen ? C.accent : C.line,
          backgroundColor: chosen ? C.soft : 'white',
          minHeight: 78,
        },
      ]}
    >
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={ui.label}>{label}</Text>
        <Text style={ui.meta}>{sub}</Text>
      </View>
      <Feather name={chosen ? 'check-circle' : 'circle'} color={chosen ? C.accent : '#ccd0d4'} size={20} />
    </Pressable>
  );
  function move(i: number) {
    setStepIndex(i);
    setError(null);
    setSuccess(null);
  }
  async function readRules() {
    if (limited && !pool.length) {
      setError('Choose your pool days or remove Limited pool access.');
      return;
    }
    setConfirmed(false);
    setError(null);
    setReading(true);
    try {
      const context: Record<string, unknown> = {};
      const lines: string[] = [],
        extra: string[] = [];
      if (notes.trim()) {
        const response = await apiFetch('/api/athlete-context/interpret', {
          method: 'POST',
          body: JSON.stringify({ notes: notes.trim() }),
        });
        const parsed = await response.json();
        if (!response.ok || !parsed.context)
          throw Error(parsed.error || 'Unable to review your notes. Retry or edit them.');
        Object.assign(context, parsed.context);
        lines.push(...(Array.isArray(parsed.summary) ? parsed.summary : contextSummary(parsed.context)));
        extra.push(...(parsed.contextOnly || []));
        if (!lines.length && !extra.length) extra.push(notes.trim());
      }
      if (limited) {
        const availability = context.sportAvailability as Record<string, string[]> | undefined;
        if (
          availability?.swim &&
          (availability.swim.length !== pool.length || pool.some((d) => !availability.swim.includes(d)))
        )
          throw Error('Your pool days and written notes disagree. Edit them to match.');
        context.sportAvailability = { ...availability, swim: pool };
        if (!availability?.swim) lines.push('Swim only ' + pool.join(' & '));
      }
      for (const [tag, key, day] of [
        ['Saturday long ride', 'preferredLongRideDay', 'Saturday'],
        ['Sunday long run', 'preferredLongRunDay', 'Sunday'],
      ]) {
        if (!tags.includes(tag)) continue;
        if (context[key] && context[key] !== day)
          throw Error('Your notes conflict with ' + tag + '. Edit them to match.');
        if (!context[key]) lines.push('Prefer ' + tag);
        context[key] = day;
      }
      extra.push(
        ...tags.filter((t) => ['Weekday mornings', 'Frequent travel', 'Focus on running'].includes(t)),
      );
      setReview({ source: athleteNotes, context, lines, extra });
      edit(false);
      move(6);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not review notes. Try again.');
    } finally {
      setReading(false);
    }
  }
  function forward() {
    if (step === 'notes') {
      void readRules();
      return;
    }
    if (step === 'review') {
      if (athleteNotes && (review?.source !== athleteNotes || !confirmed)) {
        move(5);
        return;
      }
      generatePlan();
      return;
    }
    if (editing) {
      edit(false);
      move(6);
    } else move(stepIndex + 1);
  }
  const hours = Number(maxHours);
  const minimum = weeklyMinimum[raceType];
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[ui.screen, { paddingHorizontal: 24, paddingTop: insets.top + 16, gap: 16 }]}
    >
      <View style={ui.spread}>
        <Pressable
          disabled={busy}
          accessibilityLabel="Back"
          onPress={() => (editing ? forward() : stepIndex ? move(stepIndex - 1) : signOut())}
          hitSlop={12}
        >
          <Feather name={stepIndex ? 'chevron-left' : 'log-out'} size={21} />
        </Pressable>
        <Text style={ui.meta}>{stepIndex === 6 ? 'Review' : stepIndex + 1 + ' of 6'}</Text>
        {step === 'strava' || step === 'notes' ? (
          <Pressable
            disabled={busy}
            hitSlop={10}
            onPress={() => {
              if (step === 'notes') {
                setNotes('');
                change([]);
                setPool([]);
                setReview(null);
                setConfirmed(false);
                edit(false);
                move(6);
                return;
              }
              if (step === 'strava') allow(false);
              forward();
            }}
          >
            <Text style={ui.meta}>Skip</Text>
          </Pressable>
        ) : (
          <View style={{ width: 22 }} />
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 5 }}>
        {steps.slice(0, 6).map((s, i) => (
          <View
            key={s.key}
            style={{
              flex: 1,
              height: 3,
              borderRadius: 4,
              backgroundColor: i <= stepIndex ? C.accent : C.line,
            }}
          />
        ))}
      </View>
      <ScrollView
        key={step}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 13, paddingVertical: 13 }}
      >
        <Text style={ui.head}>{titles[stepIndex]}</Text>
        <Text style={[ui.meta, { fontSize: 15, lineHeight: 22, marginBottom: 12 }]}>
          {step === 'review'
            ? 'Generating saves your schedule. You can explore each week before opening Home.'
            : step === 'hours'
              ? 'Choose your maximum training time in a typical week.'
              : step === 'strava'
                ? 'Import recent activities to inform your starting volume and automatically match workouts.'
                : current.subtitle}
        </Text>
        {step === 'race'
          ? raceTypes.map((r, i) =>
              select(
                r,
                [
                  '750 m swim · 20 km bike · 5 km run',
                  '1.5 km swim · 40 km bike · 10 km run',
                  '1.2 mi swim · 56 mi bike · 13.1 mi run',
                  '2.4 mi swim · 112 mi bike · 26.2 mi run',
                ][i],
                raceType === r,
                () => setRaceType(r),
              ),
            )
          : null}
        {step === 'experience'
          ? experiences.map((r, i) =>
              select(
                r,
                [
                  'I’m new to structured endurance training.',
                  'I train regularly and have race experience.',
                  'I have several seasons of structured training.',
                ][i],
                experience === r,
                () => setExperience(r),
              ),
            )
          : null}
        {step === 'date' ? (
          <>
            <Gradient>
              <Text style={ui.hint}>{raceDate}</Text>
              <Text style={[ui.num, ui.white]}>{projectedWeeks} weeks to prepare</Text>
            </Gradient>
            <View style={ui.box}>
              <View style={ui.spread}>
                <Pressable hitSlop={10} onPress={() => moveCalendarMonth(-1)}>
                  <Feather name="chevron-left" size={22} />
                </Pressable>
                <Text style={ui.label}>
                  {calendarMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
                </Text>
                <Pressable hitSlop={10} onPress={() => moveCalendarMonth(1)}>
                  <Feather name="chevron-right" size={22} />
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {weekdays.map((w, i) => (
                  <Text key={i} style={[ui.meta, { width: '14.28%', textAlign: 'center' }]}>
                    {w}
                  </Text>
                ))}
                {calendarDays.map((d) => (
                  <Pressable
                    disabled={d.key <= toDateKey(new Date())}
                    key={d.key}
                    onPress={() => selectRaceDate(d.date)}
                    style={{
                      width: '14.28%',
                      paddingVertical: 11,
                      backgroundColor: d.key === raceDate ? C.accent : 'transparent',
                      opacity: !d.inMonth || d.key <= toDateKey(new Date()) ? 0.25 : 1,
                      borderRadius: 23,
                    }}
                  >
                    <Text style={{ textAlign: 'center', color: d.key === raceDate ? 'white' : C.ink }}>
                      {d.date.getDate()}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        ) : null}
        {step === 'hours' ? (
          <>
            <View style={[ui.spread, { paddingVertical: 16 }]}>
              {[-1, 0, 1].map((n) =>
                n ? (
                  <Pressable
                    key={n}
                    style={ui.box}
                    onPress={() => setMaxHours(String(Math.max(3, Math.min(20, hours + n))))}
                  >
                    <Feather name={n < 0 ? 'minus' : 'plus'} size={20} />
                  </Pressable>
                ) : (
                  <View key={0}>
                    <Text style={[ui.head, { fontSize: 61, textAlign: 'center', fontWeight: '400' }]}>
                      {maxHours}
                    </Text>
                    <Text style={ui.meta}>hours / week</Text>
                  </View>
                ),
              )}
            </View>
            <Slider
              value={hours}
              minimumValue={3}
              maximumValue={20}
              step={1}
              minimumTrackTintColor={C.accent}
              onValueChange={(v) => setMaxHours(String(v))}
            />
            <View style={{ gap: 5 }} accessibilityLiveRegion="polite">
              <Text style={[ui.label, { color: hours < minimum ? '#985422' : C.accent }]}>
                Suggested minimum · {minimum} hours/week
              </Text>
              <Text style={ui.meta}>
                {hours < minimum
                  ? 'Below the guide for ' + raceType + '. You can still continue with your limit.'
                  : 'For ' + raceType + '. Peak weeks may need more time.'}
              </Text>
            </View>
            <View style={[ui.box, { backgroundColor: C.soft }]}>
              <Text style={ui.label}>Example training split</Text>
              <View style={ui.row}>
                {[2, 5, 3].map((n, i) => (
                  <View
                    key={n}
                    style={{
                      flex: n,
                      height: 7,
                      borderRadius: 5,
                      backgroundColor: ['#66a9b8', '#8d81b5', '#cb9070'][i],
                    }}
                  />
                ))}
              </View>
              <Text style={ui.meta}>Swim 20% · Bike 50% · Run 30%</Text>
              <Text style={ui.meta}>Your split will vary with your race and training phase.</Text>
            </View>
          </>
        ) : null}
        {step === 'strava' ? (
          <>
            {busy || strava.loading ? (
              <Gradient motion>
                <ActivityIndicator color="white" />
                <Text style={ui.hint}>{syncingStrava ? 'Importing activities…' : 'Checking Strava…'}</Text>
              </Gradient>
            ) : strava.connected ? (
              <>
                <Text style={ui.title}>Strava connected</Text>
                <Text style={ui.num}>
                  {strava.activityCount} synced · {strava.totalHours}h in the latest {strava.recentCount}
                </Text>
                {highlights.map((h, i) => (
                  <View key={i} style={ui.line}>
                    <Text style={ui.meta}>{h.label}</Text>
                    <Text style={ui.num}>{h.value}</Text>
                    <Text style={ui.meta}>{h.detail}</Text>
                  </View>
                ))}
                {highlights.length ? <Button label="Play highlights" press={() => show(true)} /> : null}
                <Button white press={() => syncStrava()} label="Refresh Strava data" />
              </>
            ) : (
              ['Start at the right volume', 'Match completed sessions', 'Review your routes and results'].map(
                (t) => (
                  <Text key={t} style={[ui.label, ui.line]}>
                    ✓ {t}
                  </Text>
                ),
              )
            )}
          </>
        ) : null}
        {step === 'notes' ? (
          <>
            <TextInput
              multiline
              textAlignVertical="top"
              value={notes}
              editable={!reading}
              maxLength={5000}
              onChangeText={setNotes}
              placeholder="Travel, pool access, preferred training times…"
              style={[ui.box, { height: 156 }]}
            />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {[
                'Saturday long ride',
                'Sunday long run',
                'Weekday mornings',
                'Limited pool access',
                'Frequent travel',
                'Focus on running',
              ].map((t) => (
                <Pressable
                  key={t}
                  disabled={reading}
                  onPress={() => change(tags.includes(t) ? tags.filter((v) => v !== t) : [...tags, t])}
                >
                  <Text
                    style={[
                      ui.tag,
                      { padding: 12, fontSize: 13, backgroundColor: tags.includes(t) ? C.soft : '#eeefef' },
                    ]}
                  >
                    {tags.includes(t) ? '✓ ' : '+ '}
                    {t}
                  </Text>
                </Pressable>
              ))}
            </View>
            {limited ? (
              <View style={{ gap: 8 }}>
                <Text style={ui.label}>Which days can you swim?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((d) => (
                    <Pressable
                      key={d}
                      disabled={reading}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: pool.includes(d) }}
                      onPress={() => setPool(pool.includes(d) ? pool.filter((x) => x !== d) : [...pool, d])}
                      style={{
                        paddingVertical: 14,
                        paddingHorizontal: 10,
                        borderRadius: 12,
                        backgroundColor: pool.includes(d) ? C.ink : C.soft,
                      }}
                    >
                      <Text style={{ color: pool.includes(d) ? 'white' : C.ink }}>{d.slice(0, 3)}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : null}
        {step === 'review' ? (
          <>
            <Gradient>
              <Text style={ui.hint}>
                {raceDate} · {projectedWeeks} weeks
              </Text>
              <Text style={[ui.num, ui.white]}>{raceType}</Text>
            </Gradient>
            {coachAvailable ? (
              <View style={[ui.box, { gap: 8 }]}>
                <View style={ui.spread}>
                  <Text style={ui.title}>AI coaching</Text>
                  <Switch accessibilityLabel="AI coaching" value={aiCoach} onValueChange={setCoach} />
                </View>
                <Text style={ui.meta}>
                  Personalize the first two weeks, then review each Sunday and the evening before training.
                  OpenAI receives your goals, notes, scheduled workouts and completion counts
                  {stravaReady ? ' plus eight weeks of summarized Strava training' : ''}. Turn reviews off in
                  Settings.
                </Text>
              </View>
            ) : null}
            {step === 'review' && athleteNotes && review?.source === athleteNotes ? (
              <View style={[ui.box, { gap: 10 }]}>
                <Text style={ui.title}>Check your schedule rules</Text>
                {review.lines.map((line, i) => (
                  <Text key={i} style={ui.label}>
                    {line}
                  </Text>
                ))}
                {review.extra.map((line, i) => (
                  <Text key={i} style={ui.meta}>
                    Context only · {line}
                  </Text>
                ))}
                <Text style={ui.meta}>
                  Only the rules shown here affect scheduling. Edit Preferences below if a restriction is
                  missing.
                </Text>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: confirmed }}
                  onPress={() => setConfirmed(!confirmed)}
                  style={[ui.row, { paddingVertical: 12 }]}
                >
                  <Feather name={confirmed ? 'check-square' : 'square'} size={20} />
                  <Text style={ui.label}>I’ve reviewed these rules</Text>
                </Pressable>
              </View>
            ) : null}

            {[
              raceType,
              raceDate,
              experience,
              hours + ' hours',
              stravaReady ? 'Connected' : 'Off',
              athleteNotes || 'None',
            ].map((t, i) => (
              <Pressable
                key={i}
                onPress={() => {
                  edit(true);
                  move(i);
                }}
                style={[ui.line, ui.row]}
              >
                <Text style={ui.meta}>
                  {['Distance', 'Race date', 'Experience', 'Weekly limit', 'Strava', 'Preferences'][i]}
                </Text>
                <Text style={[ui.label, { flex: 1, textAlign: 'right' }]}>{t}</Text>
                <Feather name="chevron-right" size={16} />
              </Pressable>
            ))}
          </>
        ) : null}
      </ScrollView>
      {error ? <Text style={{ color: '#a63d3d' }}>{error}</Text> : null}
      <View style={{ paddingBottom: Math.max(24, insets.bottom + 12) }}>
        <Button
          disabled={
            busy ||
            (step === 'review' && !!athleteNotes && !confirmed) ||
            !projectedWeeks ||
            (step === 'strava' && strava.loading)
          }
          color={step === 'strava' && !strava.connected ? '#cd4308' : undefined}
          label={
            step === 'strava' && !strava.connected
              ? 'Connect with Strava'
              : step === 'review'
                ? 'Generate my plan  →'
                : editing
                  ? 'Save changes'
                  : 'Continue  →'
          }
          press={() => {
            if (step === 'strava') {
              if (!strava.connected) {
                connectStrava();
                return;
              }
              allow(true);
            }
            forward();
          }}
        />
      </View>
    </KeyboardAvoidingView>
  );
}
