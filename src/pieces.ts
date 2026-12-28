import type { Voxels } from './voxelize';

/** Uma peça ocupa w x d pinos a partir do canto (x, z) da camada y. */
export interface Piece {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
}

export interface Build {
  pieces: Piece[];
  /** Quantos conjuntos ficam sem encaixe entre si. 1 = tudo preso. */
  groups: number;
}

/** Peças disponíveis, da maior para a menor. */
export const SIZES = ['2x4', '2x2', '1x2', '1x1'] as const;
export const SHAPES = [[4, 2], [2, 4], [2, 2], [2, 1], [1, 2], [1, 1]];

export const sizeName = (p: Piece) => `${Math.min(p.w, p.d)}x${Math.max(p.w, p.d)}`;

/** As colunas (x, z) que a peça ocupa, uma por pino. */
export function columnsOf({ x, z, w, d }: Piece): [x: number, z: number][] {
  return Array.from({ length: w * d }, (_, i) => [x + (i % w), z + Math.floor(i / w)]);
}

export function countBySize(pieces: Piece[]): { size: string; count: number }[] {
  return SIZES.map((size) => ({ size, count: pieces.filter((piece) => sizeName(piece) === size).length }));
}

/** Peso de unir conjuntos soltos ao escolher uma peça. Cada camada testa todos e fica com o melhor. */
const JOIN_WEIGHTS = [0, 10, 40];
/** Peso de cada bloco pendurado que a peça prende: vem antes de qualquer peça do miolo. */
const HANG_WEIGHT = 40;
/** Um conjunto solto a menos vale até este número de peças a mais. */
const GROUP_COST = 4;

/** Cobre todos os blocos com peças, camada por camada, de baixo para cima. */
export function buildPieces(v: Voxels): Build {
  const pieces: Piece[] = [];
  let parent: number[] = [];
  let groups = 0;
  let below = new Int32Array(v.nx * v.nz).fill(-1);

  for (let y = 0; y < v.ny; y++) {
    let best: Layer | undefined;
    for (const weight of JOIN_WEIGHTS) {
      const layer = coverLayer(v, y, below, parent, weight);
      if (!best || layer.cost < best.cost) best = layer;
      if (y === 0) break; // Não há nada embaixo para unir.
    }
    pieces.push(...best!.pieces);
    parent = best!.parent;
    groups += best!.pieces.length - best!.joins;
    below = best!.ids;
  }
  return { pieces, groups };
}

interface Layer {
  pieces: Piece[];
  /** Peça que ocupa cada pino, ou -1. */
  ids: Int32Array<ArrayBuffer>;
  parent: number[];
  joins: number;
  cost: number;
}

/** Coloca primeiro a peça que mais vale a pena, até não sobrar nenhum bloco. */
function coverLayer(v: Voxels, y: number, below: Int32Array, before: number[], joinWeight: number): Layer {
  const { nx, ny, nz, cells } = v;
  const base = nx * nz * y;
  const ids = new Int32Array(nx * nz).fill(-1);
  const parent = before.slice();
  const pieces: Piece[] = [];
  let joins = 0;

  const root = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };
  const fits = (at: number, w: number, d: number) => {
    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const i = at + dx + nx * dz;
        if (!cells[base + i] || ids[i] >= 0) return false;
      }
    }
    return true;
  };
  /** Bloco sem nada em cima nem embaixo: só fica preso se dividir a peça com um vizinho que tenha. */
  const hangs = (i: number) => below[i] < 0 && !(y + 1 < ny && cells[base + nx * nz + i]);
  const touching: number[] = [];
  const roots: number[] = [];
  let hanging = 0;
  /** Preenche `touching` com as peças de baixo, `roots` com os conjuntos delas e `hanging`. */
  const look = (at: number, w: number, d: number) => {
    touching.length = roots.length = hanging = 0;
    for (let dz = 0; dz < d; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const i = at + dx + nx * dz;
        if (hangs(i)) hanging++;
        const id = below[i];
        if (id < 0 || touching.includes(id)) continue;
        touching.push(id);
        const r = root(id);
        if (!roots.includes(r)) roots.push(r);
      }
    }
  };
  const score = (at: number, shape: number) => {
    const [w, d] = SHAPES[shape];
    look(at, w, d);
    // Uma peça que não se prende a nada fica para o fim, se ainda sobrarem blocos.
    if (hanging === w * d) return hanging;
    // As camadas alternam a direção preferida, como em uma parede de tijolos.
    const crossed = w !== d && w > d === (y % 2 === 0) ? 1 : 0;
    return 4 * w * d + HANG_WEIGHT * hanging + joinWeight * Math.max(0, roots.length - 1) + 2 * Math.max(0, touching.length - 1) + crossed;
  };

  // Fila por pontuação. Unir conjuntos só diminui a nota das outras opções, então basta conferir na saída.
  const queue: number[][] = [];
  const add = (points: number, option: number) => (queue[points] ??= []).push(option);
  for (let z = 0; z < nz; z++) {
    for (let x = 0; x < nx; x++) {
      const at = x + nx * z;
      if (!cells[base + at]) continue;
      SHAPES.forEach(([w, d], shape) => {
        if (x + w <= nx && z + d <= nz && fits(at, w, d)) add(score(at, shape), at * SHAPES.length + shape);
      });
    }
  }
  for (let points = queue.length - 1; points >= 0; points--) {
    for (const option of queue[points] ?? []) {
      const shape = option % SHAPES.length;
      const at = (option - shape) / SHAPES.length;
      const [w, d] = SHAPES[shape];
      if (!fits(at, w, d)) continue;
      const now = score(at, shape);
      if (now < points) {
        add(now, option);
        continue;
      }
      const id = parent.push(parent.length) - 1;
      for (const r of roots) parent[r] = id;
      joins += roots.length;
      for (let dz = 0; dz < d; dz++) for (let dx = 0; dx < w; dx++) ids[at + dx + nx * dz] = id;
      pieces.push({ x: at % nx, y, z: Math.floor(at / nx), w, d });
    }
  }
  return { pieces, ids, parent, joins, cost: pieces.length - GROUP_COST * joins + GROUP_COST * pieces.length };
}
