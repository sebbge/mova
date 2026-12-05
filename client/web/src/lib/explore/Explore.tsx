import {createEffect, createSignal, Match, onCleanup, Show, Switch, untrack} from 'solid-js';
import BusSheet from '~/lib/bus/BusSheet';
import {mapCameraFor} from '~/lib/domain/regions';
import LineSheet from '~/lib/line/LineSheet';
import ScheduleSheet from '~/lib/line/ScheduleSheet';
import MapCanvas from '~/lib/map/MapCanvas';
import StopSheet from '~/lib/stop/StopSheet';
import TripSearch from '~/lib/trip/TripSearch';
import TripSheet from '~/lib/trip/TripSheet';
import Sheet from '~/lib/ui/sheet/Sheet';
import styles from './Explore.module.css';
import MapHeader from './MapHeader';
import {MapSelection} from './MapSelection';
import {MapUrl} from './MapUrl';

export default function Explore() {
  const url = new MapUrl();
  const selection = new MapSelection(url);
  const trip = selection.planner;

  const BOOT_MAX_MS = 5000;
  const [booting, setBooting] = createSignal(true);
  const boot = untrack(() => ({
    line: selection.lineId !== null,
    locate: !selection.stopId && !selection.lineId && !selection.busId && !trip.active,
  }));
  const timer = setTimeout(() => setBooting(false), BOOT_MAX_MS);
  onCleanup(() => clearTimeout(timer));

  createEffect(() => {
    const what = selection.lineId
      ? `Línea ${selection.lineId} en el mapa`
      : trip.active
        ? 'Cómo llegar - Bondi'
        : 'Bondi';
    document.title = `${what}`;
  });

  return (
    <div class={styles.screen}>
      <MapHeader destination={trip.active ? trip.feed.b?.label : undefined} onSearch={() => trip.openSearch('b')} />
      <div class={styles.canvas}>
        <MapCanvas
          camera={mapCameraFor(url.get('region'))}
          shape={selection.line.shape}
          routeCompany={selection.routeCompany}
          routeLine={selection.fleet.selected?.line ?? selection.lineId}
          buses={selection.fleet.all}
          selectedStopId={selection.mapStopId}
          selectedSiblings={selection.previewStop ? [] : selection.stops.refs}
          selectedStop={selection.stops.stop}
          selectedBusId={selection.busId}
          followBusId={selection.followBusId}
          onUnfollow={() => selection.unfollow()}
          onSelectStop={(id, name) => selection.selectMapStop(id, name)}
          onPressStop={(id) => selection.stops.prefetch(id)}
          onSelectBus={(bus) => selection.tapBus(bus)}
          onHoverBus={(bus) => selection.warmBus(bus)}
          onBackground={() => selection.deselectBus()}
          onView={(center, km2) => selection.onView(center, km2)}
          trip={trip.drawing}
          tripFitKey={trip.fitKey}
          boot={boot}
          onReady={() => setBooting(false)}
          picking={trip.picking !== null}
          onPick={(p) => {
            const field = trip.picking;
            if (field) trip.setPoint(field, {kind: 'point', lat: p.lat, lng: p.lng});
          }}
        />

        <div class={styles.boot} classList={{[styles.booted]: !booting()}} role='status' aria-hidden={!booting()}>
          <span class={styles.spinner} />
          <span class='sr-only'>Cargando el mapa</span>
        </div>

        <Show when={trip.searching}>
          <TripSearch
            a={trip.feed.a}
            b={trip.feed.b}
            field={trip.searchField}
            near={trip.center}
            mode={trip.mode}
            at={trip.at}
            onPoint={(field, endpoint) => trip.choose(field, endpoint)}
            onPick={(field) => trip.pickOnMap(field)}
            onSwap={() => trip.swap()}
            onAt={(at) => trip.setAt(at)}
            onClose={() => trip.closeSearch()}
          />
        </Show>

        <Sheet
          open={selection.open}
          onBack={selection.back}
          onClose={() => selection.closeSheet()}
          sticky={trip.active && !selection.childOpen}>
          <Switch>
            <Match when={selection.fleet.selected}>
              {(bus) => (
                <BusSheet
                  bus={bus()}
                  direction={selection.fleet.direction}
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
                  variantRef={selection.variantRef}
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
                option={trip.option}
                mode={trip.mode}
                at={trip.at}
                picking={trip.picking}
                onEdit={(field) => trip.openSearch(field)}
                onOption={(i) => trip.setOption(i)}
                onSelectStop={(ref, name) => selection.openStop(ref, name)}
                onSelectLine={(leg) => selection.openLeg(leg)}
              />
            </Match>
          </Switch>
        </Sheet>
      </div>
    </div>
  );
}
