import {createEffect, createMemo, createSignal, on, onCleanup, onMount} from 'solid-js';
import {unwrap} from 'solid-js/store';
import type {Bounds} from '~/lib/api/types';
import {fade, still} from '~/lib/ui/motion';
import {theme} from '~/lib/ui/theme';
import {DotLayer} from './DotLayer';
import styles from './LiveDots.module.css';
import {fleet} from './LiveFleet';

const FADE_MS = 400;

export default function LiveDots(props: {areas: string[]; bounds: Bounds; rings: number[][]}) {
  const [seen, setSeen] = createSignal(true);
  let canvas!: HTMLCanvasElement;

  onMount(() => {
    const layer = new DotLayer(canvas);
    const sight = new IntersectionObserver((entries) => setSeen(entries.at(-1)!.isIntersecting));
    const size = new ResizeObserver(() => layer.fit());
    sight.observe(canvas);
    size.observe(canvas);
    onCleanup(() => {
      sight.disconnect();
      size.disconnect();
    });

    createEffect(() => {
      if (seen()) onCleanup(fleet.poll(props.areas, unwrap(props.rings)));
    });
    createEffect(() => {
      if (seen() && !still()) onCleanup(layer.run());
    });
    createEffect(() => layer.place(fleet.buses, props.bounds));
    createEffect(
      on(
        createMemo(() => fleet.buses.length > 0),
        (any) => any && fade(canvas, FADE_MS)
      )
    );
    createEffect(
      on(
        () => theme.dark,
        () => layer.fit(),
        {defer: true}
      )
    );
  });

  return <canvas ref={canvas} class={styles.dots} aria-hidden='true' />;
}
