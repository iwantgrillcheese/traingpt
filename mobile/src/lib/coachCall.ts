import { apiFetch } from './api';
import { openingInstructions, readDraft, type Slot, type Draft } from '../utils/voiceDraft';

export type CallContext = {
  today: string;
  schedule?: Slot[];
  log?: unknown[];
  planId?: string;
  tourWeek?: string;
  history?: boolean;
};
export type AthleteTranscript = { text: string; state: 'listening' | 'processing' | 'complete' | 'unavailable' };
type Handlers = {
  status: (value: string) => void;
  caption: (value: string) => void;
  transcript: (value: AthleteTranscript) => void;
  proposal: (value: Draft) => void;
  failed: (message: string) => void;
};

// WebRTC 124's event-target-shim/index declaration isn't exported under Metro resolution.
function listen(target: object, type: string, handler: (event: { data?: unknown }) => void) {
  (target as { addEventListener(name: string, fn: typeof handler): void }).addEventListener(type, handler);
}

export function connectCoach(context: CallContext, handlers: Handlers) {
  let closed = false;
  let mic: import('react-native-webrtc').MediaStream | undefined;
  let pc: import('react-native-webrtc').RTCPeerConnection | undefined;
  let muted = false;
  const controller = new AbortController();
  const deadline = setTimeout(() => fail('Connection timed out. Check your connection and retry.'), 40000);
  const limit = setTimeout(() => fail('The 15-minute call has ended. You can start another call.'), 900000);
  function close() {
    if (closed) return;
    closed = true;
    controller.abort();
    clearTimeout(deadline);
    clearTimeout(limit);
    mic?.getTracks().forEach((track) => track.stop());
    mic?.release();
    pc?.close();
  }
  function fail(message: string) {
    if (closed) return;
    close();
    handlers.failed(message);
  }
  async function start() {
    // Load lazily so manual onboarding remains usable in builds without native RTC.
    const { mediaDevices, RTCPeerConnection } = await import('react-native-webrtc');
    if (closed) return;
    handlers.status('Allow microphone access');
    const stream = await mediaDevices.getUserMedia({ audio: true, video: false });
    if (closed) {
      stream.release();
      return;
    }
    mic = stream;
    handlers.status('Connecting…');
    const peer = new RTCPeerConnection({ iceServers: [] });
    pc = peer;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !muted;
      peer.addTrack(track, stream);
    }
    const channel = peer.createDataChannel('oai-events');
    const send = (event: object) => channel.send(JSON.stringify(event));
    const respond = () => send({ type: 'response.create' });
    listen(channel, 'open', () => {
      if (closed) return;
      clearTimeout(deadline);
      handlers.status('Connected');
      send({
        type: 'response.create',
        response: context.tourWeek ? {} : { instructions: openingInstructions(Boolean(context.schedule)) },
      });
    });
    listen(channel, 'close', () => fail('Call disconnected.'));
    listen(peer, 'connectionstatechange', () => {
      if (peer.connectionState === 'failed') fail('The connection dropped. Try again.');
    });
    let words = '';
    // Transcription runs independently of Pip's response. Only display the latest
    // utterance; older completion events can arrive after a newer turn begins.
    let athleteItem: string | undefined;
    let athlete: AthleteTranscript = { text: '', state: 'listening' };
    function updateAthlete(value: AthleteTranscript) {
      athlete = value;
      handlers.transcript(value);
    }
    listen(channel, 'message', (event) => {
      if (closed || typeof event.data !== 'string') return;
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'input_audio_buffer.speech_started') {
          handlers.status('Listening');
          handlers.caption('');
          athleteItem = typeof msg.item_id === 'string' ? msg.item_id : undefined;
          updateAthlete({ text: '', state: 'listening' });
        }
        if (msg.type === 'input_audio_buffer.speech_stopped') {
          handlers.status('Thinking…');
          if (athleteItem && msg.item_id === athleteItem && athlete.state === 'listening')
            updateAthlete({ ...athlete, state: 'processing' });
        }
        if (athleteItem && msg.item_id === athleteItem && msg.content_index === 0) {
          if (msg.type === 'conversation.item.input_audio_transcription.delta' &&
              typeof msg.delta === 'string' &&
              (athlete.state === 'listening' || athlete.state === 'processing'))
            updateAthlete({ text: athlete.text + msg.delta, state: 'processing' });
          if (msg.type === 'conversation.item.input_audio_transcription.completed' &&
              typeof msg.transcript === 'string')
            updateAthlete({ text: msg.transcript.trim(), state: 'complete' });
          if (msg.type === 'conversation.item.input_audio_transcription.failed' &&
              athlete.state !== 'complete')
            updateAthlete({ ...athlete, state: 'unavailable' });
        }
        if (msg.type === 'response.created') words = '';
        if (msg.type === 'response.output_audio_transcript.delta') {
          handlers.status('Coach speaking');
          words += msg.delta;
          handlers.caption(words);
        }
        if (msg.type === 'output_audio_buffer.started') handlers.status('Coach speaking');
        if (msg.type === 'output_audio_buffer.stopped' || msg.type === 'output_audio_buffer.cleared')
          handlers.status('Listening');
        if (msg.type === 'error') return fail('The call encountered an error. Try again.');
        if (msg.type !== 'response.done') return;
        if (msg.response.status === 'failed') return fail('Coach unavailable. Try again later.');
        if (msg.response.status !== 'completed') return;
        const call = msg.response.output.find((part: { type: string }) => part.type === 'function_call');
        if (!call) return;
        const draft = readDraft(call.name, call.arguments, context.today, context.schedule);
        if (draft) {
          close();
          handlers.proposal(draft);
        } else {
          send({
            type: 'conversation.item.create',
            item: {
              type: 'function_call_output',
              call_id: call.call_id,
              output: JSON.stringify({
                error:
                  'Draft invalid. Check required values, date, eligible slots and constraints. Ask the athlete for clarification.',
              }),
            },
          });
          respond();
        }
      } catch {
        fail('Could not read the proposal. Please try again.');
      }
    });
    const offer = await peer.createOffer({});
    if (closed) return;
    await peer.setLocalDescription(offer);
    if (closed) return;
    const res = await apiFetch('/api/voice-coach', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({ ...context, mode: context.schedule ? 'week' : 'intake', transcribe: true, sdp: offer.sdp }),
    });
    if (!res.ok)
      return fail((await res.json().catch(() => null))?.error || 'Voice is unavailable on this server.');
    const sdp = await res.text();
    if (!closed) await peer.setRemoteDescription({ type: 'answer', sdp });
  }
  void start().catch(() =>
    fail('Check microphone access, your connection and that this build supports voice.'),
  );
  return {
    close,
    mute(value: boolean) {
      muted = value;
      mic?.getAudioTracks().forEach((track) => {
        track.enabled = !value;
      });
    },
  };
}
