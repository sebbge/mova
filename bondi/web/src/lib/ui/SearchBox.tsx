import {createEffect, createSignal, createUniqueId, Index, onCleanup, onMount, Show, type JSX} from 'solid-js';
import search from '~/lib/assets/search.svg?raw';
import {quantity} from '~/lib/format';
import Icon from '~/lib/ui/icons/Icon';
import styles from './SearchBox.module.css';

export interface Section<T> {
  label?: string;
  items: T[];
  failed?: boolean;
}

interface Props<T> {
  label: string;
  placeholder: string;
  find: (query: string, signal: AbortSignal) => AsyncIterable<Section<T>[]>;
  href: (item: T) => string;
  children: (item: T) => JSX.Element;
  empty: JSX.Element;
  initial?: string;
}

export default function SearchBox<T>(props: Props<T>) {
  const [term, setTerm] = createSignal('');
  const [sections, setSections] = createSignal<Section<T>[]>([]);
  const [status, setStatus] = createSignal<'idle' | 'loading' | 'error'>('idle');
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal(-1);
  const id = createUniqueId();
  let root!: HTMLDivElement;

  const outside = (e: PointerEvent) => {
    if (!root.contains(e.target as Node)) setOpen(false);
  };
  onMount(() => {
    document.addEventListener('pointerdown', outside);
    onCleanup(() => document.removeEventListener('pointerdown', outside));
    if (props.initial) void onInput(props.initial);
  });

  let inflight: AbortController | undefined;
  let enter = false;
  onCleanup(() => inflight?.abort());

  const query = () => term().trim();
  const options = () => sections().flatMap((s) => s.items);
  const offset = (k: number) => sections().reduce((n, s, i) => (i < k ? n + s.items.length : n), 0);
  const optionId = (n: number) => `${id}-${n}`;
  const panel = () => {
    if (!open() || !query()) return undefined;
    if (status() === 'error') return 'error';
    if (sections().length > 0) return 'results';
    return status() === 'loading' ? 'loading' : 'empty';
  };
  const announcement = () => {
    if (status() === 'loading' || !query()) return '';
    if (status() === 'error') return 'No pudimos buscar ahora.';
    const n = options().length;
    return n === 0 ? 'Sin resultados.' : `${quantity(n, 'resultado', 'resultados')}.`;
  };

  createEffect(() => {
    if (active() >= 0) document.getElementById(optionId(active()))?.scrollIntoView({block: 'nearest'});
  });

  function go(n: number) {
    const item = options()[n];
    if (item) location.assign(props.href(item));
  }

  function show(found: Section<T>[]) {
    const marked = options()[active()];
    setSections(found.filter((s) => s.items.length > 0 || s.failed));
    setActive(marked ? options().findIndex((item) => props.href(item) === props.href(marked)) : -1);
  }

  async function onInput(value: string) {
    setTerm(value);
    setOpen(true);
    setActive(-1);
    enter = false;
    inflight?.abort();

    const q = query();
    if (!q) {
      setSections([]);
      setStatus('idle');
      return;
    }

    setStatus('loading');
    const {signal} = (inflight = new AbortController());
    try {
      for await (const found of props.find(q, signal)) {
        if (signal.aborted) return;
        show(found);
      }
      setStatus('idle');
      if (enter) go(0);
    } catch {
      if (signal.aborted) return;
      setSections([]);
      setStatus('error');
    }
  }

  function onKeyDown(e: KeyboardEvent) {
    const n = options().length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (n === 0) return;
      e.preventDefault();
      setOpen(true);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a < 0 ? (step > 0 ? 0 : n - 1) : (a + step + n) % n));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (active() >= 0) go(active());
      else if (status() === 'loading') enter = true;
      else go(0);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActive(-1);
    }
  }

  return (
    <div
      ref={root}
      class={styles.search}
      onFocusOut={(e) => {
        if (e.relatedTarget && !root.contains(e.relatedTarget as Node)) setOpen(false);
      }}>
      <label class={styles.field}>
        <Icon svg={search} size={20} />
        <input
          type='search'
          role='combobox'
          aria-autocomplete='list'
          aria-expanded={panel() === 'results'}
          aria-controls={id}
          aria-activedescendant={active() >= 0 ? optionId(active()) : undefined}
          enterkeyhint='go'
          value={term()}
          onInput={(e) => void onInput(e.currentTarget.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setOpen(true)}
          placeholder={props.placeholder}
          aria-label={props.label}
        />
      </label>
      <p class='sr-only' role='status'>
        {announcement()}
      </p>

      <div class={styles.results} hidden={!panel()}>
        <Show when={panel() === 'error'}>
          <p class={styles.note}>No pudimos buscar ahora. Revisá la conexión e intentá de nuevo.</p>
        </Show>
        <Show when={panel() === 'loading'}>
          <p class={styles.note}>Buscando…</p>
        </Show>
        <Show when={panel() === 'empty'}>
          <div class={styles.note}>
            <p>Sin resultados para "{query()}".</p>
            {props.empty}
          </div>
        </Show>
        <div id={id} role='listbox' aria-label={props.label} hidden={panel() !== 'results'}>
          <Index each={sections()}>
            {(section, k) => (
              <div role='group' class={styles.group} aria-labelledby={section().label ? `${id}-g${k}` : undefined}>
                <Show when={section().label}>
                  <p id={`${id}-g${k}`} class={styles.label} role='presentation'>
                    {section().label}
                  </p>
                </Show>
                <Show when={section().failed}>
                  <p class={styles.note}>No pudimos buscar ahora.</p>
                </Show>
                <div class='rows'>
                  <Index each={section().items}>
                    {(item, i) => {
                      const n = () => offset(k) + i;
                      return (
                        <a
                          id={optionId(n())}
                          role='option'
                          tabindex='-1'
                          class={styles.item}
                          aria-selected={active() === n()}
                          href={props.href(item())}>
                          {props.children(item())}
                        </a>
                      );
                    }}
                  </Index>
                </div>
              </div>
            )}
          </Index>
        </div>
      </div>
    </div>
  );
}
