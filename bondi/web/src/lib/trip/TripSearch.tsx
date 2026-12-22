import {createEffect, createSignal, on, onCleanup, onMount, Show} from 'solid-js';
import cross from '~/lib/assets/cross.svg?raw';
import locateFixed from '~/lib/assets/locate-fixed.svg?raw';
import mapPin from '~/lib/assets/map-pin.svg?raw';
import search from '~/lib/assets/search.svg?raw';
import {here} from '~/lib/domain/here';
import Icon from '~/lib/ui/icons/Icon';
import {useSheet} from '~/lib/ui/sheet/context';
import {SheetLevel} from '~/lib/ui/sheet/Sheet';
import type {Candidate, Field} from './endpoint';
import SearchResults, {CandidateDetail} from './SearchResults';
import type {Place} from './TripFeed';
import styles from './TripSearch.module.css';
import {TripHeader} from './TripSheet';

const COPY: Record<Field, {title: string; confirm: string; target: string; opposite: string}> = {
  a: {title: '¿Desde dónde salís?', confirm: 'Desde aquí', target: 'el origen', opposite: 'Hacia'},
  b: {title: '¿A dónde vas?', confirm: 'Ir hacia aquí', target: 'el destino', opposite: 'Desde'},
};

// keyboard covers lower half
const softKeyboard = () => matchMedia('(pointer: coarse)').matches;

export default function TripSearch(props: {
  field: Field;
  opposite: Place | null;
  near: {lat: number; lng: number} | undefined;
  preview: Candidate | null;
  picking: boolean;
  onPreview: (candidate: Candidate | null) => void;
  onConfirm: (candidate: Candidate) => void;
  onHere: () => void;
  onPick: () => void;
  onStopPicking: () => void;
  onBack: () => void;
}) {
  const [term, setTerm] = createSignal('');
  const [locating, setLocating] = createSignal(false);
  const [hereFailed, setHereFailed] = createSignal(false);
  const copy = () => COPY[props.field];
  const sheet = useSheet();
  let input: HTMLInputElement | undefined;
  let panel: HTMLDivElement | undefined;

  onMount(() => {
    const opener = document.activeElement as HTMLElement | null;
    onCleanup(() => opener?.focus());
  });

  // the focused control unmounts
  createEffect(
    on(
      () => props.picking,
      (picking) => (picking ? panel : input)?.focus()
    )
  );

  function escape(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    props.onBack();
  }

  function raise() {
    if (softKeyboard()) sheet?.raise(SheetLevel.full);
  }

  function clear() {
    setTerm('');
    props.onPreview(null);
    input?.focus();
  }

  function select(candidate: Candidate | null) {
    if (candidate) {
      input?.blur();
      if (softKeyboard()) sheet?.lower(SheetLevel.half);
    }
    props.onPreview(candidate);
  }

  async function locate() {
    if (locating()) return;
    setLocating(true);
    setHereFailed(false);
    try {
      await here.locate();
      props.onHere();
    } catch {
      setHereFailed(true);
    } finally {
      setLocating(false);
    }
  }

  const byName = () => (
    <button class={styles.link} onClick={() => props.onStopPicking()}>
      Buscar por nombre
    </button>
  );

  return (
    <>
      <TripHeader />

      <div class={styles.body} on:keydown={escape}>
        <Show
          when={!props.picking}
          fallback={
            <div ref={panel} class={`${styles.picking} sheet-scroll`} tabindex='-1'>
              <Show
                when={props.preview}
                fallback={
                  <>
                    <p class={styles.hint}>Tocá el mapa o una parada para elegir {copy().target}.</p>
                    {byName()}
                  </>
                }>
                {(candidate) => (
                  <CandidateDetail candidate={candidate()} confirm={copy().confirm} onConfirm={props.onConfirm}>
                    {byName()}
                  </CandidateDetail>
                )}
              </Show>
            </div>
          }>
          <section class={styles.query} aria-labelledby='trip-query'>
            <h3 id='trip-query' class={styles.title}>
              {copy().title}
            </h3>
            <Show when={props.opposite}>
              {(other) => (
                <span class={styles.tag}>
                  {copy().opposite}: {other().label}
                </span>
              )}
            </Show>
            <div class={styles.search}>
              <Icon svg={search} size={20} />
              <input
                ref={input}
                value={term()}
                onInput={(e) => setTerm(e.currentTarget.value)}
                onFocus={raise}
                placeholder='Buscar dirección, parada o lugar'
                aria-labelledby='trip-query'
                autocomplete='off'
                type='search'
              />
              <Show when={term()}>
                <button class={styles.clear} onClick={clear} aria-label='Borrar búsqueda'>
                  <Icon svg={cross} size={16} />
                </button>
              </Show>
            </div>
            <div class={styles.shortcuts}>
              <Show when={props.field === 'a'}>
                <button
                  class={styles.shortcut}
                  classList={{[styles.dim]: !here.granted}}
                  aria-busy={locating() || undefined}
                  onClick={() => void locate()}>
                  <Icon svg={locateFixed} size={18} />
                  Mi ubicación
                </button>
              </Show>
              <button class={styles.shortcut} onClick={() => props.onPick()}>
                <Icon svg={mapPin} size={18} />
                Elegir en el mapa
              </button>
            </div>
            <Show when={hereFailed()}>
              <p class={styles.hint}>No pudimos obtener tu ubicación. Revisá el permiso del navegador.</p>
            </Show>
          </section>

          <SearchResults
            term={term().trim()}
            near={props.near}
            selected={props.preview}
            confirm={copy().confirm}
            onSelect={select}
            onConfirm={props.onConfirm}
          />
        </Show>
      </div>
    </>
  );
}
