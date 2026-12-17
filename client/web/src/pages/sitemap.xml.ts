import {newest, sitemaps, xml} from './_sitemaps';

export async function GET() {
  const all = await sitemaps();
  return xml(
    'sitemapindex',
    [...all].map(([name, entries]) => ({loc: `/sitemaps/${name}.xml`, lastmod: newest(entries)}))
  );
}
