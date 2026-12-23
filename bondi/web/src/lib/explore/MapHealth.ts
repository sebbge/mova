import {createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {Live} from '~/lib/api/types';
import {hasLive} from '~/lib/domain/providers';

// idle counts as live
export type ProviderStatus = 'live' | 'quiet' | 'down' | 'static' | 'unknown';

export type ZoneStatus = 'live' | 'partial' | 'down' | 'static' | 'unknown' | 'none';

export class MapHealth {
  static readonly REFRESH_MS = 60_000;

  readonly #live: Accessor<Readonly<Record<string, Live>>>;
  readonly #setLive: Setter<Readonly<Record<string, Live>>>;

  constructor() {
    [this.#live, this.#setLive] = createSignal<Readonly<Record<string, Live>>>({});
  }

  status(provider: string): ProviderStatus {
    if (!hasLive(provider)) return 'static';
    const live = this.#live()[provider];
    if (live === undefined) return 'unknown';
    if (live === 'down') return 'down';
    return live === 'empty' ? 'quiet' : 'live';
  }

  zone(providers: readonly string[]): ZoneStatus {
    if (providers.length === 0) return 'none';
    const statuses = providers.map((p) => this.status(p));
    const live = statuses.includes('live');
    const down = statuses.includes('down');
    if (live && down) return 'partial';
    if (live) return 'live';
    if (down) return 'down';
    return statuses.includes('unknown') ? 'unknown' : 'static';
  }

  // while the tab is visible
  poll(): () => void {
    const controller = new AbortController();
    const load = async () => {
      if (document.hidden) return;
      try {
        const {providers} = await api.health({signal: controller.signal});
        this.#setLive(Object.fromEntries(Object.entries(providers).map(([id, p]) => [id, p.live])));
      } catch {
        if (!controller.signal.aborted) this.#setLive({});
      }
    };

    void load();
    const timer = setInterval(load, MapHealth.REFRESH_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
      controller.abort();
    };
  }
}
