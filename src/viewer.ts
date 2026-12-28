import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { BrickPainter, COLORS, cornerOf, disposeBricks, lights, STUD_HEIGHT } from './bricks';
import type { Piece } from './pieces';
import type { StableModel } from './stability';
import { LAYER } from './voxelize';

const PREVIEW_SIZE = 10;

/** O que destacar com outra cor na prévia. */
export interface Highlights {
  reinforced: boolean;
  fragile: boolean;
}

export class Viewer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ color: COLORS.brick, roughness: 0.55, side: THREE.DoubleSide }),
  );
  private readonly painter = new BrickPainter();
  private bricks: THREE.Group | undefined;
  private grid = new THREE.GridHelper(24, 24, 0x5f8577, 0xa9c0b6);
  /** Tamanho do que está na tela, para a câmera enquadrar. */
  private readonly size = new THREE.Vector3(PREVIEW_SIZE, 0, PREVIEW_SIZE);
  private queued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

    this.scene.add(...lights(), this.grid);
    this.mesh.visible = false;
    this.scene.add(this.mesh);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.minDistance = 4;
    this.controls.maxDistance = 80;
    this.controls.addEventListener('change', () => this.render());

    // O celular pode descartar a imagem 3D em segundo plano; redesenha quando ela volta.
    canvas.addEventListener('webglcontextrestored', () => this.render());
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    this.recenter();
  }

  /** Mostra o modelo original, sem alterar a geometria. `turn` é como a pessoa virou o modelo. */
  showModel(geometry: THREE.BufferGeometry, turn: THREE.Matrix4): void {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());

    if (this.mesh.geometry !== geometry) this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.visible = true;
    this.removeBricks();
    this.setGrid(24, 1);
    this.place(this.mesh, box, turn, PREVIEW_SIZE / Math.max(size.x, size.y, size.z));
  }

  /** Mostra as peças, com os pinos virados junto com o modelo. Cada quadrado do chão passa a valer um pino. */
  showBricks(
    { voxels, pieces, floating, reinforced, fragile }: StableModel, turn: THREE.Matrix4, highlights: Highlights,
  ): void {
    this.removeBricks();
    const loose = new Set(floating.flat());
    const colorOf = (piece: Piece) => {
      if (loose.has(piece)) return COLORS.floating;
      if (highlights.fragile && fragile.has(piece)) return COLORS.fragile;
      if (highlights.reinforced && reinforced.has(piece)) return COLORS.reinforced;
      return COLORS.brick;
    };
    const size = new THREE.Vector3(voxels.nx, voxels.ny * LAYER, voxels.nz);
    const longest = Math.max(...size);
    const scale = PREVIEW_SIZE / longest;
    this.bricks = this.painter.build(voxels, pieces, colorOf);
    this.scene.add(this.bricks);
    this.mesh.visible = false;
    this.setGrid(Math.ceil(longest * 1.2) * 2, scale);
    const corner = cornerOf(voxels);
    const box = new THREE.Box3(corner, size.setY(size.y + STUD_HEIGHT).add(corner));
    // Só anda pinos inteiros, para as peças continuarem alinhadas às linhas do chão.
    this.place(this.bricks, box, turn, scale, (value) => Math.ceil(value - 0.5));
  }

  /** Vira o objeto e o apoia no meio do chão. `box` são os limites dele antes de virar. */
  private place(
    object: THREE.Object3D, box: THREE.Box3, turn: THREE.Matrix4, scale: number, align = (value: number) => value,
  ): void {
    const turned = box.clone().applyMatrix4(turn);
    const center = turned.getCenter(new THREE.Vector3());
    object.quaternion.setFromRotationMatrix(turn);
    object.scale.setScalar(scale);
    object.position.set(-align(center.x), -turned.min.y, -align(center.z)).multiplyScalar(scale);
    this.setSize(turned.getSize(new THREE.Vector3()).multiplyScalar(scale));
  }

  private removeBricks(): void {
    if (!this.bricks) return;
    this.scene.remove(this.bricks);
    disposeBricks(this.bricks);
    this.bricks = undefined;
  }

  private setGrid(cells: number, scale: number): void {
    this.scene.remove(this.grid);
    this.grid.dispose();
    this.grid = new THREE.GridHelper(cells, cells, 0x5f8577, 0xa9c0b6);
    this.grid.scale.setScalar(scale);
    this.scene.add(this.grid);
  }

  /** Acompanha a nova altura sem mudar o ângulo que a pessoa escolheu. */
  private setSize(size: THREE.Vector3): void {
    const move = (size.y - this.size.y) / 2;
    this.size.copy(size);
    this.controls.target.y += move;
    this.camera.position.y += move;
    this.controls.update();
    this.render();
  }

  recenter(): void {
    // Afasta até a esfera em volta do modelo caber no lado mais estreito da tela.
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.min(1, this.camera.aspect);
    const distance = (this.size.length() / 2 / Math.sin(Math.atan(half))) * 1.05;
    this.controls.target.set(0, this.size.y / 2, 0);
    this.camera.position
      .set(0.6, 0.45, 0.85)
      .normalize()
      .multiplyScalar(distance)
      .add(this.controls.target);
    this.controls.update();
    this.render();
  }

  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.renderer.domElement.parentElement!;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  /** Só desenha quando algo muda, para poupar bateria. */
  private render(): void {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.renderer.render(this.scene, this.camera);
    });
  }
}
