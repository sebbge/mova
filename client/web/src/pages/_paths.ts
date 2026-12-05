import {api} from '~/lib/api/client';
import {REGIONS, type Region} from '~/lib/domain/regions';
import {lineSlug} from '~/lib/format';

export function regionPaths() {
  return REGIONS.map((region) => ({params: {region: region.slug}, props: {region}}));
}

// one point per shelter in the list, its siblings from the stop
export async function stopRefs(): Promise<{region: Region; id: string}[]> {
  const byRegion = await Promise.all(
    REGIONS.map((r) =>
      api
        .stops(r.id)
        .then((stops) =>
          Promise.all(
            stops.map(async (s) =>
              s.sources.length > 1 ? (await api.stop(s.id)).siblings.map((sibling) => sibling.id) : [s.id]
            )
          )
        )
    )
  );
  const seen = new Set<string>();
  return REGIONS.flatMap((region, i) =>
    byRegion[i].flat().flatMap((id) => (seen.has(id) ? [] : (seen.add(id), [{region, id}])))
  );
}

export async function stopPaths() {
  return (await stopRefs()).map(({region, id}) => ({params: {region: region.slug, id}, props: {region}}));
}

export async function lineAreas(): Promise<{line: string; area: string}[]> {
  const seen = new Set<string>();
  const lines: {line: string; area: string}[] = [];
  for (const {route_short_name: line, area} of await api.routes()) {
    const key = `${area}:${line}`;
    if (!area || seen.has(key)) continue;
    seen.add(key);
    lines.push({line, area});
  }
  return lines;
}

export async function linePaths() {
  const lines = await lineAreas();
  return REGIONS.flatMap((region) =>
    lines
      .filter((l) => l.area === region.id)
      .map(({line}) => ({params: {region: region.slug, line: lineSlug(line)}, props: {region, line}}))
  );
}
