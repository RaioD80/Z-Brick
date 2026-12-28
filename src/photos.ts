import * as THREE from 'three';
import { BrickPainter, cornerOf, disposeBricks, lights, STUD_HEIGHT } from './bricks';
import type { Photo } from './manual';
import type { Piece } from './pieces';
import { LAYER } from './voxelize';

const PIXELS_PER_MM = 8;
/** Limite de aproximação, em milímetros por pino: sem ele, as primeiras camadas sairiam enormes. */
const MAX_STUD_MM = 10;

/** De onde a câmera olha: da frente, um pouco à direita e de cima. */
const VIEW = new THREE.Vector3(0.6, 0.65, 0.85).normalize();
const RIGHT = new THREE.Vector3(0, 1, 0).cross(VIEW).normalize();
const UP = VIEW.clone().cross(RIGHT);

/** Fotografa as peças fora da tela, para o manual. */
export class PhotoStudio {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true });
  private readonly scene = new THREE.Scene().add(...lights());
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);
  private readonly painter = new BrickPainter();

  constructor() {
    this.renderer.setClearColor(0xffffff);
    this.camera.position.copy(VIEW);
    this.camera.lookAt(0, 0, 0);
  }

  /** Devolve uma imagem JPEG no formato "data:". */
  take({ voxels, pieces, colorOf, width, height }: Photo): string {
    this.renderer.setSize(width * PIXELS_PER_MM, height * PIXELS_PER_MM, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.placeCamera(pieces, height);
    this.camera.position.add(cornerOf(voxels));

    const bricks = this.painter.build(voxels, pieces, colorOf);
    this.scene.add(bricks);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(bricks);
    disposeBricks(bricks);
    // Sem esta conferência, o manual sairia com fotos em branco.
    if (this.renderer.getContext().isContextLost()) throw new Error('O navegador fechou a tela 3D das fotos.');
    return this.renderer.domElement.toDataURL('image/jpeg', 0.85);
  }

  /** Libera a placa de vídeo: o navegador só permite poucas telas 3D ao mesmo tempo. */
  close(): void {
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }

  /** Chega o mais perto possível sem cortar nenhuma peça. */
  private placeCamera(pieces: Piece[], height: number): void {
    const { camera } = this;
    const tall = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.97; // Deixa uma margem fina.
    const wide = tall * camera.aspect;
    // Quanto cada lado da foto precisa alcançar para que todos os cantos apareçam.
    let [right, left, up, down] = [-Infinity, -Infinity, -Infinity, -Infinity];
    const corner = new THREE.Vector3();
    for (const { x, y, z, w, d } of pieces) {
      for (const cx of [x, x + w]) {
        for (const cy of [y * LAYER, (y + 1) * LAYER + STUD_HEIGHT]) {
          for (const cz of [z, z + d]) {
            const depth = corner.set(cx, cy, cz).dot(VIEW);
            const [across, along] = [corner.dot(RIGHT), corner.dot(UP)];
            right = Math.max(right, depth * wide + across);
            left = Math.max(left, depth * wide - across);
            up = Math.max(up, depth * tall + along);
            down = Math.max(down, depth * tall - along);
          }
        }
      }
    }
    const distance = Math.max((right + left) / (2 * wide), (up + down) / (2 * tall), height / (2 * tall * MAX_STUD_MM));
    camera.position
      .copy(VIEW).multiplyScalar(distance)
      .addScaledVector(RIGHT, (right - left) / 2)
      .addScaledVector(UP, (up - down) / 2);
  }
}
