import { expect, it } from 'vitest';
import { convert } from './convert';
import { buildPieces, type Piece } from './pieces';
import { sampleModel } from './sample';
import { stabilize, tiltLimit } from './stability';
import { countGroups, expectExactCover, model, reachable, studsOf } from './testHelpers';
import type { Voxels } from './voxelize';

const HEAVY = 10;
const stable = (v: Voxels) => stabilize(v, buildPieces(v).pieces);

/** Desenha um modelo: cada texto é uma camada, de baixo para cima, com as fileiras separadas por "/". */
function drawing(...layers: string[]): Voxels {
  const rows = layers.map((layer) => layer.split('/'));
  return model(rows[0][0].length, rows.length, rows[0].length, (x, y, z) => rows[y][z][x] === '#');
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
function randomShape(seed: number): Voxels {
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

/** Partes do modelo que se encostam por alguma face, inclusive de lado. */
function countParts({ nx, ny, nz, cells }: Voxels): number {
  const seen = new Uint8Array(cells.length);
  const area = nx * nz;
  let parts = 0;
  cells.forEach((full, start) => {
    if (!full || seen[start]) return;
    parts++;
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      if (!cells[i] || seen[i]) continue;
      seen[i] = 1;
      const [x, z, y] = [i % nx, Math.floor(i / nx) % nz, Math.floor(i / area)];
      if (x > 0) stack.push(i - 1);
      if (x < nx - 1) stack.push(i + 1);
      if (z > 0) stack.push(i - nx);
      if (z < nz - 1) stack.push(i + nx);
      if (y > 0) stack.push(i - area);
      if (y < ny - 1) stack.push(i + area);
    }
  });
  return parts;
}

/** Emendas frágeis por força bruta: tira um pino de cada vez e pesa o que perde a ligação com o chão. */
function weakByForce(pieces: Piece[]): number {
  const floor = pieces.flatMap(({ y }, id) => (y === 0 ? [id] : []));
  const studs = studsOf(pieces);
  const held = reachable(floor, studs);
  return studs.filter((_, i) => {
    const still = reachable(floor, studs.filter((_, j) => j !== i));
    const lost = pieces.filter((_, id) => held.has(id) && !still.has(id));
    return lost.reduce((sum, { w, d }) => sum + w * d, 0) >= HEAVY;
  }).length;
}

it.each([0, 1, 2, 3])('acerta em formas sorteadas (lote %i)', (batch) => {
  for (let seed = batch * 100; seed < (batch + 1) * 100; seed++) {
    const v = randomShape(seed);
    if (v.count === 0) continue;
    const before = v.cells.slice();
    const result = stable(v);
    const { voxels, pieces, floating, standing, weakSpots, addedBlocks } = result;
    const where = `semente ${seed}`;

    expectExactCover(voxels, pieces);
    expect(v.cells, where).toEqual(before);
    expect(before.every((full, i) => !full || voxels.cells[i] === 1), where).toBe(true);
    expect(addedBlocks, where).toBe(voxels.count - v.count);
    // Tudo o que se encosta fica preso por encaixe.
    expect(countGroups(pieces), where).toBe(countParts(voxels));
    expect(floating.length + standing, where).toBe(countGroups(pieces));
    expect(floating.flat().every(({ y }) => y > 0), where).toBe(true);
    if (pieces.length < 40) expect(weakSpots, where).toBe(weakByForce(pieces));
    expect(stable(v), where).toEqual(result);
  }
});

it('prende uma peça solta só trocando peças quando isso basta', () => {
  const result = stabilize(drawing('##.', '###'), [
    { x: 0, y: 0, z: 0, w: 2, d: 1 },
    { x: 0, y: 1, z: 0, w: 2, d: 1 },
    { x: 2, y: 1, z: 0, w: 1, d: 1 }, // Só encosta de lado.
  ]);
  expect(countGroups(result.pieces)).toBe(1);
  expect(result.addedBlocks).toBe(0);
  expect(result.reinforced.size).toBe(0);
});

it('reforça uma chapa de uma camada, que não teria onde encaixar', () => {
  const { pieces, addedBlocks, reinforced, voxels } = stable(model(12, 1, 12));
  expect(countGroups(pieces)).toBe(1);
  expect(voxels.ny).toBe(2);
  expect(addedBlocks).toBeGreaterThan(0);
  expect(addedBlocks).toBeLessThan((12 * 12) / 3);
  // Só conta como reforço a peça que tem algum bloco novo, e aqui eles estão todos na segunda camada.
  expect([...reinforced]).toEqual(pieces.filter(({ y }) => y === 1));
});

it.each([
  ['fileira de uma camada', drawing('###')],
  ['sem espaço para trocar', drawing('###.', '#.##')],
  ['reforço sobre reforço', drawing('.#./###/..#')],
])('prende tudo nos casos mais apertados: %s', (_, v) => {
  const { voxels, pieces, floating } = stable(v);
  expectExactCover(voxels, pieces);
  expect(countGroups(pieces)).toBe(1);
  expect(floating).toEqual([]);
});

it.each([
  [1, 0],
  [2, 0],
  [3, 1],
  [6, 1],
])('com um vão de %i blocos, sobram %i partes flutuando', (gap, left) => {
  const v = model(4, 4 + gap, 4, (_, y) => y < 2 || y >= 2 + gap);
  const { floating, standing, pieces, addedBlocks } = stable(v);
  expect(floating.length).toBe(left);
  expect(standing).toBe(1);
  expect(countGroups(pieces)).toBe(1 + left);
  if (left) expect(addedBlocks).toBe(0);
});

it('não junta partes que já se apoiam no chão', () => {
  const { standing, floating, addedBlocks } = stable(model(6, 3, 2, (x) => x < 2 || x > 3));
  expect([standing, floating.length, addedBlocks]).toEqual([2, 0, 0]);
});

it('aponta o pino que segura sozinho uma parte pesada', () => {
  // Duas lajes ligadas por uma coluna de um bloco.
  const { weakSpots, fragile } = stable(model(4, 5, 4, (x, y, z) => y !== 2 || (x === 1 && z === 1)));
  expect(weakSpots).toBe(2); // Embaixo e em cima da coluna.
  expect([...fragile].map(({ y }) => y).sort()).toEqual([1, 2, 3]);
});

it('firma um braço montado em duas fileiras soltas', () => {
  // Uma coluna com um braço de 2 x 2 blocos, todo de peças 1x2 deitadas: cada fileira se segura sozinha.
  const v = model(10, 4, 2, (x, y) => x < 2 || y >= 2);
  const pieces: Piece[] = [0, 1].map((y) => ({ x: 0, y, z: 0, w: 2, d: 2 }));
  for (const z of [0, 1]) {
    for (const x of [0, 2, 4, 6, 8]) pieces.push({ x, y: 2, z, w: 2, d: 1 });
    for (const x of [1, 3, 5, 7]) pieces.push({ x, y: 3, z, w: 2, d: 1 });
    for (const x of [0, 9]) pieces.push({ x, y: 3, z, w: 1, d: 1 });
  }
  expect(weakByForce(pieces)).toBeGreaterThan(4);
  const result = stabilize(v, pieces);
  expectExactCover(v, result.pieces);
  expect(result.weakSpots).toBe(0);
  expect(result.addedBlocks).toBe(0);
});

it.each([
  ['cubo', model(4, 3, 4), 'firm'],
  ['torre fina', model(1, 12, 1), 'wobbly'],
  ['bandeira', model(9, 8, 2, (x, y) => x < 2 || y >= 6), 'falls'],
  ['mesa', model(9, 8, 6, (x, y, z) => y >= 6 || ((x < 2 || x > 6) && (z < 2 || z > 3))), 'firm'],
])('diz se para em pé: %s', (_, v, balance) => {
  expect(stable(v).balance).toBe(balance);
});

it('mede quanto dá para inclinar antes de tombar', () => {
  // Centro de peso a 0,6 pino de altura e a 1 pino da beirada.
  expect(tiltLimit([{ x: 0, y: 0, z: 0, w: 2, d: 2 }])).toBeCloseTo((Math.atan(1 / 0.6) * 180) / Math.PI);
  // Uma peça 2x4 presa por uma ponta passa do apoio.
  expect(tiltLimit([{ x: 0, y: 0, z: 0, w: 1, d: 1 }, { x: 0, y: 1, z: 0, w: 4, d: 2 }])).toBeLessThan(0);
});

it('converte o patinho em peças presas e em pé, e o resultado sobrevive à cópia entre processos', () => {
  const triangles = sampleModel().getAttribute('position').array;
  const result = structuredClone(convert({ triangles, studs: 40 }));
  expectExactCover(result.voxels, result.pieces);
  expect(countGroups(result.pieces)).toBe(1);
  expect(result.balance).toBe('firm');
  expect(result.reinforced.size).toBeGreaterThan(0);
  // A prévia compara peças por identidade.
  for (const piece of [...result.reinforced, ...result.fragile]) expect(result.pieces.includes(piece)).toBe(true);
});
