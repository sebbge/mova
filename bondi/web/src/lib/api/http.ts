import {PUBLIC_API_URL} from 'astro:env/client';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function whenMissing<T>(fallback: T): (error: unknown) => T {
  return (error) => {
    if (error instanceof ApiError && error.status === 404) return fallback;
    throw error;
  };
}

export interface Options {
  signal?: AbortSignal;
}

function apiUrl(): string {
  if (typeof window !== 'undefined' && PUBLIC_API_URL.includes('localhost')) {
    return PUBLIC_API_URL.replace('localhost', window.location.hostname);
  }
  return PUBLIC_API_URL;
}

const RETRIES = typeof window === 'undefined' ? 3 : 0; // prerender only

async function get(url: string, signal?: AbortSignal): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const last = attempt >= RETRIES;
    try {
      const res = await fetch(url, {signal});
      if (res.status < 500 || last) return res;
    } catch (e) {
      if (last || signal?.aborted) throw e;
    }
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
  }
}

async function send(path: string, opts: Options = {}): Promise<Response> {
  const res = await get(`${apiUrl()}${path}`, opts.signal);

  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, body?.error ?? res.statusText);
  }

  return res;
}

export async function request<T>(path: string, opts: Options = {}): Promise<T> {
  return (await send(path, opts)).json() as Promise<T>;
}

const memo = new Map<string, {until: number; value: Promise<unknown>}>();

export function gtfs<T>(path: string, opts: Options = {}): Promise<T> {
  const hit = memo.get(path);
  const value = (hit && hit.until > Date.now() ? hit.value : remember(path)) as Promise<T>;
  return opts.signal ? abortable(value, opts.signal) : value;
}

function abortable<T>(value: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, {once: true});
    value.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

declare const __BUILD__: string;

function remember(path: string): Promise<unknown> {
  const entry = {until: Infinity, value: Promise.resolve() as Promise<unknown>};
  entry.value = send(`${path}${path.includes('?') ? '&' : '?'}b=${__BUILD__}`).then((res) => {
    const age = Number(/max-age=(\d+)/.exec(res.headers.get('cache-control') ?? '')?.[1] ?? 0);
    entry.until = Date.now() + age * 1000;
    return res.json();
  });
  entry.value.catch(() => memo.delete(path));
  memo.set(path, entry);
  return entry.value;
}
