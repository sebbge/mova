import {api, whenMissing} from '~/lib/api/client';
import type {BusRoute, LineTimetable, Service} from '~/lib/api/types';
import {courseSides} from '~/lib/domain/courses';
import {providerName, providerOf} from '~/lib/domain/providers';
import {REGIONS, type Region} from '~/lib/domain/regions';
import {lineSlug} from '~/lib/format';
import {href} from '~/lib/ui/href';

export interface StopRef {
  region: Region;
  id: string;
  shelter: string;
  sources: string[];
}

export function regionPaths() {
  return REGIONS.map((region) => ({params: {region: region.path}, props: {region}}));
}

export async function stopRefs(): Promise<StopRef[]> {
  const byRegion = await Promise.all(
    REGIONS.map((r) =>
      api.stops(r.id).then((stops) =>
        Promise.all(
          stops
            .filter((s) => !s.lineless)
            .map(async (s) =>
              s.sources.length > 1
                ? (await api.stop(s.id)).siblings.map((sibling) => ({
                    id: sibling.id,
                    shelter: s.id,
                    sources: s.sources,
                  }))
                : [{id: s.id, shelter: s.id, sources: s.sources}]
            )
        )
      )
    )
  );
  const seen = new Set<string>();
  const urls = new Map<string, string>();
  return REGIONS.flatMap((region, i) =>
    byRegion[i].flat().flatMap((ref) => {
      if (seen.has(ref.id)) return [];
      seen.add(ref.id);
      const url = href.stop(region.path, ref.id);
      const taken = urls.get(url);
      if (taken) throw new Error(`${taken} and ${ref.id} share ${url}`);
      urls.set(url, ref.id);
      return [{region, ...ref}];
    })
  );
}

export async function lineIndexPaths() {
  const areas = new Set((await lineAreas()).map((l) => l.area));
  return regionPaths().filter(({props}) => areas.has(props.region.id));
}

export async function stopPaths() {
  return (await stopRefs()).map((ref) => ({
    params: {region: ref.region.path, id: href.stopSegment(ref.id)},
    props: ref,
  }));
}

interface LineArea {
  line: string;
  area: string;
  providers: string[];
}

export async function lineAreas(): Promise<LineArea[]> {
  const lines = new Map<string, LineArea>();
  for (const {route_id, route_short_name: line, area} of await api.routes()) {
    if (!area) continue;
    const key = `${area}:${line}`;
    const entry = lines.get(key) ?? {line, area, providers: []};
    const provider = providerOf(route_id);
    if (!entry.providers.includes(provider)) entry.providers.push(provider);
    lines.set(key, entry);
  }
  return [...lines.values()];
}

export async function linePaths() {
  const lines = await lineAreas();
  return REGIONS.flatMap((region) =>
    lines
      .filter((l) => l.area === region.id)
      .map(({line}) => ({params: {region: region.path, line: lineSlug(line)}, props: {region, line}}))
  );
}

export interface LineEntry {
  line: string;
  name: string;
  service: Service;
  company: string;
}

const lineOrder = new Intl.Collator('es', {numeric: true}).compare;

export async function regionLines(region: Region): Promise<LineEntry[]> {
  const byLine = new Map<string, BusRoute[]>();
  for (const r of await api.routes()) {
    if (r.area === region.id) byLine.set(r.route_short_name, [...(byLine.get(r.route_short_name) ?? []), r]);
  }
  const lines = await Promise.all(
    [...byLine].map(async ([line, routes]) => {
      const provider = providerOf(routes[0].route_id);
      const courses = await api.lineCourses(provider, line, null).catch(whenMissing([]));
      const company = courses.flatMap(courseSides).find((s) => s.company)?.company;
      return {
        line,
        name: routes[0].route_long_name ?? '',
        service: routes[0].service,
        company: company ?? providerName(provider),
      };
    })
  );
  return lines.sort((a, b) => lineOrder(a.line, b.line));
}

const timetables = new Map<string, Promise<Map<string, LineTimetable[]>>>();

export function stopTimetables(area: string): Promise<Map<string, LineTimetable[]>> {
  let found = timetables.get(area);
  if (!found) {
    found = api.timetables(area).then((stops) => new Map(stops.map((s) => [s.id, s.lines])));
    timetables.set(area, found);
  }
  return found;
}
