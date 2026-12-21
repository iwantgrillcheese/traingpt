export const colors = {
  accent: '#2452ed',
  accentLight: '#80aaff',
  graphite: '#101116',
  onGraphite: '#cdd1db',
  background: '#f8f9fb',
  surface: '#ffffff',
  surfaceMuted: '#eeeff3',
  ink: '#101116',
  inkSoft: '#373c46',
  muted: '#596170',
  faint: '#646c7b',
  border: '#e2e4e9',
  borderStrong: '#cfd3dc',
  brand: '#2452ed',
  brandSoft: '#eef0f5',
  cream: '#f1f4fc',
  topography: '#b9c5df',

  success: '#214fe2',
  successSoft: '#eaf0ff',
  successMuted: '#f5f7ff',

  danger: '#be123c',
  dangerSoft: '#fff1f2',
  warning: '#854d0e',
  warningSoft: '#fff7ed',

  orange: '#f97316',
  blue: '#2563eb',
  blueSoft: '#eff6ff',
  purple: '#7c3aed',
  purpleSoft: '#f5f3ff',
  red: '#ef4444',
  redSoft: '#fef2f2',
} as const;

export const radius = {
  // Use two visual radii across the app: cards and pills. The legacy aliases
  // intentionally map back to those two values to avoid a noisy UI system.
  card: 18,
  pill: 999,
  sm: 18,
  md: 18,
  lg: 18,
  xl: 18,
  xxl: 18,
} as const;

export const spacing = {
  pageX: 20,
  pageTop: 72,
  pageBottom: 44,
} as const;

export const shadow = {
  card: {
    shadowColor: '#18181b',
    shadowOpacity: 0.025,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 2,
  },
  hero: {
    shadowColor: '#18181b',
    shadowOpacity: 0.1,
    shadowRadius: 26,
    shadowOffset: { width: 0, height: 14 },
    elevation: 4,
  },
  floating: {
    shadowColor: '#18181b',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 12 },
    elevation: 10,
  },
} as const;

export const typography = {
  kicker: {
    fontSize: 11,
    fontWeight: '800' as const,
    letterSpacing: 1.4,
    textTransform: 'uppercase' as const,
  },
  title: {
    fontSize: 36,
    lineHeight: 38,
    fontWeight: '800' as const,
    letterSpacing: -1.5,
  },
  editorial: {
    fontSize: 38,
    lineHeight: 40,
    fontWeight: '800' as const,
    letterSpacing: -1.6,
  },
  body: {
    fontSize: 14,
    lineHeight: 22,
  },
} as const;

export const sportColors = {
  Swim: '#2563eb',
  Bike: '#f97316',
  Run: colors.success,
  Brick: '#7c3aed',
  Strength: '#6366f1',
  Rest: '#646c7b',
  Session: colors.ink,
} as const;

