import { expect, it } from 'vitest';
import { buildPieces, SIZES, sizeName } from './pieces';
import { sampleModel } from './sample';
import { voxelize, type Voxels } from './voxelize';

/** Monta um modelo a partir de uma regra: quais blocos estão cheios. */
function model(nx: number, ny: number, nz: number, full: (x: number, y: number, z: number) => boolean = () => true): Voxels {
  const cells = new Uint8Array(nx * ny * nz);
  for (let y = 0, i = 0; y < ny; y++)
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++, i++) cells[i] = full(x, y, z) ? 1 : 0;
  return { nx, ny, nz, cells, count: cells.reduce((a, b) => a + b, 0) };
}

/** Conta os conjuntos presos por encaixe, sem usar o resultado do próprio algoritmo. */
function countGroups(v: Voxels, { pieces }: ReturnType<typeof buildPieces>): number {
  const owner = new Map<string, number>();
  pieces.forEach((p, id) => {
    for (let z = p.z; z < p.z + p.d; z++) for (let x = p.x; x < p.x + p.w; x++) owner.set(`${x},${p.y},${z}`, id);
  });
  const links = pieces.map(() => new Set<number>());
  for (const [key, id] of owner) {
    const [x, y, z] = key.split(',').map(Number);
    const above = owner.get(`${x},${y + 1},${z}`);
    if (above !== undefined) links[id].add(above), links[above].add(id);
  }
  expect(owner.size).toBe(v.count);
  const seen = new Set<number>();
  let groups = 0;
  pieces.forEach((_, start) => {
    if (seen.has(start)) return;
    groups++;
    const stack = [start];
    while (stack.length) {
      const id = stack.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      stack.push(...links[id]);
    }
  });
  return groups;
}

const duck = (studs: number) => voxelize(sampleModel().getAttribute('position').array, studs);

it.each([8, 24, 64])('cobre o patinho de %i pinos sem sobra nem sobreposição', (studs) => {
  const v = duck(studs);
  const build = buildPieces(v);
  const used = new Uint8Array(v.cells.length);
  for (const p of build.pieces) {
    expect(SIZES).toContain(sizeName(p));
    for (let z = p.z; z < p.z + p.d; z++)
      for (let x = p.x; x < p.x + p.w; x++) used[x + v.nx * (z + v.nz * p.y)]++;
  }
  expect(used).toEqual(v.cells);
  expect(build.groups).toBe(countGroups(v, build));
});

it('usa bem menos peças do que blocos', () => {
  const v = duck(24);
  expect(buildPieces(v).pieces.length).toBeLessThan(v.count / 3);
});

it('usa só a peça maior quando ela serve', () => {
  expect(buildPieces(model(8, 1, 4)).pieces.map(sizeName)).toEqual(['2x4', '2x4', '2x4', '2x4']);
});

it.each([
  ['parede fina', model(16, 10, 1)],
  ['muro', model(2, 10, 16)],
  ['bloco', model(12, 6, 12)],
  ['arco', model(10, 6, 2, (x, y) => y >= 4 || x < 2 || x >= 8)],
])('amarra as camadas: %s fica em um conjunto só', (_, v) => {
  expect(buildPieces(v).groups).toBe(1);
});

it('conta as partes que não encaixam', () => {
  expect(buildPieces(model(5, 3, 2, (x) => x !== 2)).groups).toBe(2);
});
