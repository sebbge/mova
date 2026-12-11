import {For, Match, Show, Switch, type JSX} from 'solid-js';
import type {StopLine} from '~/lib/api/types';
import clock from '~/lib/assets/clock.svg?raw';
import radio from '~/lib/assets/radio.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import styles from './ArrivalList.module.css';
import ArrivalsSkeleton from './ArrivalsSkeleton';

export default function ArrivalList(props: {
  lines: StopLine[];
  loading: boolean;
  failed?: boolean;
  waitingLive?: boolean;
  refreshing?: boolean;
  skeleton?: number;
  children: (line: StopLine) => JSX.Element;
}) {
  const shown = () => props.lines.length > 0;
  const status = () => {
    if (!shown()) return undefined;
    if (props.waitingLive) return {text: 'Cargando tiempo real…'};
    if (props.refreshing) return {text: 'Actualizando…'};
    if (props.failed) return {text: 'No se pudo actualizar el tiempo real', failed: true};
  };

  return (
    <>
      <div class={styles.strip}>
        <h2 class={styles.title} classList={{'sr-only': !!status()}}>
          Próximas llegadas
        </h2>
        <Show when={status()}>
          {(status) => (
            <span
              class={styles.status}
              classList={{[styles.waiting]: !status().failed, [styles.failed]: !!status().failed}}
              role='status'>
              {status().text}
            </span>
          )}
        </Show>
        <span class={styles.legend}>
          <span class={styles.live}>
            <Icon svg={radio} size={14} />
            En vivo
          </span>
          <span>
            <Icon svg={clock} size={14} />
            Planilla
          </span>
        </span>
      </div>
      <Switch
        fallback={
          <ul class={styles.lines}>
            <For each={props.lines}>{(line) => <li>{props.children(line)}</li>}</For>
          </ul>
        }>
        <Match when={props.loading && !shown()}>
          <p class='sr-only' role='status'>
            Buscando llegadas
          </p>
          <ArrivalsSkeleton rows={props.skeleton} />
        </Match>
        <Match when={!shown()}>
          <p class={styles.note}>
            {props.failed
              ? 'Servicio no disponible. Revisa tu conexión a internet o inténtalo más tarde.'
              : 'No hay llegadas previstas ahora.'}
          </p>
        </Match>
      </Switch>
    </>
  );
}
