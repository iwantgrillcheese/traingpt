import { useMetricPace } from './RunPace';
import { useAuth } from '../auth/AuthProvider';
import { useEffect, useState, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator, Platform } from 'react-native';
import MapView, { Marker, Polyline, type LatLng } from 'react-native-maps';
import { apiFetch } from '../lib/api';
import { sportOf, activityDay } from '../utils/history';
import { decodeRouteCoordinates } from '../utils/route';
import { cleanTitle, formatDay } from '../utils/training';
import type { StravaActivityRow as Activity, SessionRow } from '../types';
import { ui, C, Track } from './TrainingUI';
function Route({ activity: a }: { activity: Activity }) {
  const [points, setPoints] = useState<LatLng[]>([]),
    [message, setMessage] = useState(''),
    [large, expand] = useState(false),
    [retry, attempt] = useState(0);
  const ref = useRef<MapView>(null);
  useEffect(() => {
    let active = true;
    const controller = new AbortController(),
      timeout = setTimeout(() => controller.abort(), 18000);
    setPoints([]);
    setMessage('');
    async function fetchRoute() {
      try {
        const response = await apiFetch(
          '/api/strava/activity-route?id=' + encodeURIComponent(String(a.strava_id)),
          { signal: controller.signal },
        );
        if (!response.ok) throw Error();
        const result = await response.json();
        const coords = typeof result.polyline === 'string' ? decodeRouteCoordinates(result.polyline) : null;
        if (!active) return;
        if (coords)
          setPoints(coords.map(([latitude, lng]) => ({ latitude, longitude: ((lng + 540) % 360) - 180 })));
        else setMessage('No GPS route recorded.');
      } catch {
        if (active) setMessage('Route unavailable. Tap to retry.');
      } finally {
        clearTimeout(timeout);
      }
    }
    if (a.strava_id && !a.trainer && !a.manual) fetchRoute();
    else {
      clearTimeout(timeout);
      setMessage('No GPS route recorded.');
    }
    return () => {
      active = false;
      clearTimeout(timeout);
      controller.abort();
    };
  }, [a.strava_id, a.trainer, a.manual, retry]);
  const fit = () =>
    ref.current?.fitToCoordinates(points, {
      edgePadding: { top: 26, bottom: 28, left: 26, right: 26 },
      animated: false,
    });
  if (message)
    return (
      <Pressable disabled={!message.includes('retry')} onPress={() => attempt((v) => v + 1)}>
        <Text style={ui.meta}>{message}</Text>
      </Pressable>
    );
  if (!points.length) return <ActivityIndicator />;
  return (
    <View style={{ gap: 8 }}>
      <View style={{ height: large ? 475 : 215, borderRadius: 18, overflow: 'hidden' }}>
        <MapView
          ref={ref}
          style={StyleSheet.absoluteFill}
          onMapReady={fit}
          onLayout={fit}
          initialRegion={{ ...points[0], latitudeDelta: 0.1, longitudeDelta: 0.1 }}
          rotateEnabled={false}
          pitchEnabled={false}
          userInterfaceStyle="light"
        >
          <Polyline coordinates={points} strokeColor="#fff" strokeWidth={7} />
          <Polyline coordinates={points} strokeColor="#fc4c02" strokeWidth={4} />
          {[points[0], points[points.length - 1]].map((p, i) => (
            <Marker
              key={i}
              coordinate={p}
              title={i ? 'Finish' : 'Start'}
              centerOffset={{ x: 0, y: 0 }}
              anchor={{ x: 0.5, y: 0.5 }}
            >
              <View
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: 7,
                  borderColor: 'white',
                  borderWidth: 2,
                  backgroundColor: i ? '#fc4c02' : '#22a06b',
                }}
              />
            </Marker>
          ))}
        </MapView>
      </View>
      <View style={ui.spread}>
        <Pressable hitSlop={8} onPress={fit}>
          <Text style={ui.tag}>Fit route</Text>
        </Pressable>
        <Pressable hitSlop={8} onPress={() => expand(!large)}>
          <Text style={ui.tag}>{large ? 'Collapse map' : 'Expand map'}</Text>
        </Pressable>
      </View>
    </View>
  );
}
function clock(n: number) {
  return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
}
export function ActivityReview({ activity: a, session: x }: { activity: Activity; session?: SessionRow }) {
  const paceKm = useMetricPace();
  const km = useAuth().user?.user_metadata?.distance_unit === 'km';
  const sport = sportOf(a),
    bike = sport === 'Bike',
    swim = sport === 'Swim',
    run = sport === 'Run',
    sec = a.moving_time || 0,
    dist = a.distance || 0,
    actual = sec / 60,
    plan = x?.duration || 0;
  const metrics: string[][] = [];
  if (sec > 0) metrics.push(['Moving time', clock(sec) + ' min']);
  if (dist > 0)
    metrics.push([
      'Distance',
      swim ? Math.round(dist) + ' m' : (dist / (km ? 1000 : 1609.344)).toFixed(2) + (km ? ' km' : ' mi'),
    ]);
  if ((swim || run) && sec && dist)
    metrics.push([
      'Average pace',
      clock(Math.round((sec * (swim ? 100 : paceKm ? 1000 : 1609.344)) / dist)) +
        (swim ? ' /100m' : paceKm ? ' /km' : ' /mi'),
    ]);
  if (bike && a.average_watts) metrics.push(['Average power', Math.round(a.average_watts) + ' W']);
  if (a.average_heartrate) metrics.push(['Avg heart rate', Math.round(a.average_heartrate) + ' bpm']);
  if (bike && a.weighted_average_watts)
    metrics.push(['Weighted power', Math.round(a.weighted_average_watts) + ' W']);
  else if (a.max_heartrate) metrics.push(['Max heart rate', Math.round(a.max_heartrate) + ' bpm']);
  if (!swim && a.total_elevation_gain != null)
    metrics.push([
      'Elevation gain',
      km ? Math.round(a.total_elevation_gain) + ' m' : Math.round(a.total_elevation_gain * 3.28084) + ' ft',
    ]);
  const delta = Math.round(actual - plan),
    target = (x?.details || '').match(/(\d{2,3})\s*[–-]\s*(\d{2,3})\s*(?:W\b|watts)/i);
  return (
    <View style={{ gap: 14 }}>
      <Text style={[ui.label, { color: C.orange }]}>Strava · {formatDay(activityDay(a))}</Text>
      <Text style={[ui.head, { fontSize: 27 }]}>{x ? cleanTitle(x.title) : a.name || sport}</Text>
      {(bike || run) && Platform.OS === 'ios' ? <Route key={String(a.strava_id)} activity={a} /> : null}
      <View style={[ui.dark, { flexDirection: 'row', flexWrap: 'wrap', gap: 0, padding: 10 }]}>
        {metrics.map(([k, v]) => (
          <View key={k} style={{ width: '50%', padding: 9 }}>
            <Text style={ui.hint}>{k}</Text>
            <Text style={[ui.num, ui.white]}>{v}</Text>
          </View>
        ))}
        {!metrics.length ? <Text style={ui.hint}>Activity details unavailable</Text> : null}
      </View>
      {plan > 0 && actual > 0 ? (
        <>
          <View style={ui.box}>
            <View style={ui.spread}>
              <Text style={ui.label}>Planned vs. actual</Text>
              <Text style={ui.tag}>{delta ? (delta > 0 ? '+' : '') + delta + ' min' : 'On time'}</Text>
            </View>
            {['Planned', 'Actual'].map((k, i) => (
              <View key={k} style={{ gap: 6 }}>
                <View style={ui.spread}>
                  <Text style={ui.meta}>{k}</Text>
                  <Text style={ui.label}>{i ? clock(sec) : plan} min</Text>
                </View>
                <Track
                  ratio={(i ? actual : plan) / Math.max(plan, actual)}
                  color={i ? C.violet : '#bdbdc8'}
                />
              </View>
            ))}
          </View>
          <View style={[ui.box, { backgroundColor: C.soft }]}>
            <Text style={ui.label}>
              {delta
                ? Math.abs(delta) + ' min ' + (delta > 0 ? 'longer' : 'shorter') + ' than planned'
                : 'Within a minute of plan'}
            </Text>
            {bike && !!a.average_watts && target ? (
              <Text style={ui.meta}>
                Ride average {Math.round(a.average_watts)} W · Workout target {target[1]}–{target[2]} W. The
                average includes recovery time.
              </Text>
            ) : null}
          </View>
        </>
      ) : null}
    </View>
  );
}
