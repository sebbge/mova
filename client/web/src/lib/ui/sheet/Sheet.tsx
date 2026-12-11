import {createEffect, createSignal, on, onCleanup, onMount, Show, type JSX} from 'solid-js';
import cross from '~/lib/assets/cross.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import {transition, fly} from '~/lib/ui/motion';
import {SheetProvider, type SheetContext} from './context';
import styles from './Sheet.module.css';

export const SheetLevel = {peek: 0, half: 1, full: 2} as const;
export type SheetLevel = (typeof SheetLevel)[keyof typeof SheetLevel];

// past the height transition
export const SETTLE_MS = 260;

const SNAPS = [0.22, 0.48, 0.88]; // share of screen height: peek, half, full
const PEEK_MIN_REM = 13;
const DRAG_THRESHOLD = 0.06; // share of screen height
const FLICK_PX = 12;
const FLICK_SPEED = 0.5; // px/ms

function snapRatio(i: number): number {
  if (i > 0) return SNAPS[i];
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  return Math.max(SNAPS[0], (PEEK_MIN_REM * rem) / innerHeight);
}

function snapHeight(i: number): string {
  const share = `${SNAPS[i] * 100}dvh`;
  return i > 0 ? share : `max(${share}, ${PEEK_MIN_REM}rem + env(safe-area-inset-bottom))`;
}

export default function Sheet(props: {
  open: boolean;
  onBack?: () => void; // only with a previous step
  onClose?: () => void;
  sticky?: boolean; // drag down and escape never close it
  level?: SheetLevel;
  min?: SheetLevel;
  children: JSX.Element;
}) {
  const [snap, setSnap] = createSignal<number>(SheetLevel.half);
  const [dragging, setDragging] = createSignal(false);
  const [dragOffset, setDragOffset] = createSignal(0);

  const min = () => props.min ?? SheetLevel.peek;
  const clampSnap = (n: number) => Math.max(min(), Math.min(n, SNAPS.length - 1));
  const nearest = (ratio: number) =>
    SNAPS.reduce((best, _, i) => (Math.abs(snapRatio(i) - ratio) < Math.abs(snapRatio(best) - ratio) ? i : best), 0);

  createEffect(on(min, () => setSnap((s) => clampSnap(s)), {defer: true}));

  let resting: number = SheetLevel.half;
  createEffect(
    on(
      () => props.level,
      (level, was) => {
        if (level !== undefined) {
          if (was === undefined) resting = snap();
          setSnap(clampSnap(level));
        } else if (was !== undefined) setSnap(resting);
      }
    )
  );

  function start(e: PointerEvent) {
    setDragging(true);
    setDragOffset(0);
    const startY = e.clientY;
    const startAt = performance.now();
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);

    const move = (ev: PointerEvent) => setDragOffset(ev.clientY - startY);
    const stop = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', release);
      removeEventListener('pointercancel', cancel);
    };
    const cancel = () => {
      stop();
      setDragging(false);
      setDragOffset(0);
    };
    const release = () => {
      target.releasePointerCapture(e.pointerId);
      stop();

      const offset = dragOffset();
      const threshold = innerHeight * DRAG_THRESHOLD;
      const flick = Math.abs(offset) > FLICK_PX && Math.abs(offset) / (performance.now() - startAt) > FLICK_SPEED;
      const lower = offset > threshold || (flick && offset > 0);
      const raise = offset < -threshold || (flick && offset < 0);
      const ratio = snapRatio(snap()) - offset / innerHeight;
      let next = nearest(ratio);
      if (next === snap()) next += lower ? -1 : raise ? 1 : 0;
      if (ratio < snapRatio(0) - DRAG_THRESHOLD) next = -1;
      if (next < 0 && !props.sticky) props.onClose?.();
      setSnap(clampSnap(next));
      setDragging(false);
      setDragOffset(0);
    };

    addEventListener('pointermove', move);
    addEventListener('pointerup', release);
    addEventListener('pointercancel', cancel);
  }

  const sheet: SheetContext = {
    start,
    key(e) {
      if (e.key === 'ArrowUp') setSnap(clampSnap(snap() + 1));
      else if (e.key === 'ArrowDown') setSnap(clampSnap(snap() - 1));
      else return;
      e.preventDefault();
    },
    lower(to) {
      setSnap((s) => Math.min(s, clampSnap(to)));
    },
    raise(to) {
      setSnap((s) => Math.max(s, clampSnap(to)));
    },
    get snap() {
      return snap();
    },
    get min() {
      return min();
    },
    max: SNAPS.length - 1,
    get back() {
      return props.onBack;
    },
  };

  onMount(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]');
      if (e.key !== 'Escape' || typing) return;
      if (props.onBack) props.onBack();
      else if (!props.sticky) props.onClose?.();
    };
    addEventListener('keydown', onKeyDown);
    onCleanup(() => removeEventListener('keydown', onKeyDown));
  });

  return (
    <Show when={props.open}>
      <aside
        ref={(el) => transition(el, fly('100%', 1), {enter: 240, leave: 160})}
        class={styles.sheet}
        classList={{[styles.dragging]: dragging()}}
        style={{
          height: `clamp(0px, calc(${snapHeight(snap())} - ${dragOffset()}px), ${SNAPS[SNAPS.length - 1] * 100}dvh)`,
        }}>
        <button class={`${styles.nav} ${styles.close}`} onClick={() => props.onClose?.()} aria-label='Cerrar'>
          <Icon svg={cross} size={20} />
        </button>

        <div class={styles.body}>
          <SheetProvider value={sheet}>{props.children}</SheetProvider>
        </div>
      </aside>
    </Show>
  );
}
