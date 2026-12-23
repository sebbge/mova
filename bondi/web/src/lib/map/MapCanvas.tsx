import {LngLatBounds, Map as MapLibreMap, type PointLike} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {createEffect, createMemo, createSignal, Match, on, onCleanup, onMount, Show, Switch, untrack} from 'solid-js';
import type {FeatureCollection} from 'geojson';
import type {Bounds, Bus, Variant} from '~/lib/api/types';
import type {Service} from '~/lib/domain/providers';
import {here} from '~/lib/domain/here';
import {DEFAULT_REGION, regionsInView, type MapCamera} from '~/lib/domain/regions';
import {isSelected} from '~/lib/domain/selection';
import {companyPinVar} from '~/lib/ui/palette';
import {theme} from '~/lib/ui/theme';
import {BusLayer} from './buses/BusLayer';
import EdgeGuide, {aimAt, aimAtLine} from './EdgeGuide';
import {hoverStops} from './hoverStops';
import {FADE_OUT_MS, Fader, scaled} from './layers/fade';
import {RouteLayer, type RouteView} from './layers/route';
import {stopsLayer} from './layers/stops';
import {terminalsLayer} from './layers/terminals';
import {tripLayer, type PickedPoint} from './layers/trip';
import {MapButtons} from './MapButtons';
import styles from './MapCanvas.module.css';
import {RegionStops} from './RegionStops';
import {SelectedStops} from './SelectedStops';
import {RouteTrack} from './RouteTrack';
import {basemapStyle, creditControl, prepareMaps} from './style';
import StopTooltip, {type StopHover} from './StopTooltip';
import {LocateButton, UserLocation} from './UserLocation';
import {fitCountry, sheetOffset, sheetPadding, STOPS_MAX_KM2, stopsZoom, viewportKm2} from './viewport';

const FOCUS_MS = 500;
const FOLLOW_MS = 600;
const GUIDE_MS = 600;
const FRAME_MAX_ZOOM = 14;
const FAR_ZOOM = 13; // under it buses shrink
const BUS_GROWTH = 0.45; // growth by z17, 28px -> ~40
const ON_TRIP = 0.5;
const OFF_TRIP = 0.2;

export default function MapCanvas(props: {
  camera: MapCamera;
  shape: Variant | null;
  routeCompany?: string;
  routeLine?: string | null; // compact pins
  buses: Bus[];
  busEtas?: ReadonlyMap<string, number | undefined>; // min
  unrouted?: Bus[] | null;
  selectedStopId: string | null;
  selectedSiblings: readonly string[];
  selectedStop?: {stop_id: string; lat: number; lng: number} | null; // camera before its region loads
  selectedBusId: string | null; // highlighted, camera stays
  followBusId: string | null; // user set, tapping the open bus's pin
  onUnfollow?: () => void;
  onSelectStop?: (stopId: string, stopName?: string) => void;
  onPressStop?: (stopId: string) => void;
  onSelectBus?: (bus: Bus) => void;
  onHoverBus?: (bus: Bus) => void;
  onBackground?: () => void;
  onView?: (center: {lng: number; lat: number}, km2: number, bounds: Bounds) => void;
  trip?: FeatureCollection | null;
  tripFitKey?: string | null; // a new key frames the trip once
  picking?: boolean;
  onPick?: (point: PickedPoint) => void;
  focus?: {lat: number; lng: number} | null;
  boot?: {line: boolean; locate: boolean};
  onProgress?: (done: number, total: number) => void;
  onReady?: () => void;
}) {
  let container!: HTMLDivElement;
  const [map, setMap] = createSignal<MapLibreMap>();
  const [error, setError] = createSignal<string | null>(null);
  const [viewKm2, setViewKm2] = createSignal(Infinity);
  const [zoomStep, setZoomStep] = createSignal(0); // half steps
  const tooWide = createMemo(() => viewKm2() > STOPS_MAX_KM2);
  const stops = new RegionStops();
  const route = new RouteLayer();
  const focused = createMemo(() => Boolean(props.shape?.stops.length) || props.selectedStopId !== null);
  const context = new Fader([...stopsLayer.CONTEXT, ...terminalsLayer.CONTEXT, ...scaled(stopsLayer.PASSED, 0)]);
  const tripContext = new Fader([
    ...scaled([...stopsLayer.CONTEXT, ...terminalsLayer.CONTEXT], OFF_TRIP),
    ...scaled(stopsLayer.PASSED, ON_TRIP),
  ]);
  const tripStops = createMemo(() => tripLayer.stops(props.trip));
  const onTrip = createMemo(() => tripStops() !== null);
  let pins: SelectedStops | undefined;
  const track = createMemo(() => (props.shape?.shape ? new RouteTrack(props.shape.shape, props.shape.stops) : null));
  const selection = () => ({id: props.selectedStopId, siblings: props.selectedSiblings});
  const routeView = (): RouteView => ({
    shape: props.shape,
    track: track(),
    isSelected: (id) => isSelected(selection(), id),
  });
  const [hovered, setHovered] = createSignal<StopHover | null>(null);
  const shaped = new Promise<void>((resolve) => createEffect(() => (props.shape || props.unrouted) && resolve()));

  onMount(() => {
    void stops.load([DEFAULT_REGION]);
    prepareMaps();
    const camera = props.camera;
    let styledDark = theme.dark;

    let instance: MapLibreMap;
    try {
      instance = new MapLibreMap({
        container,
        style: basemapStyle(styledDark),
        center: [camera.center.lng, camera.center.lat],
        zoom: camera.zoom,
        bounds: camera.focus,
        fitBoundsOptions: {padding: 24},
        fadeDuration: 0,
        attributionControl: false,
      });
    } catch (e) {
      console.error('[mova/map]', e); // no webgl
      setError('Este navegador no puede mostrar el mapa.');
      return;
    }

    // a 0x0 container leaves a blank canvas
    const resizer = new ResizeObserver(() => {
      instance.resize();
      fitCountry(instance, camera.bounds);
    });
    resizer.observe(container);
    fitCountry(instance, camera.bounds);

    instance.on('error', (e) => {
      setError('No pudimos cargar parte del mapa. Revisá tu conexión.');
      console.error('[mova/map]', e.error ?? e);
    });

    const addLayers = () => {
      stopsLayer.bakeImages(instance);
      if (instance.getSource('stops')) return;
      terminalsLayer.addSource(instance);
      route.addSources(instance);
      terminalsLayer.addLayers(instance);
      stopsLayer.add(instance);
      route.addLayers(instance, props.routeCompany);
      tripLayer.add(instance);
    };

    /* eslint-disable solid/reactivity -- maplibre event handlers read props when they fire */
    const onView = () => {
      const bounds = instance.getBounds();
      setViewKm2(viewportKm2(bounds));
      props.onView?.(instance.getCenter(), viewKm2(), [
        [bounds.getWest(), bounds.getSouth()],
        [bounds.getEast(), bounds.getNorth()],
      ]);
      return stops.load(regionsInView(bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()));
    };

    const boot = async (firstStops: Promise<void>) => {
      const {line, locate} = props.boot ?? {line: false, locate: false};
      const place = (await here.allowed()) ? here.first() : null;
      const steps = [firstStops, line ? shaped : null, place].filter((step) => step !== null);
      const total = steps.length + 2;
      let done = 1;
      props.onProgress?.(done, total);
      for (const step of steps) void step.then(() => props.onProgress?.(++done, total));
      await Promise.all(steps);
      const fix = await place;
      if (fix && locate) {
        instance.jumpTo({center: [fix.lng, fix.lat], zoom: Math.max(instance.getZoom(), LocateButton.GO_ZOOM)});
      }
      await new Promise((resolve) => {
        instance.once('idle', resolve);
        instance.triggerRepaint();
      });
      props.onReady?.();
    };

    // top, the sheet covers the bottom
    instance.addControl(creditControl(styles.credit), 'top-right');
    instance.addControl(new MapButtons(), 'top-right');

    // z14 to z17
    const stepZoom = () => {
      const grown = Math.min(1, Math.max(0, (instance.getZoom() - 14) / 3));
      container.style.setProperty('--bus-scale', String(1 + BUS_GROWTH * grown));
      setZoomStep(Math.floor(instance.getZoom() * 2) / 2);
    };
    stepZoom();
    instance.on('zoom', stepZoom);

    instance.on('load', () => {
      stepZoom();
      addLayers();
      void boot(onView());
      setMap(instance);
    });
    instance.on('moveend', () => void onView());
    instance.on('dragstart', () => props.followBusId && props.onUnfollow?.());

    const stopHits = () => [...RouteLayer.HITS, ...(focused() ? [] : stopsLayer.HITS)];
    const hits = () =>
      [...stopHits(), terminalsLayer.FOCUS_HIT, ...(focused() ? [] : [terminalsLayer.HIT])].filter((l) =>
        instance.getLayer(l)
      );
    // topmost first
    const hitAt = (point: PointLike) => instance.queryRenderedFeatures(point, {layers: hits()})[0];

    const press = (point: PointLike) => {
      const id = props.picking ? undefined : hitAt(point)?.properties?.stop_id;
      if (id) props.onPressStop?.(String(id));
    };
    instance.on('mousedown', (e) => press(e.point));
    instance.on('touchstart', (e) => e.points.length === 1 && press(e.point));

    instance.on('mousemove', (e) => {
      instance.getCanvas().style.cursor = hitAt(e.point) ? 'pointer' : props.picking ? 'crosshair' : '';
    });
    // service from the shelter
    hoverStops(instance, stopHits, (hit) => {
      if (!hit) return setHovered(null);
      const known = stops.find(hit.cluster);
      const services = hit.service ? (hit.service.split('+') as Service[]) : (known?.services ?? []);
      const {x, y} = instance.project([hit.at.lng, hit.at.lat]);
      setHovered({name: hit.name, services, x, y});
    });

    instance.on('click', (e) => {
      const hit = hitAt(e.point);
      const p = hit?.properties;
      if (props.picking) {
        const [lng = e.lngLat.lng, lat = e.lngLat.lat] = hit?.geometry.type === 'Point' ? hit.geometry.coordinates : [];
        const stop = p?.stop_id ? {id: String(p.stop_id), name: p.stop_name && String(p.stop_name)} : undefined;
        props.onPick?.({lat, lng, stop});
        return;
      }
      if (p?.stop_id) props.onSelectStop?.(String(p.stop_id), p.stop_name && String(p.stop_name));
      if (!hit) props.onBackground?.();
    });

    // setStyle drops custom layers
    createEffect(
      on(
        () => theme.dark,
        (dark) => {
          if (dark === styledDark) return;
          styledDark = dark;
          instance.setStyle(basemapStyle(dark));
          instance.once('idle', () => {
            addLayers();
            setMap(undefined);
            setMap(instance);
          });
        },
        {defer: true}
      )
    );

    const buses = new BusLayer(
      instance,
      (bus) => props.onSelectBus?.(bus),
      (bus) => props.onHoverBus?.(bus)
    );
    pins = new SelectedStops(instance, (id, name) => props.onSelectStop?.(id, name));
    /* eslint-enable solid/reactivity */
    createEffect(
      () =>
        map() &&
        buses.render(props.buses, {
          focusId: props.selectedBusId,
          shape: props.shape,
          far: zoomStep() < FAR_ZOOM,
          line: props.routeLine ?? null,
          etas: props.busEtas,
        })
    );

    const user = new UserLocation(instance);
    here.watch();
    createEffect(() => user.set(here.fix));

    onCleanup(() => {
      user.destroy();
      pins?.destroy();
      buses.destroy();
      resizer.disconnect();
      instance.remove();
    });
  });

  createEffect(() => {
    const m = map();
    if (m) route.set(m, routeView());
  });

  createEffect(() => {
    const m = map();
    if (m) route.cut(m, routeView(), zoomStep());
  });

  createEffect(() => {
    const m = map();
    if (m) route.paint(m, props.routeCompany);
  });

  createEffect(() => {
    const m = map();
    if (m) tripLayer.set(m, props.trip ?? null);
  });

  createEffect(() => {
    const m = map();
    if (m) m.getCanvas().style.cursor = props.picking ? 'crosshair' : '';
  });

  createEffect(() => {
    const m = map();
    const focus = props.focus;
    if (m && focus) m.easeTo({center: [focus.lng, focus.lat], offset: sheetOffset(m), duration: FOCUS_MS});
  });

  let fittedTrip: string | null = null;
  createEffect(() => {
    const m = map();
    const key = props.tripFitKey;
    if (!m || !props.trip || !key || key === fittedTrip) return;
    fittedTrip = key;
    tripLayer.fit(m, props.trip);
  });

  createEffect(() => {
    const m = map();
    if (!m) return;
    const all = tooWide() ? [] : stops.all;
    stopsLayer.setAll(m, all);
    terminalsLayer.setAll(m, all);
  });

  createEffect(() => {
    const m = map();
    const trip = tripStops();
    if (m) stopsLayer.setHidden(m, trip ? [...trip.marked, ...trip.passed] : []);
  });

  createEffect(() => {
    const m = map();
    const passed = tripStops()?.passed;
    if (m) stopsLayer.setPassed(m, passed && !tooWide() ? stops.all.filter((s) => passed.has(s.id)) : []);
  });

  createEffect(() => {
    const m = map();
    if (!m) return;
    if (focused()) context.hide(m);
    else if (onTrip()) tripContext.show(m);
    else context.show(m);
  });

  let focusShown = false;
  let unfocus: ReturnType<typeof setTimeout> | undefined;
  createEffect(() => {
    const m = map();
    if (!m) return;
    clearTimeout(unfocus);
    const onRoute = new Set(props.shape?.stops.map((s) => s.cluster) ?? []);
    const marks = selection();
    const selected = (id: string) => isSelected(marks, id);
    const picked = focused() ? stops.all.filter((s) => onRoute.has(s.id) || selected(s.id)) : [];
    if (picked.length) {
      pins?.set(picked.filter((s) => !onRoute.has(s.id)));
      terminalsLayer.setFocused(m, picked, selected);
      focusShown = true;
    } else if (focusShown) {
      focusShown = false;
      pins?.set([]);
      unfocus = setTimeout(() => terminalsLayer.setFocused(m, [], () => false), FADE_OUT_MS);
    }
  });

  let framedStop: string | null = null;
  createEffect(() => {
    const m = map();
    const id = props.selectedStopId;
    if (!id) framedStop = null;
    if (!m || !id || id === framedStop) return;
    const shelter = [id, ...props.selectedSiblings];
    if (framedStop && shelter.includes(framedStop)) {
      framedStop = id;
      return;
    }
    const known = props.selectedStop?.stop_id === id ? props.selectedStop : undefined;
    const pin = shelter.map((ref) => stops.find(ref)).find((s) => s !== undefined);
    const stop = pin ?? props.shape?.stops.find((s) => s.stop_id === id) ?? known;
    if (!stop) return;
    framedStop = id;
    m.easeTo({center: [stop.lng, stop.lat], zoom: stopsZoom(m), offset: sheetOffset(m), duration: FOCUS_MS});
  });

  createEffect(() => {
    const m = map();
    if (!m || !props.followBusId) return;
    const bus = props.buses.find((b) => b.id === props.followBusId);
    if (bus) m.easeTo({center: [bus.location.lng, bus.location.lat], offset: sheetOffset(m), duration: FOLLOW_MS});
  });

  let fittedLine: string | null = null;
  createEffect(() => {
    const m = map();
    const line = props.routeLine ?? null;
    if (!line) fittedLine = null;
    if (!m || !props.unrouted?.length || line === fittedLine) return;
    fittedLine = line;
    if (props.selectedBusId) return;
    frame(
      m,
      props.unrouted.map(({location}) => [location.lng, location.lat])
    );
  });

  const selectedBus = createMemo(() => props.buses.find((b) => b.id === props.selectedBusId));

  let landing = untrack(() => props.selectedBusId);
  createEffect(() => {
    if (props.selectedBusId !== landing) landing = null;
    const m = map();
    const bus = selectedBus();
    if (!m || !landing || !bus) return;
    landing = null;
    m.easeTo({
      center: [bus.location.lng, bus.location.lat],
      zoom: stopsZoom(m),
      offset: sheetOffset(m),
      duration: FOCUS_MS,
    });
  });
  const busAim = createMemo(() => {
    const bus = selectedBus();
    return bus ? aimAt([bus.location.lng, bus.location.lat]) : null;
  });
  const routePath = createMemo((): [number, number][] | null => {
    const shape = props.shape;
    if (!shape) return null;
    return (shape.shape?.coordinates as [number, number][] | undefined) ?? shape.stops.map((s) => [s.lng, s.lat]);
  });
  const routeAim = createMemo(() => {
    const path = routePath();
    return path && !props.selectedBusId ? aimAtLine(path) : null;
  });

  function goToBus() {
    const m = map();
    const bus = selectedBus();
    if (m && bus) m.easeTo({center: [bus.location.lng, bus.location.lat], offset: sheetOffset(m), duration: GUIDE_MS});
  }

  function frameRoute() {
    const m = map();
    const path = routePath();
    if (m && path) frame(m, path);
  }

  function frame(m: MapLibreMap, points: [number, number][]) {
    const bounds = new LngLatBounds();
    for (const point of points) bounds.extend(point);
    m.fitBounds(bounds, {padding: sheetPadding(m), duration: GUIDE_MS, maxZoom: FRAME_MAX_ZOOM});
  }

  return (
    <>
      <div class={styles.map} ref={container} />
      <Switch>
        <Match when={error()}>
          <p class={`${styles.banner} ${styles.error}`}>{error()}</p>
        </Match>
      </Switch>
      <Show when={hovered()}>{(hover) => <StopTooltip {...hover()} />}</Show>
      <Show when={map()}>
        {(m) => (
          <>
            <EdgeGuide
              map={m()}
              aim={busAim()}
              pin={companyPinVar(selectedBus()?.company)}
              label='Ir al bus, fuera de la vista'
              onGo={goToBus}
            />
            <EdgeGuide
              map={m()}
              aim={routeAim()}
              pin={companyPinVar(props.routeCompany)}
              label='Ver el recorrido, fuera de la vista'
              onGo={frameRoute}
            />
          </>
        )}
      </Show>
    </>
  );
}
