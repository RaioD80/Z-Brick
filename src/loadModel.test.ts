import * as THREE from 'three';
import { OBJExporter } from 'three/addons/exporters/OBJExporter.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { describe, expect, it } from 'vitest';
import { checkSize, formatOf, loadModel, MAX_BYTES, ModelError, toTriangles } from './loadModel';

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6));
const sizeOf = (g: THREE.BufferGeometry) =>
  g.boundingBox!.getSize(new THREE.Vector3()).toArray().map((n) => Math.round(n * 1000) / 1000);

/** Volume com sinal: positivo quando as faces apontam para fora. */
function volume(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position');
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let total = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    total += a.dot(b.cross(c)) / 6;
  }
  return total;
}

/** GLB mínimo: um triângulo dentro de um nó com escala 3. */
function tinyGlb(): ArrayBuffer {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, scale: [3, 3, 3] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 2, 0] }],
    bufferViews: [{ buffer: 0, byteLength: 36 }],
    buffers: [{ byteLength: 36 }],
  });
  const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4, ' '));
  const total = 12 + 8 + text.length + 8 + 36;
  const out = new ArrayBuffer(total);
  const view = new DataView(out);
  [0x46546c67, 2, total, text.length, 0x4e4f534a].forEach((n, i) => view.setUint32(i * 4, n, true));
  new Uint8Array(out).set(text, 20);
  view.setUint32(20 + text.length, 36, true);
  view.setUint32(24 + text.length, 0x004e4942, true);
  [0, 0, 0, 1, 0, 0, 0, 2, 0].forEach((n, i) => view.setFloat32(28 + text.length + i * 4, n, true));
  return out;
}

describe('loadModel', () => {
  it('lê STL binário e coloca o Z do arquivo para cima', async () => {
    const data = new STLExporter().parse(box(), { binary: true });
    const bytes = new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength).slice();
    const g = await loadModel('Caixa.STL', bytes.buffer);
    expect(sizeOf(g)).toEqual([2, 6, 4]);
    expect(g.getAttribute('position').count).toBe(36);
  });

  it('lê STL em texto', async () => {
    expect(sizeOf(await loadModel('a.stl', encode(new STLExporter().parse(box()))))).toEqual([2, 6, 4]);
  });

  it('lê OBJ', async () => {
    expect(sizeOf(await loadModel('a.obj', encode(new OBJExporter().parse(box()))))).toEqual([2, 4, 6]);
  });

  it('lê GLB aplicando a escala dos nós', async () => {
    expect(sizeOf(await loadModel('a.glb', tinyGlb()))).toEqual([3, 6, 0]);
  });

  it.each([
    ['a.fbx', 'x'],
    ['sem-extensao', 'x'],
    ['a.glb', 'isto não é um glb'],
    ['a.stl', 'lixo'],
    ['a.stl', ''],
    ['a.obj', '# vazio'],
    ['a.obj', 'v 0 0 0\nv nan 0 0\nv 0 1 0\nf 1 2 3'],
  ])('recusa %s com mensagem clara', async (name, text) => {
    await expect(loadModel(name, encode(text))).rejects.toBeInstanceOf(ModelError);
  });
});

it('mantém as faces para fora em malhas espelhadas', () => {
  const mesh = box();
  mesh.scale.x = -1;
  expect(volume(toTriangles(mesh))).toBeCloseTo(48);
});

it('inclui todas as cópias de uma malha repetida', () => {
  const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 4, 6), undefined, 2);
  copies.setMatrixAt(0, new THREE.Matrix4());
  copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(10, 0, 0));
  expect(sizeOf(toTriangles(copies))).toEqual([12, 4, 6]);
});

it('confere formato e tamanho', () => {
  expect(formatOf('meu.modelo.GLB')).toBe('glb');
  expect(() => checkSize(MAX_BYTES)).not.toThrow();
  expect(() => checkSize(MAX_BYTES + 1)).toThrow(ModelError);
});
