import { columnsOf, type Piece } from './pieces';

/** Quando uma peça se prende. As camadas são contadas a partir de 0. */
export interface Attachment {
  /**
   * Quase sempre é a camada da própria peça: ela encaixa por cima. As penduradas são a exceção: não há
   * nada embaixo delas, então são montadas à parte e se prendem por baixo de uma camada mais alta.
   */
  joins: number;
  /** A camada em que ela passa a fazer parte do que está no chão. Infinito: ela flutua. */
  grounded: number;
}

/** Um trecho da montagem que já está preso entre si. */
interface Part {
  /** A camada mais baixa do trecho. */
  base: number;
  pieces: Piece[];
}

/** Simula a montagem de baixo para cima e anota quando cada peça se prende. */
export function attachments(pieces: Piece[]): Map<Piece, Attachment> {
  const result = new Map<Piece, Attachment>();
  const partOf = new Map<Piece, Part>();
  const at = new Map<string, Piece>();

  for (const piece of [...pieces].sort((a, b) => a.y - b.y)) {
    const { y } = piece;
    const below = new Set<Part>();
    for (const [x, z] of columnsOf(piece)) {
      at.set(`${x},${y},${z}`, piece);
      const support = at.get(`${x},${y - 1},${z}`);
      if (support) below.add(partOf.get(support)!);
    }
    // Quem começou mais embaixo recebe os outros: eles é que são presos por baixo desta peça.
    const [host = { base: y, pieces: [] }, ...hung] = [...below].sort(
      (a, b) => a.base - b.base || b.pieces.length - a.pieces.length,
    );
    for (const part of hung) {
      for (const other of part.pieces) {
        const attachment = result.get(other)!;
        if (part.base > host.base && attachment.joins === other.y) attachment.joins = y;
        if (part.base > 0 && host.base === 0) attachment.grounded = y;
        partOf.set(other, host);
        host.pieces.push(other);
      }
    }
    partOf.set(piece, host);
    host.pieces.push(piece);
    result.set(piece, { joins: y, grounded: host.base === 0 ? y : Infinity });
  }
  return result;
}

/** Junta as peças vizinhas que se prendem na mesma camada: no manual, um número serve para todas. */
export function clusters(pieces: Piece[], joins: (piece: Piece) => number): Piece[][] {
  const at = new Map<string, Piece>();
  for (const piece of pieces) for (const [x, z] of columnsOf(piece)) at.set(`${x},${z}`, piece);
  const waiting = new Set(pieces);
  const result: Piece[][] = [];
  for (const first of waiting) {
    waiting.delete(first);
    const cluster = [first];
    for (const piece of cluster) {
      for (const [x, z] of columnsOf(piece)) {
        for (const key of [`${x - 1},${z}`, `${x + 1},${z}`, `${x},${z - 1}`, `${x},${z + 1}`]) {
          const other = at.get(key);
          if (other && joins(other) === joins(first) && waiting.delete(other)) cluster.push(other);
        }
      }
    }
    result.push(cluster);
  }
  return result;
}
