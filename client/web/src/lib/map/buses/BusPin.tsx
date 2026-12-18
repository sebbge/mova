import {createEffect, createSignal, For, on, Show, untrack} from 'solid-js';
import type {Bus, BusFreshness} from '~/lib/api/types';
import direction from '~/lib/assets/direction.svg?raw';
import {arrivalSpoken, busLineParts, delayLabel, eta} from '~/lib/format';
import MapTip from '~/lib/map/MapTip';
import bus from '~/lib/assets/bus.svg?raw';
import Icon from '~/lib/ui/icons/Icon';
import MetaIcon from '~/lib/ui/icons/MetaIcon';
import {metaTags} from '~/lib/ui/icons/MetaIcons';
import {companyOutlineVar, companyPinVar} from '~/lib/ui/palette';
import styles from './BusPin.module.css';

const PRECISION: Record<BusFreshness, string> = {
  live: '',
  low_precision: ', posición aproximada',
  imprecise: ', posición imprecisa',
};

export default function BusPin(props: {
  bus: Bus;
  dimmed?: boolean; // off route, or another bus in focus
  receded?: boolean; // far or off route, 44px tap
  compact?: boolean; // known line, icon only
  selected?: boolean; // open bus
  leaving?: boolean;
  eta?: number;
  mapBearing?: number; // deg
  onSelect?: (bus: Bus) => void;
  onHover?: (bus: Bus) => void; // mouse only
}) {
  const hasDirection = () => props.bus.bearing_deg != null;
  const parts = () => busLineParts(props.bus);
  const number = () => parts().line;
  const label = () =>
    (props.bus.line ? `Bus de la línea ${props.bus.line}` : 'Bus sin línea confirmada') +
    PRECISION[props.bus.freshness] +
    (props.eta === undefined ? '' : `, ${arrivalSpoken({eta: props.eta, live: true})}`);

  // shortest turn, 350° -> 10° is 20°
  let heading = untrack(() => props.bus.bearing_deg) ?? 0;
  const [rotation, setRotation] = createSignal(heading);
  createEffect(
    on(
      () => props.bus.bearing_deg,
      (target) => {
        if (target == null) return;
        heading += ((((target - heading) % 360) + 540) % 360) - 180;
        setRotation(heading);
      },
      {defer: true}
    )
  );

  const onScreen = () => rotation() - (props.mapBearing ?? 0);

  const [hovering, setHovering] = createSignal(false); // mouse only, tip built lazily

  // from the number length, no dom measure
  const half = () => {
    const n = number().length;
    return props.compact ? 14 : Math.max(14, (12 + n * (n > 4 ? 6.6 : 7.2)) / 2);
  };

  const reach = () => {
    const t = (onScreen() * Math.PI) / 180;
    return 1 / Math.hypot(Math.sin(t) / half(), Math.cos(t) / 14) + 3;
  };

  // not onClick, delegated it reaches the map first
  const select = (e: MouseEvent) => {
    e.stopPropagation();
    props.onSelect?.(props.bus);
  };

  return (
    <>
      <button
        class={`${styles.pin} ${styles[props.bus.freshness] ?? ''}`}
        classList={{
          [styles.still]: props.bus.still,
          [styles.dimmed]: Boolean(props.dimmed),
          [styles.receded]: Boolean(props.receded),
          [styles.selected]: Boolean(props.selected),
          [styles.leaving]: Boolean(props.leaving),
        }}
        style={{'--pin': companyPinVar(props.bus.company), '--pin-outline': companyOutlineVar(props.bus.company)}}
        on:click={select}
        onPointerEnter={(e) => {
          setHovering(e.pointerType === 'mouse');
          if (e.pointerType === 'mouse') props.onHover?.(props.bus);
        }}
        onPointerLeave={() => setHovering(false)}
        aria-label={label()}>
        <Show when={hasDirection()}>
          <span class={styles.dir} style={{rotate: `${onScreen()}deg`, '--reach': `${reach()}px`}} aria-hidden='true'>
            <Icon svg={direction} size={12} />
          </span>
        </Show>

        <Show
          when={props.compact}
          fallback={
            <span class={styles.badge} classList={{[styles.long]: number().length > 4}}>
              {number()}
            </span>
          }>
          <span class={`${styles.badge} ${styles.compact}`}>
            <Icon svg={bus} />
          </span>
        </Show>

        <Show when={props.eta !== undefined}>
          <span class={styles.eta} style={{'--half': `${half()}px`}} aria-hidden='true'>
            {eta(props.eta)}
          </span>
        </Show>

        <Show when={parts().company && !props.compact}>
          <span class={styles.company} aria-hidden='true'>
            {parts().company}
          </span>
        </Show>
      </button>

      {/* outside the button, skips dimmed opacity */}
      <Show when={hovering()}>
        <div class={styles.tip} style={{'--pin': companyPinVar(props.bus.company)}}>
          <MapTip
            text={props.bus.destination ?? `Línea ${number()}`}
            subtitle={delayLabel(props.bus.delay_min)}
            lead={<span class={styles.tipLine}>{number()}</span>}
            trail={
              <For each={metaTags(props.bus)}>
                {(tag) => (
                  <span class={styles.meta} style={{'--meta': `var(--meta-${tag.tone}-deep)`}}>
                    <MetaIcon kind={tag.kind} size={12} />
                  </span>
                )}
              </For>
            }
          />
        </div>
      </Show>
    </>
  );
}
