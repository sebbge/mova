import {api, whenMissing} from '~/lib/api/client';
import type {BusRoute, LineTimetable} from '~/lib/api/types';
import {courseName, courseSides} from '~/lib/domain/courses';
import {providerOf, type Service} from '~/lib/domain/providers';
import {REGIONS, type Region} from '~/lib/domain/regions';
import {lineSlug} from '~/lib/format';
import {lineSymbol} from '~/lib/domain/symbols';
import {lineOrder, type LineEntry} from '~/lib/line/lineIndex';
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

let homes: Promise<Map<string, string>> | undefined;

// provider:line -> area
export function lineHomes(): Promise<Map<string, string>> {
  homes ??= api.routes().then(async (routes) => {
    const areas = new Map(routes.map((r) => [r.route_id, r.area]));
    const lines = Map.groupBy(routes, (r) => `${providerOf(r.route_id)}:${r.route_short_name}`);
    const found = await Promise.all(
      [...lines].map(async ([key, [first, ...rest]]) => {
        const courses = await api
          .lineCourses(providerOf(first.route_id), first.route_short_name, null)
          .catch(whenMissing([]));
        const main = courses
          .flatMap(courseSides)
          .map((s) => areas.get(s.route_id))
          .find(Boolean);
        return [key, main ?? [first, ...rest].find((r) => r.area)?.area] as const;
      })
    );
    return new Map(found.filter((f): f is readonly [string, string] => f[1] !== undefined));
  });
  return homes;
}

export async function lineAreas(): Promise<LineArea[]> {
  const homes = await lineHomes();
  const lines = new Map<string, LineArea>();
  for (const {route_id, route_short_name: line} of await api.routes()) {
    const provider = providerOf(route_id);
    const area = homes.get(`${provider}:${line}`);
    if (!area) continue;
    const entry = lines.get(`${area}:${line}`) ?? {line, area, providers: []};
    if (!entry.providers.includes(provider)) entry.providers.push(provider);
    lines.set(`${area}:${line}`, entry);
  }
  return [...lines.values()];
}

export function lineHref(homes: Map<string, string>, provider: string, line: string, stop?: string): string {
  return href.lineOrMap(homes.get(`${provider}:${line}`), line, stop);
}

export async function linePaths() {
  const lines = await lineAreas();
  const homes = await lineHomes();
  const pages = new Set(lines.map((l) => `${l.area}:${l.line}`));
  const visits = new Map<string, {area: string; line: string; to: string}>();
  for (const r of await api.routes()) {
    const key = `${r.area}:${r.route_short_name}`;
    if (!r.area || pages.has(key) || visits.has(key)) continue;
    visits.set(key, {
      area: r.area,
      line: r.route_short_name,
      to: lineHref(homes, providerOf(r.route_id), r.route_short_name),
    });
  }
  return REGIONS.flatMap((region) => [
    ...lines
      .filter((l) => l.area === region.id)
      .map(({line}) => ({params: {region: region.path, line: lineSlug(line)}, props: {region, line}})),
    ...[...visits.values()]
      .filter((v) => v.area === region.id)
      .map(({line, to}) => ({params: {region: region.path, line: lineSlug(line)}, props: {region, line, to}})),
  ]);
}

async function lineEntry([first, ...rest]: BusRoute[]): Promise<LineEntry> {
  const line = first.route_short_name;
  const provider = providerOf(first.route_id);
  const routes = [first, ...rest];
  const providers = [...new Set(routes.map((r) => providerOf(r.route_id)))];
  const courses = (
    await Promise.all(providers.map((p) => api.lineCourses(p, line, null).catch(whenMissing([]))))
  ).flat();
  const sides = courses.flatMap(courseSides);
  const names = [...routes.map((r) => r.route_long_name), ...sides.flatMap((s) => [s.origin, s.destination])];
  const homes = await lineHomes();
  return {
    line,
    href: lineHref(homes, provider, line),
    name: (courses[0] && courseName(courses[0])) || (first.route_long_name ?? ''),
    names: [...new Set(names.filter((n): n is string => Boolean(n)))],
    service: first.service,
    symbol: lineSymbol(provider, line)?.symbol,
    company: (await lineCompanies()).get(`${provider}:${line}`),
    area: homes.get(`${provider}:${line}`),
    courses: courses.length,
  };
}

async function linesBy(routes: BusRoute[], key: (r: BusRoute) => string): Promise<LineEntry[]> {
  const lines = await Promise.all([...Map.groupBy(routes, key).values()].map(lineEntry));
  return lines.sort((a, b) => lineOrder(a.line, b.line));
}

export async function regionLines(region: Region): Promise<LineEntry[]> {
  return linesBy(
    (await api.routes()).filter((r) => r.area === region.id),
    (r) => r.route_short_name
  );
}

export async function allLines(): Promise<LineEntry[]> {
  const homes = await lineHomes();
  return linesBy(await api.routes(), (r) => {
    const provider = providerOf(r.route_id);
    return `${homes.get(`${provider}:${r.route_short_name}`) ?? provider}:${r.route_short_name}`;
  });
}

let companies: Promise<Map<string, string>> | undefined;

// provider:line -> company
export function lineCompanies(): Promise<Map<string, string>> {
  companies ??= api.routes().then(async (routes) => {
    const lines = new Map(routes.map((r) => [`${providerOf(r.route_id)}:${r.route_short_name}`, r]));
    const found = await Promise.all(
      [...lines].map(async ([key, r]) => {
        const courses = await api.lineCourses(providerOf(r.route_id), r.route_short_name, null).catch(whenMissing([]));
        return [key, courses.flatMap(courseSides).find((s) => s.company)?.company] as const;
      })
    );
    return new Map(found.filter((f): f is readonly [string, string] => f[1] !== undefined));
  });
  return companies;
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

const services = new Map<string, Promise<Map<string, Service[]>>>();

export function stopServices(area: string): Promise<Map<string, Service[]>> {
  let found = services.get(area);
  if (!found) {
    found = api.stops(area).then((stops) => new Map(stops.map((s) => [s.id, s.services])));
    services.set(area, found);
  }
  return found;
}
