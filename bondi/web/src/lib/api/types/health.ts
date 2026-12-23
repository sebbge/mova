export type Live = 'up' | 'empty' | 'down' | 'idle';

export type DownReason = 'rate_limited' | 'timeout' | 'unreachable' | 'bad_response' | 'empty';

export interface ProviderHealth {
  static: boolean;
  live: Live;
  reason?: DownReason;
}

// GET /health
export interface Health {
  state: 'starting' | 'ready';
  gtfs: 'idle' | 'syncing';
  providers: Record<string, ProviderHealth>;
  planner: 'building' | 'ready';
}
