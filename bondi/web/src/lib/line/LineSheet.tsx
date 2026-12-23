import {createSignal, For, Show} from 'solid-js';
import type {Bus, CourseSide, LineCourse, Variant, StopLine} from '~/lib/api/types';
import chevronDown from '~/lib/assets/chevron-down.svg?raw';
import notepad from '~/lib/assets/notepad-text.svg?raw';
import {courseName, DIRECTIONS, sideOf} from '~/lib/domain/courses';
import {LIVE_ONLY_LABEL, providerOf} from '~/lib/domain/providers';
import {isSelected, type StopSelection} from '~/lib/domain/selection';
import {count, fullStopName, splitCompanyLine} from '~/lib/format';
import Icon from '~/lib/ui/icons/Icon';
import {companyPillVar} from '~/lib/ui/palette';
import parts from '~/lib/ui/sheet/parts.module.css';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import SheetTabs from '~/lib/ui/sheet/SheetTabs';
import SourceCredit from '~/lib/ui/SourceCredit';
import LineLead from './LineLead';
import styles from './LineSheet.module.css';
import RouteSkeleton from './RouteSkeleton';
import StopTrack from './StopTrack';

export default function LineSheet(props: {
  line: string;
  courses: LineCourse[] | null; // null while loading
  course: LineCourse | null;
  shape: Variant | null;
  variantRef: string | null;
  direction: number;
  origin: string | null;
  company?: string; // from where the user entered
  loading?: boolean; // skeletons until the direction is known
  liveOnly?: boolean;
  selected?: StopSelection;
  times?: (number | null)[]; // aligned with shape.stops
  buses?: Bus[];
  arrivals?: StopLine[]; // selected stop's
  arrivalsLoading?: boolean;
  onSelectSide?: (side: CourseSide) => void;
  onSelectStop?: (stopId: string, stopName?: string) => void;
  onOpenStop?: (stopId: string, stopName?: string) => void; // second tap on the selected stop
  onSchedule?: (stopId: string) => void;
}) {
  const [picking, setPicking] = createSignal(false);

  const split = () => (props.company ? splitCompanyLine(props.line, props.company) : {line: props.line});
  const company = () => props.company || split().company;
  const route = () => companyPillVar(company());
  // both always, a missing one is information
  const directions = () => DIRECTIONS.map((label, d) => ({id: String(d), label, disabled: !sideOf(props.course, d)}));
  const here = () => {
    const selected = props.selected;
    return props.shape && selected ? props.shape.stops.findIndex((s) => isSelected(selected, s.stop_id)) : -1;
  };
  const scheduleStop = () => (props.shape && !props.loading && here() >= 0 ? props.shape.stops[here()] : undefined);
  const courses = () => props.courses ?? [];

  function pick(course: LineCourse) {
    setPicking(false);
    const side = sideOf(course, props.direction) ?? course.outbound ?? course.inbound;
    if (side) props.onSelectSide?.(side);
  }

  return (
    <>
      <div class={`${parts.plain} ${styles.band}`}>
        <SheetHeader
          title={props.shape?.headsign ?? `Línea ${split().line}`}
          subtitle={props.origin ? `desde ${props.origin}` : ''}
          loading={props.loading}
          lead={<LineLead line={split().line} company={split().company} badge={company()} />}
        />
      </div>

      <div class={styles.content} style={{'--route': route()}}>
        <Show when={props.liveOnly}>
          <section class={styles.live}>
            <h3>{LIVE_ONLY_LABEL}</h3>
            <p>El recorrido y los horarios de esta línea no están disponibles.</p>
            <p>
              {props.buses?.length
                ? `Ahora hay ${count(props.buses.length)} ómnibus en servicio en el mapa.`
                : 'Sus ómnibus aparecen en el mapa cuando están en servicio.'}
            </p>
          </section>
        </Show>

        <Show when={!props.liveOnly && courses().length !== 1}>
          <section class={styles.variants}>
            <button
              class={styles.picker}
              aria-expanded={picking()}
              aria-controls='line-variants'
              disabled={courses().length === 0}
              onClick={() => setPicking(!picking())}>
              <span class={styles.label}>Recorrido</span>
              <Show when={courses().length > 0} fallback={<span class={`${styles.current} shimmer`} />}>
                <span class={styles.current}>{props.course ? courseName(props.course) : 'Elegí uno'}</span>
              </Show>
              <Icon svg={chevronDown} class={styles.chevron} classList={{[styles.up]: picking()}} />
            </button>
            <Show when={picking()}>
              {/* scrolls with many variants */}
              <div id='line-variants' class={`${styles.options} sheet-scroll`}>
                <For each={courses()}>
                  {(course) => (
                    <button
                      classList={{[styles.active]: course === props.course}}
                      aria-current={course === props.course || undefined}
                      onClick={() => pick(course)}>
                      {courseName(course)}
                    </button>
                  )}
                </For>
              </div>
            </Show>
          </section>
        </Show>

        <Show when={!props.liveOnly}>
          <section class={styles.stops} classList={{[styles.scheduled]: Boolean(scheduleStop())}}>
            <div class={styles.tabs}>
              {/* no tab until a direction resolves */}
              <SheetTabs
                label='Sentido'
                tabs={directions()}
                active={props.loading ? '' : String(props.direction)}
                onSelect={(id) => {
                  const side = sideOf(props.course, Number(id));
                  if (side) props.onSelectSide?.(side);
                }}
                tab={(d) => d.label}
              />
            </div>

            <Show
              when={!props.loading && props.shape}
              fallback={
                <>
                  <p class='sr-only' role='status'>
                    Cargando el recorrido
                  </p>
                  <div class='sheet-scroll'>
                    <RouteSkeleton />
                  </div>
                </>
              }>
              {(shape) => (
                <StopTrack
                  shape={shape()}
                  line={props.line}
                  here={here()}
                  times={props.times ?? []}
                  buses={props.buses ?? []}
                  arrivals={props.arrivals ?? []}
                  arrivalsLoading={props.arrivalsLoading ?? false}
                  onSelectStop={props.onSelectStop}
                  onOpenStop={props.onOpenStop}
                />
              )}
            </Show>

            <Show when={scheduleStop()}>
              {(stop) => (
                <button class={styles.schedule} onClick={() => props.onSchedule?.(stop().stop_id)}>
                  <Icon svg={notepad} size={20} />
                  <span class={styles.scheduleText}>
                    Ver planilla completa{' '}
                    <span class={styles.scheduleFor}>
                      <span class='sr-only'>para </span>
                      {fullStopName(stop().stop_name, stop().station)}
                    </span>
                  </span>
                </button>
              )}
            </Show>
          </section>
        </Show>

        <SourceCredit provider={props.variantRef ? providerOf(props.variantRef) : undefined} />
      </div>
    </>
  );
}
