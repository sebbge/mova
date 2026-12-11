import {createSignal, onCleanup, type Accessor, type Setter} from 'solid-js';
import {href} from '~/lib/ui/href';

// shareable links, back closes the sheet
export class MapUrl {
  readonly #search: Accessor<string>;
  readonly #setSearch: Setter<string>;

  constructor() {
    [this.#search, this.#setSearch] = createSignal(location.search);
    const onPop = () => this.#setSearch(location.search);
    addEventListener('popstate', onPop);
    onCleanup(() => removeEventListener('popstate', onPop));
  }

  get(key: string): string | null {
    return new URLSearchParams(this.#search()).get(key);
  }

  get search(): string {
    return this.#search();
  }

  restore(search: string) {
    const url = new URL(location.href);
    url.search = search;
    history.pushState(null, '', url);
    this.#setSearch(url.search);
  }

  select(params: Record<string, string | null>, replace = false) {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(params)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    const url = new URL(location.href);
    url.search = href.query(next);
    history[replace ? 'replaceState' : 'pushState'](null, '', url);
    this.#setSearch(url.search);
  }
}
