import {onCleanup, onMount, type JSX} from 'solid-js';
import {still} from './motion';
import styles from './ScrollText.module.css';

const SPEED = 28; // px/s
const REST_MS = 2000; // at each end
const HAND_MS = 4000; // after a manual scroll
const FADE_PX = 24;
const STILL_EM = 4; // em
const MAX_STEP_MS = 50;
const RESUME_MS = 1000; // resume after re-render
const DRAG_PX = 4;

const glides = new Map<Element, Glide>();
const running = new Set<Glide>();
const resumes = new Map<string, {pos: number; dir: number; wait: number; at: number}>();
let sizes: ResizeObserver | undefined;
let sight: IntersectionObserver | undefined;
let frame = 0;
let last = 0;

function tick(now: number) {
  const dt = Math.min(now - last, MAX_STEP_MS);
  last = now;
  for (const glide of running) glide.step(now, dt);
  frame = running.size ? requestAnimationFrame(tick) : 0;
}

class Glide {
  #pos = 0;
  #dir = 1;
  #wait = performance.now() + REST_MS;
  #hand = 0;
  #dragged = false;
  #max = 0;
  #seen = false;
  #text = '';
  readonly #auto = !still();
  #still = 0;

  constructor(
    private readonly el: HTMLElement,
    private readonly inner: HTMLElement
  ) {
    sizes ??= new ResizeObserver((entries) => entries.forEach((e) => glides.get(e.target)?.measure()));
    sight ??= new IntersectionObserver((entries) =>
      entries.forEach((e) => glides.get(e.target)?.see(e.isIntersecting))
    );
    this.#text = inner.textContent ?? '';
    const was = resumes.get(this.#text);
    if (was && performance.now() - was.at < RESUME_MS) {
      this.#pos = was.pos;
      this.#dir = was.dir;
      this.#wait = was.wait;
    }
    glides.set(el, this).set(inner, this);
    sizes.observe(el);
    sizes.observe(inner);
    sight.observe(el);
    el.addEventListener('scroll', this.#scrolled, {passive: true});
    el.addEventListener('pointerdown', this.#press, {passive: true});
    el.addEventListener('click', this.#click, {capture: true});
    for (const type of ['wheel', 'touchstart', 'touchmove'] as const)
      el.addEventListener(type, this.#grab, {passive: true});
  }

  measure() {
    const text = this.inner.textContent ?? '';
    if (text !== this.#text) {
      this.#text = text;
      this.#pos = 0;
      this.#dir = 1;
      this.#wait = performance.now() + REST_MS;
    }
    this.#max = Math.max(0, this.el.scrollWidth - this.el.clientWidth);
    this.#still = STILL_EM * parseFloat(getComputedStyle(this.el).fontSize);
    this.#pos = this.#max > this.#still ? Math.min(this.#pos, this.#max) : 0;
    this.el.scrollLeft = this.#pos;
    this.#fade();
    this.#sync();
  }

  see(visible: boolean) {
    this.#seen = visible;
    this.#sync();
  }

  step(now: number, dt: number) {
    if (now < this.#hand) {
      this.#pos = this.el.scrollLeft;
      return;
    }
    if (now < this.#wait) return;
    this.#pos += (this.#dir * SPEED * dt) / 1000;
    if (this.#pos <= 0 || this.#pos >= this.#max) {
      this.#pos = Math.max(0, Math.min(this.#pos, this.#max));
      this.#dir = -this.#dir;
      this.#wait = now + REST_MS;
    }
    this.el.scrollLeft = this.#pos;
  }

  destroy() {
    const now = performance.now();
    for (const [text, was] of resumes) if (now - was.at >= RESUME_MS) resumes.delete(text);
    resumes.set(this.#text, {pos: this.#pos, dir: this.#dir, wait: this.#wait, at: now});
    running.delete(this);
    glides.delete(this.el);
    glides.delete(this.inner);
    sizes?.unobserve(this.el);
    sizes?.unobserve(this.inner);
    sight?.unobserve(this.el);
  }

  #sync() {
    if (this.#auto && this.#seen && this.#max > this.#still) {
      running.add(this);
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    } else running.delete(this);
  }

  #grab = () => {
    this.#hand = performance.now() + HAND_MS;
    this.#wait = this.#hand;
  };

  // foreign scroll is a hand
  #scrolled = () => {
    if (Math.abs(this.el.scrollLeft - this.#pos) > 1) this.#grab();
    this.#fade();
  };

  // mouse only, touch pans natively
  #press = (e: PointerEvent) => {
    this.#grab();
    this.#dragged = false;
    if (e.pointerType !== 'mouse' || e.button !== 0 || this.#max <= 0) return;
    // the text follows, not the sheet
    e.stopPropagation();
    const x = e.clientX;
    const left = this.el.scrollLeft;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x;
      if (!this.#dragged && Math.abs(dx) < DRAG_PX) return;
      this.#dragged = true;
      this.#grab();
      this.el.scrollLeft = left - dx;
    };
    const hold = (ev: DragEvent) => ev.preventDefault();
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      removeEventListener('dragstart', hold, true);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    // links drag their url
    addEventListener('dragstart', hold, true);
  };

  #click = (e: MouseEvent) => {
    if (!this.#dragged) return;
    this.#dragged = false;
    e.stopPropagation();
    e.preventDefault();
  };

  #fade = () => {
    const left = this.el.scrollLeft;
    this.el.style.setProperty('--fade-start', `${Math.min(left, FADE_PX)}px`);
    this.el.style.setProperty('--fade-end', `${Math.min(this.#max - left, FADE_PX)}px`);
  };
}

export default function ScrollText(props: {children: JSX.Element; panX?: boolean}) {
  let el!: HTMLSpanElement;
  let inner!: HTMLSpanElement;

  onMount(() => {
    const glide = new Glide(el, inner);
    onCleanup(() => glide.destroy());
  });

  return (
    <span ref={el} class={styles.scroller} classList={{[styles.panX]: Boolean(props.panX)}}>
      <span ref={inner} class={styles.inner}>
        {props.children}
      </span>
    </span>
  );
}
