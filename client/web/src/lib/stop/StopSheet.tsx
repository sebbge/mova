import {For, Match, Show, Switch} from 'solid-js';
import type {Stop, StopLine} from '~/lib/api/types';
import {mainService, orderedSiblings, providerInfo, servicesOf, stopKicker} from '~/lib/domain/providers';
import {rawId} from '~/lib/format';
import ServiceIcon from '~/lib/ui/icons/ServiceIcon';
import StopIcon from '~/lib/ui/icons/StopIcon';
import SourceCredit from '~/lib/ui/SourceCredit';
import parts from '~/lib/ui/sheet/parts.module.css';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import SheetTabs from '~/lib/ui/sheet/SheetTabs';
import ArrivalRow from './ArrivalRow';
import ArrivalsSkeleton from './ArrivalsSkeleton';
import styles from './StopSheet.module.css';

export default function StopSheet(props: {
  stop: Stop | null;
  stopRef: string; // before the backend answers
  stopName?: string; // skips "loading"
  arrivals: StopLine[];
  loading: boolean;
  failed?: boolean;
  waitingLive?: boolean;
  refreshing?: boolean;
  onSelectLine?: (line: string, destination?: string, company?: string) => void;
  onHoverLine?: (line: string, destination?: string) => void;
  onSelectService?: (ref: string) => void; // same shelter, already loaded
}) {
  const ref = () => props.stop?.stop_id ?? props.stopRef;
  const sources = () => props.stop?.sources ?? [];
  const service = () => mainService(sources());
  const title = () => props.stop?.stop_name ?? props.stopName ?? 'Cargando…';
  const current = () => providerInfo(sources()[0]);
  const only = () => (servicesOf(sources()).length === 1 ? current().only : undefined);
  const tabs = () =>
    orderedSiblings(props.stop?.siblings ?? []).map((s) => {
      const info = providerInfo(s.sources[0]);
      return {id: s.id, letter: info.letter, label: info.label};
    });

  return (
    <>
      <div class={`${parts.band} ${styles.band} ${styles[service()] ?? ''}`}>
        <SheetHeader
          kicker={stopKicker(sources(), title(), rawId(props.stop?.siblings?.[0]?.id ?? ref()), props.stop?.station)}
          title={title()}
          lead={<StopIcon />}
        />

        <Show
          when={tabs().length >= 2}
          fallback={
            <Show when={only()}>
              <p class={styles.only}>
                <ServiceIcon letter={current().letter} />
                {only()}
              </p>
            </Show>
          }>
          <SheetTabs
            label='Tipo de servicio'
            tabs={tabs()}
            active={ref()}
            onSelect={(r) => props.onSelectService?.(r)}
            tab={(t) => (
              <>
                <ServiceIcon letter={t.letter} />
                {t.label}
              </>
            )}
          />
        </Show>
      </div>

      <div class={`${styles.list} ${styles[service()] ?? ''}`}>
        <Switch
          fallback={
            <>
              <Switch>
                <Match when={props.waitingLive}>
                  <p class={`${styles.stale} ${styles.waiting}`} role='status'>
                    Cargando datos en tiempo real…
                  </p>
                </Match>
                <Match when={props.refreshing}>
                  <p class={`${styles.stale} ${styles.waiting}`} role='status'>
                    Actualizando…
                  </p>
                </Match>
                <Match when={props.failed}>
                  <p class={styles.stale}>No se pudo actualizar el tiempo real. Lo que ves puede no estar al día.</p>
                </Match>
              </Switch>
              <ul class={`${styles.lines} sheet-scroll`}>
                <For each={props.arrivals}>
                  {(line) => (
                    <li>
                      <ArrivalRow
                        line={line}
                        split={service() === 'inter'}
                        onClick={() => props.onSelectLine?.(line.line, line.destination ?? undefined, line.company)}
                        onHover={() => props.onHoverLine?.(line.line, line.destination ?? undefined)}
                      />
                    </li>
                  )}
                </For>
              </ul>
            </>
          }>
          <Match when={props.loading && props.arrivals.length === 0}>
            <p class='sr-only' role='status'>
              Buscando llegadas
            </p>
            <ArrivalsSkeleton />
          </Match>
          <Match when={props.arrivals.length === 0}>
            <p class={styles.note}>
              {props.failed
                ? 'Servicio no disponible. Revisa tu conexión a internet o inténtalo más tarde.'
                : 'No hay llegadas previstas ahora.'}
            </p>
          </Match>
        </Switch>
        <SourceCredit provider={sources()[0]} tinted />
      </div>
    </>
  );
}
