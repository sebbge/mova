import {createSignal, onMount, Show} from 'solid-js';
import {count} from '~/lib/format';
import styles from './LiveCount.module.css';
import {fleet} from './LiveFleet';

export default function LiveCount(props: {areas: string[]}) {
  const [hydrated, setHydrated] = createSignal(false);
  onMount(() => setHydrated(true));
  const live = () => (hydrated() ? fleet.count(props.areas) : undefined);
  const local = () => props.areas.length > 1;

  return (
    <Show when={local() ? live() !== null : live()}>
      <span class={styles.live} classList={{shimmer: live() === undefined}}>
        <Show when={live()} fallback={live() === 0 && 'Ningún bus en vivo ahora'}>
          {(n) => (
            <>
              <span class={styles.dot} aria-hidden='true' />
              <span>
                <b>{count(n())}</b> {n() === 1 ? 'bus' : 'buses'} en vivo
              </span>
            </>
          )}
        </Show>
      </span>
    </Show>
  );
}
