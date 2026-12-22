import {createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {RegionBus} from '~/lib/api/types';
import {contains} from '~/lib/domain/geo';

type Answers = Partial<Record<string, RegionBus[] | null>>; // null: failed

class LiveFleet {
  static readonly BUSES_MS = 20_000;

  readonly #answers: Accessor<Answers>;
  readonly #setAnswers: Setter<Answers>;

  constructor() {
    [this.#answers, this.#setAnswers] = createSignal<Answers>({});
  }

  get buses(): RegionBus[] {
    return Object.values(this.#answers()).flatMap((buses) => buses ?? []);
  }

  // undefined: pending, null: failed
  count(areas: readonly string[]): number | null | undefined {
    const answers = areas.map((area) => this.#answers()[area]);
    if (answers.includes(undefined)) return undefined;
    return answers.every((a) => a === null) ? null : this.buses.length;
  }

  poll(areas: readonly string[], rings: number[][]): () => void {
    const load = () => {
      if (document.hidden) return;
      areas.forEach(async (area) => {
        const found = await api.regionBuses(area).catch(() => null);
        const own = found?.filter(({location}) => contains(rings, location.lng, location.lat));
        this.#setAnswers((all) => ({...all, [area]: own ?? all[area] ?? null}));
      });
    };

    load();
    const timer = setInterval(load, LiveFleet.BUSES_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }
}

export const fleet = new LiveFleet();
