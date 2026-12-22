import {createSignal, type Accessor, type Setter} from 'solid-js';
import {api} from '~/lib/api/client';
import type {Bus, BusRoute, DayType, LineCourse, RouteSchedule, Variant} from '~/lib/api/types';
import {courseSides, holds} from '~/lib/domain/courses';

type Stop = (() => void) | undefined;

// each follow* returns its cleanup
export class LineFeed {
  static readonly BUSES_MS = 10_000; // server caches positions 10 s
  static readonly TIMES_MS = 30_000;
  static readonly SCHEDULE_MS = 60_000; // refetched to move the next departure
  static readonly WARM_DELAY_MS = 200;

  readonly #routes: Accessor<BusRoute[]>;
  readonly #setRoutes: Setter<BusRoute[]>;
  readonly #courses: Accessor<LineCourse[] | null>; // null while loading
  readonly #setCourses: Setter<LineCourse[] | null>;
  readonly #shape: Accessor<Variant | null>;
  readonly #setShape: Setter<Variant | null>;
  readonly #buses: Accessor<Bus[]>;
  readonly #setBuses: Setter<Bus[]>;
  readonly #times: Accessor<(number | null)[]>; // aligned with shape.stops
  readonly #setTimes: Setter<(number | null)[]>;
  readonly #schedule: Accessor<RouteSchedule | null>;
  readonly #setSchedule: Setter<RouteSchedule | null>;
  readonly #scheduleFailed: Accessor<boolean>;
  readonly #setScheduleFailed: Setter<boolean>;
  readonly #schedules = new Map<DayType | 'today', {schedule: RouteSchedule; at: number}>();
  #schedulesOf = '';

  constructor() {
    [this.#times, this.#setTimes] = createSignal<(number | null)[]>([]);
    [this.#schedule, this.#setSchedule] = createSignal<RouteSchedule | null>(null);
    [this.#scheduleFailed, this.#setScheduleFailed] = createSignal(false);
    [this.#routes, this.#setRoutes] = createSignal<BusRoute[]>([]);
    [this.#courses, this.#setCourses] = createSignal<LineCourse[] | null>(null);
    [this.#shape, this.#setShape] = createSignal<Variant | null>(null);
    [this.#buses, this.#setBuses] = createSignal<Bus[]>([]);
  }

  get routes(): BusRoute[] {
    return this.#routes();
  }

  get shape(): Variant | null {
    return this.#shape();
  }

  get buses(): Bus[] {
    return this.#buses();
  }

  get times(): (number | null)[] {
    return this.#times();
  }

  get schedule(): RouteSchedule | null {
    return this.#schedule();
  }

  get scheduleFailed(): boolean {
    return this.#scheduleFailed();
  }

  get courses(): LineCourse[] | null {
    return this.#courses();
  }

  get course(): LineCourse | null {
    const shape = this.#shape();
    return (shape && this.#courses()?.find((c) => courseSides(c).some((s) => holds(s, shape)))) ?? null;
  }

  get origin(): string | null {
    const shape = this.#shape();
    const course = this.course;
    return (shape && course && courseSides(course).find((s) => holds(s, shape))?.origin) ?? null;
  }

  followCourses(provider: string | null, line: string | null, stopRef: string | null): Stop {
    this.#setCourses(null);
    if (!provider || !line) return;
    const controller = new AbortController();
    api
      .lineCourses(provider, line, stopRef, {signal: controller.signal})
      .then((courses) => this.#setCourses(courses))
      .catch(() => !controller.signal.aborted && this.#setCourses([]));
    return () => controller.abort();
  }

  followRoutes(line: string | null): Stop {
    if (!line) {
      this.#setRoutes([]);
      return;
    }
    const controller = new AbortController();
    api
      .searchRoutes(line, {signal: controller.signal})
      .then((found) => this.#setRoutes(found.filter((r) => r.route_short_name === line)))
      .catch(() => !controller.signal.aborted && this.#setRoutes([]));
    return () => controller.abort();
  }

  followBuses(provider: string | null, line: string | null): Stop {
    if (!provider || !line) {
      this.#setBuses([]);
      return;
    }
    const controller = new AbortController();
    const load = async () => {
      try {
        this.#setBuses(await api.lineBuses(provider, line, {signal: controller.signal}));
      } catch {
        // keeps the last frame
      }
    };
    void load();
    const timer = setInterval(() => void load(), LineFeed.BUSES_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }

  warm(shapeRefs: string[]) {
    const fetch = () => {
      for (const ref of shapeRefs) void api.shape(ref).catch(() => {});
    };
    if ('requestIdleCallback' in window) requestIdleCallback(fetch);
    else setTimeout(fetch, LineFeed.WARM_DELAY_MS);
  }

  followVariant(variantRef: string): () => void {
    return this.#draw((signal) => api.variant(variantRef, {signal}));
  }

  followShape(shapeRef: string, onMissing: () => void): () => void {
    return this.#draw((signal) => api.shape(shapeRef, {signal}), onMissing);
  }

  clearShape() {
    this.#setShape(null);
  }

  // passing stopRef, or leaving the head
  followTimes(shape: Variant | null, stopRef: string | null): Stop {
    this.#setTimes([]);
    if (!shape) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        this.#setTimes((await api.variantTimes(shape.variant_id, stopRef, {signal: controller.signal})).times);
      } catch {}
    };
    void load();
    const timer = setInterval(() => void load(), LineFeed.TIMES_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }

  // today without day
  followSchedule(shape: Variant | null, stopRef: string | null, day: DayType | null): Stop {
    this.#setScheduleFailed(false);
    if (!shape || !stopRef) {
      this.#setSchedule(null);
      return;
    }
    const of = `${shape.route_id}:${shape.direction_id}:${stopRef}`;
    if (of !== this.#schedulesOf) {
      this.#schedules.clear();
      this.#schedulesOf = of;
    }
    const key = day ?? 'today';
    const cached = this.#schedules.get(key);
    this.#setSchedule(cached?.schedule ?? null);
    const controller = new AbortController();
    const at = {direction: shape.direction_id, stop: stopRef, day};
    const load = async () => {
      try {
        const schedule = await api.routeSchedule(shape.route_id, at, {signal: controller.signal});
        const entry = {schedule, at: Date.now()};
        this.#schedules.set(key, entry);
        this.#schedules.set(schedule.day, entry);
        this.#setSchedule(schedule);
        this.#setScheduleFailed(false);
      } catch {
        if (!controller.signal.aborted) this.#setScheduleFailed(true);
      }
    };
    if (!cached || Date.now() - cached.at >= LineFeed.SCHEDULE_MS) void load();
    const timer = setInterval(() => void load(), LineFeed.SCHEDULE_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }

  #draw(fetch: (signal: AbortSignal) => Promise<Variant>, onMissing?: () => void): () => void {
    const controller = new AbortController();
    fetch(controller.signal)
      .then((v) => this.#setShape(v))
      .catch(() => {
        if (controller.signal.aborted) return;
        this.#setShape(null);
        onMissing?.();
      });
    return () => controller.abort();
  }
}
