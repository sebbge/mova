import {PUBLIC_SITE_URL} from 'astro:env/client';
import catalog from 'virtual:catalog';
import {lastUpdate} from '~/lib/domain/providers';
import {REGIONS} from '~/lib/domain/regions';
import {href} from '~/lib/ui/href';
import {lineAreas} from './_lines';
import {stopRefs} from './_stops';

export interface Entry {
  loc: string;
  lastmod?: string;
}

export async function sitemaps(): Promise<Map<string, Entry[]>> {
  const [stops, lines] = await Promise.all([stopRefs(), lineAreas()]);
  const servedIn = (area: string) => catalog.providers.filter((p) => p.regions.includes(area)).map((p) => p.id);

  const site: Entry[] = [{loc: '/', lastmod: lastUpdate(catalog.providers.map((p) => p.id))}];
  const all = new Map([['sitio', site]]);
  for (const region of REGIONS) {
    const lastmod = lastUpdate(servedIn(region.id));
    const regionLines = lines
      .filter((l) => l.area === region.id)
      .map((l) => ({loc: href.line(region.path, l.line), lastmod: lastUpdate(l.providers)}));
    site.push({loc: href.region(region.path), lastmod}, {loc: href.stops(region.path), lastmod});
    if (regionLines.length) site.push({loc: href.lines(region.path), lastmod});
    const regionStops = stops
      .filter((s) => s.region.id === region.id && s.id === s.shelter)
      .map((s) => ({loc: href.stop(region.path, s.id), lastmod: lastUpdate(s.sources)}));
    if (regionLines.length) all.set(`${region.path}-lineas`, regionLines);
    if (regionStops.length) all.set(`${region.path}-paradas`, regionStops);
  }
  return all;
}

export function newest(entries: Entry[]): string | undefined {
  return entries.reduce<string | undefined>((a, e) => (e.lastmod && (!a || e.lastmod > a) ? e.lastmod : a), undefined);
}

export function xml(root: 'urlset' | 'sitemapindex', entries: Entry[]): Response {
  const tag = root === 'urlset' ? 'url' : 'sitemap';
  const items = entries.map(
    (e) =>
      `  <${tag}><loc>${PUBLIC_SITE_URL}${e.loc}</loc>${e.lastmod ? `<lastmod>${e.lastmod}</lastmod>` : ''}</${tag}>`
  );
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<${root} xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items.join('\n')}
</${root}>`;
  return new Response(body, {headers: {'content-type': 'application/xml'}});
}
