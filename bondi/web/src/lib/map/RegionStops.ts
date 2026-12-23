import {createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {StopItem} from '~/lib/api/types';
import type {Region} from '~/lib/domain/regions';

// per region, once each
export class RegionStops {
  readonly #stops: Accessor<StopItem[]>;
  readonly #setStops: Setter<StopItem[]>;
  readonly #loading = new Map<string, Promise<void>>();

  constructor() {
    [this.#stops, this.#setStops] = createSignal<StopItem[]>([]);
  }

  get all(): StopItem[] {
    return this.#stops();
  }

  find(id: string): StopItem | undefined {
    return this.#stops().find((s) => s.id === id);
  }

  async load(regions: Region[]) {
    await Promise.all(regions.map((r) => this.#loading.get(r.id) ?? this.#fetch(r)));
  }

  #fetch(region: Region): Promise<void> {
    const loading = api
      .stops(region.id)
      .then((list) => {
        this.#setStops((all) => [...all, ...list]);
      })
      .catch((e) => {
        this.#loading.delete(region.id);
        console.error('[mova/map] could not load stops for', region.id, e);
      });
    this.#loading.set(region.id, loading);
    return loading;
  }
}
