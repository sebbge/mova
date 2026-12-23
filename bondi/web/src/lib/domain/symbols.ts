import symbols from '../../../../../mova/lib/providers/stm/data/symbols.json';

const ACTIVE = new Map(symbols.filter((s) => s.active).map((s) => [s.symbol, s]));

export function lineSymbol(provider: string, line: string) {
  return provider === 'stm' ? ACTIVE.get(line.replace(/[\d\s]/g, '')) : undefined;
}

// display order
export const SYMBOL_KINDS: Record<string, string> = {
  L: 'Locales',
  SD: 'Semidirectas',
  D: 'Diferenciales',
  DM: 'Diferenciales metropolitanas',
  G: 'Corredor Garzón',
  E: 'Eléctricas',
  CE: 'Céntricas',
  BT: 'Turísticas',
};

export function symbolMeaning(symbol: string): string | undefined {
  return ACTIVE.get(symbol)?.long;
}

export function bySymbol<T extends {symbol?: string}>(lines: readonly T[]): {symbol: string; lines: T[]}[] {
  const own = Map.groupBy(lines, (l) => l.symbol ?? '');
  return ['', ...Object.keys(SYMBOL_KINDS)]
    .map((symbol) => ({symbol, lines: own.get(symbol) ?? []}))
    .filter((g) => g.lines.length > 0);
}
