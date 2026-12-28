import type { jsPDF } from 'jspdf';
import { expect, it } from 'vitest';
import { convert } from './convert';
import { createManual, manualFileName, titleOf, type Photo } from './manual';
import { buildPieces, type Piece, SIZES, sizeName } from './pieces';
import { sampleModel } from './sample';
import { stabilize, type StableModel } from './stability';
import { model, randomShape } from './testHelpers';

/** Uma foto de um ponto só. */
const DOT =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AR//Z';
const POINTS_PER_MM = 72 / 25.4;

const duck = (studs: number) => convert({ triangles: sampleModel().getAttribute('position').array, studs });

async function manualOf(model: StableModel, name = 'Teste.stl') {
  const photos: Photo[] = [];
  const progress: [number, number][] = [];
  const doc = await createManual({
    name,
    model,
    takePhoto: (photo) => (photos.push(photo), DOT),
    onPage: async (...page) => void progress.push(page),
  });
  return { doc, photos, progress, pages: pagesOf(doc) };
}

interface Page {
  texts: string[];
  /** Altura de cada texto na folha, em milímetros a partir do topo. */
  heights: number[];
  /** Retângulos preenchidos com contorno, em milímetros. */
  boxes: { x: number; y: number; w: number; h: number }[];
}

/** Lê de volta o que foi desenhado em cada página. */
function pagesOf(doc: jsPDF): Page[] {
  const pages = doc.internal.pages.slice(1) as unknown as string[][];
  return pages.map((lines) => {
    const content = lines.join('\n');
    const mm = (text: string) => Number(text) / POINTS_PER_MM;
    const texts: string[] = [];
    const heights: number[] = [];
    let [height, leading] = [0, 0];
    // A segunda linha de um texto quebrado vem depois de "T*".
    for (const [, spacing, y, text] of content.matchAll(/(?:([\d.]+) TL[^]*?([\d.-]+) Td\n|T\* )\((.*)\) Tj/g)) {
      if (y) [height, leading] = [297 - mm(y), mm(spacing)];
      else height += leading;
      texts.push(text.replace(/\\([()\\])/g, '$1'));
      heights.push(height);
    }
    return {
      texts,
      heights,
      boxes: [...content.matchAll(/([\d.-]+) ([\d.-]+) ([\d.-]+) ([\d.-]+) re\nB\n/g)].map(
        ([, x, y, w, h]) => ({ x: mm(x), y: 297 - mm(y), w: mm(w), h: Math.abs(mm(h)) }),
      ),
    };
  });
}

/** Soma das quantidades escritas ao lado de cada tamanho de peça. */
function countsOf({ texts }: Page): Record<string, number> {
  return Object.fromEntries(
    SIZES.map((size) => {
      const at = texts.indexOf(`de ${size}`);
      return [size, at < 0 ? 0 : Number(texts[at - 1].replace('.', ''))];
    }),
  );
}

it('faz uma capa e uma página por camada, com fotos do que já foi montado', async () => {
  const bricks = duck(16);
  const { doc, photos, progress, pages } = await manualOf(bricks, 'Meu pato.stl');
  const total = bricks.voxels.ny + 1;
  expect(doc.getNumberOfPages()).toBe(total);
  expect(progress).toEqual(Array.from({ length: total }, (_, i) => [i + 1, total]));
  expect(pages[0].texts).toContain('Meu pato');
  expect(photos[0].pieces).toBe(bricks.pieces);
  photos.slice(1).forEach((photo, layer) => {
    expect(pages[layer + 1].texts).toContain(`Camada ${layer + 1}`);
    expect(photo.voxels.ny).toBe(layer + 1); // A foto corta o que ainda não foi montado.
    expect(photo.pieces).toEqual(bricks.pieces.filter(({ y }) => y <= layer));
  });
});

it('as páginas usam exatamente as peças da lista da capa', async () => {
  const bricks = duck(40);
  const { pages: [cover, ...steps] } = await manualOf(bricks);
  const sum = Object.fromEntries(SIZES.map((size) => [size, steps.reduce((all, page) => all + countsOf(page)[size], 0)]));
  expect(countsOf(cover)).toEqual(sum);
  for (const size of SIZES) expect(sum[size]).toBe(bricks.pieces.filter((piece) => sizeName(piece) === size).length);
});

it('desenha cada peça no lugar e no tamanho certos', async () => {
  const bricks = duck(16);
  const { nx, nz } = bricks.voxels;
  const { pages } = await manualOf(bricks);
  const cell = 8; // Um modelo pequeno sai em tamanho real.
  pages.slice(1).forEach(({ texts, heights, boxes }, layer) => {
    const [left, bottom] = [(210 - nx * cell) / 2, heights[texts.indexOf('frente')] - 5];
    const drawn = boxes
      .filter(({ w, h }) => w > cell - 0.1 && h > cell - 0.1)
      .map(({ x, y, w, h }) => [(x - left) / cell, (y - bottom) / cell + nz, w / cell, h / cell].map(Math.round).join());
    const expected = bricks.pieces.filter(({ y }) => y === layer).map(({ x, z, w, d }: Piece) => [x, z, w, d].join());
    expect(drawn.sort(), `camada ${layer + 1}`).toEqual(expected.sort());
  });
});

it('pinta as fotos conforme a situação de cada peça', async () => {
  // Um pilar e, pendurada na viga que ele segura, uma corrente de duas peças.
  const at = (x: number, y: number, w = 1): Piece => ({ x, y, z: 0, w, d: 1 });
  const [pillar, chain, beam, cap] = [[at(0, 0), at(0, 1), at(0, 2)], [at(1, 1), at(1, 2)], at(0, 3, 2), at(0, 4)];
  const { photos } = await manualOf({
    ...duck(8), voxels: model(2, 5, 1), pieces: [...pillar, ...chain, beam, cap], floating: [], weakSpots: [],
  });
  const colors = photos.slice(1).map(({ pieces, colorOf }) => pieces.map((piece) => colorOf(piece).toString(16)));
  const [yellow, blue, gray, paleBlue] = ['f2b632', '5b9fe3', 'e3dfd6', 'cfe0f3'];
  expect(colors).toEqual([
    [yellow],
    [gray, yellow, blue],
    [gray, gray, yellow, paleBlue, blue],
    [gray, gray, gray, blue, blue, yellow], // A corrente continua azul na hora de prender.
    [gray, gray, gray, gray, gray, gray, yellow],
  ]);
});

it('avisa, na camada certa, a hora de prender o que foi montado à parte', async () => {
  let numbers = 0;
  for (let seed = 0; seed < 60; seed++) {
    const shape = randomShape(seed);
    if (!shape.count) continue;
    const { pages } = await manualOf(stabilize(shape, buildPieces(shape).pieces));
    pages.slice(1).forEach(({ texts }, layer) => {
      // Depois da palavra "foto" e dos números do quadriculado só vêm as etiquetas e o rodapé.
      const grid = Math.floor(shape.nx / 5) + Math.floor(shape.nz / 5) + 2;
      const tags = texts.slice(texts.indexOf('foto') + 1 + grid, -1).map(Number);
      const has = (start: string) => texts.some((text) => text.startsWith(start));
      if (has('Azul: ')) expect(tags).not.toHaveLength(0);
      if (tags.length) expect(has('Azul: ') || has('Vermelho: ')).toBe(true);
      for (const number of tags) {
        numbers++;
        expect(number).toBeGreaterThan(layer + 1);
        expect(pages[number].texts.join(' ')).toContain(`Listrado: prenda aqui, por baixo, a parte de número ${number}.`);
      }
    });
  }
  expect(numbers).toBeGreaterThan(20);
});

it('não deixa nenhum texto sair da folha', async () => {
  const name = 'Um nome de arquivo bem comprido, com muitas palavras para encher a capa inteira do manual.glb';
  const everything = randomShape(43); // Flutua, cai e tem partes penduradas e pontos frágeis: a capa mais cheia possível.
  const { pages } = await manualOf(stabilize(everything, buildPieces(everything).pieces), name);
  const cover = pages[0].texts.join(' ');
  for (const note of ['não para em pé', 'Listrado: ', 'pontos frágeis: ', '1 parte flutua']) expect(cover).toContain(note);
  for (const { heights } of [...pages, ...(await manualOf(duck(64), name)).pages]) {
    expect(Math.max(...heights)).toBeLessThan(290);
    expect(Math.min(...heights)).toBeGreaterThan(10);
  }
});

it.each([
  ['Cachorro.stl', 'Cachorro', 'manual-cachorro.pdf'],
  ['Meu Dragão (v2).OBJ', 'Meu Dragão (v2)', 'manual-meu-dragao-v2.pdf'],
  ['casa.antiga.glb', 'casa.antiga', 'manual-casaantiga.pdf'],
  ['Patinho de exemplo', 'Patinho de exemplo', 'manual-patinho-de-exemplo.pdf'],
  ['дом.stl', 'Modelo sem nome', 'manual-modelo-sem-nome.pdf'],
  ['Joa\u0303o.stl', 'João', 'manual-joao.pdf'],
])('usa o nome do arquivo %s', (file, title, download) => {
  expect(titleOf(file)).toBe(title);
  expect(manualFileName(file)).toBe(download);
});

it('encurta um nome comprido demais', () => {
  expect(titleOf(`${'a'.repeat(80)}.stl`)).toBe(`${'a'.repeat(57)}...`);
});
