import { jsPDF } from 'jspdf';
import { COLORS } from './bricks';
import { columnsOf, countBySize, type Piece } from './pieces';
import { sizeInCm, stabilityChecks } from './report';
import type { StableModel, Stud } from './stability';
import { attachments, clusters } from './steps';
import { STUD_MM, type Voxels } from './voxelize';

/** Medidas da folha A4, em milímetros. */
const PAGE = { width: 210, height: 297, margin: 12, top: 28, bottom: 276 };
const INNER = PAGE.width - 2 * PAGE.margin;
const PHOTO_WIDTH = 116;
const MAP_MAX = 145;
/** Espaço entre a foto e o mapa, com o título e os números. */
const MAP_GAP = 16;

/** Situação de uma peça: ligada ao chão, montada à parte ou sem ter onde prender. */
type Place = 'main' | 'aside' | 'floating';
const NEW: Record<Place, number> = { main: COLORS.brick, aside: 0x5b9fe3, floating: COLORS.floating };
const OLD: Record<Place, number> = { main: 0xe3dfd6, aside: 0xcfe0f3, floating: 0xf3cdc7 };
const DARK_BLUE = 0x12467f;
const INK = '#1d2b26';
const FAINT = '#53645d';

type Mark = 'square' | 'striped' | 'ring';

/** Uma foto para o manual. `width` e `height` são o tamanho dela na página, em milímetros. */
export interface Photo {
  voxels: Voxels;
  pieces: Piece[];
  colorOf(piece: Piece): number;
  width: number;
  height: number;
}

export interface ManualOptions {
  name: string;
  model: StableModel;
  /** Devolve uma imagem JPEG no formato "data:". */
  takePhoto(photo: Photo): string;
  /** Chamada depois de cada página. O manual espera ela terminar, o que dá tempo de a tela atualizar. */
  onPage(done: number, total: number): Promise<void>;
}

/** Monta o manual: uma capa e uma página para cada camada, de baixo para cima. */
export async function createManual(options: ManualOptions): Promise<jsPDF> {
  const manual = new Manual(options);
  const layers = options.model.voxels.ny;
  manual.cover();
  await options.onPage(1, layers + 1);
  for (let layer = 0; layer < layers; layer++) {
    manual.step(layer);
    await options.onPage(layer + 2, layers + 1);
  }
  return manual.doc;
}

/** Nome do modelo, sem a extensão. As letras padrão do PDF só cobrem o alfabeto ocidental. */
export function titleOf(fileName: string): string {
  const name = fileName
    .replace(/\.(stl|obj|glb)$/i, '')
    .normalize('NFC')
    .replace(/[^\x20-\x7e\xa0-\xff]/g, '')
    .trim();
  if (!name) return 'Modelo sem nome';
  return name.length > 60 ? `${name.slice(0, 57)}...` : name;
}

export function manualFileName(fileName: string): string {
  const plain = titleOf(fileName).normalize('NFD').replace(/[^\w\s-]/g, '').trim();
  return `manual-${plain.replace(/\s+/g, '-').toLowerCase()}.pdf`;
}

class Manual {
  readonly doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  private readonly model: StableModel;
  private readonly title: string;
  private readonly layers: Piece[][];
  private readonly attachments: ReturnType<typeof attachments>;
  private readonly photoHeight: number;
  /** Tamanho de um pino no mapa. Modelos pequenos saem em tamanho real. */
  private readonly cell: number;
  private readonly mapLeft: number;
  private readonly mapTop: number;

  constructor(private readonly options: ManualOptions) {
    const { voxels, pieces } = (this.model = options.model);
    this.title = titleOf(options.name);
    this.layers = Array.from({ length: voxels.ny }, (_, y) => pieces.filter((piece) => piece.y === y));
    this.attachments = attachments(pieces);
    this.cell = Math.min(STUD_MM, (INNER - 10) / voxels.nx, MAP_MAX / voxels.nz);
    this.photoHeight = Math.min(130, PAGE.bottom - PAGE.top - MAP_GAP - voxels.nz * this.cell);
    this.mapLeft = (PAGE.width - voxels.nx * this.cell) / 2;
    this.mapTop = PAGE.top + this.photoHeight + MAP_GAP;
    this.doc.setProperties({ title: `Manual de montagem: ${this.title}`, creator: 'ZBricks' });
    this.doc.setLanguage('pt-BR');
  }

  cover(): void {
    const { doc, model: { voxels, pieces } } = this;
    const last = voxels.ny - 1;
    this.text('Manual de montagem', PAGE.margin, 18, 11, FAINT);
    const title = this.lines(this.title, INNER, 26, 'bold').slice(0, 2);
    doc.text(title, PAGE.margin, 29);

    let y = 25 + title.length * 10;
    const height = 118 - title.length * 10;
    this.photo({ voxels, pieces, colorOf: (piece) => NEW[this.place(piece, last)], width: INNER, height }, y);
    y += height + 10;
    const layers = voxels.ny === 1 ? '1 camada' : `${voxels.ny} camadas`;
    this.text(`${plural(pieces.length)}, ${layers}, ${sizeInCm(voxels)}`, PAGE.margin, y, 13, INK, 'bold');

    y += 13;
    this.text('Lista de peças', PAGE.margin, y, 12, INK, 'bold');
    countBySize(pieces).forEach(({ size, count }, i) => this.pieceCount(size, count, PAGE.margin + i * 47, y + 5));

    y += 26;
    this.text('Como montar', PAGE.margin, y, 12, INK, 'bold');
    y += 3;
    const note = (text: string, color?: number, mark?: Mark) => {
      y = this.note(text, PAGE.margin, y, INNER, color, mark);
    };
    const [attached, firm, standing] = stabilityChecks(this.model);
    note('Cada página é uma camada. Comece pela camada 1 e vá subindo.');
    if (standing.level !== 'ok') note(standing.text);
    note('Amarelo: peças desta camada. Encaixe na posição do mapa.', NEW.main);
    note('Cinza: o que já está montado embaixo. A seta no canto do mapa mostra de onde a foto foi tirada.', OLD.main);
    if (pieces.some((piece) => this.place(piece, piece.y) === 'aside')) {
      note('Azul: ainda não tem onde encaixar. Monte à parte e guarde. O número é a camada em que essa parte se prende.', NEW.aside);
      note('Azul claro: o que já foi montado à parte.', OLD.aside);
      note(
        'Listrado: chegou a hora. Prenda aqui, por baixo, a parte com o número desta camada. ' +
          'Se for difícil de alcançar, prenda na peça nova antes de encaixar a peça no modelo.',
        DARK_BLUE, 'striped',
      );
    }
    if (firm.level !== 'ok') note(firm.text, COLORS.fragile, 'ring');
    if (attached.level !== 'ok') note(attached.text, COLORS.floating);
  }

  step(layer: number): void {
    const { doc, model: { voxels, pieces } } = this;
    const now = this.layers[layer];
    const below = this.layers[layer - 1] ?? [];
    doc.addPage();
    this.text(`Camada ${layer + 1}`, PAGE.margin, 20, 22, INK, 'bold');
    this.text(`de ${voxels.ny}`, PAGE.margin + doc.getTextWidth(`Camada ${layer + 1}`) + 3, 20, 13, FAINT);
    this.photo({
      voxels: { ...voxels, ny: layer + 1 },
      pieces: pieces.filter(({ y }) => y <= layer),
      colorOf: (piece) => this.photoColor(piece, layer),
      width: PHOTO_WIDTH,
      height: this.photoHeight,
    }, PAGE.top);

    const left = PAGE.margin + PHOTO_WIDTH + 6;
    let y = PAGE.top + 5;
    this.text(plural(now.length), left, y, 12, INK, 'bold');
    y += 3;
    for (const { size, count } of countBySize(now)) {
      if (count === 0) continue;
      this.pieceCount(size, count, left, y);
      y += 8;
    }
    y += 2;
    const note = (text: string, color?: number, mark?: Mark) => {
      y = this.note(text, left, y, PAGE.width - PAGE.margin - left, color, mark);
    };
    const has = (list: Piece[], place: Place) => list.some((piece) => this.place(piece, piece.y) === place);
    if (layer === 0) note('Comece em uma superfície plana ou em uma placa de base.');
    if (has(now, 'aside')) note('Azul: monte à parte. O número é a camada em que se prende.', NEW.aside);
    if (below.some((piece) => this.place(piece, layer - 1) === 'aside')) note('Azul claro: já montado à parte.', OLD.aside);
    if (below.some((piece) => this.joinsAt(piece, layer))) {
      note(`Listrado: prenda aqui, por baixo, a parte de número ${layer + 1}.`, DARK_BLUE, 'striped');
    }
    if (this.weakSpots(layer).length) note('Círculo roxo: ponto frágil. Se puder, cole.', COLORS.fragile, 'ring');
    if (has(now, 'floating')) note('Vermelho: flutua, não tem onde prender.', NEW.floating);

    this.map(layer);
    this.text(`${this.title}, página ${layer + 2} de ${voxels.ny + 1}`, PAGE.margin, PAGE.height - 8, 9, FAINT);
  }

  /** Desenha a camada vista de cima, com a frente do modelo para baixo. */
  private map(layer: number): void {
    const { doc, cell, mapLeft, mapTop } = this;
    const now = this.layers[layer];
    const below = this.layers[layer - 1] ?? [];
    const draw = ({ x, z, w, d }: Piece, color: number, style: 'F' | 'FD') =>
      doc.setFillColor(css(color)).rect(mapLeft + x * cell, mapTop + z * cell, w * cell, d * cell, style);

    this.text('Mapa visto de cima', PAGE.margin, mapTop - 6, 11, INK, 'bold');
    this.directions();
    for (const piece of below) draw(piece, OLD[this.place(piece, layer - 1)], 'F');
    this.grid();
    doc.setLineWidth(0.3).setDrawColor('#4a3a24');
    for (const piece of now) draw(piece, NEW[this.place(piece, layer)], 'FD');
    this.studs(now, layer);

    const joins = (piece: Piece) => this.attachments.get(piece)!.joins;
    const hanging = clusters(now.filter((piece) => joins(piece) > layer), joins);
    const thick = Math.max(0.5, cell * 0.1);
    doc.setLineWidth(thick).setDrawColor(css(DARK_BLUE));
    for (const cluster of hanging) this.contour(cluster);
    doc.setLineWidth(0.4);
    for (const [x, z] of below.filter((piece) => this.joinsAt(piece, layer)).flatMap(columnsOf)) {
      this.stripes(mapLeft + x * cell, mapTop + z * cell, cell, Math.max(1, Math.round(cell / 2.5)));
    }
    const rings = this.weakSpots(layer);
    doc.setLineWidth(thick).setDrawColor(css(COLORS.fragile));
    for (const { x, z } of rings) {
      doc.circle(mapLeft + (x + 0.5) * cell, mapTop + (z + 0.5) * cell, Math.max(1.9, cell * 0.42), 'S');
    }
    for (const cluster of hanging) this.tag(cluster, joins(cluster[0]) + 1, rings);
  }

  /** A frente do modelo e uma seta que aponta de onde a foto foi tirada: da frente, um pouco à direita. */
  private directions(): void {
    const { doc, cell, mapLeft, mapTop, model: { voxels: { nx, nz } } } = this;
    const [right, bottom] = [mapLeft + nx * cell, mapTop + nz * cell];
    this.text('frente', PAGE.width / 2, bottom + 5, 9, FAINT, 'normal', 'center');
    this.text('foto', right + 3, bottom + 8.5, 9, FAINT, 'normal', 'center');
    doc.setLineWidth(0.6).setDrawColor(FAINT).setFillColor(FAINT);
    doc.line(right + 4, bottom + 5.4, right + 2.2, bottom + 2.8);
    doc.triangle(right + 0.8, bottom + 0.8, right + 3.3, bottom + 2.3, right + 1.4, bottom + 3.6, 'F');
  }

  /** Quadriculado de um pino, com números de 5 em 5. */
  private grid(): void {
    const { doc, cell, mapLeft, mapTop, model: { voxels: { nx, nz } } } = this;
    const [right, bottom] = [mapLeft + nx * cell, mapTop + nz * cell];
    doc.setLineWidth(0.1);
    for (let i = 0; i <= nx; i++) {
      const x = mapLeft + i * cell;
      doc.setDrawColor(i % 5 ? '#dcdcdc' : '#a8a8a8').line(x, mapTop, x, bottom);
      if (i % 5 === 0) this.text(String(i), x, mapTop - 1.2, 7, FAINT, 'normal', 'center');
    }
    for (let i = 0; i <= nz; i++) {
      const z = mapTop + i * cell;
      doc.setDrawColor(i % 5 ? '#dcdcdc' : '#a8a8a8').line(mapLeft, z, right, z);
      if (i % 5 === 0) this.text(String(i), mapLeft - 1.2, z + 0.9, 7, FAINT, 'normal', 'right');
    }
  }

  /** Cada pino é uma linha quase sem comprimento e de ponta redonda: bem mais leve do que um círculo. */
  private studs(pieces: Piece[], layer: number): void {
    const { doc, cell, mapLeft, mapTop } = this;
    doc.setLineCap('round').setLineWidth(cell * 0.6);
    for (const piece of pieces) {
      doc.setDrawColor(css(NEW[this.place(piece, layer)], 0.88));
      for (const [x, z] of columnsOf(piece)) {
        const [left, top] = [mapLeft + (x + 0.5) * cell, mapTop + (z + 0.5) * cell];
        doc.line(left, top, left + 0.01, top);
      }
    }
    doc.setLineCap('butt');
  }

  /** Contorna um grupo de peças, sem riscar por dentro. */
  private contour(pieces: Piece[]): void {
    const { cell, mapLeft, mapTop } = this;
    const inside = new Set(pieces.flatMap(columnsOf).map(String));
    const line = (x1: number, z1: number, x2: number, z2: number) =>
      this.doc.line(mapLeft + x1 * cell, mapTop + z1 * cell, mapLeft + x2 * cell, mapTop + z2 * cell);
    for (const [x, z] of pieces.flatMap(columnsOf)) {
      if (!inside.has(`${x},${z - 1}`)) line(x, z, x + 1, z);
      if (!inside.has(`${x},${z + 1}`)) line(x, z + 1, x + 1, z + 1);
      if (!inside.has(`${x - 1},${z}`)) line(x, z, x, z + 1);
      if (!inside.has(`${x + 1},${z}`)) line(x + 1, z, x + 1, z + 1);
    }
  }

  /** Listras que continuam de um quadrado para o vizinho. `count` é quantas cruzam cada lado. */
  private stripes(left: number, top: number, side: number, count: number): void {
    for (let i = 1; i < count * 2; i++) {
      const at = (i * side) / count;
      const [near, far] = [Math.max(0, at - side), Math.min(at, side)];
      this.doc.line(left + near, top + far, left + far, top + near);
    }
  }

  /** Etiqueta com um número: no meio da maior peça do grupo ou, se houver um círculo ali, longe dele. */
  private tag(pieces: Piece[], number: number, rings: Stud[]): void {
    const { doc, cell, mapLeft, mapTop } = this;
    const { x, z, w, d } = pieces.reduce((a, b) => (b.w * b.d > a.w * a.d ? b : a));
    const room = ([x, z]: [number, number]) => Math.min(1, ...rings.map((ring) => Math.hypot(ring.x - x, ring.z - z)));
    const spots: [number, number][] = [[x + (w - 1) / 2, z + (d - 1) / 2], ...pieces.flatMap(columnsOf)];
    const spot = spots.reduce((a, b) => (room(b) > room(a) ? b : a));
    const [cx, cz] = [mapLeft + (spot[0] + 0.5) * cell, mapTop + (spot[1] + 0.5) * cell];
    const size = Math.min(11, Math.max(6, cell * 1.6));
    doc.setFont('helvetica', 'bold').setFontSize(size);
    const height = size * 0.42;
    const width = doc.getTextWidth(String(number)) + height * 0.4;
    doc.setLineWidth(0.2).setDrawColor(css(DARK_BLUE)).setFillColor('#ffffff');
    doc.roundedRect(cx - width / 2, cz - height / 2, width, height, 0.5, 0.5, 'FD');
    doc.setTextColor(css(DARK_BLUE)).text(String(number), cx, cz + size * 0.125, { align: 'center' });
  }

  /** Onde a peça está quando a camada termina. */
  private place(piece: Piece, layer: number): Place {
    const { grounded } = this.attachments.get(piece)!;
    if (grounded === Infinity) return 'floating';
    return grounded > layer ? 'aside' : 'main';
  }

  /** Na foto, quem acabou de ser preso por baixo continua azul para chamar a atenção. */
  private photoColor(piece: Piece, layer: number): number {
    const place = this.place(piece, layer);
    if (this.joinsAt(piece, layer)) return place === 'floating' ? NEW.floating : NEW.aside;
    return piece.y === layer ? NEW[place] : OLD[place];
  }

  /** Se a peça foi montada à parte e se prende nesta camada. */
  private joinsAt(piece: Piece, layer: number): boolean {
    return piece.y < layer && this.attachments.get(piece)!.joins === layer;
  }

  /** Pontos frágeis entre esta camada e a de baixo. */
  private weakSpots(layer: number): Stud[] {
    return this.model.weakSpots.filter(({ y }) => y === layer - 1);
  }

  private photo(photo: Photo, y: number): void {
    this.doc.addImage(this.options.takePhoto(photo), 'JPEG', PAGE.margin, y, photo.width, photo.height);
  }

  /** Desenho de uma peça vista de cima, com a quantidade ao lado. */
  private pieceCount(size: string, count: number, x: number, y: number): void {
    const { doc } = this;
    const [d, w] = size.split('x').map(Number);
    const unit = 3;
    const top = y + ((2 - d) * unit) / 2;
    doc.setLineWidth(0.25).setDrawColor('#4a3a24').setFillColor(css(NEW.main));
    doc.rect(x, top, w * unit, d * unit, 'FD');
    doc.setFillColor(css(NEW.main, 0.88));
    for (const [i, k] of columnsOf({ x: 0, y: 0, z: 0, w, d })) {
      doc.circle(x + (i + 0.5) * unit, top + (k + 0.5) * unit, 0.9, 'F');
    }
    const amount = count.toLocaleString('pt-BR');
    this.text(amount, x + 15, y + 4.6, 13, INK, 'bold');
    this.text(`de ${size}`, x + 16.5 + doc.getTextWidth(amount), y + 4.6, 10, FAINT);
  }

  /** Um recado com a marca correspondente ao lado. Devolve onde ele termina. */
  private note(text: string, x: number, y: number, width: number, color?: number, mark: Mark = 'square'): number {
    const { doc } = this;
    const indent = color === undefined ? 0 : 6;
    if (color !== undefined) {
      doc.setLineWidth(0.5).setDrawColor(css(color)).setFillColor(css(color));
      if (mark === 'striped') this.stripes(x + 0.2, y + 1, 3.6, 3);
      if (mark === 'ring') doc.circle(x + 2, y + 2.8, 1.7, 'S');
      if (mark === 'square') doc.setDrawColor(css(color, 0.8)).setLineWidth(0.2).rect(x + 0.2, y + 1, 3.6, 3.6, 'FD');
    }
    const lines = this.lines(text, width - indent, 10, 'normal');
    doc.text(lines, x + indent, y + 4);
    return y + lines.length * 4.1 + 2.4;
  }

  /** Quebra o texto na largura pedida e deixa a letra pronta para escrever. */
  private lines(text: string, width: number, size: number, style: string): string[] {
    this.doc.setFont('helvetica', style).setFontSize(size).setTextColor(INK);
    return this.doc.splitTextToSize(text, width);
  }

  private text(
    text: string, x: number, y: number, size: number, color: string, style = 'normal', align: 'left' | 'center' | 'right' = 'left',
  ): void {
    this.doc.setFont('helvetica', style).setFontSize(size).setTextColor(color).text(text, x, y, { align });
  }
}

const plural = (count: number) => (count === 1 ? '1 peça' : `${count.toLocaleString('pt-BR')} peças`);

/** Cor para o PDF. `shade` menor que 1 escurece. */
function css(color: number, shade = 1): string {
  const part = (shift: number) => Math.round(((color >> shift) & 255) * shade).toString(16).padStart(2, '0');
  return `#${part(16)}${part(8)}${part(0)}`;
}
