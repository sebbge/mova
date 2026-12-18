import {For, Show} from 'solid-js';
import type {Access, Bus, Emissions} from '~/lib/api/types';
import MetaIcon, {type MetaKind, type MetaTone} from './MetaIcon';
import styles from './MetaIcons.module.css';

interface MetaTag {
  kind: MetaKind;
  tone: MetaTone;
  text: string;
}

const ACCESS: Record<Access, MetaTag | undefined> = {
  low_floor: {kind: 'access', tone: 'indigo', text: 'Piso bajo'},
  lift: {kind: 'access', tone: 'indigo', text: 'Plataforma elevadora'},
  accessible: {kind: 'access', tone: 'indigo', text: 'Accesible'},
  step: undefined,
  inaccessible: {kind: 'no_access', tone: 'red', text: 'No accesible'},
};

const ROMAN = ['0', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

function emissionsTag(emissions: Emissions): MetaTag {
  if (emissions === 'zero') return {kind: 'emissions', tone: 'green', text: 'Cero emisiones'};
  if (emissions === 'low') return {kind: 'emissions', tone: 'green', text: 'Bajas emisiones'};
  const euro = Number(emissions.slice(4));
  const tone = euro > 3 ? 'green' : euro === 3 ? 'yellow' : 'red';
  return {kind: 'emissions', tone, text: `Euro ${ROMAN[euro] ?? euro}`};
}

// in reading order
export function metaTags(bus: Bus | undefined): MetaTag[] {
  if (!bus) return [];
  const tags: (MetaTag | false | undefined)[] = [
    bus.access && ACCESS[bus.access],
    bus.emissions && emissionsTag(bus.emissions),
    bus.air_conditioning && {kind: 'cooling', tone: 'blue', text: 'Aire acondicionado'},
    bus.heating && {kind: 'heating', tone: 'orange', text: 'Calefacción'},
    bus.usb && {kind: 'usb', tone: 'violet', text: 'Cargador USB'},
  ];
  return tags.filter((tag): tag is MetaTag => Boolean(tag));
}

export default function MetaIcons(props: {bus?: Bus; labeled?: boolean}) {
  return (
    <Show when={metaTags(props.bus).length > 0}>
      <span class={styles.meta} classList={{[styles.labeled]: Boolean(props.labeled)}}>
        <For each={metaTags(props.bus)}>
          {(tag) => (
            <span
              class={styles.chip}
              style={{'--chip-ink': `var(--meta-${tag.tone}-ink)`, '--chip-bg': `var(--meta-${tag.tone}-chip)`}}>
              <MetaIcon kind={tag.kind} label={props.labeled ? undefined : tag.text} size={14} />
              <Show when={props.labeled}>{tag.text}</Show>
            </span>
          )}
        </For>
      </span>
    </Show>
  );
}
