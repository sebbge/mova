import {api} from '~/lib/api/client';
import type {StopHit} from '~/lib/api/types';
import {isNumberedRef} from '~/lib/domain/providers';
import {regionById} from '~/lib/domain/regions';
import {fullStopName, rawId} from '~/lib/format';
import {href} from '~/lib/ui/href';
import SearchBox, {styles} from '~/lib/ui/SearchBox';

function center(region: string) {
  const bounds = regionById(region)?.bounds;
  return bounds && {lat: (bounds[0][1] + bounds[1][1]) / 2, lng: (bounds[0][0] + bounds[1][0]) / 2};
}

export default function StopSearch(props: {region: string}) {
  const find = (query: string, signal: AbortSignal) => api.searchStops(query, center(props.region), {signal});

  return (
    <SearchBox<StopHit> label='Buscar parada' placeholder='Número de parada o calle: 1108, 18 de Julio...' find={find}>
      {(stop) => {
        const area = regionById(stop.area);
        return (
          <a
            class={styles.item}
            href={area && !stop.lineless ? href.stop(area.path, stop.id) : href.map({parada: stop.id})}>
            <span class={styles.names}>
              {fullStopName(stop.name, stop.station)}
              <span class={styles.sub}>
                {[isNumberedRef(stop.id) && `Parada ${rawId(stop.id)}`, area?.name].filter(Boolean).join(' · ')}
              </span>
            </span>
          </a>
        );
      }}
    </SearchBox>
  );
}
