import type {FeatureCollection} from 'geojson';
import {createEffect, createMemo, createSignal, on, onCleanup, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {Itinerary, TravelMode} from '~/lib/api/types';
import {here} from '~/lib/domain/here';
import type {PickedPoint} from '~/lib/map/layers/trip';
import {Candidate, endpointParam, parseEndpoint, type Field} from '~/lib/trip/endpoint';
import {busRide, tripFeatures, type Ride} from '~/lib/trip/geometry';
import {busLegs, firstBus} from '~/lib/trip/itinerary';
import {LiveBoard, type LiveBus} from '~/lib/trip/LiveBoard';
import {fareProfile} from '~/lib/trip/profile';
import {TripFeed, type Place} from '~/lib/trip/TripFeed';
import {SheetLevel} from '~/lib/ui/sheet/Sheet';
import type {MapUrl} from './MapUrl';

type TripStep = 'destination' | 'origin' | 'trip';

const P = {trip: 'viaje', a: 'a', b: 'b', at: 'sale', mode: 'modo', option: 'opcion', detail: 'detalle'} as const;
const EDITING: Record<Field, string> = {a: 'origen', b: 'destino'};

// state in the url
export class TripPlanner {
  readonly feed = new TripFeed();
  readonly live = new LiveBoard();

  readonly #picking: Accessor<boolean>;
  readonly #setPicking: Setter<boolean>;
  readonly #preview: Accessor<Candidate | null>;
  readonly #setPreview: Setter<Candidate | null>;
  readonly #center: Accessor<{lat: number; lng: number} | undefined>;
  readonly #setCenter: Setter<{lat: number; lng: number} | undefined>;
  readonly #rides: Accessor<Map<number, Ride>>;
  readonly #setRides: Setter<Map<number, Ride>>;
  readonly #drawn: Accessor<Itinerary | null>;
  readonly #detailed: Accessor<Itinerary | null>;
  readonly #liveBuses: Accessor<LiveBus[] | null>;

  constructor(
    private readonly url: MapUrl,
    private readonly forget: () => Record<string, null>
  ) {
    [this.#picking, this.#setPicking] = createSignal(false);
    [this.#preview, this.#setPreview] = createSignal<Candidate | null>(null);
    [this.#center, this.#setCenter] = createSignal<{lat: number; lng: number}>();
    [this.#rides, this.#setRides] = createSignal(new Map<number, Ride>());

    this.#drawn = createMemo(() => {
      if (this.#step !== 'trip') return null;
      return this.feed.itineraries[this.selected] ?? null;
    });
    this.#detailed = createMemo(() => (this.detail ? this.#drawn() : null));
    this.#liveBuses = createMemo(() => {
      const itinerary = this.#detailed();
      return itinerary ? this.live.buses(busLegs(itinerary)) : null;
    });

    createEffect(() =>
      this.feed.follow(
        this.active
          ? {
              a: parseEndpoint(this.#aRaw),
              b: parseEndpoint(this.#bRaw),
              at: this.at,
              mode: this.mode,
              payment: fareProfile.payment,
              category: fareProfile.category,
            }
          : null
      )
    );

    createEffect(
      on(
        () => this.#step,
        () => {
          this.#setPicking(false);
          this.#setPreview(null);
        },
        {defer: true}
      )
    );

    createEffect(() => {
      const itinerary = this.#drawn();
      this.#setRides(new Map());
      if (!itinerary) return;
      void Promise.all(
        itinerary.legs.map(async (leg, i) => (leg.mode === 'bus' ? ([i, await busRide(leg)] as const) : null))
      ).then((entries) => {
        if (this.#drawn() === itinerary) this.#setRides(new Map(entries.filter((e) => e !== null)));
      });
    });

    createEffect(() => this.live.watch(this.feed.itineraries.flatMap((i) => firstBus(i) ?? [])));
    createEffect(() => {
      const itinerary = this.#detailed();
      if (!itinerary) return;
      const legs = busLegs(itinerary);
      this.live.watch(legs);
      const timer = setInterval(() => this.live.watch(legs), LiveBoard.REFRESH_MS);
      onCleanup(() => clearInterval(timer));
    });
  }

  get active(): boolean {
    return this.url.get(P.trip) !== null;
  }

  get at(): string | null {
    return this.url.get(P.at);
  }

  get mode(): TravelMode {
    return this.url.get(P.mode) === 'pie' ? 'walk' : 'transit';
  }

  get selected(): number {
    return this.#option ?? 0;
  }

  get detail(): boolean {
    return this.url.get(P.detail) !== null;
  }

  get detailed(): Itinerary | null {
    return this.#detailed();
  }

  get liveBuses(): LiveBus[] | null {
    return this.#liveBuses();
  }

  get field(): Field | null {
    const step = this.#step;
    return step === 'destination' ? 'b' : step === 'origin' ? 'a' : null;
  }

  get searching(): boolean {
    return this.field !== null;
  }

  get picking(): boolean {
    return this.searching && this.#picking();
  }

  get preview(): Candidate | null {
    return this.searching ? this.#preview() : null;
  }

  get opposite(): Place | null {
    const field = this.field;
    if (field === 'a') return this.feed.b;
    return field === 'b' && this.#editing === 'b' ? this.feed.a : null;
  }

  get center(): {lat: number; lng: number} | undefined {
    return this.#center();
  }

  get level(): SheetLevel | undefined {
    if (!this.active) return undefined;
    return this.picking ? SheetLevel.peek : SheetLevel.half;
  }

  get min(): SheetLevel | undefined {
    return this.searching && !this.picking ? SheetLevel.half : undefined;
  }

  get drawing(): FeatureCollection | null {
    if (!this.active) return null;
    const field = this.field;
    if (!field) return tripFeatures(this.#drawn(), this.#rides(), this.feed.a, this.feed.b);
    const c = this.preview;
    const preview: Place | null = c && {lat: c.lat, lng: c.lng, label: c.name};
    return tripFeatures(null, new Map(), field === 'a' ? preview : this.feed.a, field === 'b' ? preview : this.feed.b);
  }

  get fitKey(): string | null {
    if (this.#step !== 'trip' || !(this.feed.a || this.feed.b)) return null;
    return `${this.#aRaw}|${this.#bRaw}|${this.selected}|${this.#drawn()?.departure ?? ''}`;
  }

  get back(): (() => void) | undefined {
    if (this.picking) return () => this.stopPicking();
    if (this.#editing) return () => this.url.select({[P.trip]: ''});
    if (this.#step === 'origin')
      return () => this.url.select({[P.a]: null, [P.b]: null, [P.option]: null, [P.detail]: null});
    return undefined;
  }

  setCenter(center: {lat: number; lng: number}) {
    this.#setCenter(center);
  }

  start() {
    if (!this.active) this.url.select({[P.trip]: ''});
  }

  edit(field: Field) {
    this.url.select({[P.trip]: EDITING[field]});
  }

  leave() {
    const back = this.back;
    if (back) back();
    else this.close();
  }

  showPreview(candidate: Candidate | null) {
    this.#setPreview(candidate);
  }

  pickOnMap() {
    this.#setPreview(null);
    this.#setPicking(true);
  }

  stopPicking() {
    this.#setPicking(false);
    this.#setPreview(null);
  }

  pickPoint({lat, lng, stop}: PickedPoint) {
    if (stop) {
      this.#setPreview(Candidate.stop(stop.id, {lat, lng}, stop.name ?? 'Parada'));
      return;
    }
    const candidate = Candidate.point({lat, lng});
    this.#setPreview(candidate);
    api
      .reversePlace({lat, lng})
      .then((near) => {
        if (near && this.#preview() === candidate) this.#setPreview(Candidate.near(candidate, near));
      })
      .catch(() => {});
  }

  async confirm(candidate: Candidate) {
    const field = this.field;
    if (!field) return;
    const value = endpointParam(candidate.endpoint);
    if (field === 'b' && !this.#editing) {
      const auto = !this.#aRaw && (await here.allowed());
      this.url.select({
        ...this.forget(),
        [P.b]: value,
        ...(auto ? {[P.a]: 'aqui'} : {}),
        [P.option]: null,
        [P.detail]: null,
      });
      return;
    }
    this.url.select({[P[field]]: value, [P.trip]: '', [P.option]: null, [P.detail]: null});
  }

  confirmHere() {
    if (this.field === 'a') this.url.select({[P.a]: 'aqui', [P.trip]: '', [P.option]: null, [P.detail]: null});
  }

  swap() {
    this.url.select({[P.a]: this.#bRaw, [P.b]: this.#aRaw, [P.option]: null, [P.detail]: null});
  }

  setAt(at: string | null) {
    this.url.select({[P.at]: at, [P.option]: null, [P.detail]: null});
  }

  select(index: number) {
    if (index !== this.selected) this.url.select({[P.option]: String(index)}, true);
  }

  openDetail() {
    this.url.select({[P.detail]: ''});
  }

  closeDetail() {
    this.url.select({[P.detail]: null});
  }

  close() {
    this.url.select({
      [P.trip]: null,
      [P.a]: null,
      [P.b]: null,
      [P.at]: null,
      [P.mode]: null,
      [P.option]: null,
      [P.detail]: null,
    });
  }

  get #aRaw(): string | null {
    return this.url.get(P.a);
  }

  get #bRaw(): string | null {
    return this.url.get(P.b);
  }

  get #option(): number | null {
    const raw = this.url.get(P.option);
    return raw === null || Number.isNaN(Number(raw)) ? null : Number(raw);
  }

  get #editing(): Field | null {
    const raw = this.url.get(P.trip);
    return raw === EDITING.a ? 'a' : raw === EDITING.b ? 'b' : null;
  }

  get #step(): TripStep | null {
    if (!this.active) return null;
    const editing = this.#editing;
    if (editing === 'b' || !this.#bRaw) return 'destination';
    if (editing === 'a' || !this.#aRaw) return 'origin';
    return 'trip';
  }
}
