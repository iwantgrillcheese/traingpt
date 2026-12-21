// Google/Strava encoded polylines use latitude/longitude deltas at 1e5 precision.
export type RouteCoordinate = readonly [latitude: number, longitude: number];

export function decodeRouteCoordinates(encoded: string): RouteCoordinate[] | null {
  if (!encoded || encoded.length > 100000) return null;

  let index = 0;
  let latitude = 0;
  let longitude = 0;
  const points: RouteCoordinate[] = [];

  const read = () => {
    let value = 0;
    let shift = 0;
    let byte = 0;
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid polyline');
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) throw new Error('Invalid polyline');
      value |= (byte & 31) << shift;
      shift += 5;
    } while (byte >= 32);
    return value & 1 ? ~(value >> 1) : value >> 1;
  };

  try {
    while (index < encoded.length) {
      latitude += read();
      longitude += read();
      if (Math.abs(latitude / 1e5) > 90 || Math.abs(longitude / 1e5) > 180) return null;

      // Unwrap the date line so both Leaflet and our SVG fit the shorter path.
      let lng = longitude / 1e5;
      const previousLng = points[points.length - 1]?.[1];
      if (previousLng !== undefined) lng += 360 * Math.round((previousLng - lng) / 360);
      points.push([latitude / 1e5, lng]);
    }
  } catch {
    return null;
  }

  if (points.length < 2 || points.every(point => point[0] === points[0][0] && point[1] === points[0][1])) return null;
  return points;
}

