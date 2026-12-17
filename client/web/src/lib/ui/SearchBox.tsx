import {createSignal, createUniqueId, For, Match, onCleanup, onMount, Show, Switch, type JSX} from 'solid-js';
import search from '~/lib/assets/search.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './SearchBox.module.css';

export {styles};

const DEBOUNCE_MS = 250;

interface Props<T> {
  label: string;
  placeholder: string;
  find: (query: string, signal: AbortSignal) => Promise<T[]>;
  children: (item: T) => JSX.Element;
}

export default function SearchBox<T>(props: Props<T>) {
  const [term, setTerm] = createSignal('');
  const [results, setResults] = createSignal<T[]>([]);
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

  const query = () => term().trim();
  const panel = () => {
    if (!open()) return undefined;
    if (status() === 'error') return 'error';
    if (results().length > 0) return 'results';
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
        setResults(await props.find(q, controller.signal));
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
          placeholder={props.placeholder}
          aria-label={props.label}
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
            <Match when={panel() === 'results'}>
              <ul class='rows'>
                <For each={results()}>{(item) => <li>{props.children(item)}</li>}</For>
              </ul>
            </Match>
          </Switch>
        </div>
      </Show>
    </div>
  );
}
