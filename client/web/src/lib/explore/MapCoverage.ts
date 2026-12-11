import {createMemo, createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {Bounds} from '~/lib/api/types';
import {coverageLocator, type CoverageLocator} from '~/lib/domain/coverage';

type Center = {lng: number; lat: number};

const sameList = (a: readonly string[], b: readonly string[]) => a.join() === b.join();

// coverage at center + buses in view
export class MapCoverage {
  readonly #located: Accessor<readonly string[]>;
  readonly #setLocated: Setter<readonly string[]>;
  readonly #bounds: Accessor<Bounds | undefined>;
  readonly #setBounds: Setter<Bounds | undefined>;
  readonly #providers: Accessor<readonly string[]>;
  #locate: CoverageLocator | undefined;
  #center: Center | undefined;

  constructor(seen: (bounds: Bounds) => readonly string[]) {
    [this.#located, this.#setLocated] = createSignal<readonly string[]>([], {equals: sameList});
    [this.#bounds, this.#setBounds] = createSignal<Bounds | undefined>();
    this.#providers = createMemo(
      () => {
        const bounds = this.#bounds();
        return [...new Set([...this.#located(), ...(bounds ? seen(bounds) : [])])].sort();
      },
      [],
      {equals: sameList}
    );
  }

  get providers(): readonly string[] {
    return this.#providers();
  }

  view(center: Center, bounds: Bounds) {
    this.#center = center;
    this.#setBounds(bounds);
    if (this.#locate) return void this.#setLocated(this.#locate(center.lng, center.lat));
    api.coverage().then(
      (collection) => {
        this.#locate ??= coverageLocator(collection);
        if (this.#center) this.#setLocated(this.#locate(this.#center.lng, this.#center.lat));
      },
      () => {}
    );
  }
}
