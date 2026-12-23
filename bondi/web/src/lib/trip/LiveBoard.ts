import {createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {Bus, BusLeg, StopArrival, StopLine} from '~/lib/api/types';

export interface LiveBus {
  bus: Bus;
  eta?: number;
}

const norm = (s: string | null | undefined) => s?.trim().toUpperCase() ?? '';
const key = (leg: BusLeg) => `${leg.from.id}|${leg.line}|${norm(leg.headsign)}`;

// the leg's destination row counts
function serves(row: StopLine, leg: BusLeg): boolean {
  return row.line === leg.line && (!leg.headsign || norm(row.destination) === norm(leg.headsign));
}

// one arrivals call per boarding stop
export class LiveBoard {
  static readonly REFRESH_MS = 30_000;

  readonly #arrivals: Accessor<Record<string, StopArrival[]>>;
  readonly #setArrivals: Setter<Record<string, StopArrival[]>>;
  readonly #fetched = new Map<string, number>();

  constructor() {
    [this.#arrivals, this.#setArrivals] = createSignal<Record<string, StopArrival[]>>({});
  }

  eta(leg: BusLeg | undefined): number | undefined {
    return leg ? this.#arrivals()[key(leg)]?.[0]?.eta : undefined;
  }

  next(leg: BusLeg | undefined): number | undefined {
    return leg ? this.#arrivals()[key(leg)]?.[1]?.eta : undefined;
  }

  buses(legs: BusLeg[]): LiveBus[] {
    const all = this.#arrivals();
    return legs.flatMap((leg) => (all[key(leg)] ?? []).flatMap((a) => (a.bus ? [{bus: a.bus, eta: a.eta}] : [])));
  }

  watch(legs: BusLeg[]) {
    const byStop = new Map<string, BusLeg[]>();
    for (const leg of legs) byStop.set(leg.from.id, [...(byStop.get(leg.from.id) ?? []), leg]);

    for (const [stop, served] of byStop) {
      const last = this.#fetched.get(stop);
      if (last && Date.now() - last < LiveBoard.REFRESH_MS) continue;
      this.#fetched.set(stop, Date.now());
      api
        .stopArrivals(stop)
        .then((detail) => {
          const found: Record<string, StopArrival[]> = {};
          for (const leg of served) {
            found[key(leg)] = detail.lines.find((l) => serves(l, leg))?.arrivals.filter((a) => a.live) ?? [];
          }
          this.#setArrivals((all) => ({...all, ...found}));
        })
        .catch(() => this.#fetched.delete(stop));
    }
  }
}
