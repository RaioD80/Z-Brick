import './style.css';
import * as THREE from 'three';
import { checkSize, formatOf, loadModel, ModelError } from './loadModel';
import { sampleModel } from './sample';
import { Viewer } from './viewer';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = el<HTMLInputElement>('file');
const drop = el('drop');
const status = el('status');

let viewer: Viewer | undefined;
let current: THREE.BufferGeometry | undefined;
let lastRequest = 0;

try {
  viewer = new Viewer(el<HTMLCanvasElement>('view'));
} catch (error) {
  console.error(error);
  setStatus('Seu navegador não conseguiu abrir a prévia 3D. Tente outro navegador ou aparelho.', true);
  input.disabled = true;
  el<HTMLButtonElement>('sample').disabled = true;
}

input.addEventListener('change', () => {
  const file = input.files?.[0];
  input.value = ''; // Permite escolher o mesmo arquivo de novo.
  if (file) void open(file);
});

// Soltar fora da área não deve fazer o navegador abrir o arquivo.
addEventListener('dragover', (event) => {
  event.preventDefault();
  drop.classList.add('over');
});
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) drop.classList.remove('over');
});
addEventListener('drop', (event) => {
  event.preventDefault();
  drop.classList.remove('over');
  const file = event.dataTransfer?.files[0];
  if (file) void open(file);
});

el('sample').addEventListener('click', () => {
  lastRequest++;
  show('Patinho de exemplo', sampleModel());
  setStatus('');
});
el('rotate-x').addEventListener('click', () => rotate('x'));
el('rotate-z').addEventListener('click', () => rotate('z'));
el('recenter').addEventListener('click', () => viewer?.recenter());

async function open(file: File): Promise<void> {
  if (!viewer) return;
  const request = ++lastRequest;
  setStatus(`Abrindo ${file.name}…`);
  try {
    formatOf(file.name);
    checkSize(file.size);
    const geometry = await loadModel(file.name, await file.arrayBuffer());
    if (request !== lastRequest) return geometry.dispose(); // Outro modelo foi escolhido depois.
    show(file.name, geometry);
    setStatus('');
  } catch (error) {
    if (request !== lastRequest) return;
    console.error(error);
    setStatus(error instanceof ModelError ? error.message : 'Algo deu errado ao abrir o modelo. Tente de novo.', true);
  }
}

function show(name: string, geometry: THREE.BufferGeometry): void {
  current = geometry;
  viewer?.show(geometry);
  el('name').textContent = name;
  el('triangles').textContent = (geometry.getAttribute('position').count / 3).toLocaleString('pt-BR');
  showProportions(geometry);
  el('details').hidden = false;
  el('empty').hidden = true;
}

function rotate(axis: 'x' | 'z'): void {
  if (!current) return;
  if (axis === 'x') current.rotateX(Math.PI / 2);
  else current.rotateZ(Math.PI / 2);
  viewer?.show(current);
  showProportions(current);
}

/** Medidas relativas ao maior lado: os arquivos nem sempre dizem a unidade. */
function showProportions(geometry: THREE.BufferGeometry): void {
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const largest = Math.max(size.x, size.y, size.z);
  el('size').textContent = size
    .toArray()
    .map((side) => `${Math.round((side / largest) * 100)}%`)
    .join(' × ');
}

function setStatus(message: string, isError = false): void {
  status.textContent = message;
  status.classList.toggle('error', isError);
}
