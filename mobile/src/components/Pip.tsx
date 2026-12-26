import { useState, useEffect } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { pip, type Pose } from '../utils/pip';

export function Pip({ pose, size, animate = false }: { pose: Pose; size: number; animate?: boolean }) {
  const [frame, tick] = useState(0);
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    if (!animate) return;
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, [animate]);
  useEffect(() => {
    if (!animate || reduce) return;
    const timer = setInterval(() => tick((n) => (n + 1) % 48), 100);
    return () => clearInterval(timer);
  }, [animate, reduce]);
  return (
    <View style={{ alignSelf: 'center' }} accessible={false} pointerEvents="none">
      <SvgXml xml={pip(pose, reduce ? 0 : frame)} width={size} height={(size * 210) / 220} />
    </View>
  );
}
