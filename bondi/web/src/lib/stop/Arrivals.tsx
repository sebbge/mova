import {createEffect, onCleanup} from 'solid-js';
import type {StopLine} from '~/lib/api/types';
import {href} from '~/lib/ui/href';
import ArrivalList from './ArrivalList';
import ArrivalRow from './ArrivalRow';
import {ArrivalsSource} from './ArrivalsSource';
import {arrivalsSettled} from './firstArrivals';

export default function Arrivals(props: {
  stopId: string;
  split?: boolean;
  wrap?: boolean;
  limit?: number;
  skeleton?: number;
  timetables?: string; // href
}) {
  // eslint-disable-next-line solid/reactivity
  const source = new ArrivalsSource(props.stopId);
  onCleanup(() => source.close());
  createEffect(() => !source.loading && !source.waitingLive && arrivalsSettled());

  // live -> bus, scheduled -> line
  const mapHref = (line: StopLine) => {
    const bus = line.arrivals.find((a) => a.live && a.bus)?.bus;
    return href.map({parada: props.stopId, ...(bus ? {bus: bus.id} : {linea: line.line})});
  };

  return (
    <section>
      <ArrivalList
        lines={source.lines}
        loading={source.loading}
        failed={source.liveFailed}
        waitingLive={source.waitingLive}
        refreshing={source.refreshing}
        skeleton={props.skeleton ?? 6}
        limit={props.limit}
        timetables={props.timetables}>
        {(line) => <ArrivalRow line={line()} split={props.split} wrap={props.wrap} href={mapHref(line())} />}
      </ArrivalList>
    </section>
  );
}
