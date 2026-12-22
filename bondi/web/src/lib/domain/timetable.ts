import type {DayTimetable, DayType, LineTimetable, RouteSchedule, ScheduleHour} from '~/lib/api/types';
import {clockOf, list} from '~/lib/format';

export const DAYS: {id: DayType; label: string; plural: string}[] = [
  {id: 'habil', label: 'Hábil', plural: 'días hábiles'},
  {id: 'sabado', label: 'Sábado', plural: 'sábados'},
  {id: 'domingo', label: 'Domingo', plural: 'domingos'},
];

const MIN_DEPARTURES = 4;
export const LISTED = 3;
const NIGHT_GAP = 2 * 3600;
const DAY = 24 * 3600;
const NOON = 12 * 3600;
const PEAK = 'en hora pico';

export const HOURS_FROM = 4;

// bands: 3-6, 6-9, 9-17, 17-20, 20-3
const PARTS: {bands: number[]; label: string; workday?: boolean}[] = [
  {bands: [0], label: 'de madrugada'},
  {bands: [1, 3], label: PEAK, workday: true},
  {bands: [1], label: 'de mañana', workday: false},
  {bands: [2], label: 'de día'},
  {bands: [3], label: 'de tarde', workday: false},
  {bands: [4], label: 'de noche'},
];

type Days = typeof DAYS;

function minutes(gap: number): string {
  const m = Math.max(1, Math.round(gap / 60));
  return m < 90 ? `${m} min` : `${Math.round(m / 60)} h`;
}

function frequencies(d: DayTimetable): {gap: number; label: string}[] {
  const workday = d.day === 'habil';
  return PARTS.filter((p) => p.workday === undefined || p.workday === workday).flatMap(({bands, label}) => {
    const gaps = bands.flatMap((b) => {
      const [departures, gap] = d.bands[b] ?? [0, null];
      return departures >= MIN_DEPARTURES && gap !== null ? [gap] : [];
    });
    return gaps.length ? [{gap: Math.min(...gaps), label}] : [];
  });
}

export function frequency(d: DayTimetable): string {
  const parts = frequencies(d);
  if (parts.length === 0) return '';
  if (parts.length > 1 && parts.every((p) => minutes(p.gap) === minutes(parts[0].gap))) {
    return `cada ${minutes(parts[0].gap)}`;
  }
  return `cada ${parts.map((p) => `${minutes(p.gap)} ${p.label}`).join(', ')}`;
}

export function peakNote(lines: LineTimetable[]): string | undefined {
  const peak = lines.some((t) => t.days.some((d) => frequencies(d).some((p) => p.label === PEAK)));
  return peak ? 'Hora pico: días hábiles de 6 a 9 y de 17 a 20.' : undefined;
}

function allNight(d: DayTimetable): boolean {
  return (d.last - d.first + DAY) % DAY > DAY - NIGHT_GAP;
}

function closes(d: DayTimetable): number {
  return d.last < d.first ? d.last + DAY : d.last;
}

function times(d: DayTimetable): string | undefined {
  return d.times.length <= LISTED ? list(d.times.map(clockOf)) : undefined;
}

export function span(d: DayTimetable): string {
  return times(d) ?? (allNight(d) ? 'Toda la noche' : `${clockOf(d.first)} a ${clockOf(d.last)}`);
}

export function trips(t: LineTimetable, d: DayTimetable): string | undefined {
  return times(d) ? undefined : `${t.origin ? 'salen' : 'pasan'} ${d.times.length}`;
}

export function dayToday(at = new Date()): DayType {
  const weekday = at.getDay();
  return weekday === 0 ? 'domingo' : weekday === 6 ? 'sabado' : 'habil';
}

export function fullyListed(timetable: LineTimetable): boolean {
  return timetable.days.every((d) => d.times.length <= LISTED);
}

// by hour, from HOURS_FROM
export function hourly(times: number[]): number[] {
  const counts = new Array<number>(24).fill(0);
  for (const secs of times) counts[(Math.floor(secs / 3600) - HOURS_FROM + 24) % 24]++;
  return counts;
}

// min, comma-separated, by DAYS
export function packTimes(timetable: LineTimetable): string[] {
  return DAYS.map(({id}) => (dayOf(timetable, id)?.times ?? []).map((secs) => Math.floor(secs / 60)).join(','));
}

export function scheduleOf(packed: string[], day: DayType): Omit<RouteSchedule, 'date'> {
  const hours: ScheduleHour[] = [];
  const times = packed[DAYS.findIndex((d) => d.id === day)];
  for (const secs of times ? times.split(',').map((m) => Number(m) * 60) : []) {
    const hour = Math.floor(secs / 3600) % 24;
    const departure = {secs, minute: Math.floor(secs / 60) % 60};
    const last = hours.at(-1);
    if (last?.hour === hour) last.departures.push(departure);
    else hours.push({hour, late: secs >= DAY, departures: [departure]});
  }
  return {day, hours};
}

export function dayOf(timetable: LineTimetable, day: DayType): DayTimetable | undefined {
  return timetable.days.find((d) => d.day === day);
}

export function groupDays(key: (day: DayType) => string | undefined): {days: Days; key: string | undefined}[] {
  const groups: {days: Days; key: string | undefined}[] = [];
  for (const day of DAYS) {
    const k = key(day.id);
    const group = groups.find((g) => g.key === k);
    if (group) group.days.push(day);
    else groups.push({days: [day], key: k});
  }
  return groups;
}

export function dayLabel(days: Days): string {
  if (days.length === DAYS.length) return 'Todos los días';
  return list(days.map((d, i) => (i === 0 ? d.label : d.label.toLowerCase())));
}

function dayPlural(days: Days): string {
  return days.length === DAYS.length ? 'Todos los días' : `Los ${list(days.map((d) => d.plural))}`;
}

type Served = {line: string; d: DayTimetable};
type Departure = {line: string; secs: number};

function widestGap(served: Served[]): {first: Departure; last: Departure; gap: number} {
  const departures = served
    .flatMap((s) => s.d.times.map((secs) => ({line: s.line, secs: secs % DAY})))
    .toSorted((a, b) => a.secs - b.secs);
  const [first, last] = [departures[0], departures[departures.length - 1]];
  let widest = {first, last, gap: first.secs + DAY - last.secs};
  for (const [i, next] of departures.slice(1).entries()) {
    const gap = next.secs - departures[i].secs;
    if (gap > widest.gap) widest = {first: next, last: departures[i], gap};
  }
  return widest;
}

function daySentence(lines: LineTimetable[], day: DayType): string | undefined {
  const one = new Set(lines.map((l) => l.line)).size === 1;
  const of = (line: string) => (one ? '' : ` (línea ${line})`);
  const served = lines.flatMap((line): Served[] => {
    const d = dayOf(line, day);
    return d ? [{line: line.line, d}] : [];
  });
  if (served.length === 0) return undefined;

  const which = (some: Served[]) => {
    const names = [...new Set(some.map((s) => s.line))];
    return one ? '' : names.length === 1 ? ` (línea ${names[0]})` : ` (líneas ${list(names)})`;
  };
  const night = served.filter((s) => allNight(s.d));
  if (night.length) return `hay ómnibus toda la noche${which(night)}`;

  const nocturnal = served.filter((s) => s.d.last < s.d.first && s.d.first >= NOON);
  const daytime = served.filter((s) => !nocturnal.includes(s));
  const ends = (some: Served[]) => ({
    first: some.reduce((a, b) => (b.d.first < a.d.first ? b : a)),
    last: some.reduce((a, b) => (closes(b.d) > closes(a.d) ? b : a)),
  });
  if (daytime.length === 0) {
    const {first, last} = ends(nocturnal);
    return `hay servicio nocturno${which(nocturnal)}, de ${clockOf(first.d.first)} a ${clockOf(last.d.last)}`;
  }
  const {first, last} = ends(daytime);
  const late = nocturnal.length ? `, y hay servicio nocturno${which(nocturnal)}` : '';
  if (daytime.length === 1 && first.d.times.length === 1)
    return `pasa un solo ómnibus, a las ${clockOf(first.d.first)}${late}`;
  if (closes(last.d) >= DAY) {
    const widest = widestGap(served);
    if (widest.gap < NIGHT_GAP) return 'hay ómnibus toda la noche';
    return `no pasa ningún ómnibus desde las ${clockOf(widest.last.secs)} hasta las ${clockOf(widest.first.secs)}${late}`;
  }
  return `el primer ómnibus pasa a las ${clockOf(first.d.first)}${of(first.line)} y el último a las ${clockOf(last.d.last)}${of(last.line)}${late}`;
}

export function spanSentences(lines: LineTimetable[]): string[] {
  const groups = groupDays((day) => daySentence(lines, day));
  if (groups.every((g) => g.key === undefined)) return [];
  return groups.map(({days, key}) => `${dayPlural(days)} ${key ?? 'no pasan ómnibus'}.`);
}

export function departureSentence(line: string, timetable: LineTimetable, origin: string): string | undefined {
  for (const day of DAYS) {
    const d = dayOf(timetable, day.id);
    if (!d) continue;
    const verb = timetable.origin ? `sale de ${origin}` : `pasa por ${origin}`;
    const listed = times(d);
    const when = listed
      ? `a las ${listed}`
      : allNight(d)
        ? 'toda la noche'
        : `de ${clockOf(d.first)} a ${clockOf(d.last)}`;
    const often = frequencies(d).reduce<{gap: number; label: string} | undefined>(
      (a, b) => (!a || b.gap < a.gap ? b : a),
      undefined
    );
    const towards = timetable.destination ? ` hacia ${timetable.destination}` : '';
    return `El ${line}${towards} ${verb} ${when} los ${day.plural}${often ? `, cada ${minutes(often.gap)} ${often.label}` : ''}.`;
  }
  return undefined;
}
