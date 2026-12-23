import {createEffect, createSignal, Match, onCleanup, Switch, untrack} from 'solid-js';
import BusSheet from '~/lib/bus/BusSheet';
import {providerOf} from '~/lib/domain/providers';
import {mapCameraFor, regionBySlug} from '~/lib/domain/regions';
import LineSheet from '~/lib/line/LineSheet';
import ScheduleSheet from '~/lib/line/ScheduleSheet';
import MapCanvas from '~/lib/map/MapCanvas';
import StopSheet from '~/lib/stop/StopSheet';
import TripSearch from '~/lib/trip/TripSearch';
import TripSheet from '~/lib/trip/TripSheet';
import Sheet from '~/lib/ui/sheet/Sheet';
import BootLoader from './BootLoader';
import styles from './Explore.module.css';
import MapNav from './MapNav';
import RegionPill from './RegionPill';
import {MapCoverage} from './MapCoverage';
import {MapHealth} from './MapHealth';
import {MapRegion} from './MapRegion';
import {MapSelection} from './MapSelection';
import {MapUrl} from './MapUrl';

export default function Explore() {
  const url = new MapUrl();
  const entry = regionBySlug(url.get('region'));
  if (url.get('region') !== null) url.select({region: null}, true);
  const region = new MapRegion(entry);
  const selection = new MapSelection(url);
  const coverage = new MapCoverage((bounds) => selection.fleet.providersIn(bounds));
  const health = new MapHealth();
  onCleanup(health.poll());
  const trip = selection.planner;

  const BOOT_MAX_MS = 5000;
  const [booting, setBooting] = createSignal(true);
  const [progress, setProgress] = createSignal({done: 0, total: 1});
  const boot = untrack(() => ({
    line: selection.lineId !== null,
    locate: !selection.stopId && !selection.lineId && !selection.busId && !trip.active,
  }));
  const timer = setTimeout(() => setBooting(false), BOOT_MAX_MS);
  onCleanup(() => clearTimeout(timer));

  const hidden = () => trip.searching;
  const tripBuses = () => (selection.childOpen ? null : trip.liveBuses);
  const tripEtas = () => {
    const live = tripBuses();
    return live ? new Map(live.map((l) => [l.bus.id, l.eta])) : undefined;
  };

  createEffect(() => {
    const what = selection.lineId
      ? `Línea ${selection.lineId} en el mapa`
      : trip.active
        ? 'Planificar viaje - Bondi'
        : 'Bondi';
    document.title = `${what}`;
  });

  return (
    <div class={styles.screen}>
      <div class={styles.canvas}>
        <MapCanvas
          camera={mapCameraFor(entry)}
          shape={hidden() ? null : selection.line.shape}
          routeCompany={selection.routeCompany}
          routeLine={hidden() ? null : (selection.fleet.selected?.line ?? selection.lineId)}
          buses={tripBuses()?.map((l) => selection.fleet.latest(l.bus)) ?? selection.fleet.all}
          busEtas={tripEtas()}
          unrouted={selection.unrouted}
          selectedStopId={hidden() ? null : selection.mapStopId}
          selectedSiblings={hidden() || selection.previewStop ? [] : selection.stops.refs}
          selectedStop={hidden() ? null : selection.stops.stop}
          selectedBusId={hidden() ? null : selection.busId}
          followBusId={hidden() ? null : selection.followBusId}
          onUnfollow={() => selection.unfollow()}
          onSelectStop={(id, name) => selection.selectMapStop(id, name)}
          onPressStop={(id) => selection.stops.prefetch(id)}
          onSelectBus={(bus) => selection.tapBus(bus)}
          onHoverBus={(bus) => selection.warmBus(bus)}
          onBackground={() => selection.deselectBus()}
          onView={(center, km2, bounds) => {
            selection.onView(center, km2);
            region.view(center, km2);
            coverage.view(center, bounds);
          }}
          trip={trip.drawing}
          tripFitKey={trip.fitKey}
          boot={boot}
          onProgress={(done, total) => setProgress({done, total})}
          onReady={() => setBooting(false)}
          picking={trip.picking}
          onPick={(p) => trip.pickPoint(p)}
          focus={trip.preview}
        />

        <BootLoader done={progress().done} total={progress().total} ready={!booting()} />

        <MapNav onRoute={() => trip.start()} />

        <RegionPill region={region.current} metro={region.metro} providers={coverage.providers} health={health} />

        <Sheet
          open={selection.open}
          onBack={hidden() ? trip.back : selection.back}
          onClose={() => (hidden() ? trip.close() : selection.closeSheet())}
          sticky={trip.active && !selection.childOpen && !hidden()}
          level={selection.childOpen && !hidden() ? undefined : trip.level}
          min={selection.childOpen && !hidden() ? undefined : trip.min}>
          <Switch>
            <Match when={trip.field} keyed>
              {(field) => (
                <TripSearch
                  field={field}
                  opposite={trip.opposite}
                  near={trip.center}
                  preview={trip.preview}
                  picking={trip.picking}
                  onPreview={(candidate) => trip.showPreview(candidate)}
                  onConfirm={(candidate) => void trip.confirm(candidate)}
                  onHere={() => trip.confirmHere()}
                  onPick={() => trip.pickOnMap()}
                  onStopPicking={() => trip.stopPicking()}
                  onBack={() => trip.leave()}
                />
              )}
            </Match>
            <Match when={selection.fleet.selected}>
              {(bus) => (
                <BusSheet
                  bus={bus()}
                  provider={selection.fleet.providerOf(bus().id)}
                  direction={selection.fleet.direction}
                  stops={selection.lineId === bus().line ? selection.line.shape?.stops : undefined}
                  onShowLine={selection.lineId === bus().line ? () => selection.showLine() : undefined}
                  previewStop={selection.previewStop}
                  onSelectStop={(id, name) => selection.pickBusStop(id, name)}
                />
              )}
            </Match>
            <Match when={selection.scheduleOpen && selection.lineId}>
              {(line) => (
                <ScheduleSheet
                  line={line()}
                  provider={selection.variantRef ? providerOf(selection.variantRef) : undefined}
                  company={selection.lineCompany}
                  stop={selection.lineStop}
                  headsign={selection.line.shape?.headsign}
                  schedule={selection.line.schedule}
                  failed={selection.line.scheduleFailed}
                  onDay={(day) => selection.pickScheduleDay(day)}
                />
              )}
            </Match>
            <Match when={selection.lineId}>
              {(line) => (
                <LineSheet
                  line={line()}
                  courses={selection.line.courses}
                  course={selection.line.course}
                  shape={selection.line.shape}
                  variantRef={selection.variantRef}
                  direction={selection.line.shape?.direction_id ?? 0}
                  origin={selection.line.origin}
                  company={selection.lineCompany}
                  loading={selection.settlingLine}
                  liveOnly={selection.liveOnly}
                  selected={{id: selection.stopId, siblings: selection.stops.refs}}
                  times={selection.line.times}
                  buses={selection.line.buses}
                  arrivals={selection.stops.arrivals}
                  arrivalsLoading={selection.stops.loading}
                  onSelectSide={(side) => selection.selectSide(side)}
                  onSelectStop={(id) => selection.pickLineStop(id)}
                  onOpenStop={(id, name) => selection.openStopFromLine(id, name)}
                  onSchedule={() => selection.openSchedule()}
                />
              )}
            </Match>
            <Match when={selection.stopId}>
              {(stopId) => (
                <StopSheet
                  stop={selection.stops.stop}
                  stopRef={stopId()}
                  stopName={selection.knownName}
                  arrivals={selection.stops.arrivals}
                  loading={selection.stops.loading}
                  failed={selection.stops.failed}
                  waitingLive={selection.stops.waitingLive}
                  refreshing={selection.stops.refreshing}
                  onSelectLine={(line, destination, company) => selection.openArrival(line, destination, company)}
                  onHoverLine={(line, destination) => selection.warmArrival(line, destination)}
                  onSelectService={(ref) => selection.switchService(ref)}
                />
              )}
            </Match>
            <Match when={trip.active}>
              <TripSheet
                feed={trip.feed}
                live={trip.live}
                selected={trip.selected}
                detailed={trip.detailed}
                mode={trip.mode}
                at={trip.at}
                onEdit={(field) => trip.edit(field)}
                onSwap={() => trip.swap()}
                onAt={(at) => trip.setAt(at)}
                onSelect={(i) => trip.select(i)}
                onDetails={() => trip.openDetail()}
                onSelectStop={(ref, name) => selection.openStop(ref, name)}
                onSelectLine={(choice) => selection.openChoice(choice)}
              />
            </Match>
          </Switch>
        </Sheet>
      </div>
    </div>
  );
}
