import {meters} from '~/lib/domain/geo';
import {createEffect, createSignal, on, onCleanup, Show} from 'solid-js';
import type {Bus, BusFreshness, RouteStop} from '~/lib/api/types';
import chevronRight from '~/lib/assets/chevron-right.svg?raw';
import route from '~/lib/assets/route.svg?raw';
import {DIRECTIONS} from '~/lib/domain/courses';
import {stopNumber} from '~/lib/domain/providers';
import {ago, busLineParts, delayLabel, distance, fullStopName, rawId} from '~/lib/format';
import LineLead from '~/lib/line/LineLead';
import Icon from '~/lib/ui/icons/Icon';
import MetaIcons from '~/lib/ui/icons/MetaIcons';
import {companyListVar, companySheetVar, freshnessVar} from '~/lib/ui/palette';
import parts from '~/lib/ui/sheet/parts.module.css';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import SplitPill from '~/lib/ui/SplitPill';
import styles from './BusSheet.module.css';

const CONFIDENCE: Record<BusFreshness, string> = {
  live: 'En vivo',
  low_precision: 'Aproximado',
  imprecise: 'Débil',
};

export default function BusSheet(props: {
  bus: Bus;
  provider?: string;
  direction?: number; // 0 outbound, 1 inbound
  stops?: RouteStop[]; // in order
  onShowLine?: () => void;
  previewStop?: string | null; // marked on the map
  onSelectStop?: (stopId: string, name?: string) => void;
}) {
  const split = () => busLineParts(props.bus);
  // pin color, lower in dark
  const company = () => companySheetVar(props.bus.company);
  const previewing = () => props.previewStop != null && props.previewStop === props.bus.next_stop?.id;

  const sense = () => (props.direction === undefined ? undefined : DIRECTIONS[props.direction]);
  const subtitle = () => {
    const origin = props.bus.origin;
    if (!origin) return sense() ?? '';
    return sense() ? `${sense()} desde ${origin}` : `desde ${origin}`;
  };

  const [failedPhoto, setFailedPhoto] = createSignal<string>();
  const photo = () => (props.bus.photo_url !== failedPhoto() ? props.bus.photo_url : undefined);
  const credit = () =>
    [
      props.bus.photo_of_model && 'Foto ilustrativa del modelo',
      props.bus.photo_credit && `Foto: ${props.bus.photo_credit}`,
    ]
      .filter(Boolean)
      .join(' · ');
  const vehicle = () => [props.bus.model, props.bus.year].filter(Boolean).join(' · ');

  // 0 when stopped
  const speed = () => (props.bus.still ? 0 : props.bus.speed === undefined ? undefined : Math.round(props.bus.speed));

  // new reading restarts the clock
  const [now, setNow] = createSignal(Date.now());
  createEffect(
    on(
      () => props.bus.timestamp,
      () => {
        setNow(Date.now());
        const timer = setInterval(() => setNow(Date.now()), 1_000);
        onCleanup(() => clearInterval(timer));
      }
    )
  );
  const signal = () => ago(props.bus.timestamp, now());

  const at = () => {
    const id = props.bus.next_stop?.id;
    return id && props.stops ? props.stops.findIndex((s) => s.stop_id === id) : -1;
  };
  const after = () => (at() >= 0 ? props.stops?.[at() + 1] : undefined);
  // straight line
  const away = () => {
    const stop = at() >= 0 ? props.stops?.[at()] : undefined;
    if (!stop) return undefined;
    return `~${distance(Math.round(meters(props.bus.location, stop) / 10) * 10)}`;
  };
  const delay = () => delayLabel(props.bus.delay_min);
  const facts = () => [away(), delay()].filter(Boolean).join(' · ');

  return (
    <>
      <div class={`${parts.band} ${styles.band}`} style={{'--sheet-header-bg': company()}}>
        <SheetHeader
          title={props.bus.destination ?? (props.bus.line ? `Línea ${split().line}` : 'Línea sin confirmar')}
          subtitle={subtitle()}
          lead={<LineLead line={split().line} company={split().company} />}
        />
      </div>

      <div
        class={`${styles.content} sheet-scroll`}
        style={{'--list': companyListVar(props.bus.company), '--route': company()}}>
        <Show when={photo()}>
          {(src) => (
            <figure class={styles.figure}>
              <img
                class={styles.photo}
                src={src()}
                alt={`${props.bus.model ?? 'Unidad'} de ${props.bus.company}`}
                onError={() => setFailedPhoto(src())}
              />
              <Show when={credit()}>
                <figcaption class={styles.credit}>{credit()}</figcaption>
              </Show>
            </figure>
          )}
        </Show>

        <section class={styles.identity} aria-label='Estado de la unidad'>
          <div class={styles.top}>
            <SplitPill
              color={company()}
              lead={
                props.bus.company ? (
                  <>
                    <Show when={props.bus.logo_url}>{(logo) => <img class={styles.logo} src={logo()} alt='' />}</Show>
                    {props.bus.company}
                  </>
                ) : undefined
              }>
              N° {props.bus.unit}
            </SplitPill>
            <div class={styles.telemetry}>
              {/* freshness color, never company */}
              <p class={styles.state} style={{'--dot': freshnessVar(true, props.bus.freshness)}}>
                <span class={styles.confidence}>
                  <span class={styles.dot} aria-hidden='true'>
                    {/* new reading replays the beam */}
                    <Show when={props.bus.timestamp} keyed>
                      <span class={styles.beam} />
                    </Show>
                  </span>
                  {CONFIDENCE[props.bus.freshness]}
                </span>
                <Show when={signal()}>{(text) => <span class={styles.ago}>{text()}</span>}</Show>
              </p>
              <Show when={speed() !== undefined}>
                <span class={styles.divider} aria-hidden='true' />
                <p class={styles.speed}>
                  <span class={styles.value}>{speed()}</span>
                  <span class={styles.per}>km/h</span>
                </p>
              </Show>
            </div>
          </div>
          <Show when={vehicle()}>
            <p class={styles.vehicle}>{vehicle()}</p>
          </Show>
          <MetaIcons bus={props.bus} labeled />
        </section>

        <Show
          when={props.bus.next_stop}
          fallback={<Show when={delay()}>{(text) => <p class={styles.delay}>{text()}</p>}</Show>}>
          {(next) => (
            <section class={styles.next} aria-label='Próximas paradas'>
              <p class={styles.head}>
                Próxima parada
                <Show when={facts()}>
                  <span class={styles.facts}>{facts()}</span>
                </Show>
              </p>
              <ol class={styles.track}>
                <li>
                  <button
                    class={styles.stop}
                    classList={{[styles.previewing]: previewing()}}
                    aria-current={previewing() ? 'location' : undefined}
                    onClick={() => props.onSelectStop?.(next().id, next().name)}>
                    <span class={styles.node} aria-hidden='true' />
                    <span class={styles.label}>
                      <span class={styles.name}>
                        {next().name}
                        <Show when={previewing()}>
                          <span class='sr-only'>, ver llegadas</span>
                        </Show>
                      </span>
                      <Show when={stopNumber(props.provider, rawId(next().id))}>
                        {(text) => <span class={styles.code}>{text()}</span>}
                      </Show>
                    </span>
                    <Show when={previewing()}>
                      <Icon class={styles.chevron} svg={chevronRight} size={18} />
                    </Show>
                  </button>
                </li>
                <Show when={after()}>
                  {(stop) => (
                    <li class={styles.after}>
                      <span class={styles.node} aria-hidden='true' />
                      Luego: {fullStopName(stop().stop_name, stop().station)}
                    </li>
                  )}
                </Show>
              </ol>
            </section>
          )}
        </Show>

        <Show when={props.onShowLine}>
          {(onShowLine) => (
            <div class={styles.footer}>
              <button class={styles.line} onClick={() => onShowLine()()}>
                <Icon svg={route} size={18} />
                Ver toda la línea
              </button>
            </div>
          )}
        </Show>
      </div>
    </>
  );
}
