const LIST = new Intl.ListFormat('es');

export function list(items: Iterable<string>): string {
  return LIST.format(items);
}

export function folded(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function searchWords(text: string): string[] {
  return folded(text).split(/\s+/).filter(Boolean);
}

export function lineSlug(line: string): string {
  return folded(line).replace(/[^a-z0-9]/g, '');
}

export function placeSlug(name: string): string {
  return folded(name)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

// cut at the known company prefix, else at the last space
export function splitCompanyLine(line: string, company?: string): {line: string; company?: string} {
  if (company) return line.startsWith(`${company} `) ? {line: line.slice(company.length + 1), company} : {line};
  const i = line.lastIndexOf(' ');
  return i < 0 ? {line} : {line: line.slice(i + 1), company: line.slice(0, i)};
}

export function busLineParts(bus: {line: string; line_hint?: string; line_company?: string}): {
  line: string;
  company?: string;
} {
  const line = bus.line || `${bus.line_hint ?? ''}?`;
  return bus.line_company ? splitCompanyLine(line, bus.line_company) : {line};
}

// "Andén 4" needs its station
export function fullStopName(name: string, station?: string | null): string {
  return station ? `${station} · ${name}` : name;
}

export function rawId(ref: string): string {
  const i = ref.indexOf('-');
  return i === -1 ? ref : ref.slice(i + 1);
}
