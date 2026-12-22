import {createSignal, For, Show} from 'solid-js';
import Arrivals from '~/lib/stop/Arrivals';
import parts from '~/lib/ui/sheet/parts.module.css';
import StopIcon from '~/lib/ui/icons/StopIcon';
import {fade} from '~/lib/ui/motion';
import SheetHeader from '~/lib/ui/sheet/SheetHeader';
import type {DemoStop} from './demo';
import styles from './LiveStop.module.css';
import Phone from './Phone';

const FADE_MS = 160;

export default function LiveStop(props: {stops: DemoStop[]}) {
  const [current, setCurrent] = createSignal(0);
  const stop = () => props.stops[current()];
  let arrivals: HTMLDivElement | undefined;

  const choose = (i: number) => {
    setCurrent(i);
    if (arrivals) fade(arrivals, FADE_MS);
  };

  return (
    <Show when={stop()}>
      {(s) => (
        <div class={styles.live}>
          <Show when={props.stops.length > 1}>
            <div class={styles.cities} role='group' aria-label='Probá con otra parada'>
              <For each={props.stops}>
                {(other, i) => (
                  <button
                    type='button'
                    class={styles.city}
                    aria-pressed={i() === current()}
                    onClick={() => choose(i())}>
                    {other.label}
                  </button>
                )}
              </For>
            </div>
          </Show>

          <Phone top={`var(--service-${s().service}-header)`}>
            <div
              class={`${parts.band} ${styles.top}`}
              style={{'--sheet-header-bg': `var(--service-${s().service}-header)`}}>
              <SheetHeader
                kicker={s().kicker}
                title={s().name}
                subtitle={s().place}
                lead={
                  <span class={parts.tile}>
                    <StopIcon size={24} />
                  </span>
                }
              />
            </div>
            <div class={styles.arrivals} ref={arrivals}>
              <Show when={s().id} keyed>
                {(id) => <Arrivals stopId={id} split={s().service === 'inter'} />}
              </Show>
            </div>
          </Phone>
        </div>
      )}
    </Show>
  );
}
