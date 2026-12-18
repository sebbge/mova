import {api} from '~/lib/api/client';
import type {StopHit} from '~/lib/api/types';
import {DEFAULT_REGION, regionById, regionCenter} from '~/lib/domain/regions';
import {splitCompanyLine} from '~/lib/format';
import LineBadge from '~/lib/line/LineBadge';
import {findLines, type LineEntry} from '~/lib/line/lineIndex';
import StopResult, {stopHref} from '~/lib/stop/StopResult';
import {href} from '~/lib/ui/href';
import SearchBox, {styles, type Section} from '~/lib/ui/SearchBox';

type Hit = {line: LineEntry} | {stop: StopHit};

const SHOWN = 8;

function LineResult(props: {line: LineEntry}) {
  const sub = () =>
    [
      props.line.company,
      regionById(props.line.area)?.name,
      props.line.courses > 1 && `${props.line.courses} recorridos`,
    ]
      .filter(Boolean)
      .join(' · ');
  const badge = () =>
    props.line.service === 'inter' ? splitCompanyLine(props.line.line, props.line.company).line : props.line.line;
  return (
    <>
      <span class={styles.lead}>
        <LineBadge line={badge()} company={props.line.company} />
      </span>
      <span class={styles.names}>
        {props.line.name || `Línea ${props.line.line}`}
        <span class={styles.sub}>{sub()}</span>
      </span>
    </>
  );
}

export default function Search(props: {region?: string; initial?: string}) {
  const region = () => regionById(props.region);
  const map = () => {
    const r = region();
    return href.map(r && {region: r.slug});
  };

  async function find(query: string, signal: AbortSignal): Promise<Section<Hit>[]> {
    const [lines, stops] = await Promise.allSettled([
      findLines(query, props.region),
      api.searchStops(query, regionCenter(region() ?? DEFAULT_REGION), {signal}),
    ]);
    if (lines.status === 'rejected' && stops.status === 'rejected') throw stops.reason;
    const {strong, weak} = lines.status === 'fulfilled' ? lines.value : {strong: [], weak: []};
    const s = stops.status === 'fulfilled' ? stops.value : [];
    const named = Math.min(strong.length, Math.max(SHOWN / 2, SHOWN - s.length));
    const shownStops = Math.min(s.length, SHOWN - named);
    const l = [...strong.slice(0, named), ...weak.slice(0, SHOWN - named - shownStops)];
    return [
      {label: 'Líneas', items: l.map((line) => ({line})), failed: lines.status === 'rejected'},
      {label: 'Paradas', items: s.slice(0, shownStops).map((stop) => ({stop})), failed: stops.status === 'rejected'},
    ];
  }

  return (
    <SearchBox<Hit>
      label='Buscar líneas y paradas'
      placeholder='Línea o parada...'
      find={find}
      href={(hit) => ('line' in hit ? hit.line.href : stopHref(hit.stop))}
      initial={props.initial}
      empty={
        <p>
          Probá con el número de la línea o de la parada, o buscá la dirección en el <a href={map()}>mapa</a>.
        </p>
      }>
      {(hit) => ('line' in hit ? <LineResult line={hit.line} /> : <StopResult stop={hit.stop} />)}
    </SearchBox>
  );
}
