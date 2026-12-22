import {createComputed, createEffect, on, type Accessor} from 'solid-js';
import {fade, moveBy, still} from './motion';

const ENTER_MS = 200;

export function moveRows(list: () => HTMLElement | undefined, change: Accessor<unknown>) {
  let before = new Map<Element, number>();
  const tops = () => new Map(([...(list()?.children ?? [])] as HTMLElement[]).map((row) => [row, row.offsetTop]));

  createComputed(on(change, () => (before = tops())));

  createEffect(
    on(change, () => {
      if (!before.size || still()) return;
      for (const [row, top] of tops()) {
        const from = before.get(row);
        if (from === undefined) fade(row, ENTER_MS);
        else if (from !== top) moveBy(row, from - top);
      }
    })
  );
}
