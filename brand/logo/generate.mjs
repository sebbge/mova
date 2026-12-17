// usage: pnpm gen [--primary <color>] [--src logo.svg] [--out gen]
import {Resvg} from '@resvg/resvg-js';
import * as fontkit from 'fontkit';
import {mkdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const {values: args} = parseArgs({
  options: {
    primary: {type: 'string', default: '#0095B6'}, // --brand
    src: {type: 'string', default: 'logo.svg'},
    out: {type: 'string', default: 'gen'},
  },
});

const WHITE = '#FFFFFF';

const VARIANTS = {
  'on-primary': {bg: args.primary, fg: WHITE},
  'on-white': {bg: WHITE, fg: args.primary},
};

// fill: logo bbox / tile, reach: logo circle / tile, radius: corner / tile
const TILES = {
  favicon: {radius: 0.2, fill: 0.84},
  icon: {radius: 0.2, fill: 0.68},
  apple: {radius: 0, fill: 0.64},
  maskable: {radius: 0, reach: 0.74}, // https://w3c.github.io/manifest/#icon-masks
};

const OUTPUTS = [
  {file: 'favicon.svg', tile: 'favicon'},
  {file: 'favicon.ico', tile: 'favicon', sizes: [16, 32, 48]},
  {file: 'apple-touch-icon.png', tile: 'apple', size: 180},
  {file: 'icon-192.png', tile: 'icon', size: 192},
  {file: 'icon-512.png', tile: 'icon', size: 512},
  {file: 'icon-maskable-192.png', tile: 'maskable', size: 192},
  {file: 'icon-maskable-512.png', tile: 'maskable', size: 512},
];

const OG = {width: 1200, height: 630, tile: 168, gap: 44, name: 176, tagline: 48, line: 'Transporte público de Uruguay'};

const logo = parse(readFileSync(resolve(here, args.src), 'utf8'));
const font = fontkit.openSync(resolve(here, '../../client/web/public/fonts/instrument-sans.woff2'));
const out = resolve(here, args.out);
rmSync(out, {recursive: true, force: true});

for (const [name, colors] of Object.entries(VARIANTS)) {
  const dir = join(out, name);
  mkdirSync(dir, {recursive: true});
  for (const {file, tile, size, sizes} of OUTPUTS) {
    const svg = compose(TILES[tile], colors);
    const data = file.endsWith('.svg') ? svg : file.endsWith('.ico') ? ico(sizes.map((s) => png(svg, s))) : png(svg, size);
    writeFileSync(join(dir, file), data);
  }
  writeFileSync(join(dir, 'og.png'), png(og(colors), OG.width));
  console.log(`${args.out}/${name}`);
}

function parse(svg) {
  const [x, y, w, h] = svg.match(/viewBox="([^"]+)"/)[1].trim().split(/[\s,]+/).map(Number);
  const body = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const logo = {x, y, w, h, body};
  logo.reach = reach(logo);
  return logo;
}

function reach({x, y, w, h, body}) {
  const k = 1024 / Math.max(w, h);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" fill="#000">${body}</svg>`;
  const img = new Resvg(svg, {fitTo: {mode: 'zoom', value: k}}).render();
  const {width, height, pixels} = img; // getters copy from native
  const [cx, cy] = [(w * k) / 2, (h * k) / 2];
  let max = 0;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      if (pixels[(py * width + px) * 4 + 3] === 0) continue;
      max = Math.max(max, Math.hypot(Math.abs(px + 0.5 - cx) + 0.5, Math.abs(py + 0.5 - cy) + 0.5));
    }
  }
  return max / k;
}

function compose({radius, fill, reach}, {bg, fg}) {
  const S = 1000;
  const k = fill ? (fill * S) / Math.max(logo.w, logo.h) : (reach * S) / 2 / logo.reach;
  const tx = S / 2 - (logo.x + logo.w / 2) * k;
  const ty = S / 2 - (logo.y + logo.h / 2) * k;
  const n = (v) => +v.toFixed(3);
  const body = logo.body.replaceAll('currentColor', fg);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}">` +
    `<rect width="${S}" height="${S}" rx="${n(radius * S)}" fill="${bg}"/>` +
    `<g fill="${fg}" transform="translate(${n(tx)} ${n(ty)}) scale(${n(k)})">${body}</g>` +
    `</svg>\n`
  );
}

function og({bg, fg}) {
  const name = text('bondi', OG.name, 600, -0.025);
  const line = text(OG.line, OG.tagline, 400, 0);
  const row = OG.tile + OG.gap + name.width;
  const x = (OG.width - row) / 2;
  const cy = OG.height * 0.42;
  const tile = compose(TILES.icon, {bg: fg, fg: bg}).replace('<svg ', `<svg x="${x}" y="${cy - OG.tile / 2}" width="${OG.tile}" height="${OG.tile}" `);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${OG.width} ${OG.height}">` +
    `<rect width="${OG.width}" height="${OG.height}" fill="${bg}"/>${tile}` +
    `<g fill="${fg}" transform="translate(${x + OG.tile + OG.gap} ${cy + name.middle})">${name.paths}</g>` +
    `<g fill="${fg}" fill-opacity="0.85" transform="translate(${(OG.width - line.width) / 2} ${cy + OG.tile / 2 + OG.tagline * 2.2})">${line.paths}</g>` +
    `</svg>\n`
  );
}

function text(str, size, weight, tracking) {
  const face = font.getVariation({wght: weight});
  const run = face.layout(str);
  const k = size / face.unitsPerEm;
  let x = 0;
  const paths = run.glyphs.map((glyph, i) => {
    const at = x + run.positions[i].xOffset * k;
    x += run.positions[i].xAdvance * k + tracking * size;
    return `<path transform="translate(${at.toFixed(2)} 0) scale(${k} ${-k})" d="${glyph.path.toSVG()}"/>`;
  });
  return {paths: paths.join(''), width: x - tracking * size, middle: ((run.bbox.maxY + run.bbox.minY) / 2) * k};
}

function png(svg, size) {
  return new Resvg(svg, {fitTo: {mode: 'width', value: size}}).render().asPng();
}

// https://en.wikipedia.org/wiki/ICO_(file_format), png entries
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((data, i) => {
    const e = 6 + 16 * i;
    const size = data.readUInt32BE(16);
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs]);
}
