import {For, Show} from 'solid-js';
import type {StopHit} from '~/lib/api/types';
import bus from '~/lib/assets/bus.svg?raw';
import {isNumberedRef, SERVICE_INFO, stopKinds} from '~/lib/domain/providers';
import {regionById} from '~/lib/domain/regions';
import {fullStopName, rawId} from '~/lib/format';
import {href} from '~/lib/ui/href';
import Icon from '~/lib/ui/icons/Icon';
import ServiceIcon from '~/lib/ui/icons/ServiceIcon';
import {serviceVar} from '~/lib/ui/palette';
import {styles} from '~/lib/ui/SearchBox';

export function stopHref(stop: StopHit): string {
  const area = regionById(stop.area);
  return area && !stop.lineless ? href.stop(area.path, stop.id) : href.map({parada: stop.id});
}

export default function StopResult(props: {stop: StopHit}) {
  const services = () => (props.stop.services ?? []).filter((s) => SERVICE_INFO[s].stopKind);
  const region = () => regionById(props.stop.area)?.name;
  return (
    <>
      <span class={styles.lead}>
        <span class={styles.icon}>
          <Icon svg={bus} size={20} />
        </span>
      </span>
      <span class={styles.names}>
        {fullStopName(props.stop.name, props.stop.station)}
        <span class={styles.sub}>
          {isNumberedRef(props.stop.id) ? `Parada ${rawId(props.stop.id)}` : 'Parada'}
          <Show when={services().length > 0}>
            {' · '}
            <span class={styles.pins}>
              <For each={services()}>
                {(s) => (
                  <span style={{'--service': serviceVar(s)}}>
                    <ServiceIcon letter={SERVICE_INFO[s].letter} size={16} ink='var(--service-header-on)' />
                  </span>
                )}
              </For>
            </span>
            <span class='sr-only'>{stopKinds(services())}</span>
          </Show>
          <Show when={region()}>{(name) => ` · ${name()}`}</Show>
        </span>
      </span>
    </>
  );
}
