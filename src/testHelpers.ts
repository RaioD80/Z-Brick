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
