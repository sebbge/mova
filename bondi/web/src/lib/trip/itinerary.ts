import type {BusLeg, Itinerary, LineChoice} from '~/lib/api/types';

const SHOWN_LINES = 2;

export function firstBus(itinerary: Itinerary): BusLeg | undefined {
  return itinerary.legs.find((leg): leg is BusLeg => leg.mode === 'bus');
}

export function busLegs(itinerary: Itinerary): BusLeg[] {
  return itinerary.legs.filter((leg): leg is BusLeg => leg.mode === 'bus');
}

export function shownLines(leg: BusLeg): {shown: LineChoice[]; more: number} {
  return {shown: leg.lines.slice(0, SHOWN_LINES), more: Math.max(0, leg.lines.length - SHOWN_LINES)};
}
