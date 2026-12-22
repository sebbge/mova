import {still} from './motion';

const BEAT_MS = 5000;
const STEP_MS = 250;
const FADE_MS = 150;
const PULSE_MS = STEP_MS * 6;

const beats = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

export function onBeat(run: () => void): () => void {
  beats.add(run);
  timer ??= setInterval(() => beats.forEach((beat) => beat()), BEAT_MS);
  return () => {
    beats.delete(run);
    if (beats.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}

function blink(off: number, on: number): Keyframe[] {
  const at = (ms: number) => ms / PULSE_MS;
  return [
    {opacity: 1, offset: 0},
    {opacity: 1, offset: at(off)},
    {opacity: 0, offset: at(off + FADE_MS)},
    {opacity: 0, offset: at(on)},
    {opacity: 1, offset: at(on + FADE_MS)},
    {opacity: 1, offset: 1},
  ];
}

// dot, inner, both
export function rise(inner: Element[], outer: Element[]) {
  if (still()) return;
  const show = (delay: number) => (arc: Element) =>
    arc.animate([{opacity: 0}, {opacity: 1}], {duration: FADE_MS, delay, fill: 'backwards'});
  inner.forEach(show(STEP_MS));
  outer.forEach(show(STEP_MS * 2));
}

// both, outer, dot, inner, both
export function pulse(inner: Element[], outer: Element[], iterations = 1): Animation[] {
  if (still()) return [];
  const play = (frames: Keyframe[]) => (arc: Element) => arc.animate(frames, {duration: PULSE_MS, iterations});
  return [...inner.map(play(blink(0, STEP_MS * 2))), ...outer.map(play(blink(STEP_MS, STEP_MS * 3)))];
}

export function finish(runs: Animation[]) {
  for (const {effect} of runs) {
    effect?.updateTiming({iterations: (effect.getComputedTiming().currentIteration ?? 0) + 1});
  }
}
