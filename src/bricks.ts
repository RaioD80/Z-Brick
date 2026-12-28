import * as THREE from 'three';
import { sizeName, type Piece } from './pieces';
import { filled, LAYER, type Voxels } from './voxelize';

export const COLORS = {
  brick: 0xf2b632,
  reinforced: 0x2f7fd8,
  fragile: 0x8e3fc4,
  floating: 0xd8402f,
};

/** Quanto o pino sobe acima da peça. */
export const STUD_HEIGHT = 0.2;

export function lights(): THREE.Light[] {
  const sun = new THREE.DirectionalLight(0xffffff, 2.4);
  sun.position.set(8, 16, 12);
  return [new THREE.HemisphereLight(0xffffff, 0x8aa39a, 1.8), sun];
}

/** Onde fica o canto da grade. É um deslocamento inteiro: as peças ficam alinhadas às linhas do chão. */
export const cornerOf = ({ nx, nz }: Voxels) => new THREE.Vector3(-Math.floor(nx / 2), 0, -Math.floor(nz / 2));

/** Desenha as peças de montar. Cada pino mede 1. */
export class BrickPainter {
  /** Os materiais são brancos: a cor vem de cada peça. */
  private readonly studMaterial = new THREE.MeshStandardMaterial({ roughness: 0.5 });
  private readonly faces = new Map<string, THREE.Material>();

  /** Só entram as peças que aparecem por fora. */
  build(v: Voxels, pieces: Piece[], colorOf: (piece: Piece) => number): THREE.Group {
    const { x: ox, z: oz } = cornerOf(v);
    const bodies = new Map<string, Piece[]>();
    const studs: number[] = [];
    const studColors: number[] = [];
    for (const piece of pieces) {
      let visible = false;
      for (let z = piece.z; z < piece.z + piece.d; z++) {
        for (let x = piece.x; x < piece.x + piece.w; x++) {
          const { y } = piece;
          const openTop = !filled(v, x, y + 1, z);
          if (openTop) {
            studs.push(x + ox + 0.5, (y + 1) * LAYER + STUD_HEIGHT / 2, z + oz + 0.5);
            studColors.push(colorOf(piece));
          }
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
      const mesh = instances(new THREE.BoxGeometry(w, LAYER, d), [side, side, top, top, front, front], at, list.map(colorOf));
      mesh.name = sizeName(list[0]);
      group.add(mesh);
    }
    group.add(instances(new THREE.CylinderGeometry(0.3, 0.3, STUD_HEIGHT, 14), this.studMaterial, studs, studColors));
    return group;
  }

  /** Face com contorno escuro da mesma grossura em qualquer tamanho de peça. */
  private face(width: number, height: number): THREE.Material {
    const key = `${width}x${height}`;
    let material = this.faces.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ roughness: 0.5, map: outlineTexture(width * 64, height * 64) });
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
  geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], at: number[], colors: number[],
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, at.length / 3);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  for (let i = 0; i < mesh.count; i++) {
    mesh.setMatrixAt(i, matrix.makeTranslation(at[i * 3], at[i * 3 + 1], at[i * 3 + 2]));
    mesh.setColorAt(i, color.setHex(colors[i]));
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
