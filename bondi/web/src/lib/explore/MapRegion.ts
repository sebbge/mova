import {createSignal, type Accessor, type Setter} from 'solid-js';
import {regionLocator, type Located, type Region, type RegionLocator} from '~/lib/domain/regions';

type View = {center: {lng: number; lat: number}; km2: number};

// null: country, undefined: not located
export class MapRegion {
  static readonly COUNTRY_KM2 = 20_000;

  readonly #located: Accessor<Located | null | undefined>;
  readonly #setLocated: Setter<Located | null | undefined>;
  #locate: RegionLocator | undefined;
  #view: View | undefined;

  constructor(start: Region | undefined) {
    [this.#located, this.#setLocated] = createSignal<Located | null | undefined>(
      start && {region: start, metro: false},
      {
        equals: (a, b) => a === b || (!!a && !!b && a.region === b.region && a.metro === b.metro),
      }
    );
  }

  get current(): Region | null | undefined {
    const located = this.#located();
    return located && located.region;
  }

  get metro(): boolean {
    return this.#located()?.metro ?? false;
  }

  // over the sea the last region stays
  view(center: View['center'], km2: number) {
    this.#view = {center, km2};
    if (km2 >= MapRegion.COUNTRY_KM2) return void this.#setLocated(null);
    if (!this.#locate) {
      regionLocator().then(
        (locate) => {
          this.#locate = locate;
          if (this.#view) this.view(this.#view.center, this.#view.km2);
        },
        () => {}
      );
      return;
    }
    const located = this.#locate(center.lng, center.lat);
    if (located) this.#setLocated(located);
  }
}
