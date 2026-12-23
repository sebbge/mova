import {createMemo, createRoot, createSignal, type Accessor, type Setter} from 'solid-js';
import {isServer} from 'solid-js/web';
import {api} from '~/lib/api/client';
import type {Bus, StopLine, StopSchedule} from '~/lib/api/types';
import {scheduleToLines} from '~/lib/domain/schedule';

const RECALL_MS = 120_000;
const MINUTE_MS = 60_000;

const recalled = new Map<string, {lines: StopLine[]; at: number}>();

function remember(ref: string, lines: StopLine[]) {
  const now = Date.now();
  for (const [key, kept] of recalled) if (now - kept.at > RECALL_MS) recalled.delete(key);
  recalled.set(ref, {lines, at: now});
}

function recall(ref: string): StopLine[] {
  const kept = recalled.get(ref);
  if (!kept) return [];
  const elapsed = Date.now() - kept.at;
  if (elapsed > RECALL_MS) return [];
  const minutes = Math.floor(elapsed / MINUTE_MS);
  return kept.lines.flatMap((line) => {
    const arrivals = line.arrivals
      .map((a) => (a.eta == null ? a : {...a, eta: a.eta - minutes}))
      .filter((a) => a.eta == null || a.eta >= 0);
    return arrivals.length ? [{...line, arrivals}] : [];
  });
}

// schedule first, live wins
export class ArrivalsSource {
  static readonly REFRESH_MS = 30_000;

  readonly #setLive: Setter<StopLine[]>;
  readonly #setArrivalsAnswered: Setter<boolean>;
  readonly #liveFailed: Accessor<boolean>;
  readonly #setLiveFailed: Setter<boolean>;
  readonly #setTick: Setter<number>;
  readonly #lines: Accessor<StopLine[]>;
  readonly #loading: Accessor<boolean>;
  readonly #waitingLive: Accessor<boolean>;
  readonly #refreshing: Accessor<boolean>;
  readonly #dispose: () => void;
  readonly #timer?: ReturnType<typeof setInterval>;
  protected readonly controller = new AbortController();

  constructor(readonly ref: string) {
    const [schedule, setSchedule] = createSignal<StopSchedule | null>(null);
    const [live, setLive] = createSignal<StopLine[]>(recall(ref));
    const [scheduleAnswered, setScheduleAnswered] = createSignal(false);
    const [arrivalsAnswered, setArrivalsAnswered] = createSignal(false);
    const [tick, setTick] = createSignal(Date.now());
    [this.#liveFailed, this.#setLiveFailed] = createSignal(false);
    this.#setLive = setLive;
    this.#setArrivalsAnswered = setArrivalsAnswered;
    this.#setTick = setTick;

    let dispose!: () => void;
    let lines!: Accessor<StopLine[]>;
    let loading!: Accessor<boolean>;
    let waitingLive!: Accessor<boolean>;
    let refreshing!: Accessor<boolean>;
    createRoot((d) => {
      dispose = d;
      const scheduled = createMemo(() => {
        const s = schedule();
        return s ? scheduleToLines(s, new Date(tick())) : [];
      });
      lines = createMemo(() => (live().length > 0 ? live() : scheduled()));
      const pending = () => !arrivalsAnswered() && live().length === 0;
      // empty schedule keeps waiting for live
      loading = createMemo(() => pending() && (!scheduleAnswered() || scheduled().length === 0));
      waitingLive = createMemo(() => pending() && scheduled().length > 0);
      refreshing = createMemo(() => !arrivalsAnswered() && live().length > 0);
    });
    this.#dispose = dispose;
    this.#lines = lines;
    this.#loading = loading;
    this.#waitingLive = waitingLive;
    this.#refreshing = refreshing;
    if (isServer) return;

    api
      .stopSchedule(ref, {signal: this.controller.signal})
      .then((s) => setSchedule(s))
      .catch(() => {})
      .finally(() => !this.controller.signal.aborted && setScheduleAnswered(true));

    void this.#load();
    this.#timer = setInterval(() => void this.#load(), ArrivalsSource.REFRESH_MS);
  }

  get lines(): StopLine[] {
    return this.#lines();
  }

  get loading(): boolean {
    return this.#loading();
  }

  get waitingLive(): boolean {
    return this.#waitingLive();
  }

  get refreshing(): boolean {
    return this.#refreshing();
  }

  get liveFailed(): boolean {
    return this.#liveFailed();
  }

  get buses(): Bus[] {
    return this.lines.flatMap((l) => l.arrivals).flatMap((a) => (a.bus ? [a.bus] : []));
  }

  close() {
    clearInterval(this.#timer);
    this.controller.abort();
    this.#dispose();
  }

  async #load() {
    const signal = this.controller.signal;
    try {
      const {lines} = await api.stopArrivals(this.ref, {signal});
      this.#setLive(lines);
      remember(this.ref, lines);
      this.#setLiveFailed(false);
    } catch {
      if (!signal.aborted) this.#setLiveFailed(true); // keeps the last arrivals
    } finally {
      if (!signal.aborted) {
        this.#setArrivalsAnswered(true);
        this.#setTick(Date.now()); // schedule keeps counting
      }
    }
  }
}
