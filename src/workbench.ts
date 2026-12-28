import { SHAPES, type Piece } from './pieces';
import type { Voxels } from './voxelize';

/** Uma troca possível, com uma estimativa otimista do resultado. */
interface Option {
  place: Piece[];
  /** Blocos que não existiam no modelo. */
  extra: number;
  /** Quantos conjuntos a menos, no melhor caso. */
  gain: number;
  /** Por quantos pinos fica preso o lado que ficar com menos. */
  grip: number;
  /** Quantos vizinhos cheios os blocos novos têm: quanto mais, menos eles aparecem. */
  blend: number;
}

/**
 * Preço de uma troca, por conjunto que ela une. Mudar a forma do modelo só vale quando não há
 * outro jeito; depois contam os blocos novos (menos, se ficam disfarçados entre outros), as peças
 * a mais e a firmeza da emenda.
 */
function price({ extra, grip, blend }: Option, morePieces: number, gain: number): number {
  const looks = 2 * extra - blend / 4;
  return (extra > 0 ? 1000 : 0) + (1 + looks + 2 * Math.max(0, morePieces) + (grip < 2 ? 4 : 0)) / gain;
}

/** Até quantos passos procurar uma ligação entre dois lados. */
const MAX_STEPS = 30;
/** Quantas emendas tentar firmar, começando pelas mais pesadas, e com quantas trocas cada uma. */
const MAX_JOINTS = 500;
const MAX_TRIES = 4;
/** Etiqueta reservada para fingir que um conjunto está dividido em dois. */
const OTHER_SIDE = 0;

/** Uma emenda em que toda uma parte do modelo depende de um pino só. */
export interface WeakJoint {
  /** Célula de baixo do pino. */
  stud: number;
  /** Peso da parte que o pino segura, em blocos. */
  held: number;
}

/** Peças de um conjunto já percorridas e as que faltam percorrer. */
interface Spread {
  done: number[];
  todo: number[];
}

/** O que mudou na bancada, para poder desfazer. */
interface Change {
  removed: { id: number; piece: Piece }[];
  /** Primeira peça nova; as novas ficam sempre no fim da lista. */
  firstNew: number;
  /** Peças novas e as que encostam nelas por cima ou por baixo. */
  around: number[];
}

/** Etiqueta final de `a`, encurtando o caminho para as próximas buscas. */
function find(parent: number[], a: number): number {
  while (parent[a] !== a) a = parent[a] = parent[parent[a]];
  return a;
}

/**
 * Bancada de montagem: tira e recoloca peças, sabendo sempre quais estão presas entre si.
 * Duas peças ficam presas quando uma passa por cima da outra; encostar de lado não prende.
 */
export class Workbench {
  readonly nx: number;
  readonly nz: number;
  /** Camadas da bancada. A última está sempre vazia: é por ela que um reforço pode passar do topo. */
  ny: number;
  /** Peça em cada célula, ou -1. */
  owner: Int32Array;
  readonly pieces: (Piece | undefined)[] = [];

  private readonly area: number;
  /** Etiqueta de cada peça. Etiquetas de conjuntos que se uniram apontam para uma só, em `parent`. */
  private readonly label: number[] = [];
  private readonly parent = [OTHER_SIDE];
  /** Marcas de visita: evitam limpar tudo a cada busca. */
  private seen = new Int32Array(1024);
  private seenBy = new Int32Array(1024);
  private stamp = 0;
  private readonly free: Uint8Array;
  /** Pino ignorado de propósito, para procurar outro jeito de unir os dois lados. */
  private cut = -1;

  constructor(v: Voxels, pieces: Piece[]) {
    this.nx = v.nx;
    this.nz = v.nz;
    this.ny = v.ny + 1;
    this.area = v.nx * v.nz;
    this.owner = new Int32Array(this.area * this.ny).fill(-1);
    this.free = new Uint8Array(this.area);
    for (const piece of pieces) this.label[this.put(piece)] = this.newLabel();
    for (let i = 0; i < this.area * v.ny; i++) {
      const [low, high] = [this.owner[i], this.owner[i + this.area]];
      if (low >= 0 && high >= 0) this.parent[this.groupOf(low)] = this.groupOf(high);
    }
  }

  /** Prende entre si tudo o que se encosta no modelo. */
  joinTouching(): void {
    for (let joined = true; joined; ) {
      joined = false;
      // Do menor para o maior: as partes pequenas se prendem às grandes.
      for (const { group, ids } of this.groups().sort((a, b) => a.ids.length - b.ids.length)) {
        const changed = !this.pieces[ids[0]] || this.groupOf(ids[0]) !== group;
        if (!changed && this.join(ids)) joined = true; // As que mudaram ficam para a próxima volta.
      }
    }
  }

  /** Liga partes que flutuam perto de outra, preenchendo o vão quando ele tem até `reach` blocos. */
  bridgeGaps(reach: number): void {
    for (const { group, ids } of this.groups()) {
      if (this.groupOf(ids[0]) !== group || ids.some((id) => this.pieces[id]!.y === 0)) continue;
      const gap = this.shortestGap(ids, reach);
      if (!gap) continue;
      const place = gap.map((i) => {
        const [x, y, z] = this.position(i);
        return { x, y, z, w: 1, d: 1 };
      });
      this.relabel(this.apply(place));
    }
    this.joinTouching();
  }

  /** Menor caminho por células vazias até outro conjunto. No empate, vale o mais vertical. */
  private shortestGap(ids: number[], reach: number): number[] | undefined {
    const own = this.groupOf(ids[0]);
    const previous = new Map<number, number>();
    let edge = ids.flatMap((id) => this.cellsOf(this.pieces[id]!));
    for (const i of edge) previous.set(i, -1);

    for (let length = 0; length <= reach; length++) {
      let best: number[] | undefined;
      let leastSideways = Infinity;
      const next: number[] = [];
      for (const i of edge) {
        for (const j of this.neighbors(i)) {
          const id = this.owner[j];
          if (id < 0) {
            if (previous.has(j)) continue;
            previous.set(j, i);
            next.push(j);
          } else if (this.groupOf(id) !== own) {
            const path: number[] = [];
            let sideways = Math.abs(j - i) < this.area ? 1 : 0;
            for (let k = i; previous.get(k)! >= 0; k = previous.get(k)!) {
              path.push(k);
              if (Math.abs(k - previous.get(k)!) < this.area) sideways++;
            }
            if (sideways < leastSideways) [best, leastSideways] = [path, sideways];
          }
        }
      }
      if (best) return best;
      edge = next;
    }
    return undefined;
  }

  /** Células vizinhas, começando pela de baixo e pela de cima. */
  private neighbors(i: number): number[] {
    const [x, y, z] = this.position(i);
    const near: number[] = [];
    if (y > 0) near.push(i - this.area);
    if (y < this.ny - 1) near.push(i + this.area);
    if (x > 0) near.push(i - 1);
    if (x < this.nx - 1) near.push(i + 1);
    if (z > 0) near.push(i - this.nx);
    if (z < this.nz - 1) near.push(i + this.nx);
    return near;
  }

  /**
   * Emendas de um pino só que seguram pelo menos `minBlocks` blocos longe do chão.
   * São as "pontes" do desenho de encaixes: sem elas, a parte se separa do resto.
   */
  weakJoints(minBlocks: number): WeakJoint[] {
    const joints: WeakJoint[] = [];
    const order = new Int32Array(this.pieces.length); // Ordem de visita; 0 = ainda não visitada.
    const reach = new Int32Array(this.pieces.length); // A visita mais antiga a que dá para voltar.
    const held = new Int32Array(this.pieces.length);
    const entry = new Int32Array(this.pieces.length); // O pino por onde a visita chegou.
    const next = new Int32Array(this.pieces.length); // O próximo encaixe a olhar.
    let clock = 0;
    const enter = (id: number, stud: number) => {
      const { y, w, d } = this.pieces[id]!;
      order[id] = ++clock;
      reach[id] = y === 0 ? 0 : clock; // O chão segura todo mundo que encosta nele.
      held[id] = w * d;
      entry[id] = stud;
      return id;
    };

    this.pieces.forEach((piece, start) => {
      if (!piece || piece.y > 0 || order[start]) return;
      const stack = [enter(start, -1)];
      while (stack.length) {
        const id = stack[stack.length - 1];
        const { x, y, z, w, d } = this.pieces[id]!;
        if (next[id] < 2 * w * d) {
          // Cada bloco tem dois encaixes: o de baixo e o de cima.
          const slot = next[id]++;
          const cell = this.at(x + ((slot >> 1) % w), y, z + Math.floor((slot >> 1) / w));
          const stud = slot % 2 ? cell : cell - this.area;
          const other = this.owner[slot % 2 ? cell + this.area : stud] ?? -1;
          if (other < 0 || stud === entry[id]) continue;
          if (order[other]) reach[id] = Math.min(reach[id], order[other]);
          else stack.push(enter(other, stud));
          continue;
        }
        stack.pop();
        if (stack.length === 0) continue;
        const parent = stack[stack.length - 1];
        held[parent] += held[id];
        reach[parent] = Math.min(reach[parent], reach[id]);
        if (reach[id] > order[parent] && held[id] >= minBlocks) joints.push({ stud: entry[id], held: held[id] });
      }
    });
    return joints;
  }

  /** As duas peças que o pino une. */
  joinedBy(stud: number): Piece[] {
    return [stud, stud + this.area].map((i) => this.pieces[this.owner[i]]!);
  }

  /** Firma emendas de um pino só trocando peças em volta, sem mudar a forma do modelo. */
  strengthen(minBlocks: number): void {
    const burden = (joints: WeakJoint[]) => joints.reduce((sum, { held }) => sum + held, 0);
    const joints = this.weakJoints(minBlocks).sort((a, b) => b.held - a.held);
    let current = burden(joints);
    for (const { stud } of joints.slice(0, MAX_JOINTS)) {
      for (const { place } of this.swapsAround(stud).slice(0, MAX_TRIES)) {
        const change = this.apply(place);
        const after = this.gain(change) < 0 ? Infinity : burden(this.weakJoints(minBlocks));
        if (after < current) {
          this.relabel(change);
          current = after;
          break;
        }
        this.undo(change); // Soltou alguma peça ou enfraqueceu outro lugar.
      }
    }
  }

  /** Conjuntos de peças presas entre si. */
  groups(): { group: number; ids: number[] }[] {
    const lists = new Map<number, number[]>();
    this.pieces.forEach((piece, id) => {
      if (!piece) return;
      const group = this.groupOf(id);
      const list = lists.get(group);
      if (list) list.push(id);
      else lists.set(group, [id]);
    });
    return [...lists].map(([group, ids]) => ({ group, ids }));
  }

  /** Prende um conjunto a qualquer outro que encoste nele, do jeito que menos altera o modelo. */
  private join(ids: number[]): boolean {
    const contacts = this.contacts(ids);
    const best = this.cheapest(this.optionsFor(contacts)) ??
      this.cheapest(contacts.flatMap(([a, b]) => [this.climb(a, b, -1), this.climb(a, b, 1)]));
    if (!best) return false;
    this.relabel(this.apply(best.place));
    if (best.place.some(({ y }) => y === this.ny - 1)) this.addLayer();
    return true;
  }

  private addLayer(): void {
    const taller = new Int32Array(this.area * ++this.ny).fill(-1);
    taller.set(this.owner);
    this.owner = taller;
  }

  /** Testa as opções de verdade, da mais promissora para a menos, até nenhuma poder ser melhor. */
  private cheapest(options: Option[]): Option | undefined {
    const queue = options
      .map((option) => ({ option, hope: price(option, option.extra ? 1 : 0, option.gain) }))
      .sort((a, b) => a.hope - b.hope);
    let best: Option | undefined;
    let bestPrice = Infinity;
    for (const { option, hope } of queue) {
      if (hope >= bestPrice) break;
      const change = this.apply(option.place);
      const gain = this.gain(change);
      const morePieces = this.pieces.length - change.firstNew - change.removed.length;
      this.undo(change);
      const real = gain > 0 ? price(option, morePieces, gain) : Infinity;
      if (real < bestPrice) [best, bestPrice] = [option, real];
    }
    return best;
  }

  /** Trocas que uniriam os dois lados do pino também por outro lugar, da mais firme para a menos. */
  private swapsAround(stud: number): Option[] {
    let swaps: Option[] = [];
    this.cut = stud;
    const sides = this.spread([this.owner[stud], this.owner[stud + this.area]]);
    if (sides.length > 1) {
      const smaller = sides.find(({ todo }) => todo.length === 0)!.done;
      const group = this.groupOf(smaller[0]);
      for (const id of smaller) this.label[id] = OTHER_SIDE;
      swaps = this.optionsFor(this.contacts(smaller), true).sort((a, b) => b.grip - a.grip);
      for (const id of smaller) this.label[id] = group;
    }
    this.cut = -1;
    return swaps;
  }

  /** Pares de células vizinhas, na mesma camada, que pertencem a conjuntos diferentes. */
  private contacts(ids: number[]): [number, number][] {
    const own = this.groupOf(ids[0]);
    const pairs: [number, number][] = [];
    for (const id of ids) {
      const { x, y, z, w, d } = this.pieces[id]!;
      const check = (a: number, bx: number, bz: number) => {
        if (bx < 0 || bz < 0 || bx >= this.nx || bz >= this.nz) return;
        const b = this.at(bx, y, bz);
        if (this.owner[b] >= 0 && this.groupOf(this.owner[b]) !== own) pairs.push([a, b]);
      };
      for (let i = x; i < x + w; i++) {
        check(this.at(i, y, z), i, z - 1);
        check(this.at(i, y, z + d - 1), i, z + d);
      }
      for (let k = z; k < z + d; k++) {
        check(this.at(x, y, k), x - 1, k);
        check(this.at(x + w - 1, y, k), x + w, k);
      }
    }
    return pairs;
  }

  /**
   * Todas as peças que passariam por alguma emenda, na mesma camada, embaixo ou em cima dela.
   * Com `swapsOnly`, só as que não acrescentam blocos.
   */
  private optionsFor(contacts: [number, number][], swapsOnly = false): Option[] {
    const options: Option[] = [];
    const known = new Set<number>();
    for (const [a, b] of contacts) {
      const [ax, y, az] = this.position(a);
      const [bx, , bz] = this.position(b);
      for (const layer of [y, y - 1, y + 1]) {
        if (layer < 0 || layer >= this.ny) continue;
        SHAPES.forEach(([w, d], shape) => {
          for (let x = Math.max(ax, bx) - w + 1; x <= Math.min(ax, bx); x++) {
            for (let z = Math.max(az, bz) - d + 1; z <= Math.min(az, bz); z++) {
              if (x < 0 || z < 0 || x + w > this.nx || z + d > this.nz) continue;
              const key = this.at(x, layer, z) * SHAPES.length + shape;
              if (known.has(key)) continue;
              known.add(key);
              const piece = { x, y: layer, z, w, d };
              if (swapsOnly && this.cellsOf(piece).some((i) => this.owner[i] < 0)) continue;
              const option = this.option([piece]);
              if (option.gain > 0) options.push(option);
            }
          }
        });
      }
    }
    return options;
  }

  /**
   * Último recurso, que não mexe em nenhuma peça: sobe (ou desce) pelas duas colunas da emenda,
   * completando a que faltar, até as duas acabarem. Aí uma peça 1x2 une as pontas. Subindo sempre
   * dá certo, porque a última camada está vazia.
   */
  private climb(a: number, b: number, step: 1 | -1): Option {
    const place: Piece[] = [];
    const [ax, y, az] = this.position(a);
    const [bx, , bz] = this.position(b);
    for (let layer = y + step; layer >= 0 && layer < this.ny; layer += step) {
      const emptyA = this.owner[this.at(ax, layer, az)] < 0;
      const emptyB = this.owner[this.at(bx, layer, bz)] < 0;
      if (emptyA && emptyB) {
        const [w, d] = [Math.abs(ax - bx) + 1, Math.abs(az - bz) + 1];
        place.push({ x: Math.min(ax, bx), y: layer, z: Math.min(az, bz), w, d });
        break;
      }
      if (emptyA) place.push({ x: ax, y: layer, z: az, w: 1, d: 1 });
      if (emptyB) place.push({ x: bx, y: layer, z: bz, w: 1, d: 1 });
    }
    return this.option(place);
  }

  private option(place: Piece[]): Option {
    let extra = 0;
    let blend = 0;
    /** Por quantos pinos cada conjunto seguraria a peça, e quais peças sairiam do caminho. */
    const studs = new Map<number, number>();
    const removed = new Set<number>();
    const hold = (id: number) => {
      if (id >= 0) studs.set(this.groupOf(id), (studs.get(this.groupOf(id)) ?? 0) + 1);
    };
    for (const piece of place) {
      this.eachCell(piece, (i) => {
        if (i >= this.area && i - this.area !== this.cut) hold(this.owner[i - this.area]);
        if (i + this.area < this.owner.length && i !== this.cut) hold(this.owner[i + this.area]);
        if (this.owner[i] >= 0) {
          removed.add(this.owner[i]);
          return;
        }
        extra++;
        for (const j of this.neighbors(i)) if (this.owner[j] >= 0) blend++;
      });
    }
    // Une os conjuntos em que tem pino e as peças avulsas que ela engole.
    const joined = new Set(studs.keys());
    if (joined.size > 0) for (const id of removed) if (this.isAlone(id)) joined.add(this.groupOf(id));
    return { place, extra, gain: joined.size - 1, grip: Math.min(...studs.values()), blend };
  }

  /** Uma peça avulsa não tem nada preso em cima nem embaixo. */
  private isAlone(id: number): boolean {
    let alone = true;
    this.eachTouching(id, () => (alone = false));
    return alone;
  }

  /** Coloca as peças, tirando as que estiverem no caminho, e recobre o que ficou descoberto. */
  private apply(place: Piece[]): Change {
    const removed: Change['removed'] = [];
    for (const piece of place) {
      this.eachCell(piece, (i) => {
        const id = this.owner[i];
        if (id < 0) return;
        const old = this.pieces[id]!;
        removed.push({ id, piece: old });
        this.eachCell(old, (j) => (this.owner[j] = -1));
        this.pieces[id] = undefined;
      });
    }
    const firstNew = this.pieces.length;
    for (const piece of place) this.put(piece);
    this.cover(removed.flatMap(({ piece }) => this.cellsOf(piece)).filter((i) => this.owner[i] < 0));

    const around = new Set<number>();
    for (let id = firstNew; id < this.pieces.length; id++) {
      around.add(id);
      this.eachTouching(id, (other) => around.add(other));
    }
    return { removed, firstNew, around: [...around] };
  }

  private undo({ removed, firstNew }: Change): void {
    for (let id = firstNew; id < this.pieces.length; id++) {
      this.eachCell(this.pieces[id]!, (i) => (this.owner[i] = -1));
    }
    this.pieces.length = firstNew;
    for (const { id, piece } of removed) {
      this.pieces[id] = piece;
      this.eachCell(piece, (i) => (this.owner[i] = id));
    }
  }

  /**
   * Quantos conjuntos a menos existem depois da mudança. A busca tem limite: ao desistir cedo ela
   * pode contar conjuntos a mais, nunca a menos, e aí a troca só deixa de ser usada.
   */
  private gain({ removed, firstNew, around }: Change): number {
    const before = new Set(removed.map(({ id }) => this.groupOf(id)));
    for (const id of around) if (id < firstNew) before.add(this.groupOf(id));
    return before.size - this.spread(around, MAX_STEPS).length;
  }

  /**
   * Cobre células livres de uma camada. As penduradas vêm primeiro e dividem a peça com uma
   * vizinha que tenha algo em cima ou embaixo; o resto recebe as maiores peças que couberem.
   */
  private cover(cells: number[]): void {
    if (cells.length === 0) return;
    const base = cells[0] - (cells[0] % this.area);
    for (const i of cells) this.free[i - base] = 1;
    const y = base / this.area;

    const held = (i: number) =>
      (y > 0 && this.owner[i - this.area] >= 0) || (y < this.ny - 1 && this.owner[i + this.area] >= 0);
    const fits = (x: number, z: number, w: number, d: number) => {
      if (x < 0 || z < 0 || x + w > this.nx || z + d > this.nz) return false;
      for (let k = z; k < z + d; k++) for (let i = x; i < x + w; i++) if (!this.free[i + this.nx * k]) return false;
      return true;
    };
    const place = (piece: Piece) => {
      this.put(piece);
      this.eachCell(piece, (i) => (this.free[i - base] = 0));
    };

    for (const i of cells) {
      if (!this.free[i - base] || held(i)) continue;
      const [cx, , cz] = this.position(i);
      let best: Piece | undefined;
      let bestScore = 0;
      for (const [w, d] of SHAPES) {
        for (let x = cx - w + 1; x <= cx; x++) {
          for (let z = cz - d + 1; z <= cz; z++) {
            if (!fits(x, z, w, d)) continue;
            const piece = { x, y, z, w, d };
            const hanging = this.cellsOf(piece).filter((j) => !held(j)).length;
            const score = hanging === w * d ? 0 : hanging * 8 + w * d;
            if (score > bestScore) [best, bestScore] = [piece, score];
          }
        }
      }
      if (best) place(best);
    }
    for (const [w, d] of SHAPES) {
      for (const i of cells) {
        const [x, , z] = this.position(i);
        if (this.free[i - base] && fits(x, z, w, d)) place({ x, y, z, w, d });
      }
    }
  }

  /**
   * Separa estas peças por conjunto, seguindo os encaixes. Todos crescem um passo por vez e a busca
   * para quando só um ainda cresce: o maior conjunto nunca precisa ser percorrido inteiro.
   */
  private spread(ids: number[], maxSteps = Infinity): Spread[] {
    this.beginVisit();
    const parent = ids.map((_, i) => i);
    const sets: Spread[] = ids.map((id, i) => {
      this.visit(id, i);
      return { done: [], todo: [id] };
    });
    let count = sets.length;
    for (let step = 0, growing = 2; step < maxSteps && count > 1 && growing > 1; step++) {
      growing = 0;
      for (let i = 0; i < sets.length && count > 1; i++) {
        const { done, todo } = sets[i];
        if (parent[i] !== i || todo.length === 0) continue;
        growing++;
        const id = todo.pop()!;
        done.push(id);
        this.eachTouching(id, (other) => {
          if (this.seen[other] !== this.stamp) {
            this.visit(other, i);
            todo.push(other);
            return;
          }
          const met = find(parent, this.seenBy[other]);
          if (met === i) return;
          parent[met] = i;
          for (const id of sets[met].done) done.push(id);
          for (const id of sets[met].todo) todo.push(id);
          count--;
        });
      }
    }
    return sets.filter((_, i) => parent[i] === i);
  }

  /** Acerta as etiquetas depois de uma mudança. Todo conjunto que mudou recebe uma nova. */
  private relabel({ around, firstNew }: Change): void {
    for (const { done, todo } of this.spread(around)) {
      const label = this.newLabel();
      const complete = todo.length === 0;
      for (const id of [...done, ...todo]) {
        // Se faltou percorrer uma parte, ela vem junto pela etiqueta antiga, que passa a apontar para a nova.
        if (!complete && id < firstNew) this.parent[this.groupOf(id)] = label;
        this.label[id] = label;
      }
    }
  }

  private newLabel(): number {
    return this.parent.push(this.parent.length) - 1;
  }

  private groupOf(id: number): number {
    return (this.label[id] = find(this.parent, this.label[id]));
  }

  private beginVisit(): void {
    this.stamp++;
    if (this.seen.length >= this.pieces.length) return;
    this.seen = new Int32Array(this.pieces.length * 2);
    this.seenBy = new Int32Array(this.pieces.length * 2);
  }

  private visit(id: number, by: number): void {
    this.seen[id] = this.stamp;
    this.seenBy[id] = by;
  }

  private put(piece: Piece): number {
    const id = this.pieces.push(piece) - 1;
    this.eachCell(piece, (i) => (this.owner[i] = id));
    return id;
  }

  /**
   * Peças presas diretamente a esta, uma vez por pino. O pino é identificado pela célula de baixo.
   */
  private eachTouching(id: number, visit: (other: number, stud: number) => void): void {
    this.eachCell(this.pieces[id]!, (i) => {
      const below = i - this.area;
      if (below >= 0 && this.owner[below] >= 0 && below !== this.cut) visit(this.owner[below], below);
      const above = i + this.area;
      if (above < this.owner.length && this.owner[above] >= 0 && i !== this.cut) visit(this.owner[above], i);
    });
  }

  private eachCell({ x, y, z, w, d }: Piece, visit: (i: number) => void): void {
    for (let k = z; k < z + d; k++) for (let i = x; i < x + w; i++) visit(this.at(i, y, k));
  }

  private cellsOf(piece: Piece): number[] {
    const cells: number[] = [];
    this.eachCell(piece, (i) => cells.push(i));
    return cells;
  }

  private at(x: number, y: number, z: number): number {
    return x + this.nx * z + this.area * y;
  }

  private position(i: number): [x: number, y: number, z: number] {
    return [i % this.nx, Math.floor(i / this.area), Math.floor(i / this.nx) % this.nz];
  }
}
