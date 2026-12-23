import {api} from '~/lib/api/client';
import type {StopHit} from '~/lib/api/types';
import {DEFAULT_REGION, isAway, regionById, regionCenter} from '~/lib/domain/regions';
import {LIVE_ONLY_LABEL} from '~/lib/domain/providers';
import {folded, rawId, searchWords, splitCompanyLine} from '~/lib/format';
import LineBadge from '~/lib/line/LineBadge';
import {findLines, type LineEntry, type LinesFound} from '~/lib/line/lineIndex';
import StopResult, {stopHref} from '~/lib/stop/StopResult';
import {href} from '~/lib/ui/href';
import SearchBox, {type Section} from '~/lib/ui/SearchBox';
import SearchRow from '~/lib/ui/SearchRow';

type Hit = {line: LineEntry} | {stop: StopHit};

const SHOWN = 8;
const SHOWN_AWAY = 4;
const STOPS_DEBOUNCE_MS = 250;

function LineResult(props: {line: LineEntry}) {
  const sub = () =>
    [
      props.line.company,
      regionById(props.line.area)?.name,
      props.line.courses > 1 && `${props.line.courses} recorridos`,
      props.line.liveOnly && LIVE_ONLY_LABEL,
    ]
      .filter(Boolean)
      .join(' · ');
  const badge = () =>
    props.line.service === 'inter' ? splitCompanyLine(props.line.line, props.line.company).line : props.line.line;
  return (
    <SearchRow
      lead={<LineBadge line={badge()} company={props.line.company} />}
      name={props.line.name || `Línea ${props.line.line}`}>
      {sub()}
    </SearchRow>
  );
}

export default function Search(props: {region?: string; initial?: string}) {
  const region = () => regionById(props.region);
  const map = () => {
    const r = region();
    return href.map(r && {region: r.slug});
  };

  function split<T>(items: T[], areas: (item: T) => string[]): [T[], T[]] {
    const away = (item: T) => isAway(areas(item), props.region);
    return [items.filter((i) => !away(i)), items.filter(away)];
  }

  let last: {query: string; stops: StopHit[]} | undefined;

  function knownStops(query: string): StopHit[] | undefined {
    if (!last || !folded(query).startsWith(last.query)) return undefined;
    const words = searchWords(query);
    return last.stops.filter((stop) => {
      const text = folded(`${rawId(stop.id)} ${stop.name}`);
      return words.every((w) => text.includes(w));
    });
  }

  async function searchStops(query: string, signal: AbortSignal): Promise<StopHit[]> {
    await new Promise((resolve) => setTimeout(resolve, STOPS_DEBOUNCE_MS));
    signal.throwIfAborted();
    return api.searchStops(query, regionCenter(region() ?? DEFAULT_REGION), {signal});
  }

  async function* find(query: string, signal: AbortSignal): AsyncGenerator<Section<Hit>[]> {
    const searching = searchStops(query, signal).catch(() => undefined);
    const lines = await findLines(query, props.region).catch(() => undefined);
    if (lines) yield sections(lines, knownStops(query));
    const stops = await searching;
    if (signal.aborted) return;
    if (!lines && !stops) throw new Error('search failed');
    if (stops) last = {query: folded(query), stops};
    yield sections(lines, stops ?? [], !stops);
  }

  function sections(lines: LinesFound | undefined, stops: StopHit[] | undefined, stopsFailed = false): Section<Hit>[] {
    const [strong, strongAway] = split(lines?.strong ?? [], (l) => l.areas);
    const [weak, weakAway] = split(lines?.weak ?? [], (l) => l.areas);
    const [own, stopsAway] = split(stops ?? [], (stop) => (stop.area ? [stop.area] : []));
    const room = stops ? own.length : SHOWN;
    const named = Math.min(strong.length, Math.max(SHOWN / 2, SHOWN - room));
    const shownStops = Math.min(room, SHOWN - named);
    const l = [...strong.slice(0, named), ...weak.slice(0, SHOWN - named - shownStops)];
    return [
      {label: 'Líneas', items: l.map((line) => ({line})), failed: !lines},
      {label: 'Paradas', items: own.slice(0, shownStops).map((stop) => ({stop})), failed: stopsFailed},
      {
        label: 'Otras regiones',
        items: [
          ...strongAway.map((line) => ({line})),
          ...stopsAway.map((stop) => ({stop})),
          ...(stops ? weakAway.map((line) => ({line})) : []),
        ].slice(0, SHOWN_AWAY),
      },
    ];
  }

  return (
    <SearchBox<Hit>
      label='Buscar líneas y paradas'
      placeholder='Línea o parada'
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
