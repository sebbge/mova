const PATIENCE_MS = 3000;

let settle!: () => void;
const settled = new Promise<void>((resolve) => (settle = resolve));

export const arrivalsSettled = () => settle();

export const afterArrivals = () => Promise.race([settled, new Promise<void>((r) => setTimeout(r, PATIENCE_MS))]);
