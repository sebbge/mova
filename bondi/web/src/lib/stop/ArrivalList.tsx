import {createMemo, createSignal, For, Match, Show, Switch, type Accessor, type JSX} from 'solid-js';
import type {StopLine} from '~/lib/api/types';
import planilla from '~/lib/assets/notepad-text.svg?raw';
import radio from '~/lib/assets/radio.svg?raw';
import {foldFrom} from '~/lib/ui/fold';
import Icon from '~/lib/ui/icons/Icon';
import {keepFocus} from '~/lib/ui/keepFocus';
import {moveRows} from '~/lib/ui/moveRows';
import panel from '~/lib/ui/Panel.module.css';
import styles from './ArrivalList.module.css';
import ArrivalsSkeleton from './ArrivalsSkeleton';
import DishIcon from './DishIcon';

function keyed(lines: StopLine[]): Map<string, StopLine> {
  const rows = new Map<string, StopLine>();
  for (const line of lines) {
    const key = `${line.company}|${line.line}|${line.destination ?? ''}`;
    rows.set(rows.has(key) ? `${key}|${rows.size}` : key, line);
  }
  return rows;
}

export default function ArrivalList(props: {
  lines: StopLine[];
  loading: boolean;
  failed?: boolean;
  waitingLive?: boolean;
  refreshing?: boolean;
  skeleton?: number;
  limit?: number;
  timetables?: string; // href
  children: (line: Accessor<StopLine>) => JSX.Element;
}) {
  const [all, setAll] = createSignal(false);
  const shown = () => props.lines.length > 0;
  const rows = createMemo(() => keyed(props.limit && !all() ? props.lines.slice(0, props.limit) : props.lines));
  const row = (key: string) => createMemo<StopLine>((last) => rows().get(key) ?? last!);
  let list: HTMLUListElement | undefined;
  // eslint-disable-next-line solid/reactivity
  keepFocus(() => list, rows);
  // eslint-disable-next-line solid/reactivity
  moveRows(() => list, rows);
  const live = () => props.lines.some((l) => l.arrivals.some((a) => a.live));
  const searching = createMemo(() => Boolean(props.loading || props.waitingLive || props.refreshing));
  const status = () => {
    if (!shown()) return undefined;
    if (props.waitingLive) return {text: 'Cargando tiempo real…'};
    if (props.refreshing) return {text: 'Actualizando…'};
    if (!props.failed) return undefined;
    return {
      text: live() ? 'No se pudo actualizar el tiempo real' : 'Sin tiempo real: mostramos la planilla',
      failed: true,
    };
  };
  const estimated = () => [...rows().values()].some((l) => l.arrivals[0]?.zonal || l.arrivals[0]?.interpolated);

  return (
    <>
      <div class={`${panel.strip} ${styles.strip}`}>
        <div class={styles.heading}>
          <Show when={searching() || live()} fallback={<Icon svg={planilla} size={16} class={styles.source} />}>
            <DishIcon searching={searching()} class={styles.source} />
          </Show>
          <h2 class={panel.title} classList={{'sr-only': !!status()}}>
            Próximas llegadas
          </h2>
          <Show when={status()}>
            {(status) => (
              <span class={styles.status} classList={{[styles.failed]: !!status().failed}} role='status'>
                {status().text}
              </span>
            )}
          </Show>
        </div>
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
            <ul class={panel.list} ref={list}>
              <For each={[...rows().keys()]}>{(key) => <li>{props.children(row(key))}</li>}</For>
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
