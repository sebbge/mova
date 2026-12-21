import solid from '@astrojs/solid-js';
import {defineConfig, envField} from 'astro/config';

function catalog() {
  const id = 'virtual:catalog';
  let api = '';
  let body: Promise<string> | undefined;
  const fetchCatalog = async () => {
    const res = await fetch(`${api}/catalog`);
    if (!res.ok) throw new Error(`${api}/catalog: ${res.status}`);
    return `export default ${await res.text()};`;
  };
  return {
    name: 'catalog',
    configResolved(config: {env: Record<string, string>}) {
      api = config.env.PUBLIC_API_URL ?? '';
    },
    resolveId: (source: string) => (source === id ? `\0${id}` : undefined),
    load(resolved: string) {
      if (resolved !== `\0${id}`) return;
      body ??= fetchCatalog();
      return body;
    },
  };
}

export default defineConfig({
  output: 'static',
  outDir: '../../.artifact/web',
  trailingSlash: 'never',
  build: {format: 'file', concurrency: 16},
  server: {port: 5173},
  integrations: [solid()],
  env: {
    schema: {
      PUBLIC_API_URL: envField.string({context: 'client', access: 'public'}),
      PUBLIC_SITE_URL: envField.string({context: 'client', access: 'public'}),
      PUBLIC_TILES_URL: envField.string({context: 'client', access: 'public'}),
    },
  },
  vite: {
    plugins: [catalog()],
    define: {__BUILD__: JSON.stringify(Date.now().toString(36))},
    optimizeDeps: {exclude: ['maplibre-gl']}, // prebundling 404s the maplibre worker
    build: {
      rolldownOptions: {
        output: {
          codeSplitting: {groups: [{name: 'map', test: /node_modules[\\/](maplibre-gl|pmtiles|@protomaps)[\\/]/}]},
        },
      },
    },
    worker: {format: 'es'}, // maplibre loads its worker as a module
  },
});
