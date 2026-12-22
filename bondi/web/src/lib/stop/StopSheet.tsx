import {createEffect, on, Show} from 'solid-js';
import type {Stop, StopLine} from '~/lib/api/types';
import {mainService, orderedSiblings, SERVICE_INFO, stopKicker} from '~/lib/domain/providers';
import {rawId} from '~/lib/format';
import ServiceIcon from '~/lib/ui/icons/ServiceIcon';
import StopIcon from '~/lib/ui/icons/StopIcon';
import SourceCredit from '~/lib/ui/SourceCredit';
import parts from '~/lib/ui/sheet/parts.module.css';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import SheetTabs from '~/lib/ui/sheet/SheetTabs';
import ArrivalList from './ArrivalList';
import ArrivalRow from './ArrivalRow';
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
  let scroll: HTMLDivElement | undefined;
  const services = () => props.stop?.services ?? [];
  const service = () => mainService(services());
  const title = () => props.stop?.stop_name ?? props.stopName ?? 'Cargando…';
  const current = () => SERVICE_INFO[service()];
  const only = () => (services().length === 1 ? current().only : undefined);
  const tabs = () =>
    orderedSiblings(props.stop?.siblings ?? []).map((s) => {
      const info = SERVICE_INFO[mainService(s.services)];
      return {id: s.id, letter: info.letter, label: info.label};
    });

  createEffect(on(ref, () => scroll?.scrollTo({top: 0}), {defer: true}));

  return (
    <>
      <div class={`${parts.band} ${styles.band} ${styles[service()] ?? ''}`}>
        <SheetHeader
          kicker={stopKicker(props.stop ?? {sources: []}, rawId(props.stop?.siblings?.[0]?.id ?? ref()))}
          title={title()}
          lead={
            <span class={parts.tile}>
              <StopIcon size={24} />
            </span>
          }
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

      <div class={styles.list}>
        <div ref={scroll} class={`${styles.scroll} sheet-scroll`}>
          <ArrivalList
            lines={props.arrivals}
            loading={props.loading}
            failed={props.failed}
            waitingLive={props.waitingLive}
            refreshing={props.refreshing}>
            {(line) => (
              <ArrivalRow
                line={line()}
                split={service() === 'inter'}
                onClick={() => props.onSelectLine?.(line().line, line().destination ?? undefined, line().company)}
                onHover={() => props.onHoverLine?.(line().line, line().destination ?? undefined)}
              />
            )}
          </ArrivalList>
        </div>
        <SourceCredit provider={props.stop?.sources[0]} />
      </div>
    </>
  );
}
