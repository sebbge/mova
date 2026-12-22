import {createContext, useContext} from 'solid-js';

// each header is the drag surface
export interface SheetContext {
  start: (e: PointerEvent) => void;
  key: (e: KeyboardEvent) => void;
  lower: (to: number) => void;
  raise: (to: number) => void;
  readonly snap: number;
  readonly min: number;
  readonly max: number;
  readonly back?: () => void;
  close: () => void;
}

const context = createContext<SheetContext>();

export const SheetProvider = context.Provider;

export function useSheet(): SheetContext | undefined {
  return useContext(context); // undefined outside a sheet
}
