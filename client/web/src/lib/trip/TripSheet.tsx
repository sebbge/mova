import {For, Match, Show, Switch} from 'solid-js';
import type {Itinerary, LineChoice, TravelMode} from '~/lib/api/types';
import arrowUpDown from '~/lib/assets/arrow-up-down.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import parts from '~/lib/ui/sheet/parts.module.css';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import type {Field} from './endpoint';
import {firstBus} from './itinerary';
import ItineraryDetail from './ItineraryDetail';
import ItineraryRow from './ItineraryRow';
import type {LiveBoard} from './LiveBoard';
import TripOptions from './TripOptions';
import type {TripFeed} from './TripFeed';
import styles from './TripSheet.module.css';

export function TripHeader() {
  return (
    <div class={`${parts.band} ${styles.band}`}>
      <SheetHeader title='Planificar viaje' />
    </div>
  );
}

export default function TripSheet(props: {
  feed: TripFeed;
  live: LiveBoard;
  selected: number;
  detailed: Itinerary | null;
  mode: TravelMode;
  at: string | null;
  onEdit: (field: Field) => void;
  onSwap: () => void;
  onAt: (at: string | null) => void;
  onSelect: (index: number) => void;
  onDetails: () => void;
  onSelectStop: (ref: string, name: string) => void;
  onSelectLine: (choice: LineChoice) => void;
}) {
  const origin = () => props.feed.a?.label ?? 'el origen';
  const destination = () => props.feed.b?.label ?? 'el destino';

  return (
    <>
      <TripHeader />

      <Show
        when={props.detailed}
        fallback={
          <div class={`${styles.body} sheet-scroll`}>
            <div class={styles.ends}>
              <button
                class={styles.end}
                onClick={() => props.onEdit('a')}
                aria-label={`Cambiar el origen: ${origin()}`}>
                <span class={`${styles.dot} ${styles.origin}`} aria-hidden='true'>
                  A
                </span>
                <span class={styles.place}>{props.feed.a?.label ?? 'Origen'}</span>
              </button>
              <button
                class={styles.end}
                onClick={() => props.onEdit('b')}
                aria-label={`Cambiar el destino: ${destination()}`}>
                <span class={`${styles.dot} ${styles.destination}`} aria-hidden='true'>
                  B
                </span>
                <span class={styles.place}>{props.feed.b?.label ?? 'Destino'}</span>
              </button>
              <button class={styles.swap} onClick={() => props.onSwap()} aria-label='Invertir origen y destino'>
                <Icon svg={arrowUpDown} size={18} />
              </button>
            </div>

            <div class={styles.settings}>
              <TripOptions mode={props.mode} at={props.at} onAt={props.onAt} />
            </div>

            <Switch>
              <Match when={props.feed.hereFailed && !props.feed.a}>
                <div class={styles.note}>
                  <p>No pudimos obtener tu ubicación.</p>
                  <button class={`${parts.primary} ${styles.action}`} onClick={() => props.onEdit('a')}>
                    Elegir el origen
                  </button>
                </div>
              </Match>
              <Match when={props.feed.status === 'locating'}>
                <p class={styles.note} role='status'>
                  Buscando tu ubicación…
                </p>
              </Match>
              <Match when={props.feed.status === 'loading'}>
                <p class='sr-only' role='status'>
                  Calculando el viaje
                </p>
                <ul class={styles.skeleton} aria-hidden='true'>
                  <For each={[0, 1, 2]}>
                    {() => (
                      <li>
                        <span class={`shimmer ${styles.wide}`} />
                        <span class='shimmer' />
                        <span class={`shimmer ${styles.narrow}`} />
                      </li>
                    )}
                  </For>
                </ul>
              </Match>
              <Match when={props.feed.status === 'preparing'}>
                <div class={styles.note}>
                  <p>El planificador se está preparando. Probá en unos segundos.</p>
                  <button class={`${parts.primary} ${styles.action}`} onClick={() => props.feed.retry()}>
                    Reintentar
                  </button>
                </div>
              </Match>
              <Match when={props.feed.status === 'error'}>
                <div class={styles.note}>
                  <p>No pudimos calcular el viaje. Revisá la conexión.</p>
                  <button class={`${parts.primary} ${styles.action}`} onClick={() => props.feed.retry()}>
                    Reintentar
                  </button>
                </div>
              </Match>
              <Match when={props.feed.status === 'empty'}>
                <div class={styles.note}>
                  <p>
                    No encontramos cómo llegar a esa hora. Probá con otra hora o con puntos más cerca de una parada.
                  </p>
                </div>
              </Match>
              <Match when={props.feed.status === 'ready'}>
                <ul class={styles.options}>
                  <For each={props.feed.itineraries}>
                    {(itinerary, i) => (
                      <li>
                        <ItineraryRow
                          itinerary={itinerary}
                          live={props.live.eta(firstBus(itinerary))}
                          next={props.live.next(firstBus(itinerary))}
                          selected={i() === props.selected}
                          onSelect={() => props.onSelect(i())}
                          onDetails={() => props.onDetails()}
                        />
                      </li>
                    )}
                  </For>
                </ul>
              </Match>
            </Switch>
          </div>
        }>
        {(itinerary) => (
          <div class={styles.body}>
            <ItineraryDetail
              itinerary={itinerary()}
              live={props.live.eta(firstBus(itinerary()))}
              originLabel={origin()}
              destinationLabel={destination()}
              onSelectStop={props.onSelectStop}
              onSelectLine={props.onSelectLine}
            />
          </div>
        )}
      </Show>
    </>
  );
}
