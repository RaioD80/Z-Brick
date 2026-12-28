/** Medidas reais do tijolo, em pinos: 8 mm de lado por 9,6 mm de altura. */
export const STUD_MM = 8;
export const LAYER_MM = 9.6;
export const LAYER = LAYER_MM / STUD_MM;

/** Cada célula é um bloco 1x1. */
export interface Voxels {
  nx: number;
  ny: number;
  nz: number;
  /** 1 = cheio. Posição: x + nx * (z + nz * y), com y contando as camadas de baixo para cima. */
  cells: Uint8Array;
  count: number;
}

/** Pontos testados por eixo dentro de cada célula. */
const SUB = 3;
/** Desvio mínimo para nenhum ponto cair bem em cima de uma aresta ou face reta. */
const NUDGE = [0.00137, 0.00211, 0.00173];

export function filled(v: Voxels, x: number, y: number, z: number): boolean {
  return (
    x >= 0 && y >= 0 && z >= 0 && x < v.nx && y < v.ny && z < v.nz &&
    v.cells[x + v.nx * (z + v.nz * y)] === 1
  );
}

/**
 * Converte triângulos (9 números cada, Y para cima) em blocos maciços.
 * `studs` é o comprimento do maior lado do modelo, medido em pinos.
 */
export function voxelize(positions: ArrayLike<number>, studs: number): Voxels {
  const { points, dims } = toGrid(positions, studs);
  const cells = solidCells(points, dims);
  const surface = surfaceCells(points, dims);
  addThinParts(dims, cells, surface);
  connectParts(dims, cells, surface);
  fillPockets(dims, cells);
  return trim(dims, cells);
}

/** Leva o modelo para uma grade em que cada célula mede 1 x 1 x 1. */
function toGrid(positions: ArrayLike<number>, studs: number) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    if (positions[i] < min[axis]) min[axis] = positions[i];
    if (positions[i] > max[axis]) max[axis] = positions[i];
  }
  const size = max.map((m, axis) => m - min[axis]);
  const perStud = studs / Math.max(...size);
  const scale = [perStud, perStud / LAYER, perStud];
  const dims = size.map((s, axis) => Math.max(1, Math.ceil(s * scale[axis] - 1e-4)));
  // Centralizado na largura e na profundidade; apoiado no chão na altura.
  const start = dims.map((n, axis) => (axis === 1 ? 0 : (n - size[axis] * scale[axis]) / 2));

  const points = new Float64Array(positions.length);
  for (let i = 0; i < points.length; i++) {
    const axis = i % 3;
    points[i] = (positions[i] - min[axis]) * scale[axis] + start[axis];
  }
  return { points, dims };
}

/**
 * Uma célula é cheia quando pelo menos metade dos seus pontos está dentro do modelo.
 * Cada ponto é testado nos três eixos e vale a maioria, o que tolera pequenos furos na malha.
 */
function solidCells(points: Float64Array, dims: number[]): Uint8Array {
  const n = dims.map((d) => d * SUB);
  const votes = new Int8Array(n[0] * n[1] * n[2]);
  for (let axis = 0; axis < 3; axis++) voteAlong(axis, points, n, votes);

  const [nx, ny, nz] = dims;
  const inside = new Uint8Array(nx * ny * nz);
  let i = 0;
  for (let y = 0; y < n[1]; y++) {
    const cy = Math.floor(y / SUB);
    for (let z = 0; z < n[2]; z++) {
      const row = nx * (Math.floor(z / SUB) + nz * cy);
      for (let x = 0; x < n[0]; x++) if (votes[i++] > 0) inside[row + Math.floor(x / SUB)]++;
    }
  }
  return inside.map((hits) => (hits * 2 >= SUB ** 3 ? 1 : 0));
}

/** Atravessa o modelo com raios paralelos a um eixo, contando entradas e saídas. */
function voteAlong(axis: number, points: Float64Array, n: number[], votes: Int8Array): void {
  const u = (axis + 1) % 3;
  const v = (axis + 2) % 3;
  const stride = [1, n[0] * n[2], n[0]];
  const length = n[axis];
  // change[raio, k]: quanto a contagem muda ao chegar no ponto k.
  const change = new Int16Array(n[u] * n[v] * (length + 1));
  const at = (i: number, a: number) => (i + 0.5) / SUB + NUDGE[a];
  const first = (value: number, a: number) => Math.max(0, Math.ceil((value - NUDGE[a]) * SUB - 0.5));

  for (let t = 0; t < points.length; t += 9) {
    const au = points[t + u], av = points[t + v], ah = points[t + axis];
    const bu = points[t + 3 + u], bv = points[t + 3 + v], bh = points[t + 3 + axis];
    const cu = points[t + 6 + u], cv = points[t + 6 + v], ch = points[t + 6 + axis];
    const uEnd = Math.min(n[u], first(Math.max(au, bu, cu), u));
    const vEnd = Math.min(n[v], first(Math.max(av, bv, cv), v));
    for (let iu = first(Math.min(au, bu, cu), u); iu < uEnd; iu++) {
      const pu = at(iu, u);
      for (let iv = first(Math.min(av, bv, cv), v); iv < vEnd; iv++) {
        const pv = at(iv, v);
        const wa = side(bu, bv, cu, cv, pu, pv);
        const wb = side(cu, cv, au, av, pu, pv);
        const wc = side(au, av, bu, bv, pu, pv);
        const up = wa > 0 && wb > 0 && wc > 0;
        if (!up && !(wa < 0 && wb < 0 && wc < 0)) continue;
        const h = (wa * ah + wb * bh + wc * ch) / (wa + wb + wc);
        change[(iu + n[u] * iv) * (length + 1) + Math.min(length, first(h, axis))] += up ? 1 : -1;
      }
    }
  }

  for (let iv = 0; iv < n[v]; iv++) {
    for (let iu = 0; iu < n[u]; iu++) {
      const ray = (iu + n[u] * iv) * (length + 1);
      let total = 0;
      for (let k = 0; k <= length; k++) total += change[ray + k];
      if (total !== 0) continue; // Entrou e não saiu: há um furo aqui, então este raio não vota.
      let depth = 0;
      let out = iu * stride[u] + iv * stride[v];
      for (let k = 0; k < length; k++, out += stride[axis]) {
        depth += change[ray + k];
        votes[out] += depth !== 0 ? 1 : -1;
      }
    }
  }
}

/** De que lado da aresta o ponto está. Triângulos vizinhos sempre concordam na aresta em comum. */
function side(au: number, av: number, bu: number, bv: number, pu: number, pv: number): number {
  if (au < bu || (au === bu && av < bv)) return (bu - au) * (pv - av) - (bv - av) * (pu - au);
  return -((au - bu) * (pv - bv) - (av - bv) * (pu - bu));
}

/** Marca todas as células por onde a superfície do modelo passa. */
function surfaceCells(points: Float64Array, dims: number[]): Uint8Array {
  const [nx, ny, nz] = dims;
  const surface = new Uint8Array(nx * ny * nz);
  const cell = (value: number, axis: number) =>
    Math.min(dims[axis] - 1, Math.max(0, Math.floor(value + NUDGE[axis])));
  // Vai de uma célula à outra sem saltos na diagonal, para a superfície ficar contínua.
  const mark = (from: number[], to: number[]) => {
    const at = [...from];
    for (let axis = 0; axis < 3; axis++) {
      do {
        surface[at[0] + nx * (at[2] + nz * at[1])] = 1;
        if (at[axis] !== to[axis]) at[axis] += Math.sign(to[axis] - at[axis]);
      } while (at[axis] !== to[axis]);
    }
    surface[to[0] + nx * (to[2] + nz * to[1])] = 1;
  };

  for (let t = 0; t < points.length; t += 9) {
    let longest = 0;
    for (let axis = 0; axis < 3; axis++) {
      const [a, b, c] = [points[t + axis], points[t + 3 + axis], points[t + 6 + axis]];
      longest = Math.max(longest, Math.max(a, b, c) - Math.min(a, b, c));
    }
    const steps = Math.max(1, Math.ceil(longest * 2));
    let rowStart: number[] | undefined;
    for (let i = 0; i <= steps; i++) {
      let last = rowStart;
      for (let j = 0; j <= steps - i; j++) {
        const wa = i / steps, wb = j / steps, wc = 1 - wa - wb;
        const p = (axis: number) =>
          cell(points[t + axis] * wa + points[t + 3 + axis] * wb + points[t + 6 + axis] * wc, axis);
        const next = [p(0), p(1), p(2)];
        mark(last ?? next, next);
        if (j === 0) rowStart = next;
        last = next;
      }
    }
  }
  return surface;
}

/** Partes finas demais para encher meia célula viram uma parede de um bloco, em vez de sumir. */
function addThinParts([nx, ny, nz]: number[], cells: Uint8Array, surface: Uint8Array): void {
  const solid = { nx, ny, nz, cells: cells.slice(), count: 0 };
  const nearSolid = (x: number, y: number, z: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) if (filled(solid, x + dx, y + dy, z + dz)) return true;
    return false;
  };
  const thin = { ...solid, cells: new Uint8Array(cells.length) };
  const each = (visit: (i: number, x: number, y: number, z: number) => void) => {
    for (let y = 0, i = 0; y < ny; y++)
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++, i++) if (surface[i]) visit(i, x, y, z);
  };
  each((i, x, y, z) => {
    if (!nearSolid(x, y, z)) thin.cells[i] = cells[i] = 1;
  });
  // Liga a parte fina ao corpo: sem isso sobraria um vão de um bloco entre os dois.
  each((i, x, y, z) => {
    if (
      filled(thin, x - 1, y, z) || filled(thin, x + 1, y, z) || filled(thin, x, y - 1, z) ||
      filled(thin, x, y + 1, z) || filled(thin, x, y, z - 1) || filled(thin, x, y, z + 1)
    ) cells[i] = 1;
  });
}

/** Chama `visit` para cada vizinho que encosta face a face. */
function forNeighbors([nx, ny, nz]: number[], i: number, visit: (neighbor: number) => void): void {
  const x = i % nx;
  const z = Math.floor(i / nx) % nz;
  const y = Math.floor(i / (nx * nz));
  if (x > 0) visit(i - 1);
  if (x < nx - 1) visit(i + 1);
  if (z > 0) visit(i - nx);
  if (z < nz - 1) visit(i + nx);
  if (y > 0) visit(i - nx * nz);
  if (y < ny - 1) visit(i + nx * nz);
}

/**
 * Religa partes que o modelo une por um trecho fino, como pernas e galhos.
 * Só caminha por onde a superfície passa: partes separadas no original continuam separadas.
 */
function connectParts(dims: number[], cells: Uint8Array, surface: Uint8Array): void {
  const label = new Int32Array(cells.length).fill(-1);
  const previous = new Int32Array(cells.length).fill(-1);
  const parent: number[] = [];
  const root = (a: number) => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]];
    return a;
  };

  const queue: number[] = [];
  for (let start = 0; start < cells.length; start++) {
    if (!cells[start] || label[start] >= 0) continue;
    const id = parent.push(parent.length) - 1;
    label[start] = id;
    const stack = [start];
    while (stack.length) {
      const i = stack.pop()!;
      queue.push(i);
      forNeighbors(dims, i, (j) => {
        if (!cells[j] || label[j] >= 0) return;
        label[j] = id;
        stack.push(j);
      });
    }
  }

  // Todas as partes crescem juntas pela superfície; quando duas se encontram, o caminho é preenchido.
  const fillBack = (i: number) => {
    for (; i >= 0 && !cells[i]; i = previous[i]) cells[i] = 1;
  };
  for (let head = 0; head < queue.length; head++) {
    const i = queue[head];
    forNeighbors(dims, i, (j) => {
      if (label[j] < 0) {
        if (!surface[j]) return;
        label[j] = label[i];
        previous[j] = i;
        queue.push(j);
        return;
      }
      const a = root(label[i]);
      const b = root(label[j]);
      if (a === b) return;
      parent[a] = b;
      fillBack(i);
      fillBack(j);
    });
  }
}

/** Preenche vazios fechados, que aparecem quando a malha tem faces duplas ou viradas. */
function fillPockets(dims: number[], cells: Uint8Array): void {
  const [nx, ny, nz] = dims;
  const outside = new Uint8Array(cells.length);
  const stack: number[] = [];
  const reach = (i: number) => {
    if (cells[i] || outside[i]) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let y = 0, i = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++, i++) {
        if (x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1) reach(i);
      }
    }
  }
  while (stack.length) forNeighbors(dims, stack.pop()!, reach);
  for (let i = 0; i < cells.length; i++) if (!outside[i]) cells[i] = 1;
}

/** Remove fileiras vazias em volta, para o modelo começar na primeira camada. */
function trim([nx, ny, nz]: number[], cells: Uint8Array): Voxels {
  const min = [nx, ny, nz];
  const max = [-1, -1, -1];
  let count = 0;
  for (let y = 0, i = 0; y < ny; y++) {
    for (let z = 0; z < nz; z++) {
      for (let x = 0; x < nx; x++, i++) {
        if (!cells[i]) continue;
        count++;
        [x, y, z].forEach((value, axis) => {
          min[axis] = Math.min(min[axis], value);
          max[axis] = Math.max(max[axis], value);
        });
      }
    }
  }
  if (count === 0) return { nx: 0, ny: 0, nz: 0, cells: new Uint8Array(0), count };
  const [w, h, d] = max.map((m, axis) => m - min[axis] + 1);
  const out = new Uint8Array(w * h * d);
  for (let y = 0; y < h; y++) {
    for (let z = 0; z < d; z++) {
      const from = min[0] + nx * (z + min[2] + nz * (y + min[1]));
      out.set(cells.subarray(from, from + w), w * (z + d * y));
    }
  }
  return { nx: w, ny: h, nz: d, cells: out, count };
}
