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
