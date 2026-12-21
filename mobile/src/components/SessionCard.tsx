import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../design/theme';
import type { CompletedSessionRow, SessionRow, StravaActivityRow } from '../types';
import { cleanTitle, formatDay, formatMinutes, getCompletionStatus, normalizeSport } from '../utils/training';
import { getSessionPoints, getSessionPriority } from '../utils/sessionPoints';
import { sessionHasSameDayStravaMatch } from '../utils/stravaMatching';

type Props = {
  session: SessionRow;
  completed?: CompletedSessionRow[];
  stravaActivities?: StravaActivityRow[];
  onPress?: () => void;
  hideDate?: boolean;
};

function statusLabel(status: string | null, viaStrava: boolean) {
  if (status === 'done') return viaStrava ? 'Via Strava' : 'Completed';
  if (status === 'skipped') return 'Skipped';
  return 'Planned';
}

function priorityLabel(priority: string) {
  if (priority === 'key') return 'Key session';
  if (priority === 'light') return 'Light';
  return 'Base';
}

export function SessionCard({ session, completed = [], stravaActivities = [], onPress, hideDate = false }: Props) {
  const status = getCompletionStatus(session, completed);
  const duration = formatMinutes(session.duration);
  const sport = normalizeSport(session.sport);
  const isCompleted = status === 'done';
  const viaStrava = isCompleted && sessionHasSameDayStravaMatch(session, stravaActivities);
  const points = getSessionPoints(session);
  const priority = getSessionPriority(session);

  const state = session.training_paused && !isCompleted ? 'Paused' : statusLabel(status, viaStrava);
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      <View style={styles.icon}><SportIcon sport={sport} /></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.meta}>{[!hideDate && formatDay(session.date), sport, duration].filter(Boolean).join('  ·  ')}</Text>
        <Text style={styles.title} numberOfLines={2}>{cleanTitle(session.title)}</Text>
        <Text style={[styles.meta, isCompleted && { color: colors.success }]}>
          {[state !== 'Planned' && state, priority === 'key' && priorityLabel(priority), points > 0 && !session.training_paused && `${points} pts`].filter(Boolean).join('  ·  ') || state}
        </Text>
      </View>
      <MaterialCommunityIcons name={isCompleted ? 'check-circle' : 'chevron-right'} size={20} color={isCompleted ? colors.success : colors.muted} />
    </Pressable>
  );
}

const icons = { Swim: 'swim', Bike: 'bike', Run: 'run', Brick: 'layers-outline', Strength: 'dumbbell', Rest: 'weather-night', Session: 'pulse' } as const;

export function SportIcon({ sport, light }: { sport: string; light?: boolean }) {
  return <MaterialCommunityIcons name={icons[normalizeSport(sport)]} size={24} color={light ? colors.surface : colors.graphite} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  icon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted, borderRadius: 21 },
  meta: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  title: { color: colors.ink, fontSize: 17, fontWeight: '700', letterSpacing: -0.4 },
});
