import * as THREE from 'three';
import { expect, it } from 'vitest';
import { toTriangles } from './loadModel';
import { sampleModel } from './sample';
import { filled, LAYER, voxelize, type Voxels } from './voxelize';

const positions = (...meshes: THREE.Mesh[]) =>
  toTriangles(new THREE.Group().add(...meshes)).getAttribute('position').array;
const mesh = (g: THREE.BufferGeometry, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(g);
  m.position.set(x, y, z);
  return m;
};
const dims = (v: Voxels) => [v.nx, v.ny, v.nz];

/** Quantidade de grupos separados, ligados face a face. */
function groups(v: Voxels): number {
  const seen = new Set<string>();
  let total = 0;
  for (let y = 0; y < v.ny; y++) for (let z = 0; z < v.nz; z++) for (let x = 0; x < v.nx; x++) {
    if (!filled(v, x, y, z) || seen.has(`${x},${y},${z}`)) continue;
    total++;
    const stack = [[x, y, z]];
    while (stack.length) {
      const [a, b, c] = stack.pop()!;
      if (!filled(v, a, b, c) || seen.has(`${a},${b},${c}`)) continue;
      seen.add(`${a},${b},${c}`);
      stack.push([a + 1, b, c], [a - 1, b, c], [a, b + 1, c], [a, b - 1, c], [a, b, c + 1], [a, b, c - 1]);
    }
  }
  return total;
}

it('enche uma caixa por completo, na proporção real do tijolo', () => {
  const v = voxelize(positions(mesh(new THREE.BoxGeometry(12, 12, 6))), 12);
  expect(dims(v)).toEqual([12, 10, 6]);
  expect(v.count).toBe(12 * 10 * 6);
});

it('mantém o volume de uma esfera', () => {
  const v = voxelize(positions(mesh(new THREE.SphereGeometry(1, 64, 48))), 30);
  const expected = ((4 / 3) * Math.PI * 15 ** 3) / LAYER;
  expect(Math.abs(v.count / expected - 1)).toBeLessThan(0.03);
});

it('não abre buracos onde duas partes se sobrepõem', () => {
  const box = () => new THREE.BoxGeometry(6, 12, 6);
  const v = voxelize(positions(mesh(box(), 0), mesh(box(), 3)), 12);
  expect(v.count).toBe(9 * 10 * 6);
});

it('aceita malha virada do avesso', () => {
  const p = Array.from(positions(mesh(new THREE.BoxGeometry(12, 12, 12))));
  const corners = Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3));
  expect(voxelize(corners.reverse().flat(), 12).count).toBe(12 * 10 * 12);
});

it('enche uma caixa mesmo sem a tampa', () => {
  const p = Array.from(positions(mesh(new THREE.BoxGeometry(12, 12, 12))));
  const open: number[] = [];
  for (let t = 0; t < p.length; t += 9) if (![1, 4, 7].every((k) => p[t + k] === 6)) open.push(...p.slice(t, t + 9));
  expect(open.length).toBe(p.length - 18);
  expect(voxelize(open, 12).count).toBe(12 * 10 * 12);
});

it('transforma uma folha sem espessura em uma camada', () => {
  const v = voxelize(positions(mesh(new THREE.PlaneGeometry(10, 10).rotateX(-Math.PI / 2))), 10);
  expect(dims(v)).toEqual([10, 1, 10]);
  expect(v.count).toBe(100);
});

it('mantém uma antena fina ligada ao corpo', () => {
  const v = voxelize(
    positions(mesh(new THREE.BoxGeometry(6, 6, 6)), mesh(new THREE.CylinderGeometry(0.1, 0.1, 10), 0.4, 7, 0.4)),
    15,
  );
  expect(v.ny).toBe(13);
  expect(groups(v)).toBe(1);
});

it('converte o patinho em uma peça só, em qualquer tamanho', () => {
  const p = sampleModel().getAttribute('position').array;
  for (const studs of [8, 24, 64]) {
    const v = voxelize(p, studs);
    expect(Math.max(v.nx, v.ny * LAYER, v.nz)).toBeLessThanOrEqual(studs + LAYER);
    expect(groups(v)).toBe(1);
  }
});
