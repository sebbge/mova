import {regionByPath, type Region} from '~/lib/domain/regions';
import {href} from '~/lib/ui/href';
import Search from './Search';

interface Missing {
  region?: Region;
  what?: string;
  ref?: string;
}

function missing(path: string): Missing {
  let parts: string[];
  try {
    parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return {};
  }
  const [area, kind, segment] = parts;
  const region = regionByPath(area);
  if (!region || !segment) return {region};
  if (kind === 'lineas') return {region, what: 'La línea', ref: segment.toUpperCase()};
  if (kind === 'paradas') return {region, what: 'La parada', ref: segment.replace(/^i/, '')};
  return {region};
}

export default function NotFound() {
  const {region, what, ref} = missing(location.pathname);

  return (
    <>
      {region && (
        <p>
          {ref ? `${what} ${ref} no está en ` : 'Volvé a '}
          <a href={href.region(region.path)}>{region.name}</a>.
        </p>
      )}
      <Search region={region?.id} initial={ref} />
    </>
  );
}
