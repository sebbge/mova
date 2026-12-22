import {For, Show} from 'solid-js';
import type {Itinerary} from '~/lib/api/types';
import {arrivalSpoken, clock, distance, duration, eta, fareLabel} from '~/lib/format';
import LineBadge from '~/lib/line/LineBadge';
import walk from '~/lib/assets/walk.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import parts from '~/lib/ui/sheet/parts.module.css';
import {firstBus, shownLines} from './itinerary';
import styles from './ItineraryRow.module.css';

const NOW_MS = 60_000;

export default function ItineraryRow(props: {
  itinerary: Itinerary;
  live?: number;
  next?: number;
  selected: boolean;
  onSelect: () => void;
  onDetails: () => void;
}) {
  const bus = () => firstBus(props.itinerary);
  const leaveNow = () => Date.parse(props.itinerary.departure) - Date.now() <= NOW_MS;

  return (
    <div class={styles.row} classList={{[styles.selected]: props.selected}}>
      <button class={styles.pick} aria-pressed={props.selected} onClick={() => props.onSelect()}>
        <span class={styles.leave}>
          {leaveNow() ? 'Salir ahora' : `Salir a las ${clock(props.itinerary.departure)}`}
        </span>

        <span class={styles.top}>
          <span class={styles.duration}>{duration(props.itinerary.duration_s)}</span>
          <Show when={bus()}>
            {(leg) => (
              <Show
                when={props.live !== undefined}
                fallback={
                  <span class={styles.depart}>
                    {leg().line} pasa a las {clock(leg().departure)}
                  </span>
                }>
                <span class={`${styles.depart} ${styles.live}`}>
                  <span aria-hidden='true'>
                    {leg().line} en {eta(props.live)}
                  </span>
                  <span class='sr-only'>
                    El {leg().line} pasa {arrivalSpoken({eta: props.live, live: true})}
                  </span>
                  <Show when={props.next !== undefined}>
                    <span class={styles.next}>Luego en {eta(props.next)}</span>
                  </Show>
                </span>
              </Show>
            )}
          </Show>
        </span>

        <span class={styles.legs}>
          <For each={props.itinerary.legs}>
            {(leg, i) => (
              <>
                <Show when={i() > 0}>
                  <span class={styles.sep} aria-hidden='true'>
                    ›
                  </span>
                </Show>
                {leg.mode === 'walk' ? (
                  <span class={styles.walk} title={`A pie ${distance(leg.distance_m)}`}>
                    <Icon svg={walk} size={16} />
                    <span>{Math.max(1, Math.round(leg.duration_s / 60))} min</span>
                  </span>
                ) : (
                  <span class={styles.lines}>
                    <For each={shownLines(leg).shown}>
                      {(choice) => <LineBadge line={choice.line} company={choice.company ?? undefined} size='sm' />}
                    </For>
                    <Show when={shownLines(leg).more}>{(more) => <span class={styles.more}>+{more()}</span>}</Show>
                  </span>
                )}
              </>
            )}
          </For>
        </span>

        <span class={styles.bottom}>
          <span class={styles.times}>Llegada a las {clock(props.itinerary.arrival)}</span>
          <span class={styles.dot} aria-hidden='true'>
            ·
          </span>
          <span class={styles.fare} classList={{[styles.unknown]: props.itinerary.fare.total === null}}>
            {fareLabel(props.itinerary.fare)}
          </span>
          <span class={styles.dot} aria-hidden='true'>
            ·
          </span>
          <span>{distance(props.itinerary.walk_m)} a pie</span>
        </span>
      </button>

      <Show when={props.selected}>
        <button class={`${parts.primary} ${styles.details}`} onClick={() => props.onDetails()}>
          Detalles
        </button>
      </Show>
    </div>
  );
}
