import React, { memo, useEffect, useRef, useState } from 'react';
import { View, Text, Pressable, Image, StyleSheet, Animated, AccessibilityInfo } from 'react-native';
import Svg, { Path, Circle, Defs, LinearGradient, Stop, Rect } from 'react-native-svg';
import { LinearGradient as Shade } from 'expo-linear-gradient';
import { normalizeSport } from '../utils/training';
const palettes: Record<string, string[]> = {
  Swim: ['#092735', '#18576a', '#91d8e4'],
  Bike: ['#181b2b', '#484365', '#c1b7e5'],
  Run: ['#281e1d', '#764739', '#efb998'],
  Rest: ['#111c2a', '#314e6a', '#a3c0d9'],
};
export const sportColor: Record<string, string> = {
  Swim: '#539cad',
  Bike: '#887ab3',
  Run: '#ca8766',
  Strength: '#638c78',
  Brick: '#897398',
  Session: '#7c8fa4',
};
// Relative focal points keep the athlete in view on narrow cards and square thumbnails.
const photos = {
  Swim: { source: require('../../assets/nordic/swim.jpg'), x: 0.81, y: 0.45 },
  Run: { source: require('../../assets/nordic/run.jpg'), x: 0.87, y: 0.48 },
  Bike: { source: require('../../assets/nordic/bike.jpg'), x: 0.84, y: 0.54 },
  Strength: { source: require('../../assets/nordic/strength.jpg'), x: 0.72, y: 0.54 },
};

function WorkoutPhoto({ photo, small }: { photo: (typeof photos)[keyof typeof photos]; small?: boolean }) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const ratio = 756 / 498;
  const width = Math.max(size.width, size.height * ratio) * (small ? 1.65 : 1);
  const height = width / ratio;
  const left = Math.max(
    size.width - width,
    Math.min(0, size.width * (small ? 0.5 : photo.x) - width * photo.x),
  );
  const top = Math.max(size.height - height, Math.min(0, size.height / 2 - height * photo.y));
  return (
    <View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: '#192326' }]}
      onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
    >
      <Image
        accessible={false}
        source={photo.source}
        fadeDuration={0}
        resizeMode="cover"
        style={width ? { position: 'absolute', width, height, left, top } : StyleSheet.absoluteFill}
      />
      {!small && (
        <Shade
          style={StyleSheet.absoluteFill}
          colors={['#09111288', '#09111212']}
          start={{ x: 0, y: 0.6 }}
          end={{ x: 0.95, y: 0.4 }}
        />
      )}
    </View>
  );
}

const cache = new Map<string, string[]>();
function waves(s: string, i: number, small: boolean, tall: boolean) {
  const key = [s, i, small, tall].join();
  if (cache.has(key)) return cache.get(key)!;
  const lines = Array.from({ length: small ? 5 : 19 }, (_, j) => {
    let path = '';
    for (let x = 0; x <= 360; x += small ? 12 : 4) {
      const t = x / 360;
      let y = 0.55 + i * 0.12 - 0.21 * t + 0.067 * Math.sin(t * 6 + i * 2) + 0.025 * Math.sin(t * 12 - i * 4);
      if (s === 'Swim') y = 0.63 + i * 0.115 - 0.26 * t + 0.085 * Math.sin(t * 8 + i * 1.6 + j * 0.025);
      if (s === 'Bike')
        y = 0.71 + i * 0.093 - 0.39 * t + 0.053 * Math.sin(t * 9 + i * 1.8) + 0.018 * Math.sin(t * 23 - i);
      if (tall)
        y =
          0.355 +
          i * 0.058 -
          0.06 * t +
          0.037 * Math.sin(t * 5 + i * 1.4) +
          0.017 * Math.sin(t * 13 + i * 2) +
          0.006 * Math.cos(t * 23 + i);
      path +=
        (x ? 'L' : 'M') +
        x +
        ' ' +
        (220 * (y + j * (tall ? 0.004 : small ? 0.025 : 0.011) * (1 + 0.28 * Math.cos(t * 6 + i)))).toFixed(
          2,
        );
    }
    return path;
  });
  cache.set(key, lines);
  return lines;
}
const Landscape = memo(function Landscape({
  sport = 'Rest',
  small = false,
  tall = false,
}: {
  sport?: string;
  small?: boolean;
  tall?: boolean;
}) {
  const s = normalizeSport(sport),
    [dark, mid, light] = palettes[s] || palettes.Rest;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width="100%" height="100%" viewBox="0 0 360 220" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="sky" x1="0%" y1="100%" x2={tall ? '0%' : '95%'} y2="0%">
            <Stop offset="0" stopColor={dark} />
            <Stop offset={tall ? '.61' : '.65'} stopColor={tall ? '#d6cabc' : mid} />
            <Stop offset={tall ? '.83' : '1'} stopColor={tall ? '#607c96' : light} />
            <Stop offset="1" stopColor={tall ? '#192c43' : light} />
          </LinearGradient>
        </Defs>
        <Rect width="360" height="220" fill="url(#sky)" />
        {s === 'Rest' && !small && !tall ? <Circle cx={286} cy={67} r={12} fill="#f5f4ed" /> : null}
        {Array.from({ length: tall ? 7 : 4 }, (_, i) => {
          const lines = waves(s, i, small, tall);
          return (
            <React.Fragment key={i}>
              <Path
                d={lines[0] + 'L360 225H0Z'}
                fill={
                  tall
                    ? ['#7d91a6', '#627d97', '#4c6783', '#385775', '#29465f', '#1a344f', '#11253b'][i]
                    : i
                      ? dark
                      : mid
                }
                opacity={tall ? 1 : 0.66 + i * 0.09}
              />
              <Path
                d={lines.join('')}
                fill="none"
                stroke={light}
                strokeWidth={small ? 1.5 : tall ? 0.22 : 0.58}
                opacity={tall ? 0.22 : 0.33}
              />
            </React.Fragment>
          );
        })}
      </Svg>
      {tall ? (
        <View
          style={{
            position: 'absolute',
            left: '68%',
            top: '24%',
            width: 46,
            height: 46,
            borderRadius: 23,
            backgroundColor: '#f6eada',
          }}
        />
      ) : null}
      <Shade
        style={StyleSheet.absoluteFill}
        colors={tall ? ['transparent', '#0c1825f9'] : [dark + 'c7', dark + '10']}
        start={tall ? { x: 0, y: 0.36 } : { x: 0, y: 0.7 }}
        end={tall ? { x: 0, y: 0.83 } : { x: 0.94, y: 0.27 }}
      />
    </View>
  );
});
export function Art({
  sport,
  small,
  tall,
  motion,
}: {
  sport?: string;
  small?: boolean;
  tall?: boolean;
  motion?: boolean;
}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!motion) return;
    const a = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 8000, useNativeDriver: true }),
        Animated.timing(v, { toValue: 0, duration: 8000, useNativeDriver: true }),
      ]),
    );
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => {
      if (!r && live) a.start();
    });
    return () => {
      live = false;
      a.stop();
    };
  }, [motion, v]);
  const key = normalizeSport(sport);
  if (!motion && !tall && key in photos) {
    return <WorkoutPhoto photo={photos[key as keyof typeof photos]} small={small} />;
  }
  const image = <Landscape sport={sport} small={small} tall={tall} />;
  return motion ? (
    <Animated.View
      pointerEvents="none"
      style={{
        ...StyleSheet.absoluteFillObject,
        left: -40,
        right: -40,
        transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [-34, 34] }) }],
      }}
    >
      {image}
    </Animated.View>
  ) : (
    image
  );
}
export function Thumb({ sport }: { sport: string }) {
  return (
    <View style={{ width: 51, height: 51, borderRadius: 14, overflow: 'hidden' }}>
      <Art sport={sport} small />
    </View>
  );
}
export function Button({
  label,
  press,
  white = false,
  disabled = false,
  color,
}: {
  label: string;
  press: () => void;
  white?: boolean;
  disabled?: boolean;
  color?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={press}
      style={({ pressed }) => ({
        minHeight: 50,
        padding: 12,
        justifyContent: 'center',
        alignItems: 'center',
        borderRadius: 28,
        opacity: pressed || disabled ? 0.55 : 1,
        backgroundColor: color || (white ? 'white' : '#191b20'),
      })}
    >
      <Text
        style={{ fontSize: 15, fontWeight: '600', letterSpacing: -0.25, color: white ? '#171a20' : 'white' }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
