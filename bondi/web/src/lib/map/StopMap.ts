import type {StopItem} from '~/lib/api/types';
import {stopPoint} from './layers/stops';
import {SelectedStops} from './SelectedStops';
import {followTheme, stillMap} from './still';

const ZOOM = 16;

export function openStopMap(frame: HTMLElement, stop: StopItem) {
  const map = stillMap(frame);
  if (!map) return;
  map.jumpTo({center: stopPoint(stop), zoom: ZOOM});
  const pins = new SelectedStops(map);
  pins.set([stop]);
  followTheme(map, () => pins.set([stop]));
}
