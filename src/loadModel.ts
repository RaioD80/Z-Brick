import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';

export const MAX_BYTES = 50 * 1024 * 1024;
export const MAX_TRIANGLES = 2_000_000;

/** Erro com mensagem pronta para mostrar à pessoa. */
export class ModelError extends Error {}

export type Format = 'stl' | 'obj' | 'glb';

export function formatOf(fileName: string): Format {
  const ext = fileName.toLowerCase().split('.').pop();
  if (ext === 'stl' || ext === 'obj' || ext === 'glb') return ext;
  throw new ModelError('Esse formato ainda não é aceito. Use um arquivo STL, OBJ ou GLB.');
}

export function checkSize(bytes: number): void {
  if (bytes > MAX_BYTES) {
    throw new ModelError('O arquivo passa de 50 MB. Reduza a quantidade de detalhes do modelo e tente de novo.');
  }
}

/** Lê o arquivo e devolve só os triângulos, em uma única geometria com Y para cima. */
export async function loadModel(fileName: string, data: ArrayBuffer): Promise<THREE.BufferGeometry> {
  const format = formatOf(fileName);
  checkSize(data.byteLength);

  let object: THREE.Object3D;
  try {
    object = await parse(format, data);
  } catch (cause) {
    throw new ModelError(
      'Não consegui ler esse arquivo. Ele pode estar incompleto ou usar uma compressão que ainda não é aceita.',
      { cause },
    );
  }
  return toTriangles(object);
}

async function parse(format: Format, data: ArrayBuffer): Promise<THREE.Object3D> {
  if (format === 'stl') {
    const mesh = new THREE.Mesh(new STLLoader().parse(data));
    mesh.rotation.x = -Math.PI / 2; // STL costuma vir com Z para cima.
    return mesh;
  }
  if (format === 'obj') return new OBJLoader().parse(new TextDecoder().decode(data));
  return (await new GLTFLoader().parseAsync(data, '')).scene;
}

/** Junta todas as malhas, já com posição, rotação e escala aplicadas. */
export function toTriangles(root: THREE.Object3D): THREE.BufferGeometry {
  root.updateMatrixWorld(true);
  const parts: { mesh: THREE.Mesh; matrix: THREE.Matrix4 }[] = [];
  let corners = 0;
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const position = node.geometry.getAttribute('position');
    if (!position) return;
    if (node instanceof THREE.InstancedMesh) {
      // Uma malha repetida várias vezes, cada cópia na sua posição.
      for (let i = 0; i < node.count; i++) {
        const matrix = new THREE.Matrix4();
        node.getMatrixAt(i, matrix);
        parts.push({ mesh: node, matrix: matrix.premultiply(node.matrixWorld) });
      }
      corners += cornerCount(node.geometry) * node.count;
      return;
    }
    parts.push({ mesh: node, matrix: node.matrixWorld });
    corners += cornerCount(node.geometry);
  });

  if (corners === 0) throw new ModelError('Esse arquivo não tem nenhuma superfície 3D.');
  if (corners / 3 > MAX_TRIANGLES) {
    throw new ModelError('O modelo tem mais de 2 milhões de triângulos. Simplifique-o e tente de novo.');
  }

  const out = new Float32Array(corners * 3);
  const v = new THREE.Vector3();
  let offset = 0;
  for (const { mesh, matrix } of parts) {
    const index = mesh.geometry.getIndex();
    const count = cornerCount(mesh.geometry);
    // Escala negativa espelha a malha e viraria as faces para dentro.
    const mirrored = matrix.determinant() < 0;
    for (let i = 0; i < count; i++) {
      const corner = mirrored && i % 3 !== 0 ? (i % 3 === 1 ? i + 1 : i - 1) : i;
      // getVertexPosition também aplica a pose de personagens com esqueleto.
      mesh.getVertexPosition(index ? index.getX(corner) : corner, v).applyMatrix4(matrix);
      v.toArray(out, offset);
      offset += 3;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(out, 3));
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const largest = Math.max(size.x, size.y, size.z);
  if (!Number.isFinite(largest) || largest <= 0 || out.some(Number.isNaN)) {
    geometry.dispose();
    throw new ModelError('As medidas desse modelo são inválidas. Exporte o arquivo de novo e tente outra vez.');
  }
  geometry.computeVertexNormals();
  return geometry;
}

function cornerCount(geometry: THREE.BufferGeometry): number {
  const total = geometry.getIndex()?.count ?? geometry.getAttribute('position').count;
  return total - (total % 3);
}
