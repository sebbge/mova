import type {Map as MapLibreMap} from 'maplibre-gl';
import {createEffect, createSignal, onCleanup, Show} from 'solid-js';
import styles from './EdgeGuide.module.css';
import {uncovered, type ScreenRect} from './viewport';

const INSET = 28; // px

type LngLat = [number, number];
type ScreenPoint = {x: number; y: number};

// null in view
export type Aim = (map: MapLibreMap, view: ScreenRect) => ScreenPoint | null;

function inside(p: ScreenPoint, r: ScreenRect): boolean {
  return p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom;
}

// liang-barsky
function crosses(p: ScreenPoint, q: ScreenPoint, r: ScreenRect): boolean {
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  let [t0, t1] = [0, 1];
  for (const [step, room] of [
    [-dx, p.x - r.left],
    [dx, r.right - p.x],
    [-dy, p.y - r.top],
    [dy, r.bottom - p.y],
  ]) {
    if (step === 0) {
      if (room < 0) return false;
      continue;
    }
    const t = room / step;
    if (step < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return false;
  }
  return true;
}

export function aimAt(at: LngLat): Aim {
  return (map, view) => {
    const p = map.project(at);
    return inside(p, view) ? null : p;
  };
}

export function aimAtLine(line: readonly LngLat[]): Aim {
  return (map, view) => {
    const points = line.map((c) => map.project(c));
    if (points.some((p, i) => inside(p, view) || (i > 0 && crosses(points[i - 1], p, view)))) return null;
    const cx = (view.left + view.right) / 2;
    const cy = (view.top + view.bottom) / 2;
    let nearest: ScreenPoint | null = null;
    for (const p of points) {
      if (!nearest || Math.hypot(p.x - cx, p.y - cy) < Math.hypot(nearest.x - cx, nearest.y - cy)) nearest = p;
    }
    return nearest;
  };
}

export default function EdgeGuide(props: {
  map: MapLibreMap;
  aim: Aim | null;
  pin: string;
  outline: string;
  label: string;
  onGo: () => void;
}) {
  const [at, setAt] = createSignal<{x: number; y: number; angle: number} | null>(null);

  function place() {
    const r = uncovered(props.map);
    const p = props.aim?.(props.map, r);
    if (!p) {
      setAt(null);
      return;
    }
    const cx = (r.left + r.right) / 2;
    const cy = (r.top + r.bottom) / 2;
    const dx = p.x - cx;
    const dy = p.y - cy;
    const t = Math.min(
      (r.right - r.left) / 2 / Math.max(Math.abs(dx), 1e-6),
      (r.bottom - r.top) / 2 / Math.max(Math.abs(dy), 1e-6)
    );
    setAt({
      x: Math.min(r.right - INSET, Math.max(r.left + INSET, cx + dx * t)),
      y: Math.min(r.bottom - INSET, Math.max(r.top + INSET, cy + dy * t)),
      angle: (Math.atan2(dx, -dy) * 180) / Math.PI,
    });
  }

  createEffect(() => {
    const map = props.map;
    place();
    map.on('move', place);
    onCleanup(() => map.off('move', place));
  });

  return (
    <Show when={at()}>
      {(a) => (
        <button
          class={styles.guide}
          style={{
            left: `${a().x}px`,
            top: `${a().y}px`,
            rotate: `${a().angle}deg`,
            '--pin': props.pin,
            '--pin-outline': props.outline,
          }}
          onClick={() => props.onGo()}
          aria-label={props.label}>
          <svg viewBox='0 0 12 12' width='28' height='28' aria-hidden='true'>
            <path d='M6 0 L11 9 L6 7 L1 9 Z' />
          </svg>
        </button>
      )}
    </Show>
  );
}
