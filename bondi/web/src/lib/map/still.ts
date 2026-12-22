import {Map as MapLibreMap} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {createEffect, createRoot, on} from 'solid-js';
import {theme} from '~/lib/ui/theme';
import styles from './MapCanvas.module.css';
import {basemapStyle, creditControl, prepareMaps} from './style';

export function stillMap(frame: HTMLElement): MapLibreMap | null {
  prepareMaps();
  const container = document.createElement('div');
  container.className = styles.map;
  frame.append(container);

  let map: MapLibreMap;
  try {
    map = new MapLibreMap({
      container,
      style: basemapStyle(theme.dark),
      interactive: false,
      fadeDuration: 0,
      attributionControl: false,
    });
  } catch (e) {
    console.error('[mova/map]', e); // no webgl
    container.remove();
    banner(frame, 'Este navegador no puede mostrar el mapa.');
    return null;
  }
  map.addControl(creditControl(styles.credit), 'bottom-right');

  let failed = false;
  map.on('error', (e) => {
    console.error('[mova/map]', e.error ?? e);
    if (!failed) banner(frame, 'No pudimos cargar parte del mapa.');
    failed = true;
  });
  return map;
}

// setStyle drops custom layers
export function followTheme(map: MapLibreMap, redraw: () => void) {
  createRoot(() =>
    createEffect(
      on(
        () => theme.dark,
        (dark) => {
          map.setStyle(basemapStyle(dark));
          map.once('idle', redraw);
        },
        {defer: true}
      )
    )
  );
}

function banner(frame: HTMLElement, text: string) {
  const note = document.createElement('p');
  note.className = `${styles.banner} ${styles.error}`;
  note.textContent = text;
  frame.append(note);
}
