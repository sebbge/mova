import {For, Show} from 'solid-js';
import type {Bus} from '~/lib/api/types';
import MetaIcon, {type MetaKind} from './MetaIcon';
import styles from './MetaIcons.module.css';

// in reading order
export function metaTags(bus: Bus | undefined): {kind: MetaKind; text: string}[] {
  const tags: [MetaKind, string | undefined][] = [
    ['access', bus?.access],
    ['emissions', bus?.emissions],
    ['thermal', bus?.thermal_comfort],
  ];
  return tags.flatMap(([kind, text]) => (text ? [{kind, text}] : []));
}

export default function MetaIcons(props: {bus?: Bus; labeled?: boolean}) {
  return (
    <Show when={metaTags(props.bus).length > 0}>
      <span class={styles.meta} classList={{[styles.labeled]: Boolean(props.labeled)}}>
        <For each={metaTags(props.bus)}>
          {(tag) => (
            <span
              class={styles.chip}
              style={{'--chip-ink': `var(--meta-${tag.kind}-ink)`, '--chip-bg': `var(--meta-${tag.kind}-chip)`}}>
              <MetaIcon kind={tag.kind} label={props.labeled ? undefined : tag.text} size={14} />
              <Show when={props.labeled}>{tag.text}</Show>
            </span>
          )}
        </For>
      </span>
    </Show>
  );
}
