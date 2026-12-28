import * as THREE from 'three';
import { sizeName, type Piece } from './pieces';
import { filled, LAYER, type Voxels } from './voxelize';

/** Desenha as peças de montar. Cada pino mede 1. */
export class BrickPainter {
  private readonly studMaterial: THREE.Material;
  private readonly faces = new Map<string, THREE.Material>();

  constructor(private readonly color: number) {
    this.studMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
  }

  /** Só entram as peças que aparecem por fora. */
  build(v: Voxels, pieces: Piece[]): THREE.Group {
    // Deslocamento inteiro: as peças ficam alinhadas às linhas do chão.
    const ox = -Math.floor(v.nx / 2);
    const oz = -Math.floor(v.nz / 2);
    const bodies = new Map<string, Piece[]>();
    const studs: number[] = [];
    for (const piece of pieces) {
      let visible = false;
      for (let z = piece.z; z < piece.z + piece.d; z++) {
        for (let x = piece.x; x < piece.x + piece.w; x++) {
          const { y } = piece;
          const openTop = !filled(v, x, y + 1, z);
          if (openTop) studs.push(x + ox + 0.5, (y + 1) * LAYER + 0.1, z + oz + 0.5);
          visible ||= openTop || !filled(v, x, y - 1, z) || !filled(v, x - 1, y, z) ||
            !filled(v, x + 1, y, z) || !filled(v, x, y, z - 1) || !filled(v, x, y, z + 1);
        }
      }
      if (!visible) continue;
      const key = `${piece.w}x${piece.d}`;
      if (!bodies.has(key)) bodies.set(key, []);
      bodies.get(key)!.push(piece);
    }

    const group = new THREE.Group();
    for (const list of bodies.values()) {
      const { w, d } = list[0];
      const [side, top, front] = [this.face(d, LAYER), this.face(w, d), this.face(w, LAYER)];
      const at = list.flatMap((p) => [p.x + ox + w / 2, (p.y + 0.5) * LAYER, p.z + oz + d / 2]);
      const mesh = instances(new THREE.BoxGeometry(w, LAYER, d), [side, side, top, top, front, front], at);
      mesh.name = sizeName(list[0]);
      group.add(mesh);
    }
    group.add(instances(new THREE.CylinderGeometry(0.3, 0.3, 0.2, 14), this.studMaterial, studs));
    return group;
  }

  /** Face com contorno escuro da mesma grossura em qualquer tamanho de peça. */
  private face(width: number, height: number): THREE.Material {
    const key = `${width}x${height}`;
    let material = this.faces.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        color: this.color, roughness: 0.5, map: outlineTexture(width * 64, height * 64),
      });
      this.faces.set(key, material);
    }
    return material;
  }
}

export function disposeBricks(group: THREE.Group): void {
  for (const child of group.children) {
    if (!(child instanceof THREE.InstancedMesh)) continue;
    child.geometry.dispose();
    child.dispose();
  }
}

function instances(
  geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: number[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length / 3);
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < mesh.count; i++) {
    mesh.setMatrixAt(i, matrix.makeTranslation(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]));
  }
  return mesh;
}

function outlineTexture(width: number, height: number): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#9c6b45';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(2.5, 2.5, canvas.width - 5, canvas.height - 5);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
