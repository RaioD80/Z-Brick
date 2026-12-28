import { expect, it } from 'vitest';
import { buildPieces, sizeName } from './pieces';
import { sampleModel } from './sample';
import { countGroups, expectExactCover, model } from './testHelpers';
import { voxelize } from './voxelize';

const duck = (studs: number) => voxelize(sampleModel().getAttribute('position').array, studs);

it.each([8, 24, 64])('cobre o patinho de %i pinos sem sobra nem sobreposição', (studs) => {
  const v = duck(studs);
  const build = buildPieces(v);
  expectExactCover(v, build.pieces);
  expect(build.groups).toBe(countGroups(build.pieces));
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

it('prende um bloco pendurado na mesma peça que o vizinho apoiado', () => {
  // Uma aba de um bloco que sai da camada do meio.
  const build = buildPieces(model(5, 3, 2, (x, y, z) => x < 4 || (y === 1 && z === 0)));
  expect(build.groups).toBe(1);
});
