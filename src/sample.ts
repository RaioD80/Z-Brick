import * as THREE from 'three';
import { toTriangles } from './loadModel';

/** Um patinho feito de formas simples, para testar sem ter um arquivo. */
export function sampleModel(): THREE.BufferGeometry {
  const duck = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, position: number[], scale = [1, 1, 1], rotation = [0, 0, 0]) => {
    const mesh = new THREE.Mesh(geometry);
    mesh.position.fromArray(position);
    mesh.scale.fromArray(scale);
    mesh.rotation.set(rotation[0], rotation[1], rotation[2]);
    duck.add(mesh);
  };
  add(new THREE.SphereGeometry(1, 40, 28), [0, 0.9, 0], [1, 0.9, 1.4]);
  add(new THREE.SphereGeometry(0.72, 36, 24), [0, 2.2, 0.75]);
  add(new THREE.ConeGeometry(0.34, 0.75, 24), [0, 2.1, 1.65], [1.3, 1, 0.6], [Math.PI / 2, 0, 0]);
  add(new THREE.ConeGeometry(0.5, 1.1, 24), [0, 1.45, -1.35], [1.2, 1, 0.7], [-0.8, 0, 0]);
  add(new THREE.SphereGeometry(0.6, 28, 20), [0.85, 1, -0.1], [0.45, 0.75, 1.3]);
  add(new THREE.SphereGeometry(0.6, 28, 20), [-0.85, 1, -0.1], [0.45, 0.75, 1.3]);
  return toTriangles(duck);
}
