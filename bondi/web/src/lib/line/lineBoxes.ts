import {linesLabel, LIVE_ONLY_LABEL, SERVICES, type Service} from '~/lib/domain/providers';
import {bySymbol, SYMBOL_KINDS, symbolMeaning} from '~/lib/domain/symbols';
import type {LineEntry} from './lineIndex';

interface LineKind {
  id: string;
  symbol: string;
  name: string;
  meaning?: string;
  lines: LineEntry[];
}

export interface LineBox {
  service: Service;
  name: string;
  lines: LineEntry[];
  kinds: LineKind[];
}

export function lineBoxes(lines: readonly LineEntry[]): LineBox[] {
  const live = lines.filter((l) => l.liveOnly);
  const boxes = SERVICES.flatMap((service): LineBox[] => {
    const own = lines.filter((l) => l.service === service && !l.liveOnly);
    if (own.length === 0) return [];
    const name = linesLabel(service);
    const groups = bySymbol(own);
    const kinds = groups.map(({symbol, lines}) => ({
      id: `${service}:${symbol}`,
      symbol,
      name: SYMBOL_KINDS[symbol] ?? (groups.length > 1 ? 'Comunes' : name),
      meaning: symbolMeaning(symbol),
      lines,
    }));
    return [{service, name, lines: own, kinds}];
  });
  if (live.length === 0) return boxes;
  const name = LIVE_ONLY_LABEL;
  return [...boxes, {service: 'neutral', name, lines: live, kinds: [{id: 'live', symbol: '', name, lines: live}]}];
}
