import * as THREE from 'three';
import { filled, LAYER, type Voxels } from './voxelize';

/** Desenha só os blocos que aparecem por fora. Cada pino mede 1. */
export function buildBricks(v: Voxels, material: THREE.Material, studMaterial: THREE.Material): THREE.Group {
  const bodies: number[] = [];
  const studs: number[] = [];
  for (let y = 0; y < v.ny; y++) {
    for (let z = 0; z < v.nz; z++) {
      for (let x = 0; x < v.nx; x++) {
        if (!filled(v, x, y, z)) continue;
        const openTop = !filled(v, x, y + 1, z);
        if (openTop) studs.push(x, y, z);
        if (
          openTop || !filled(v, x, y - 1, z) || !filled(v, x - 1, y, z) ||
          !filled(v, x + 1, y, z) || !filled(v, x, y, z - 1) || !filled(v, x, y, z + 1)
        ) bodies.push(x, y, z);
      }
    }
  }
  // Deslocamento inteiro: os blocos ficam alinhados às linhas do chão.
  const ox = 0.5 - Math.floor(v.nx / 2);
  const oz = 0.5 - Math.floor(v.nz / 2);
  const group = new THREE.Group();
  group.add(
    instances(new THREE.BoxGeometry(1, LAYER, 1), material, bodies, ox, LAYER / 2, oz),
    instances(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 14), studMaterial, studs, ox, LAYER + 0.1, oz),
  );
  return group;
}

export function disposeBricks(group: THREE.Group): void {
  for (const child of group.children) {
    if (!(child instanceof THREE.InstancedMesh)) continue;
    child.geometry.dispose();
    child.dispose();
  }
}

function instances(
  geometry: THREE.BufferGeometry, material: THREE.Material, at: number[], ox: number, oy: number, oz: number,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length / 3);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    matrix.makeTranslation(at[i * 3] + ox, at[i * 3 + 1] * LAYER + oy, at[i * 3 + 2] + oz);
    mesh.setMatrixAt(i, matrix);
  }
  return mesh;
}

/** Contorno escuro em cada face, para dar para contar os blocos. */
export function outlineTexture(): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#b98a63';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(2, 2, 60, 60);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
