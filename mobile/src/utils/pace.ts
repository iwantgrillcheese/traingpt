export function metricPace(meta?: Record<string, unknown>) {
  return (meta?.run_pace_unit ?? meta?.distance_unit) === 'km';
}

// Always convert from the saved prescription, never from a rounded display value.
export function runPaces(text: string, km: boolean) {
  const token = '(\\d{1,2}):([0-5]\\d)';
  const unit = '\\s*(?:min(?:utes?)?\\s*)?(?:/|per\\s+)(?:\\s*)(km|kilomet(?:er|re)s?|mi(?:les?)?)\\b';
  const pattern = new RegExp('(^|[^\\d:])(?:' + token + '\\s*(?:[-–—]|to)\\s*)?' + token + unit, 'gi');
  return text.replace(pattern, (original, prefix, m1, s1, m2, s2, u: string) => {
    const fromKm = u.toLowerCase().startsWith('k');
    if (km === fromKm) return original;
    const convert = (m: string, s: string) => {
      const seconds = Math.round((Number(m) * 60 + Number(s)) * (km ? 1 / 1.609344 : 1.609344));
      return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    };
    return prefix + (m1 ? convert(m1, s1) + '–' : '') + convert(m2, s2) + (km ? '/km' : '/mi');
  });
}
