import type {Entry} from '../_sitemaps';
import {sitemaps, xml} from '../_sitemaps';

export async function getStaticPaths() {
  return [...(await sitemaps())].map(([name, entries]) => ({params: {name}, props: {entries}}));
}

export function GET({props}: {props: {entries: Entry[]}}) {
  return xml('urlset', props.entries);
}
