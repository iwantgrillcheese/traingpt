import { useState } from 'react';
import { View, Text, Pressable, Alert } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { supabase } from '../lib/supabase';
import { metricPace } from '../utils/pace';
import { ui, C } from './TrainingUI';

export function useMetricPace() {
  return metricPace(useAuth().user?.user_metadata);
}
export function RunPace() {
  const km = useMetricPace();
  const [saving, setSaving] = useState(false);
  async function choose(metric: boolean) {
    if (saving || metric === km) return;
    setSaving(true);
    try {
      const result = await supabase.auth.updateUser({ data: { run_pace_unit: metric ? 'km' : 'mi' } });
      if (result.error) throw result.error;
    } catch {
      Alert.alert('Couldn’t save run pace', 'Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  }
  return (
    <View style={ui.spread}>
      <Text style={ui.label}>Run pace</Text>
      <View
        style={{
          flexDirection: 'row',
          borderRadius: 15,
          padding: 3,
          backgroundColor: C.soft,
          opacity: saving ? 0.65 : 1,
        }}
      >
        {[false, true].map((metric) => (
          <Pressable
            key={String(metric)}
            accessibilityRole="button"
            accessibilityState={{ selected: metric === km, disabled: saving }}
            disabled={saving}
            onPress={() => choose(metric)}
            style={{
              paddingHorizontal: 14,
              minHeight: 40,
              justifyContent: 'center',
              borderRadius: 12,
              backgroundColor: metric === km ? C.ink : 'transparent',
            }}
          >
            <Text style={[ui.meta, { fontWeight: '500', color: metric === km ? 'white' : C.ink }]}>
              {metric ? 'min/km' : 'min/mi'}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
