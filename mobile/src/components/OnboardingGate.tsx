import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, DeviceEventEmitter, Pressable, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { colors } from '../design/theme';
import { PlanScreen } from '../screens/PlanScreen';

type Props = {
  children: React.ReactNode;
  onPlanCreated?: () => void;
};

function CheckingPlanScreen() {
  return (
    <View style={styles.loading}>
      <Text style={{ fontSize: 23, fontWeight: '700', letterSpacing: -1.1, marginBottom: 18 }}>TrainGPT</Text>
      <ActivityIndicator />
      <Text style={styles.loadingText}>Checking your training plan...</Text>
    </View>
  );
}

export function OnboardingGate({ children, onPlanCreated }: Props) {
  const { user } = useAuth();
  const [checkingPlan, setCheckingPlan] = useState(true);
  const [failed, fail] = useState(false);
  const [replacing, setReplacing] = useState(false);
  const [hasPlan, setHasPlan] = useState(false);

  const checkForPlan = useCallback(async () => {
    if (!user?.id) return;
    setCheckingPlan(true);
    fail(false);

    const { count, error } = await supabase
      .from('sessions')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id);

    if (error) {
      console.error('[OnboardingGate] plan check failed', error);
      fail(true);
    } else {
      setHasPlan((count ?? 0) > 0);
    }

    setCheckingPlan(false);
  }, [user?.id]);

  useEffect(() => {
    checkForPlan();
    const sub = DeviceEventEmitter.addListener('trainingPlanCleared', checkForPlan);
    const start = DeviceEventEmitter.addListener('startNewPlan', () => setReplacing(true));
    return () => { sub.remove(); start.remove(); };
  }, [checkForPlan]);

  const handlePlanCreated = useCallback(() => {
    setReplacing(false);
    onPlanCreated?.();
    setHasPlan(true);
  }, [onPlanCreated]);

  if (checkingPlan) return <CheckingPlanScreen />;
  if (failed)
    return (
      <View style={styles.loading}>
        <Text>Unable to check your training plan.</Text>
        <Pressable style={{ padding: 24 }} onPress={checkForPlan}>
          <Text>Try again</Text>
        </Pressable>
      </View>
    );
  if (replacing && hasPlan) return <PlanScreen onCancel={() => setReplacing(false)} onPlanCreated={handlePlanCreated} />;
  if (!hasPlan) return <PlanScreen onPlanCreated={handlePlanCreated} />;
  return <>{children}</>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  loadingMark: { width: 54, height: 54, borderRadius: 18, backgroundColor: colors.ink, marginBottom: 18 },
  loadingText: { marginTop: 12, color: colors.muted, fontWeight: '400' },
});
