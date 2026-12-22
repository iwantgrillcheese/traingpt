import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { parseDate, normalizeSport, getCompletionStatus } from '../utils/training';
import type { SessionRow, CompletedSessionRow } from '../types';
const storage = (id: string) => 'training-reminders:' + id;
export async function preference(id: string) {
  return (await AsyncStorage.getItem(storage(id))) || '';
}
let pending = Promise.resolve();
export function updateReminders(
  id: string,
  sessions: SessionRow[],
  done: CompletedSessionRow[],
  time?: string,
) {
  const work = async () => {
    const value = time ?? (await preference(id));
    if (time === undefined && !value) return;
    if (value && time && !(await Notifications.requestPermissionsAsync()).granted)
      throw Error('Enable notifications in iOS Settings.');
    const prefix = 'training:' + id + ':';
    const dates = new Set(
      sessions
        .filter(
          (s) => !s.training_paused && normalizeSport(s.sport) !== 'Rest' && !getCompletionStatus(s, done),
        )
        .map((s) => s.date),
    );
    const [h, m] = value.split(':').map(Number);
    const wanted = new Map<string, Date>();
    if (value)
      for (const d of [...dates].sort()) {
        const when = parseDate(d);
        when.setHours(h, m, 0, 0);
        if (when.getTime() > Date.now() && wanted.size < 50) wanted.set(prefix + when.getTime(), when);
      }
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const { identifier } of scheduled) {
      if (!identifier.startsWith(prefix)) continue;
      if (!wanted.delete(identifier)) await Notifications.cancelScheduledNotificationAsync(identifier);
    }
    for (const [identifier, date] of wanted) {
      await Notifications.scheduleNotificationAsync({
        identifier,
        content: {
          title: 'TrainGPT',
          body: 'You have training scheduled today. Tap to review your workout.',
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date },
      });
    }
    if (time !== undefined) await AsyncStorage.setItem(storage(id), time);
  };
  pending = pending.catch(() => {}).then(work);
  return pending;
}
