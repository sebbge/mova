import {splitProps, type JSX} from 'solid-js';

interface Parsed {
  attrs: Record<string, string>;
  body: string;
}

const SKIP = new Set(['xmlns', 'width', 'height', 'class']);
const parsed = new Map<string, Parsed>();

function parse(svg: string): Parsed {
  const cached = parsed.get(svg);
  if (cached) return cached;
  const [, head = '', body = ''] = /<svg([^>]*)>([\s\S]*)<\/svg>/.exec(svg) ?? [];
  const attrs = Object.fromEntries(
    [...head.matchAll(/([\w:-]+)="([^"]*)"/g)].flatMap(([, k, v]) => (k && !SKIP.has(k) ? [[k, v]] : []))
  );
  const result = {attrs, body};
  parsed.set(svg, result);
  return result;
}

const escape = (text: string) => text.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`);

export default function Icon(
  props: {svg: string; size?: number; title?: string} & Omit<JSX.SvgSVGAttributes<SVGSVGElement>, 'children'>
) {
  const [own, rest] = splitProps(props, ['svg', 'size', 'title']);
  const icon = () => parse(own.svg);

  return (
    <svg
      {...icon().attrs}
      width={own.size}
      height={own.size}
      aria-hidden={own.title ? undefined : 'true'}
      role={own.title ? 'img' : undefined}
      aria-label={own.title}
      {...rest}
      // eslint-disable-next-line solid/no-innerhtml
      innerHTML={(own.title ? `<title>${escape(own.title)}</title>` : '') + icon().body}
    />
  );
}
