import {onCleanup} from 'solid-js';

type Frames = Keyframe[] | ((el: HTMLElement) => Keyframe[]);

const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const EASE_LEAVE = 'cubic-bezier(0.33, 1, 0.68, 1)';
const FADE: Keyframe[] = [{opacity: 0}, {opacity: 1}];

export const fly = (y: string, opacity = 0): Keyframe[] => [
  {translate: `0 ${y}`, opacity},
  {translate: '0 0', opacity: 1},
];

export const slide: Frames = (el) => [
  {height: '0px', overflow: 'hidden'},
  {height: `${el.scrollHeight}px`, overflow: 'hidden'},
];

// waapi skips the css reduced-motion rule
export function still(): boolean {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function framesOf(frames: Frames, el: HTMLElement): Keyframe[] {
  return typeof frames === 'function' ? frames(el) : frames;
}

export function fade(el: HTMLElement, ms: number) {
  el.animate(FADE, {duration: ms, easing: EASE_OUT});
}

export function roll(el: HTMLElement) {
  if (!still()) el.animate(fly('-0.4em'), {duration: 240, easing: EASE_OUT});
}

let revealing: ViewTransition | undefined;

export function reveal(from: Element, change: () => void) {
  if (still() || !('startViewTransition' in document)) return change();
  const root = document.documentElement;
  const {x, y, width, height} = from.getBoundingClientRect();
  const at = `${x + width / 2}px ${y + height / 2}px`;
  root.dataset.reveal = '';
  const current = document.startViewTransition(change);
  revealing = current;
  current.ready.then(
    () =>
      root.animate(
        {clipPath: [`circle(0% at ${at})`, `circle(142% at ${at})`]},
        {duration: 800, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)'}
      ),
    () => {}
  );
  void current.finished.finally(() => {
    if (revealing === current) delete root.dataset.reveal;
  });
}

export function moveBy(el: HTMLElement, by: number) {
  const over = {background: 'var(--sheet)', zIndex: by > 0 ? 1 : 0};
  el.animate(
    [
      {translate: `0 ${by}px`, ...over},
      {translate: '0 0', ...over},
    ],
    {duration: 360, easing: EASE_OUT}
  );
}

// call from a ref, a frozen copy plays the exit
export function transition(el: HTMLElement, frames: Frames, ms: {enter: number; leave: number}) {
  queueMicrotask(() => {
    const reduced = still();
    el.animate(reduced ? FADE : framesOf(frames, el), {duration: reduced ? 150 : ms.enter, easing: EASE_OUT});
  });

  onCleanup(() => {
    if (!el.isConnected) return;
    const reduced = still();
    const ghost = el.cloneNode(true) as HTMLElement;
    ghost.inert = true;
    ghost.removeAttribute('id');
    el.after(ghost);
    ghost
      .animate((reduced ? FADE : framesOf(frames, el)).toReversed(), {
        duration: reduced ? 100 : ms.leave,
        easing: EASE_LEAVE,
        fill: 'forwards',
      })
      .finished.finally(() => ghost.remove());
  });
}
