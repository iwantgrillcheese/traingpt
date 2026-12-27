import type { Guide } from '../utils/guidedTour';
import { Pip } from './Pip';
import { useEffect, useRef, useState } from 'react';
import { AppState, Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import Feather from '@expo/vector-icons/Feather';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, ui } from './TrainingUI';
import { connectCoach, type CallContext } from '../lib/coachCall';
import type { Draft } from '../utils/voiceDraft';

type Props = {
  guide?: Guide;
  context: CallContext;
  onReview: (draft: Draft, history: boolean) => Promise<void>;
};

export function VoiceCoach({ context, guide, onReview }: Props) {
  const [open, show] = useState(false);
  const [status, setStatus] = useState('');
  const [spoken, setSpoken] = useState('');
  const transcript = useRef<ScrollView>(null);
  const [caption, setCaption] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [muted, mute] = useState(false);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(false);
  const session = useRef<ReturnType<typeof connectCoach> | null>(null);
  const frozen = useRef(context);
  const insets = useSafeAreaInsets();
  const intake = !context.schedule;
  function stop() {
    session.current?.close();
    session.current = null;
    setSpoken('');
    setStatus('');
    mute(false);
  }
  function dismiss() {
    if (saving) return;
    stop();
    show(false);
    setCaption('');
    setDraft(null);
    setError('');
  }
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'background' && session.current) {
        stop();
        setError('Call ended when you left the app.');
      }
    });
    return () => {
      subscription.remove();
      session.current?.close();
    };
  }, []);
  useEffect(() => {
    if (guide) {
      setCaption('');
      setSpoken('');
      session.current?.guide(guide.title + '. ' + guide.text);
    }
  }, [guide?.index]);
  function start() {
    if (session.current) return;
    setError('');
    setCaption('');
    setStatus('Preparing audio…');
    frozen.current = context;
    session.current = connectCoach(
      { ...context, history, guideText: guide ? guide.title + '. ' + guide.text : undefined },
      {
        status: setStatus,
        caption: setCaption,
        userCaption: setSpoken,
        proposal: (value) => {
          stop();
          setDraft(value);
          show(true);
        },
        failed: (message) => {
          stop();
          setError(message);
        },
      },
    );
  }
  async function approve() {
    if (!draft || saving) return;
    setSaving(true);
    try {
      if (
        draft.kind === 'week' &&
        JSON.stringify(frozen.current.schedule) !== JSON.stringify(context.schedule)
      )
        throw Error('The schedule changed. Start a new call.');
      await onReview(draft, history);
      show(false);
      setDraft(null);
      setCaption('');
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Refresh your plan and try again.');
    } finally {
      setSaving(false);
    }
  }
  const prior = draft?.kind === 'week' ? frozen.current.schedule?.[draft.value.slot] : null;
  return (
    <>
      {guide ? (
        <View
          style={{
            backgroundColor: C.soft,
            paddingHorizontal: 18,
            paddingVertical: 12,
            gap: 9,
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            maxHeight: '44%',
          }}
        >
          <View style={ui.spread}>
            <Pip pose={status === 'Coach speaking' ? 'talk' : 'hello'} size={48} />
            <View style={{ flex: 1, marginHorizontal: 10 }}>
              <Text style={ui.meta}>
                Pip · {guide.index + 1} of {guide.count}
              </Text>
              <Text style={ui.label}>{guide.title}</Text>
            </View>
            <Pressable hitSlop={9} onPress={guide.skip}>
              <Text style={ui.meta}>Skip</Text>
            </Pressable>
          </View>
          <ScrollView key={guide.index} style={{ flexShrink: 1, flexGrow: 0 }}>
            <Text style={ui.label}>{caption || guide.text}</Text>
            {spoken ? <Text style={ui.meta}>You · {spoken}</Text> : null}
            {error ? <Text style={ui.meta}>{error}</Text> : null}
            <Text style={[ui.meta, { fontSize: 13, marginTop: 6 }]}>
              {status
                ? status + ' · Mic on'
                : 'Voice sends audio, plan, targets and recent training to OpenAI.'}
            </Text>
          </ScrollView>
          <View style={ui.spread}>
            {guide.index > 0 && (
              <Pressable hitSlop={8} onPress={() => guide.move(-1)}>
                <Text style={ui.label}>Back</Text>
              </Pressable>
            )}
            <Pressable
              hitSlop={8}
              onPress={
                status
                  ? () => {
                      stop();
                      setCaption('');
                    }
                  : start
              }
            >
              <Text style={[ui.label, { color: C.accent }]}>{status ? 'End voice' : 'Talk to Pip'}</Text>
            </Pressable>
            <Pressable
              style={{ paddingVertical: 11, paddingHorizontal: 18, backgroundColor: C.ink, borderRadius: 25 }}
              onPress={() => guide.move(1)}
            >
              <Text style={[ui.label, ui.white]}>{guide.index + 1 === guide.count ? 'Today' : 'Next'}</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => show(true)}
          style={[ui.row, { padding: 16, borderRadius: 20, backgroundColor: C.soft }]}
        >
          <Pip pose="hello" size={54} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={ui.label}>
              {context.tourWeek
                ? 'Walk me through it, Pip'
                : intake
                  ? 'Meet Pip, your AI coach'
                  : 'Talk to Pip'}
            </Text>
            <Text style={ui.meta}>
              {intake
                ? 'Tell your AI coach about your race and goals'
                : context.tourWeek
                  ? 'Hear the plan and ask for adjustments'
                  : 'Discuss your progress or adjust a workout'}
            </Text>
          </View>
          <Feather name="chevron-right" size={18} color={C.accent} />
        </Pressable>
      )}
      <Modal visible={open} animationType="slide" onRequestClose={dismiss}>
        <View
          style={{
            flex: 1,
            backgroundColor: C.paper,
            padding: 24,
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 20,
            gap: 20,
          }}
        >
          <View style={ui.spread}>
            <Text style={ui.label}>TrainGPT / Pip · AI coach</Text>
            <Pressable hitSlop={14} accessibilityLabel="Close coach" onPress={dismiss} disabled={saving}>
              <Feather name="x" size={24} />
            </Pressable>
          </View>
          <ScrollView
            contentContainerStyle={{
              gap: 20,
              flexGrow: 1,
              justifyContent: caption ? 'flex-start' : 'center',
            }}
          >
            <Pip
              size={draft || status ? 112 : 182}
              animate={open}
              pose={
                error
                  ? 'retry'
                  : draft
                    ? 'ready'
                    : status === 'Coach speaking'
                      ? 'talk'
                      : muted
                        ? 'quiet'
                        : status === 'Listening'
                          ? 'listen'
                          : status
                            ? 'think'
                            : 'hello'
              }
            />
            <Text style={[ui.head, { textAlign: 'center' }]}>
              {draft
                ? 'How does this look?'
                : muted && status !== 'Coach speaking'
                  ? 'Mic muted'
                  : status === 'Coach speaking'
                    ? 'Pip is talking'
                    : status === 'Listening'
                      ? 'I’m listening'
                      : status || (intake ? 'Hi, I’m Pip.' : 'How’s training going?')}
            </Text>
            {draft?.kind === 'intake' ? (
              <>
                <Text style={ui.title}>
                  {draft.value.event} · {draft.value.raceDate}
                </Text>
                <Text style={ui.label}>
                  {draft.value.raceType} · {draft.value.target}
                </Text>
                <Text style={ui.label}>
                  Proposed · {draft.value.experience} · {draft.value.hours} h/week · {draft.value.restDay} off
                  · {draft.value.doubles ? 'Doubles allowed' : 'No doubles'}
                </Text>
                <Text style={ui.title}>{draft.value.notes}</Text>
                <Text style={ui.meta}>
                  Edit any field on the next screen before generating. Notes guide the coach. They don’t
                  guarantee schedule restrictions.
                </Text>
              </>
            ) : draft?.kind === 'week' ? (
              <>
                <Text style={ui.title}>{prior?.title}</Text>
                <Text style={ui.label}>
                  {prior?.date} · {prior?.minutes} min → {draft.value.date} · {draft.value.minutes} min
                </Text>
                <Text style={ui.title}>{draft.value.reason}</Text>
                {prior?.date === draft.value.date && (
                  <Text style={ui.meta}>Replaces this workout with easy aerobic work.</Text>
                )}
              </>
            ) : status ? (
              caption ? (
                <View
                  style={{ backgroundColor: C.soft, padding: 18, borderRadius: 22, borderTopLeftRadius: 5 }}
                >
                  <Text style={[ui.meta, { marginBottom: 4 }]}>Pip</Text>
                  <Text style={[ui.title, { lineHeight: 27 }]}>{caption}</Text>
                </View>
              ) : null
            ) : (
              <>
                <Text style={[ui.title, { lineHeight: 26 }]}>
                  {intake
                    ? 'Tell me which race you’re eyeing, what you’re aiming for and what makes you nervous. I’ll help you put a plan together.'
                    : 'Ask for feedback on your goal or propose moving or shortening one easy workout. You approve every change.'}
                </Text>
                {intake && context.history && (
                  <View style={ui.spread}>
                    <Text style={ui.label}>Share Strava training history</Text>
                    <Switch value={history} onValueChange={setHistory} />
                  </View>
                )}
                <Text style={ui.meta}>
                  Starting a call streams microphone audio and current saved benchmarks
                  {intake
                    ? history
                      ? ' and summaries of up to a year of Strava activity including pace, heart rate and power'
                      : ''
                    : context.tourWeek
                      ? ', plan priorities, training benchmarks, estimated running zones, your schedule and recent training summaries'
                      : ', plan notes, your schedule and recent training summaries'}{' '}
                  to OpenAI. Calls end after 15 minutes. TrainGPT keeps no audio recording. Approved goals and
                  notes are saved with your plan.
                </Text>
              </>
            )}
            {!!error && (
              <Text accessibilityRole="alert" style={[ui.label, { color: C.orange }]}>
                {error}
              </Text>
            )}
          </ScrollView>
          {!!status && (
            <View style={[ui.box, { marginVertical: 8, gap: 5, borderTopRightRadius: 5 }]}>
              <Text style={[ui.meta, { color: C.orange }]}>You{muted ? ' · Muted' : ''}</Text>
              <ScrollView
                ref={transcript}
                style={{ maxHeight: 96 }}
                onContentSizeChange={() => transcript.current?.scrollToEnd({ animated: false })}
              >
                <Text style={spoken ? [ui.label, { lineHeight: 22 }] : ui.meta}>
                  {spoken || (muted ? 'Microphone muted' : 'Your words will appear here…')}
                </Text>
              </ScrollView>
            </View>
          )}
          {!!status && (
            <Pressable
              onPress={() => {
                session.current?.mute(!muted);
                mute(!muted);
              }}
              style={{ padding: 14 }}
            >
              <Text style={[ui.label, { textAlign: 'center' }]}>
                {muted ? 'Unmute microphone' : 'Mute microphone'}
              </Text>
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={draft ? approve : status ? dismiss : start}
            style={{ backgroundColor: status ? C.orange : C.ink, padding: 19, borderRadius: 32 }}
          >
            <Text style={[ui.label, ui.white, { textAlign: 'center' }]}>
              {saving
                ? 'Saving…'
                : draft
                  ? intake
                    ? 'Review plan settings'
                    : 'Apply this change'
                  : status
                    ? 'End call'
                    : 'Talk to Pip'}
            </Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}
