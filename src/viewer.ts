import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { buildBricks, disposeBricks, outlineTexture } from './bricks';
import { LAYER, type Voxels } from './voxelize';

const PREVIEW_SIZE = 10;

export class Viewer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly mesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.55, side: THREE.DoubleSide }),
  );
  private readonly brickMaterial = new THREE.MeshStandardMaterial({
    color: 0xf2b632, roughness: 0.5, map: outlineTexture(),
  });
  private readonly studMaterial = new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.5 });
  private bricks: THREE.Group | undefined;
  private grid = new THREE.GridHelper(24, 24, 0x5f8577, 0xa9c0b6);
  private height = 0;
  private queued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(8, 16, 12);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8aa39a, 1.8), sun);
    this.scene.add(this.grid);
    this.mesh.visible = false;
    this.scene.add(this.mesh);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.minDistance = 4;
    this.controls.maxDistance = 80;
    this.controls.addEventListener('change', () => this.render());

    new ResizeObserver(() => this.resize()).observe(canvas.parentElement!);
    this.resize();
    this.recenter();
  }

  /** Mostra o modelo original apoiado no chão, sem alterar a geometria. */
  showModel(geometry: THREE.BufferGeometry): void {
    geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const scale = PREVIEW_SIZE / Math.max(size.x, size.y, size.z);

    if (this.mesh.geometry !== geometry) this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.scale.setScalar(scale);
    this.mesh.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    this.mesh.visible = true;
    this.removeBricks();
    this.setGrid(24, 1);
    this.setHeight(size.y * scale);
  }

  /** Mostra os blocos. Cada quadrado do chão passa a valer um pino. */
  showBricks(voxels: Voxels): void {
    this.removeBricks();
    const longest = Math.max(voxels.nx, voxels.ny * LAYER, voxels.nz);
    const scale = PREVIEW_SIZE / longest;
    this.bricks = buildBricks(voxels, this.brickMaterial, this.studMaterial);
    this.bricks.scale.setScalar(scale);
    this.scene.add(this.bricks);
    this.mesh.visible = false;
    this.setGrid(Math.ceil(longest * 1.2) * 2, scale);
    this.setHeight(voxels.ny * LAYER * scale);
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
  private setHeight(height: number): void {
    const move = (height - this.height) / 2;
    this.height = height;
    this.controls.target.y += move;
    this.camera.position.y += move;
    this.controls.update();
    this.render();
  }

  recenter(): void {
    // Em telas estreitas a câmera precisa se afastar para caber na largura.
    const distance = 21 / Math.min(1, this.camera.aspect);
    this.controls.target.set(0, this.height / 2, 0);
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
