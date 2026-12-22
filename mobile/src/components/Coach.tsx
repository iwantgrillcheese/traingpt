import { View, Text } from 'react-native';
import Svg, { Path, Circle, G } from 'react-native-svg';
import { ui } from './TrainingUI';

export function Coach({
  title,
  message,
  evening = false,
}: {
  title: string;
  message: string;
  evening?: boolean;
}) {
  return (
    <View style={{ flexDirection: 'row', gap: 13, alignItems: 'flex-start' }}>
      <Svg width={55} height={60} viewBox="0 0 82 90" accessible={false}>
        <G stroke="#1c2020" strokeWidth={3.2} strokeLinecap="round" strokeLinejoin="round" fill="#faf7ee">
          <Path d="M28 66l-2 12Q11 76 10 85Q21 88 30 85L31 78M51 68l2 10Q69 77 71 85Q59 88 49 85L49 79" />
          <Path
            fill="#b1dcf2"
            d="M15 36C16 9 36 2 52 9C71 18 64 32 74 50C84 74 56 73 35 72C8 73 0 60 9 47Z"
          />
          <Path fill="#ff5324" d="M13 34Q36 17 65 18L68 26Q39 24 12 43Q9 39 13 34Z" />
          {evening ? (
            <Path d="M33 40q4 6 8-1m11-3q4 5 7-1M45 47q2-3 4 0" />
          ) : (
            <>
              <Circle cx="37" cy="40" r="1.3" fill="#111" />
              <Circle cx="54" cy="36" r="1.3" fill="#111" />
              <Path d="M44 45q4 4 8-2" />
            </>
          )}
          <Path d="M18 53q-4 10 14 9M66 49q8 6-2 11" fill="none" />
          {evening ? (
            <Path d="M30 58q7-9 15 0q-8 10-15 0M45 58l5-1q7-10 14-2q-6 10-14 2M32 60q13 20 30-3" />
          ) : (
            <Path d="M33 56l23-5l4 19l-22 5zM40 55l6-2M40 61l10-2M42 66l6-1" />
          )}
        </G>
      </Svg>
      <View style={{ flex: 1, gap: 5 }}>
        <Text style={ui.label}>{title}</Text>
        <Text style={[ui.meta, { fontSize: 14, lineHeight: 21 }]}>{message}</Text>
      </View>
    </View>
  );
}
