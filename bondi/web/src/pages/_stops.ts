import {api} from '~/lib/api/client';
import {REGIONS, type Region} from '~/lib/domain/regions';
import {href} from '~/lib/ui/href';

export interface StopRef {
  region: Region;
  id: string;
  shelter: string;
  sources: string[];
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

function byStop<T>(
  load: (area: string) => Promise<[id: string, value: T][]>
): (area: string) => Promise<Map<string, T>> {
  const areas = new Map<string, Promise<Map<string, T>>>();
  return (area) => {
    const stops = areas.get(area) ?? load(area).then((found) => new Map(found));
    areas.set(area, stops);
    return stops;
  };
}

export const stopTimetables = byStop(async (area) => (await api.timetables(area)).map((s) => [s.id, s.lines]));
export const stopServices = byStop(async (area) => (await api.stops(area)).map((s) => [s.id, s.services]));
