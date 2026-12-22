type LngLat = [number, number];

const FACTOR = 1e5;
const TOLERANCE_M = 2;
const M_PER_DEG = 111_320;

// google polyline, lat first
export const polyline = {
  encode(points: readonly LngLat[]): string {
    let text = '';
    let [lat0, lng0] = [0, 0];
    for (const [lng, lat] of points) {
      const [y, x] = [Math.round(lat * FACTOR), Math.round(lng * FACTOR)];
      text += number(y - lat0) + number(x - lng0);
      [lat0, lng0] = [y, x];
    }
    return text;
  },

  decode(text: string): LngLat[] {
    const points: LngLat[] = [];
    let [i, lat, lng] = [0, 0, 0];
    const next = () => {
      let [shift, value, byte] = [0, 0, 0x20];
      while (byte >= 0x20 && i < text.length) {
        byte = text.charCodeAt(i++) - 63;
        value |= (byte & 0x1f) << shift;
        shift += 5;
      }
      return value & 1 ? ~(value >> 1) : value >> 1;
    };
    while (i < text.length) {
      lat += next();
      lng += next();
      points.push([lng / FACTOR, lat / FACTOR]);
    }
    return points;
  },

  // douglas-peucker
  simplify(points: readonly LngLat[]): LngLat[] {
    if (points.length < 3) return [...points];
    const kx = M_PER_DEG * Math.cos((points[0][1] * Math.PI) / 180);
    const xy = points.map(([lng, lat]) => [lng * kx, lat * M_PER_DEG] as const);
    const keep = points.map((_, i) => i === 0 || i === points.length - 1);
    const spans: [number, number][] = [[0, points.length - 1]];
    for (let span = spans.pop(); span; span = spans.pop()) {
      const [a, b] = span;
      const [ax, ay] = xy[a];
      const [dx, dy] = [xy[b][0] - ax, xy[b][1] - ay];
      const length = Math.hypot(dx, dy);
      let [far, at] = [0, -1];
      for (let i = a + 1; i < b; i++) {
        const [px, py] = [xy[i][0] - ax, xy[i][1] - ay];
        const off = length === 0 ? Math.hypot(px, py) : Math.abs(dx * py - dy * px) / length;
        if (off > far) [far, at] = [off, i];
      }
      if (far <= TOLERANCE_M) continue;
      keep[at] = true;
      spans.push([a, at], [at, b]);
    }
    return points.filter((_, i) => keep[i]);
  },
};

function number(delta: number): string {
  let value = delta < 0 ? ~(delta << 1) : delta << 1;
  let text = '';
  while (value >= 0x20) {
    text += String.fromCharCode((0x20 | (value & 0x1f)) + 63);
    value >>= 5;
  }
  return text + String.fromCharCode(value + 63);
}
