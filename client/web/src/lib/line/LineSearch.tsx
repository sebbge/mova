import {Show} from 'solid-js';
import {api} from '~/lib/api/client';
import type {BusRoute} from '~/lib/api/types';
import {href} from '~/lib/ui/href';
import SearchBox, {styles} from '~/lib/ui/SearchBox';
import LineBadge from './LineBadge';

interface Found {
  short: string;
  routes: BusRoute[];
}

async function find(query: string, signal: AbortSignal): Promise<Found[]> {
  const byLine = new Map<string, BusRoute[]>();
  for (const r of await api.searchRoutes(query, {signal})) {
    const key = `${r.area}:${r.route_short_name}`;
    byLine.set(key, [...(byLine.get(key) ?? []), r]);
  }
  return [...byLine.values()].map((routes) => ({short: routes[0].route_short_name, routes}));
}

export default function LineSearch() {
  return (
    <SearchBox label='Buscar línea' placeholder='Buscá una línea: 522, 183, 409...' find={find}>
      {(line) => (
        <a class={styles.item} href={href.lineOrMap(line.routes[0].area, line.short)}>
          <LineBadge line={line.short} />
          <span class={styles.names}>
            {line.routes[0].route_long_name ?? ''}
            <Show when={line.routes.length > 1}>
              <span class={styles.sub}>{line.routes.length} recorridos</span>
            </Show>
          </span>
        </a>
      )}
    </SearchBox>
  );
}
