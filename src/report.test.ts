import { expect, it } from 'vitest';
import { reinforcementLabel, stabilityChecks } from './report';
import type { StableModel } from './stability';
import { model } from './testHelpers';

const checks = (change: Partial<StableModel>) =>
  stabilityChecks({
    voxels: model(1, 1, 1), pieces: [], reinforced: new Set(), addedBlocks: 0,
    weakSpots: 0, fragile: new Set(), floating: [], standing: 1, balance: 'firm', ...change,
  });

it('dá três respostas boas para um modelo sem problemas', () => {
  expect(checks({}).map(({ level }) => level)).toEqual(['ok', 'ok', 'ok']);
});

it.each<[Partial<StableModel>, number, string, RegExp]>([
  [{ standing: 3 }, 0, 'ok', /presas, em 3 partes separadas\.$/],
  [{ floating: [[]] }, 0, 'problem', /^1 parte flutua,.* Ela está em vermelho/],
  [{ floating: [[], []] }, 0, 'problem', /^2 partes flutuam,.* Elas estão em vermelho/],
  [{ weakSpots: 1 }, 1, 'warning', /^1 ponto frágil:/],
  [{ weakSpots: 1200 }, 1, 'warning', /^1\.200 pontos frágeis:/],
  [{ balance: 'wobbly' }, 2, 'warning', /^O modelo para em pé, mas cai fácil/],
  [{ balance: 'falls' }, 2, 'problem', /^O modelo não para em pé/],
  [{ balance: 'falls', standing: 2 }, 2, 'problem', /^Uma das partes não para em pé/],
  [{ standing: 2 }, 2, 'ok', /^Todas as partes param em pé/],
])('explica cada situação: %o', (change, line, level, text) => {
  const check = checks(change)[line];
  expect(check.level).toBe(level);
  expect(check.text).toMatch(text);
});

it('concorda em número ao falar dos reforços', () => {
  expect(reinforcementLabel(1)).toBe('Destacar em azul a peça de reforço');
  expect(reinforcementLabel(1200)).toBe('Destacar em azul as 1.200 peças de reforço');
});
