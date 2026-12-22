import type {Bounds} from '~/lib/api/types';
import index from './pieces.json';

interface Piece {
  size: [width: number, height: number];
  bounds: Bounds;
  land: string;
  weight: number;
  lines: Record<string, string>; // by company slug
  pins: [x: number, y: number][];
  rings: number[][]; // [lng, lat, lng, lat, ...]
}

// by scripts/pieces.py
export const PIECES = index as unknown as Record<string, Piece>;
