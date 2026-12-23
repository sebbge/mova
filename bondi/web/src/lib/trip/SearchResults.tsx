import {meters} from '~/lib/domain/geo';
import {createEffect, createSignal, For, Match, on, onCleanup, Show, Switch, type JSX} from 'solid-js';
import {api} from '~/lib/api/client';
import type {PlaceHit, PlaceKind, StopHit} from '~/lib/api/types';
import bus from '~/lib/assets/bus.svg?raw';
import chevronRight from '~/lib/assets/chevron-right.svg?raw';
import mapPinOff from '~/lib/assets/map-pin-off.svg?raw';
import mapPin from '~/lib/assets/map-pin.svg?raw';
import map from '~/lib/assets/map.svg?raw';
import route from '~/lib/assets/route.svg?raw';
import signpost from '~/lib/assets/signpost.svg?raw';
import {here} from '~/lib/domain/here';
import {regionById} from '~/lib/domain/regions';
import {distance, fullStopName} from '~/lib/format';
import Icon from '~/lib/ui/icons/Icon';
import parts from '~/lib/ui/sheet/parts.module.css';
import {SETTLE_MS} from '~/lib/ui/sheet/Sheet';
import {Candidate, endpointParam} from './endpoint';
import styles from './SearchResults.module.css';

const DEBOUNCE_MS = 250;

interface Hit {
  candidate: Candidate;
  icon: string;
  stop: boolean;
}

const PLACE_ICON: Record<PlaceKind, string> = {zone: map, poi: mapPin, street: route, corner: signpost};

const fromPlace = (hit: PlaceHit): Hit => ({
  candidate: {
    endpoint: {kind: 'place', id: hit.id},
    lat: hit.lat,
    lng: hit.lng,
    name: hit.name,
    category: hit.category,
    context: hit.context ?? regionById(hit.area)?.name,
  },
  icon: PLACE_ICON[hit.kind],
  stop: false,
});

const fromStop = (hit: StopHit): Hit => ({
  candidate: Candidate.stop(hit.id, hit, fullStopName(hit.name, hit.station), regionById(hit.area)?.name),
  icon: bus,
  stop: true,
});

function CandidateLabel(props: {candidate: Candidate}) {
  const away = () => {
    const fix = here.granted ? here.fix : null;
    return fix ? meters(fix, props.candidate) : null;
  };
  const kind = () => {
    const {category, context} = props.candidate;
    return context ? `${category} en ${context}` : category;
  };

  return (
    <span class={styles.label}>
      <span class={styles.kind}>
        {kind()}
        <Show when={away()}>{(m) => ` · ${distance(m())}`}</Show>
      </span>
      <span class={styles.name}>{props.candidate.name}</span>
    </span>
  );
}

function ConfirmButton(props: {candidate: Candidate; confirm: string; onConfirm: (c: Candidate) => void}) {
  return (
    <button class={`${parts.primary} ${styles.confirm}`} onClick={() => props.onConfirm(props.candidate)}>
      {props.confirm}
    </button>
  );
}

export function CandidateDetail(props: {
  candidate: Candidate;
  confirm: string;
  onConfirm: (c: Candidate) => void;
  children?: JSX.Element;
}) {
  return (
    <div class={styles.detail}>
      <CandidateLabel candidate={props.candidate} />
      <div class={styles.actions}>
        <ConfirmButton candidate={props.candidate} confirm={props.confirm} onConfirm={props.onConfirm} />
        {props.children}
      </div>
    </div>
  );
}

export default function SearchResults(props: {
  term: string;
  near?: {lat: number; lng: number};
  selected: Candidate | null;
  confirm: string;
  onSelect: (candidate: Candidate | null) => void;
  onConfirm: (candidate: Candidate) => void;
}) {
  const [hits, setHits] = createSignal<Hit[]>([]);
  const [status, setStatus] = createSignal<'idle' | 'loading' | 'error'>('idle');

  let timer: ReturnType<typeof setTimeout> | undefined;
  let inflight: AbortController | undefined;
  onCleanup(() => {
    clearTimeout(timer);
    inflight?.abort();
  });

  createEffect(
    on(
      () => props.term,
      (q) => {
        clearTimeout(timer);
        inflight?.abort();
        if (!q) {
          setHits([]);
          setStatus('idle');
          return;
        }
        setStatus('loading');
        timer = setTimeout(async () => {
          const controller = new AbortController();
          inflight = controller;
          const o = {signal: controller.signal};
          const near = props.near;
          const [p, s] = await Promise.allSettled([api.searchPlaces(q, near, o), api.searchStops(q, near, o)]);
          if (controller.signal.aborted) return;
          setHits([
            ...(p.status === 'fulfilled' ? p.value.map(fromPlace) : []),
            ...(s.status === 'fulfilled' ? s.value.map(fromStop) : []),
          ]);
          setStatus(p.status === 'rejected' && s.status === 'rejected' ? 'error' : 'idle');
        }, DEBOUNCE_MS);
      }
    )
  );

  const selectedKey = () => (props.selected ? endpointParam(props.selected.endpoint) : null);

  return (
    <Show when={props.term}>
      <ul class={`${styles.results} sheet-scroll`}>
        <Switch>
          <Match when={status() === 'error'}>
            <li class={styles.note}>No pudimos buscar ahora. Revisá la conexión.</li>
          </Match>
          <Match when={status() === 'idle' && hits().length === 0}>
            <li class={styles.empty}>
              <Icon svg={mapPinOff} size={32} />
              <p>No encontramos lugares ni paradas con ese nombre. Probá otra búsqueda o elegí un punto en el mapa.</p>
            </li>
          </Match>
        </Switch>
        <For each={hits()}>
          {({candidate: hit, icon, stop}) => {
            const open = () => selectedKey() === endpointParam(hit.endpoint);
            let item: HTMLLIElement | undefined;
            createEffect(() => {
              if (!open()) return;
              const timer = setTimeout(() => item?.scrollIntoView({block: 'nearest', behavior: 'smooth'}), SETTLE_MS);
              onCleanup(() => clearTimeout(timer));
            });
            return (
              <li ref={item} classList={{[styles.open]: open()}}>
                <button class={styles.hit} aria-expanded={open()} onClick={() => props.onSelect(open() ? null : hit)}>
                  <span class={styles.badge} classList={{[styles.stop]: stop}}>
                    <Icon svg={icon} size={20} />
                  </span>
                  <CandidateLabel candidate={hit} />
                  <Show when={!open()}>
                    <Icon class={styles.chevron} svg={chevronRight} size={18} />
                  </Show>
                </button>
                <Show when={open()}>
                  <ConfirmButton candidate={hit} confirm={props.confirm} onConfirm={props.onConfirm} />
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
    </Show>
  );
}
