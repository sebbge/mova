// lucide, 24 unit viewBox
export function strokeIcon(ctx: CanvasRenderingContext2D, svg: string, x: number, y: number, side: number, width = 2) {
  const scale = side / 24;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const m of svg.matchAll(/ d="([^"]+)"/g)) ctx.stroke(new Path2D(m[1]));
  ctx.restore();
}

export function iconImage(svg: string, color: string, size: number, width = 2): ImageData | null {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.strokeStyle = color;
  strokeIcon(ctx, svg, 0, 0, size, width);
  return ctx.getImageData(0, 0, size, size);
}
