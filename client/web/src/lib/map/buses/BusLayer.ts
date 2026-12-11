import {Marker, type Map as MapLibreMap} from 'maplibre-gl';
import {createComponent, createRoot, createSignal, type Setter} from 'solid-js';
import {render} from 'solid-js/web';
import type {Bus, Variant} from '~/lib/api/types';
import {follows} from '~/lib/domain/buses';
import BusPin from './BusPin';

type LngLat = [number, number];

interface BusView {
  focusId?: string | null;
  shape?: Variant | null;
  far?: boolean;
  line?: string | null;
  etas?: ReadonlyMap<string, number | undefined>;
}

interface Entry {
  marker: Marker;
  setBus: Setter<Bus>;
  setDimmed: Setter<boolean>;
  setReceded: Setter<boolean>;
  setCompact: Setter<boolean>;
  setLeaving: Setter<boolean>;
  setEta: Setter<number | undefined>;
  removal: ReturnType<typeof setTimeout> | null;
  dispose: () => void;
  from: LngLat;
  to: LngLat;
  start: number;
}

// dom markers, the pin is css
export class BusLayer {
  static readonly TWEEN_MS = 900;
  static readonly TWEEN_MAX = 600; // m, farther teleports
  static readonly LEAVE_MS = 120; // .leaving in BusPin.module.css

  readonly #entries = new Map<string, Entry>();
  readonly #leaving = new Map<string, Entry>();
  readonly #instant = matchMedia('(prefers-reduced-motion: reduce)').matches;
  #frame: number | null = null;
  // one focus for every pin
  readonly #focus = createRoot(() => createSignal<string | null>(null));
  readonly #bearing = createRoot(() => createSignal(0));
  readonly #rotate = () => this.#bearing[1](this.map.getBearing());

  constructor(
    private readonly map: MapLibreMap,
    private readonly onSelect?: (bus: Bus) => void,
    private readonly onHover?: (bus: Bus) => void
  ) {
    map.on('rotate', this.#rotate);
    this.#rotate();
  }

  // far or with a route, off-route buses shrink and fade
  render(buses: Bus[], view: BusView = {}) {
    const {focusId = null, shape = null, far = false, line = null, etas} = view;
    const seen = new Set<string>();
    const now = performance.now();
    this.#focus[1](focusId);

    for (const bus of buses) {
      const offRoute = bus.id !== focusId && shape !== null && !follows(bus, shape);
      if (focusId !== null && offRoute) continue;
      seen.add(bus.id);
      const entry = this.#entries.get(bus.id) ?? this.#back(bus.id) ?? this.#add(bus);

      entry.setBus(bus); // no remount, keeps the animation
      entry.setDimmed(offRoute);
      // known line's buses never shrink
      const compact = line !== null && bus.line === line;
      entry.setCompact(compact);
      entry.setReceded(bus.id !== focusId && (offRoute || (far && !compact)));
      entry.setEta(etas?.get(bus.id));
      entry.marker.getElement().style.zIndex = bus.id === focusId ? '1' : '';
      this.#moveTo(entry, [bus.location.lng, bus.location.lat], now);
    }

    for (const [id, entry] of this.#entries) {
      if (seen.has(id)) continue;
      this.#entries.delete(id);
      this.#leave(id, entry);
    }

    this.#start();
  }

  destroy() {
    this.map.off('rotate', this.#rotate);
    if (this.#frame !== null) cancelAnimationFrame(this.#frame);
    this.#frame = null;
    for (const entry of [...this.#entries.values(), ...this.#leaving.values()]) drop(entry);
    this.#entries.clear();
    this.#leaving.clear();
  }

  #leave(id: string, entry: Entry) {
    if (this.#instant) return drop(entry);
    entry.setLeaving(true);
    this.#leaving.set(id, entry);
    entry.removal = setTimeout(() => {
      this.#leaving.delete(id);
      drop(entry);
    }, BusLayer.LEAVE_MS);
  }

  #back(id: string): Entry | undefined {
    const entry = this.#leaving.get(id);
    if (!entry) return undefined;
    this.#leaving.delete(id);
    if (entry.removal !== null) clearTimeout(entry.removal);
    entry.removal = null;
    entry.setLeaving(false);
    this.#entries.set(id, entry);
    return entry;
  }

  #moveTo(entry: Entry, to: LngLat, now: number) {
    const current = entry.marker.getLngLat();
    const from: LngLat = [current.lng, current.lat];

    if (this.#instant || metersApart(from, to) > BusLayer.TWEEN_MAX) {
      entry.marker.setLngLat(to);
      entry.from = to;
      entry.to = to;
      entry.start = now - BusLayer.TWEEN_MS;
      return;
    }

    // from the current pos, never jerks back
    entry.from = from;
    entry.to = to;
    entry.start = now;
  }

  #start() {
    if (this.#frame === null) this.#frame = requestAnimationFrame(this.#tick);
  }

  #tick = () => {
    const now = performance.now();
    let moving = false;

    for (const entry of this.#entries.values()) {
      const t = Math.min(1, (now - entry.start) / BusLayer.TWEEN_MS);
      if (t >= 1) continue;

      const k = 1 - (1 - t) ** 3; // ease out
      entry.marker.setLngLat([
        entry.from[0] + (entry.to[0] - entry.from[0]) * k,
        entry.from[1] + (entry.to[1] - entry.from[1]) * k,
      ]);
      moving = true;
    }

    this.#frame = moving ? requestAnimationFrame(this.#tick) : null;
  };

  #add(initial: Bus): Entry {
    const at: LngLat = [initial.location.lng, initial.location.lat];
    const element = document.createElement('div');
    const [bus, setBus] = createSignal(initial);
    const [dimmed, setDimmed] = createSignal(false);
    const [receded, setReceded] = createSignal(false);
    const [compact, setCompact] = createSignal(false);
    const [leaving, setLeaving] = createSignal(false);
    const [eta, setEta] = createSignal<number | undefined>();
    const [focus] = this.#focus;
    const [bearing] = this.#bearing;
    const {onSelect, onHover} = this;
    const dispose = render(
      () =>
        createComponent(BusPin, {
          get bus() {
            return bus();
          },
          get dimmed() {
            return dimmed();
          },
          get receded() {
            return receded();
          },
          get compact() {
            return compact();
          },
          get leaving() {
            return leaving();
          },
          get eta() {
            return eta();
          },
          get selected() {
            return focus() === bus().id;
          },
          get mapBearing() {
            return bearing();
          },
          onSelect,
          onHover,
        }),
      element
    );
    const marker = new Marker({element}).setLngLat(at).addTo(this.map);

    const entry = {
      marker,
      setBus,
      setDimmed,
      setReceded,
      setCompact,
      setLeaving,
      setEta,
      removal: null,
      dispose,
      from: at,
      to: at,
      start: performance.now() - BusLayer.TWEEN_MS,
    };
    this.#entries.set(initial.id, entry);
    return entry;
  }
}

function drop(entry: Entry) {
  if (entry.removal !== null) clearTimeout(entry.removal);
  entry.dispose();
  entry.marker.remove();
}

function metersApart(a: LngLat, b: LngLat): number {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const dx = (a[0] - b[0]) * 111_320 * Math.cos(lat);
  const dy = (a[1] - b[1]) * 110_574;
  return Math.hypot(dx, dy);
}
