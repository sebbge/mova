import {createComputed, createEffect, on, type Accessor} from 'solid-js';

export function keepFocus(list: () => HTMLElement | undefined, change: Accessor<unknown>) {
  let row: Element | undefined;
  let at = -1;

  createComputed(
    on(change, () => {
      const rows = [...(list()?.children ?? [])];
      at = rows.findIndex((r) => r.contains(document.activeElement));
      row = rows[at];
    })
  );

  createEffect(
    on(change, () => {
      const rows = list()?.children;
      if (!row || !rows?.length || row.contains(document.activeElement)) return;
      const next = row.isConnected ? row : rows[Math.min(at, rows.length - 1)];
      next.querySelector<HTMLElement>('a, button')?.focus({preventScroll: true});
    })
  );
}
