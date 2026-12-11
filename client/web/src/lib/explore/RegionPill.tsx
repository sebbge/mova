import {createUniqueId, For, Show} from 'solid-js';
import {NATIONAL_PROVIDERS, providerName} from '~/lib/domain/providers';
import {COUNTRY_NAME, type Region} from '~/lib/domain/regions';
import type {MapHealth, ProviderStatus, ZoneStatus} from './MapHealth';
import styles from './RegionPill.module.css';

const STATUS_LABEL: Record<ProviderStatus, string> = {
  live: 'Tiempo real',
  quiet: 'Sin buses ahora',
  down: 'Sin conexión',
  static: 'Solo horarios',
  unknown: 'Estado desconocido',
};

const ZONE_LABEL: Record<ZoneStatus, string> = {
  ...STATUS_LABEL,
  partial: 'Tiempo real parcial',
  none: 'Sin cobertura',
};

export default function RegionPill(props: {
  region: Region | null | undefined;
  metro: boolean;
  providers: readonly string[];
  health: MapHealth;
}) {
  const id = createUniqueId();
  const country = () => props.region === null;
  const name = () => props.region?.name ?? COUNTRY_NAME;
  const providers = () => (country() ? NATIONAL_PROVIDERS : props.providers);
  const zone = () => props.health.zone(providers());

  return (
    <Show when={props.region !== undefined}>
      <button type='button' class={styles.pill} popovertarget={id}>
        <span class={styles.dot} data-status={zone()} />
        <span class={styles.name}>
          {name()}
          {props.metro ? ' (AMM)' : ''}
        </span>
        <span class='sr-only'>, {ZONE_LABEL[zone()]}</span>
      </button>

      <div id={id} popover class={styles.card} role='dialog' aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} class={styles.title}>
          {name()}
        </h2>
        <Show when={props.metro}>
          <p class={styles.subtitle}>Área Metropolitana de Montevideo</p>
        </Show>

        <h3 class={styles.section}>Proveedores</h3>
        <Show when={providers().length > 0} fallback={<p class={styles.note}>Sin cobertura en esta zona</p>}>
          <ul class={styles.rows}>
            <For each={providers()}>
              {(provider) => {
                const status = () => props.health.status(provider);
                return (
                  <li class={styles.row}>
                    <span class={styles.dot} data-status={status()} />
                    <span class={styles.provider}>{providerName(provider)}</span>
                    <span class={styles.state}>{STATUS_LABEL[status()]}</span>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>

        <Show when={country()}>
          <p class={styles.note}>Acercá el mapa para ver los proveedores de una zona.</p>
        </Show>
      </div>
    </Show>
  );
}
