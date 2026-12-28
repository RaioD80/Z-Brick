import { expect, it } from 'vitest';
import { convert } from './convert';
import { buildPieces, type Piece } from './pieces';
import { sampleModel } from './sample';
import { stabilize } from './stability';
import { attachments, clusters } from './steps';
import { randomShape, reachable, studsOf } from './testHelpers';

const at = (x: number, y: number, z: number, w = 1, d = 1): Piece => ({ x, y, z, w, d });

/** O mesmo resultado pela força bruta: refaz os conjuntos presos no fim de cada camada. */
function attachmentsByForce(pieces: Piece[]): { joins: number; grounded: number }[] {
  const studs = studsOf(pieces);
  const layers = 1 + Math.max(...pieces.map(({ y }) => y));
  const bases = Array.from({ length: layers }, (_, layer) => {
    const placed = studs.filter(([, above]) => pieces[above].y <= layer);
    return pieces.map((_, id) => Math.min(...[...reachable([id], placed)].map((other) => pieces[other].y)));
  });
  return pieces.map(({ y }, id) => {
    const start = bases[y][id];
    const lower = bases.findIndex((base, layer) => layer > y && base[id] < start);
    const ground = bases.findIndex((base, layer) => layer >= y && base[id] === 0);
    return { joins: lower < 0 ? y : lower, grounded: ground < 0 ? Infinity : ground };
  });
}

it('prende na própria camada a peça que tem onde encaixar', () => {
  const [low, high] = [at(0, 0, 0, 2, 2), at(1, 1, 0, 2, 2)];
  const result = attachments([high, low]); // A ordem da lista não importa.
  expect(result.get(low)).toEqual({ joins: 0, grounded: 0 });
  expect(result.get(high)).toEqual({ joins: 1, grounded: 1 });
});

it('espera a camada de cima para prender a peça pendurada', () => {
  // Um pilar, uma viga no alto e uma corrente de duas peças pendurada na outra ponta.
  const pillar = [at(0, 0, 0), at(0, 1, 0), at(0, 2, 0)];
  const chain = [at(3, 1, 0), at(3, 2, 0)];
  const beam = at(0, 3, 0, 4, 1);
  const result = attachments([...pillar, ...chain, beam]);
  for (const link of chain) expect(result.get(link)).toEqual({ joins: 3, grounded: 3 });
  expect(result.get(beam)).toEqual({ joins: 3, grounded: 3 });
});

it('separa o momento de prender do momento de chegar ao chão', () => {
  // A peça pequena se prende em uma parte que ainda está fora do lugar.
  const pillar = [at(0, 0, 0), at(0, 1, 0), at(0, 2, 0), at(0, 3, 0), at(0, 4, 0)];
  const aside = [at(3, 1, 0), at(3, 2, 0), at(3, 3, 0, 2, 1), at(3, 4, 0)];
  const small = at(4, 2, 0);
  const result = attachments([...pillar, ...aside, small, at(0, 5, 0, 4, 1)]);
  expect(result.get(small)).toEqual({ joins: 3, grounded: 5 });
  for (const piece of aside) expect(result.get(piece)).toEqual({ joins: 5, grounded: 5 });
});

it('mostra que a parte flutuante nunca chega ao chão', () => {
  const floating = at(5, 2, 5);
  const result = attachments([at(0, 0, 0), floating]);
  expect(result.get(floating)).toEqual({ joins: 2, grounded: Infinity });
});

it('chega ao mesmo resultado que a força bruta', () => {
  let hanging = 0;
  for (let seed = 0; seed < 300; seed++) {
    const { pieces } = buildPieces(randomShape(seed));
    if (!pieces.length) continue;
    const result = attachments(pieces);
    const answer = pieces.map((piece) => result.get(piece)!);
    expect(answer, `forma ${seed}`).toEqual(attachmentsByForce(pieces));
    hanging += answer.filter(({ joins }, id) => joins > pieces[id].y).length;
  }
  expect(hanging).toBeGreaterThan(200); // A comparação só vale se houver peças penduradas.
});

it('concorda com a estabilidade sobre o que flutua', () => {
  for (let seed = 0; seed < 150; seed++) {
    const shape = randomShape(seed);
    const { pieces, floating } = stabilize(shape, buildPieces(shape).pieces);
    const result = attachments(pieces);
    const never = pieces.filter((piece) => result.get(piece)!.grounded === Infinity);
    expect(new Set(never), `forma ${seed}`).toEqual(new Set(floating.flat()));
  }
});

it('prende todas as peças do modelo de exemplo', () => {
  const { pieces } = convert({ triangles: sampleModel().getAttribute('position').array, studs: 24 });
  const result = [...attachments(pieces).values()];
  expect(result).toHaveLength(pieces.length);
  expect(result.every(({ grounded }) => grounded < 15)).toBe(true);
});

it('junta só as peças encostadas que se prendem na mesma camada', () => {
  // Cada número é a camada em que a peça se prende. O 4 dá a volta: só dá para juntar andando nos quatro sentidos.
  const map = ['5444', '5..4', '44.4', '7444'];
  const pieces = map.flatMap((row, z) => [...row].flatMap((cell, x) => (cell === '.' ? [] : [at(x, 0, z)])));
  const joins = ({ x, z }: Piece) => Number(map[z][x]);
  const groups = clusters(pieces, joins).map((group) => `${group.length} de ${joins(group[0])}`);
  expect(groups.sort()).toEqual(['1 de 7', '10 de 4', '2 de 5']);
});
