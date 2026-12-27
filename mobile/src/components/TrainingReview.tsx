import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { C, ui } from './TrainingUI';
import { disciplines, levels, type Review, type Numbers } from '../utils/planReview';
type Props = {
  review: Review;
  update: (r: Review) => void;
  running: boolean;
  numbers: Numbers;
  edit: (v: Numbers) => void;
  history: boolean;
};
export function TrainingReview({ review: r, update, running, numbers, edit, history }: Props) {
  const [open, show] = useState(() => Object.values(r.levels).includes('returning') || Object.values(r.minutes).some(Boolean));
  const toggle = (label: string, selected: boolean, press: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={press}
      style={{
        paddingVertical: 12,
        paddingHorizontal: 10,
        backgroundColor: selected ? C.ink : C.soft,
        borderRadius: 12,
      }}
    >
      <Text style={[ui.label, { color: selected ? 'white' : C.ink }]}>{label}</Text>
    </Pressable>
  );
  const field = (label: string, key: 'pace' | 'ftp' | 'css') => (
    <View style={{ gap: 5 }}>
      <Text style={ui.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        style={ui.box}
        keyboardType="numbers-and-punctuation"
        placeholder="Optional"
        maxLength={8}
        value={numbers[key]}
        onChangeText={(v) => edit({ ...numbers, [key]: v })}
      />
    </View>
  );
  return (
    <View style={{ gap: 14 }}>
      <Text style={ui.title}>Your starting point</Text>
      <Text style={ui.meta}>
        {history
          ? 'Pip will use recent training where there’s enough history. Correct a sport below if needed.'
          : 'You can enter a typical week below. Leave unknown values blank.'}
      </Text>
      {disciplines.some((s) => (!running || s === 'run') && r.levels[s]) && (
        <Text style={ui.label}>
          {disciplines
            .filter((s) => (!running || s === 'run') && r.levels[s])
            .map((s) => s + ' · ' + r.levels[s])
            .join('   ')}
        </Text>
      )}
      {toggle(open ? 'Hide training details' : 'Adjust training by sport', open, () => show(!open))}
      {open &&
        disciplines
          .filter((s) => !running || s === 'run')
          .map((s) => (
            <View key={s} style={{ gap: 8 }}>
              <Text style={ui.label}>{s.toUpperCase()} · typical minutes per week</Text>
              <TextInput
                accessibilityLabel={s + ' weekly minutes'}
                value={r.minutes[s] || ''}
                placeholder="Last four weeks"
                style={ui.box}
                keyboardType="number-pad"
                maxLength={4}
                onChangeText={(v) => update({ ...r, minutes: { ...r.minutes, [s]: v } })}
              />
              <View style={[ui.row, { flexWrap: 'wrap' }]}>
                {levels.map((l) =>
                  toggle(l, r.levels[s] === l, () =>
                    update({ ...r, levels: { ...r.levels, [s]: r.levels[s] === l ? undefined : l } }),
                  ),
                )}
              </View>
            </View>
          ))}
      {!running && toggle('I can measure bike power', r.power, () => update({ ...r, power: !r.power }))}
      <Text style={ui.title}>Current targets</Text>
      <Text style={ui.meta}>
        Check any values from Settings or Pip. Clear outdated ones. Blank fields use recent confirmed tests
        when available, otherwise effort.
      </Text>
      {!running && field('Bike FTP · watts', 'ftp')}
      {field('Run threshold · M:SS per ' + numbers.unit, 'pace')}
      <View style={ui.row}>
        {(['km', 'mi'] as const).map((unit) =>
          toggle(unit, numbers.unit === unit, () => {
            if (numbers.unit !== unit) edit({ ...numbers, unit, pace: '' });
          }),
        )}
      </View>
      {!running && field('Swim CSS · M:SS per 100 m', 'css')}
      <Text style={ui.title}>Training restrictions</Text>
      <Text style={ui.meta}>Is there any activity you need to avoid for health or injury reasons?</Text>
      <View style={[ui.row, { flexWrap: 'wrap' }]}>
        {toggle('No restrictions', r.safety === 'clear', () => update({ ...r, safety: 'clear' }))}
        {toggle('Yes or unsure', r.safety === 'hold', () => update({ ...r, safety: 'hold' }))}
      </View>
      {r.safety === 'hold' && (
        <Text style={ui.label}>We’ll hold off on creating a plan until your restrictions are resolved.</Text>
      )}
    </View>
  );
}
