import {createResource, Match, Show, Switch} from 'solid-js';
import {isServer} from 'solid-js/web';
import {api} from '~/lib/api/client';
import {quantity} from '~/lib/format';
import styles from './LiveBuses.module.css';

export default function LiveBuses(props: {region: string}) {
  // null: no figure to show
  const [live] = createResource(
    () => !isServer && props.region,
    (region) =>
      api.regionBuses(region).then(
        (buses) => buses.length,
        () => null
      )
  );

  return (
    <Show when={live() !== null}>
      <p class={styles.live} classList={{shimmer: live() === undefined, [styles.none]: live() === 0}}>
        <Switch>
          <Match when={live() === 0}>Ningún bus en vivo ahora</Match>
          <Match when={live()}>
            {(n) => (
              <>
                <span class={styles.dot} aria-hidden='true' />
                {quantity(n(), 'bus', 'buses')} en vivo ahora
              </>
            )}
          </Match>
        </Switch>
      </p>
    </Show>
  );
}
