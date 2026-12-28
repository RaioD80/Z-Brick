import { expect } from 'vitest';
import { SIZES, sizeName, type Piece } from './pieces';
import type { Voxels } from './voxelize';

/** Monta um modelo a partir de uma regra: quais blocos estão cheios. */
export function model(
  nx: number, ny: number, nz: number, full: (x: number, y: number, z: number) => boolean = () => true,
): Voxels {
  const cells = new Uint8Array(nx * ny * nz);
  for (let y = 0, i = 0; y < ny; y++)
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++, i++) cells[i] = full(x, y, z) ? 1 : 0;
  return { nx, ny, nz, cells, count: cells.reduce((a, b) => a + b, 0) };
}

/** Confere se as peças cobrem o modelo sem sobra nem sobreposição. */
export function expectExactCover(v: Voxels, pieces: Piece[]): void {
  const used = new Uint8Array(v.cells.length);
  for (const p of pieces) {
    expect(SIZES).toContain(sizeName(p));
    expect(p.x + p.w <= v.nx && p.z + p.d <= v.nz).toBe(true);
    for (let z = p.z; z < p.z + p.d; z++)
      for (let x = p.x; x < p.x + p.w; x++) used[x + v.nx * (z + v.nz * p.y)]++;
  }
  expect(used).toEqual(v.cells);
}

/** Todos os encaixes, um por pino: a peça de baixo e a de cima. */
export function studsOf(pieces: Piece[]): [number, number][] {
  const owner = new Map<string, number>();
  pieces.forEach((p, id) => {
    for (let z = p.z; z < p.z + p.d; z++) for (let x = p.x; x < p.x + p.w; x++) owner.set(`${x},${p.y},${z}`, id);
  });
  const studs: [number, number][] = [];
  for (const [key, id] of owner) {
    const [x, y, z] = key.split(',').map(Number);
    const above = owner.get(`${x},${y + 1},${z}`);
    if (above !== undefined) studs.push([id, above]);
  }
  return studs;
}

/** Quais peças dá para alcançar a partir destas, seguindo os encaixes. */
export function reachable(start: number[], studs: [number, number][]): Set<number> {
  const links = new Map<number, number[]>();
  for (const [a, b] of studs) {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  }
  const seen = new Set(start);
  for (const id of seen) for (const other of links.get(id) ?? []) seen.add(other);
  return seen;
}

/** Conta os conjuntos presos por encaixe, sem usar o resultado do próprio algoritmo. */
export function countGroups(pieces: Piece[]): number {
  const studs = studsOf(pieces);
  const seen = new Set<number>();
  let groups = 0;
  pieces.forEach((_, id) => {
    if (seen.has(id)) return;
    groups++;
    for (const other of reachable([id], studs)) seen.add(other);
  });
  return groups;
}

/** Sorteio que sempre dá a mesma sequência para a mesma semente. */
function dice(seed: number): (max: number) => number {
  return (max) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % max;
  };
}

/** Uma forma qualquer: blocos espalhados, varetas ou chapas. */
export function randomShape(seed: number): Voxels {
  const roll = dice(seed);
  const [nx, ny, nz] = [1 + roll(10), 1 + roll(8), 1 + roll(10)];
  if (seed % 3 === 0) {
    const density = 10 + roll(80);
    return model(nx, ny, nz, () => roll(100) < density);
  }
  const boxes = Array.from({ length: 2 + roll(6) }, () => {
    const thick = seed % 3 === 1 ? 1 : 1 + roll(5);
    const at = [roll(nx), roll(ny), roll(nz)];
    const size = [thick, thick, thick];
    size[roll(3)] = 2 + roll(9);
    return at.map((from, axis) => [from, from + size[axis]]);
  });
  return model(nx, ny, nz, (...cell) => boxes.some((box) => box.every(([from, to], axis) => cell[axis] >= from && cell[axis] < to)));
}
