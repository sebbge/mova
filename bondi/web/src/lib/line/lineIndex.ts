import type {Service} from '~/lib/api/types';
import {isAway} from '~/lib/domain/regions';
import {folded, searchWords} from '~/lib/format';

export interface LineEntry {
  line: string;
  href: string;
  name: string;
  names: string[];
  service: Service;
  symbol?: string;
  company?: string;
  area?: string; // ISO 3166-2
  areas: string[];
  courses: number;
  liveOnly?: boolean;
}

const LINE_INDEX = '/lineas.json';

const MAX = 8;

const WEAK = 3;

export const lineOrder = new Intl.Collator('es', {numeric: true}).compare;

export function searchText(l: LineEntry, names = l.names): string {
  return folded([`${l.line} ${l.company ?? ''}`, ...names].join('\n'));
}

export function matches(text: string, words: readonly string[]): boolean {
  const [head, ...names] = text.split('\n');
  return (names.length > 0 ? names : ['']).some((n) => words.every((w) => head.includes(w) || n.includes(w)));
}

interface Indexed {
  entry: LineEntry;
  number: string;
  main: string;
  text: string;
}

let index: Promise<Indexed[]> | undefined;

function load() {
  index ??= fetch(LINE_INDEX)
    .then((res) => {
      if (!res.ok) throw new Error(res.statusText);
      return res.json() as Promise<LineEntry[]>;
    })
    .then((lines) =>
      lines.map((entry) => ({
        entry,
        number: folded(entry.line),
        main: searchText(entry, [entry.name]),
        text: searchText(entry),
      }))
    );
  index.catch(() => (index = undefined));
  return index;
}

function rank({number, main, text}: Indexed, q: string, words: readonly string[]): number | undefined {
  if (number === q) return 0;
  if (number.startsWith(q)) return 1;
  if (matches(main, words)) return 2;
  return matches(text, words) ? WEAK : undefined;
}

export interface LinesFound {
  strong: LineEntry[];
  weak: LineEntry[];
}

export async function findLines(query: string, region?: string): Promise<LinesFound> {
  const q = folded(query.trim());
  const words = searchWords(query);
  const found = (await load())
    .flatMap((indexed) => {
      const r = rank(indexed, q, words);
      const away = Number(isAway(indexed.entry.areas, region));
      return r === undefined ? [] : [{entry: indexed.entry, rank: r, away}];
    })
    .sort((a, b) => a.away - b.away || a.rank - b.rank || lineOrder(a.entry.line, b.entry.line));
  const pick = (weak: boolean) =>
    found
      .filter((f) => (f.rank === WEAK) === weak)
      .slice(0, MAX)
      .map((f) => f.entry);
  return {strong: pick(false), weak: pick(true)};
}
