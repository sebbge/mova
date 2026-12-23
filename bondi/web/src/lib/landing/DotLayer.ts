import type {Bounds, RegionBus} from '~/lib/api/types';
import {still} from '~/lib/ui/motion';

type Spot = [x: number, y: number]; // [0..1]

interface Dot {
  from: Spot;
  to: Spot;
  at: number; // ms
}

export class DotLayer {
  static readonly GLIDE_MS = 1_500;
  static readonly PING_MS = 1_700;
  static readonly PING_PX = 9;
  static readonly SPREAD_MS = 17_000;
  static readonly FRAME_MS = 32;
  static readonly MOVED = 0.0008;
  static readonly MAX_DPR = 2;

  readonly #context: CanvasRenderingContext2D;
  readonly #sprite = document.createElement('canvas');
  #dots = new Map<string, Dot>();
  #dpr = 1;
  #radius = 1;
  #ping = '';

  constructor(readonly canvas: HTMLCanvasElement) {
    this.#context = canvas.getContext('2d')!;
  }

  place(buses: RegionBus[], [[west, south], [east, north]]: Bounds) {
    const now = performance.now();
    const place = ({id, location: {lng, lat}}: RegionBus): [string, Dot] => {
      const to: Spot = [(lng - west) / (east - west), (north - lat) / (north - south)];
      const last = this.#dots.get(id);
      if (!last) return [id, {from: to, to, at: -Infinity}];
      const moved = Math.hypot(to[0] - last.to[0], to[1] - last.to[1]) > DotLayer.MOVED;
      return [id, moved ? {from: last.to, to, at: now + Math.random() * DotLayer.SPREAD_MS} : last];
    };
    this.#dots = new Map(buses.map(place));
    this.fit();
  }

  fit() {
    const {canvas} = this;
    this.#dpr = Math.min(devicePixelRatio, DotLayer.MAX_DPR);
    canvas.width = Math.round(canvas.clientWidth * this.#dpr);
    canvas.height = Math.round(canvas.clientHeight * this.#dpr);
    const gap = Math.sqrt((canvas.clientWidth * canvas.clientHeight) / this.#dots.size);
    this.#radius = Math.min(3, Math.max(0.95, gap / 20)) * this.#dpr;

    const style = getComputedStyle(canvas);
    const color = (name: string) => style.getPropertyValue(`--live-${name}`);
    this.#ping = color('ping');
    const sprite = this.#sprite;
    sprite.width = sprite.height = Math.ceil(this.#radius * 9);
    const c = sprite.getContext('2d')!;
    const disc = (radius: number, fill: string) => {
      c.beginPath();
      c.arc(sprite.width / 2, sprite.height / 2, radius, 0, 7);
      c.fillStyle = fill;
      c.fill();
    };
    disc(this.#radius + 0.9 * this.#dpr, color('ring'));
    c.shadowColor = color('glow');
    c.shadowBlur = this.#radius * 3;
    disc(this.#radius, color('dot'));
    this.#paint(still() ? Infinity : performance.now());
  }

  run(): () => void {
    let last = 0;
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < DotLayer.FRAME_MS) return;
      last = now;
      this.#paint(now);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }

  #paint(now: number) {
    const c = this.#context;
    const {width, height} = this.canvas;
    const half = this.#sprite.width / 2;
    c.clearRect(0, 0, width, height);
    c.strokeStyle = this.#ping;
    c.lineWidth = 1.2 * this.#dpr;
    for (const {from, to, at} of this.#dots.values()) {
      const since = Math.max(0, now - at);
      const moved = 1 - (1 - Math.min(1, since / DotLayer.GLIDE_MS)) ** 3;
      const x = (from[0] + (to[0] - from[0]) * moved) * width;
      const y = (from[1] + (to[1] - from[1]) * moved) * height;
      if (since > 0 && since < DotLayer.PING_MS) {
        const left = 1 - since / DotLayer.PING_MS;
        c.globalAlpha = left;
        c.beginPath();
        c.arc(x, y, this.#radius + (1 + DotLayer.PING_PX * (1 - left ** 2)) * this.#dpr, 0, 7);
        c.stroke();
        c.globalAlpha = 1;
      }
      c.drawImage(this.#sprite, x - half, y - half);
    }
  }
}
