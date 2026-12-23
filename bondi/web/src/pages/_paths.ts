import {api} from '~/lib/api/client';
import {providerOf} from '~/lib/domain/providers';
import {localAreas, REGIONS} from '~/lib/domain/regions';
import {lineSlug} from '~/lib/format';
import {href} from '~/lib/ui/href';
import {lineAreas, lineHomes, lineHref} from './_lines';
import {stopRefs} from './_stops';

export function regionPaths() {
  return REGIONS.map((region) => ({params: {region: region.path}, props: {region}}));
}

export async function lineIndexPaths() {
  const areas = new Set((await api.routes()).flatMap(localAreas));
  return regionPaths().filter(({props}) => areas.has(props.region.id));
}

export async function stopPaths() {
  return (await stopRefs()).map((ref) => ({
    params: {region: ref.region.path, id: href.stopSegment(ref.id)},
    props: ref,
  }));
}

export async function linePaths() {
  const lines = await lineAreas();
  const homes = await lineHomes();
  const pages = new Set(lines.map((l) => `${l.area}:${l.line}`));
  const visits = new Map<string, {area: string; line: string; to: string}>();
  for (const r of await api.routes()) {
    const key = `${r.area}:${r.route_short_name}`;
    if (!r.area || r.live_only || pages.has(key) || visits.has(key)) continue;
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
