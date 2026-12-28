import type { Piece } from './pieces';
import { LAYER, type Voxels } from './voxelize';
import { Workbench } from './workbench';

/** Vão máximo, em blocos, que vale a pena preencher para ligar uma parte que flutua. */
const MAX_GAP = 2;
/** Abaixo deste ângulo, em graus, um esbarrão leve já derruba o modelo. */
const WOBBLY_TILT = 5;
/** A partir de quantos blocos uma parte é pesada demais para um pino só. */
const HEAVY = 10;

export type Balance = 'firm' | 'wobbly' | 'falls';

/** O pino entre a camada `y` e a de cima, na coluna (x, z). */
export interface Stud {
  x: number;
  y: number;
  z: number;
}

export interface StableModel {
  /** O modelo já com os reforços. */
  voxels: Voxels;
  pieces: Piece[];
  /** Peças que têm algum bloco de reforço. */
  reinforced: Set<Piece>;
  /** Blocos acrescentados ao modelo original. */
  addedBlocks: number;
  /** Pinos que seguram sozinhos uma parte pesada. */
  weakSpots: Stud[];
  /** As duas peças que cada um deles une. */
  fragile: Set<Piece>;
  /** Partes que não se prendem a nada que chegue ao chão. */
  floating: Piece[][];
  /** Quantas partes separadas se apoiam no chão. */
  standing: number;
  /** A pior situação entre as partes apoiadas no chão. */
  balance: Balance;
}

/** Prende as partes soltas e confere se o modelo para em pé. */
export function stabilize(v: Voxels, pieces: Piece[]): StableModel {
  const bench = new Workbench(v, pieces);
  bench.joinTouching();
  bench.bridgeGaps(MAX_GAP);
  bench.strengthen(HEAVY);
  const weakSpots = bench.weakJoints(HEAVY);

  const { voxels, isNew } = readCells(bench, v);
  const reinforced = new Set<Piece>();
  const floating: Piece[][] = [];
  const tilts: number[] = [];
  for (const { ids } of bench.groups()) {
    const part = ids.map((id) => bench.pieces[id]!);
    for (const piece of part) if (hasAny(piece, isNew)) reinforced.add(piece);
    if (part.some((piece) => piece.y === 0)) tilts.push(tiltLimit(part));
    else floating.push(part);
  }
  const worst = Math.min(...tilts);
  return {
    voxels,
    pieces: bench.pieces.filter((piece) => piece !== undefined),
    reinforced,
    addedBlocks: voxels.count - v.count,
    weakSpots: weakSpots.map(({ stud }) => bench.position(stud)).map(([x, y, z]) => ({ x, y, z })),
    fragile: new Set(weakSpots.flatMap(({ stud }) => bench.joinedBy(stud))),
    floating,
    standing: tilts.length,
    balance: worst <= 0 ? 'falls' : worst < WOBBLY_TILT ? 'wobbly' : 'firm',
  };
}

/** Lê a bancada de volta para blocos, sem as camadas vazias do topo. */
function readCells(bench: Workbench, original: Voxels) {
  const { nx, nz } = original;
  const area = nx * nz;
  const ny = 1 + bench.pieces.reduce((top, piece) => Math.max(top, piece?.y ?? 0), 0);
  const cells = new Uint8Array(area * ny);
  let count = 0;
  for (let i = 0; i < cells.length; i++) {
    if (bench.owner[i] < 0) continue;
    cells[i] = 1;
    count++;
  }
  const isNew = (x: number, y: number, z: number) => !original.cells[x + nx * z + area * y];
  return { voxels: { nx, ny, nz, cells, count }, isNew };
}

function hasAny({ x, y, z, w, d }: Piece, test: (x: number, y: number, z: number) => boolean): boolean {
  for (let k = z; k < z + d; k++) for (let i = x; i < x + w; i++) if (test(i, y, k)) return true;
  return false;
}

/**
 * Quantos graus a parte pode inclinar antes de tombar. Zero ou menos: cai sozinha.
 * Compara o centro de peso com o contorno das peças que tocam o chão.
 */
export function tiltLimit(part: Piece[]): number {
  let weight = 0;
  const center = [0, 0, 0];
  const corners: Point[] = [];
  for (const { x, y, z, w, d } of part) {
    const blocks = w * d;
    weight += blocks;
    center[0] += (x + w / 2) * blocks;
    center[1] += (y + 0.5) * LAYER * blocks;
    center[2] += (z + d / 2) * blocks;
    if (y === 0) corners.push([x, z], [x + w, z], [x, z + d], [x + w, z + d]);
  }
  const [cx, height, cz] = center.map((sum) => sum / weight);

  const base = convexHull(corners);
  let margin = Infinity;
  base.forEach(([ax, az], i) => {
    const [bx, bz] = base[(i + 1) % base.length];
    margin = Math.min(margin, ((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) / Math.hypot(bx - ax, bz - az));
  });
  return (Math.atan2(margin, height) * 180) / Math.PI;
}

type Point = [x: number, z: number];

/** Contorno convexo, em sentido anti-horário. */
function convexHull(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Point[]) => {
    const chain: Point[] = [];
    for (const p of list) {
      while (chain.length > 1) {
        const [a, b] = chain.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    chain.pop();
    return chain;
  };
  return [...half(sorted), ...half(sorted.reverse())];
}
