import {api, whenMissing} from '~/lib/api/client';
import type {BusRoute} from '~/lib/api/types';
import {courseName, courseSides} from '~/lib/domain/courses';
import {providerOf} from '~/lib/domain/providers';
import {localAreas, regionById, type Region} from '~/lib/domain/regions';
import {lineSymbol} from '~/lib/domain/symbols';
import {lineOrder, type LineEntry} from '~/lib/line/lineIndex';
import {href} from '~/lib/ui/href';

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
    const lines = Map.groupBy(
      routes.filter((r) => !r.live_only),
      (r) => `${providerOf(r.route_id)}:${r.route_short_name}`
    );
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
  return href.lineOrMap(homes.get(`${provider}:${line}`), provider, line, stop);
}

function liveEntry({route_id, route_short_name: line, service, company, area, areas}: BusRoute): LineEntry {
  const to = href.lineMap(providerOf(route_id), line, regionById(area));
  return {line, href: to, name: '', names: [], service, company, area, areas, courses: 0, liveOnly: true};
}

async function lineEntry([first, ...rest]: BusRoute[]): Promise<LineEntry> {
  if (first.live_only) return liveEntry(first);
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
    company: first.company,
    area: homes.get(`${provider}:${line}`),
    areas: [...new Set(routes.flatMap((r) => r.areas))],
    courses: courses.length,
  };
}

async function lineEntries(routes: BusRoute[]): Promise<LineEntry[]> {
  const homes = await lineHomes();
  const lines = Map.groupBy(routes, (r) => {
    const provider = providerOf(r.route_id);
    return `${homes.get(`${provider}:${r.route_short_name}`) ?? provider}:${r.route_short_name}`;
  });
  const entries = await Promise.all([...lines.values()].map(lineEntry));
  return entries.sort((a, b) => lineOrder(a.line, b.line));
}

export async function regionLines(region: Region): Promise<LineEntry[]> {
  return lineEntries((await api.routes()).filter((r) => localAreas(r).includes(region.id)));
}

export async function allLines(): Promise<LineEntry[]> {
  return lineEntries(await api.routes());
}

// provider:line -> company
export async function lineCompanies(): Promise<Map<string, string>> {
  return new Map(
    (await api.routes()).flatMap((r) =>
      r.company ? [[`${providerOf(r.route_id)}:${r.route_short_name}`, r.company] as const] : []
    )
  );
}
