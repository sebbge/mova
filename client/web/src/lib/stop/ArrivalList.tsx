import {createSignal, For, Match, Show, Switch, type JSX} from 'solid-js';
import type {StopLine} from '~/lib/api/types';
import radio from '~/lib/assets/radio.svg?raw';
import {foldFrom} from '~/lib/ui/fold';
import Icon from '~/lib/ui/icons/Icon';
import panel from '~/lib/ui/Panel.module.css';
import styles from './ArrivalList.module.css';
import ArrivalsSkeleton from './ArrivalsSkeleton';

export default function ArrivalList(props: {
  lines: StopLine[];
  loading: boolean;
  failed?: boolean;
  waitingLive?: boolean;
  refreshing?: boolean;
  skeleton?: number;
  limit?: number;
  timetables?: string; // href
  children: (line: StopLine) => JSX.Element;
}) {
  const [all, setAll] = createSignal(false);
  const shown = () => props.lines.length > 0;
  const rows = () => (props.limit && !all() ? props.lines.slice(0, props.limit) : props.lines);
  const status = () => {
    if (!shown()) return undefined;
    if (props.waitingLive) return {text: 'Cargando tiempo real…'};
    if (props.refreshing) return {text: 'Actualizando…'};
    if (!props.failed) return undefined;
    const live = props.lines.some((l) => l.arrivals.some((a) => a.live));
    return {
      text: live ? 'No se pudo actualizar el tiempo real' : 'Sin tiempo real: mostramos la planilla',
      failed: true,
    };
  };
  const estimated = () => rows().some((l) => l.arrivals[0]?.zonal || l.arrivals[0]?.interpolated);

  return (
    <>
      <div class={panel.strip}>
        <h2 class={panel.title} classList={{'sr-only': !!status()}}>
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
        <Show when={!status()?.failed}>
          <span class={styles.legend}>
            <span class={styles.live}>
              <Icon svg={radio} size={14} />
              En vivo
            </span>
            <span>Planilla</span>
            <Show when={estimated()}>
              <span class={styles.estimated} title='Planilla no disponible, se usó un valor estimado.'>
                Estimada
              </span>
            </Show>
          </span>
        </Show>
      </div>
      <Switch
        fallback={
          <>
            <ul class={panel.list}>
              <For each={rows()}>{(line) => <li>{props.children(line)}</li>}</For>
            </ul>
            <Show when={props.limit && props.lines.length > props.limit}>
              <button
                type='button'
                class={panel.more}
                onClick={(e) => foldFrom(e.currentTarget, () => !setAll(!all()))}>
                {all() ? 'Ocultar' : 'Ver todas'} ({props.lines.length})
              </button>
            </Show>
          </>
        }>
        <Match when={props.loading && !shown()}>
          <p class='sr-only' role='status'>
            Buscando llegadas
          </p>
          <ArrivalsSkeleton rows={props.skeleton} />
        </Match>
        <Match when={!shown()}>
          <p class={panel.note}>
            {props.failed
              ? 'Servicio no disponible. Revisa tu conexión a internet o inténtalo más tarde.'
              : 'No hay llegadas previstas ahora.'}
            <Show when={props.failed && props.timetables}>
              {(href) => (
                <>
                  {' '}
                  <a href={href()}>Ver los horarios de un día típico</a>
                </>
              )}
            </Show>
          </p>
        </Match>
      </Switch>
    </>
  );
}
