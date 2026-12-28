import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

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
  private queued = false;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));

    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(8, 16, 12);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8aa39a, 1.8), sun);
    this.scene.add(new THREE.GridHelper(24, 24, 0x5f8577, 0xa9c0b6));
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

  /** Mostra o modelo apoiado no chão. A geometria original não é alterada. */
  show(geometry: THREE.BufferGeometry): void {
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
    this.recenter();
  }

  recenter(): void {
    let height = 0;
    if (this.mesh.visible) {
      const box = this.mesh.geometry.boundingBox!;
      height = (box.max.y - box.min.y) * this.mesh.scale.y;
    }
    // Em telas estreitas a câmera precisa se afastar para caber na largura.
    const distance = 21 / Math.min(1, this.camera.aspect);
    this.controls.target.set(0, height / 2, 0);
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
