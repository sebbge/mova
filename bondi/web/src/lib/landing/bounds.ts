// [x0, y0, x1, y1]
export function bounds(path: string): [number, number, number, number] {
  const n = path.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  const xs = n.filter((_, i) => i % 2 === 0);
  const ys = n.filter((_, i) => i % 2 === 1);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
