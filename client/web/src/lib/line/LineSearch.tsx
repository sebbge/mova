import {createMemo, createSignal, createUniqueId, For, Match, onCleanup, onMount, Show, Switch} from 'solid-js';
import {api} from '~/lib/api/client';
import type {BusRoute} from '~/lib/api/types';
import search from '~/lib/assets/search.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import {href} from '~/lib/ui/href';
import LineBadge from './LineBadge';
import styles from './LineSearch.module.css';

const DEBOUNCE_MS = 250;

export default function LineSearch() {
  const [term, setTerm] = createSignal('');
  const [results, setResults] = createSignal<BusRoute[]>([]);
  const [status, setStatus] = createSignal<'idle' | 'loading' | 'error'>('idle');
  const [open, setOpen] = createSignal(false);
  const id = createUniqueId();
  let root!: HTMLDivElement;

  const outside = (e: PointerEvent) => {
    if (!root.contains(e.target as Node)) setOpen(false);
  };
  onMount(() => {
    document.addEventListener('pointerdown', outside);
    onCleanup(() => document.removeEventListener('pointerdown', outside));
  });

  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: AbortController | undefined;
  onCleanup(() => {
    clearTimeout(timer);
    inflight?.abort();
  });

  const lines = createMemo(() => {
    const byLine = new Map<string, BusRoute[]>();
    for (const r of results()) {
      const key = `${r.area}:${r.route_short_name}`;
      byLine.set(key, [...(byLine.get(key) ?? []), r]);
    }
    return [...byLine.values()].map((routes) => ({short: routes[0].route_short_name, routes}));
  });

  const query = () => term().trim();
  const panel = () => {
    if (!open()) return undefined;
    if (status() === 'error') return 'error';
    if (lines().length > 0) return 'lines';
    return status() === 'idle' && query() ? 'empty' : undefined;
  };

  function onInput(value: string) {
    setTerm(value);
    setOpen(true);
    clearTimeout(timer);
    inflight?.abort();

    const q = query();
    if (!q) {
      setResults([]);
      setStatus('idle');
      return;
    }

    setStatus('loading');
    timer = setTimeout(async () => {
      const controller = new AbortController();
      inflight = controller;
      try {
        setResults(await api.searchRoutes(q, {signal: controller.signal}));
        setStatus('idle');
      } catch {
        if (controller.signal.aborted) return;
        setResults([]);
        setStatus('error');
      }
    }, DEBOUNCE_MS);
  }

  return (
    <div
      ref={root}
      class={styles.search}
      onKeyDown={(e) => e.key === 'Escape' && setOpen(false)}
      onFocusOut={(e) => {
        if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) setOpen(false);
      }}>
      <label class={styles.field}>
        <Icon svg={search} size={20} />
        <input
          type='search'
          role='combobox'
          aria-expanded={panel() !== undefined}
          aria-controls={id}
          value={term()}
          onInput={(e) => onInput(e.currentTarget.value)}
          onFocus={() => setOpen(true)}
          placeholder='Buscá una línea: 522, 183, 409...'
          aria-label='Buscar línea'
        />
      </label>

      <Show when={panel()}>
        <div id={id} class={styles.results}>
          <Switch>
            <Match when={panel() === 'error'}>
              <p class={styles.note}>No pudimos buscar ahora. Revisá la conexión e intentá de nuevo.</p>
            </Match>
            <Match when={panel() === 'empty'}>
              <p class={styles.note} role='status'>
                Sin resultados para "{query()}".
              </p>
            </Match>
            <Match when={panel() === 'lines'}>
              <ul class='rows'>
                <For each={lines()}>
                  {(line) => (
                    <li>
                      <a class={styles.item} href={href.lineOrMap(line.routes[0].area, line.short)}>
                        <LineBadge line={line.short} />
                        <span class={styles.names}>
                          {line.routes[0].route_long_name ?? ''}
                          <Show when={line.routes.length > 1}>
                            <span class={styles.variants}>{line.routes.length} recorridos</span>
                          </Show>
                        </span>
                      </a>
                    </li>
                  )}
                </For>
              </ul>
            </Match>
          </Switch>
        </div>
      </Show>
    </div>
  );
}
