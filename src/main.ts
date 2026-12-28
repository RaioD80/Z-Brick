import './style.css';
import * as THREE from 'three';
import { checkSize, formatOf, loadModel, ModelError } from './loadModel';
import { buildPieces, SIZES, sizeName, type Piece } from './pieces';
import { sampleModel } from './sample';
import { Viewer } from './viewer';
import { LAYER_MM, STUD_MM, voxelize, type Voxels } from './voxelize';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = el<HTMLInputElement>('file');
const drop = el('drop');
const status = el('status');
const studs = el<HTMLInputElement>('studs');
const asBricks = el<HTMLInputElement>('as-bricks');

let viewer: Viewer | undefined;
let current: THREE.BufferGeometry | undefined;
let voxels: Voxels | undefined;
let pieces: Piece[] = [];
let resizeTimer = 0;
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
el('as-model').addEventListener('change', draw);
asBricks.addEventListener('change', draw);
studs.addEventListener('input', () => {
  showStuds();
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(convert, 120); // Espera o dedo parar no controle.
});
showStuds();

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
  if (current !== geometry) current?.dispose();
  current = geometry;
  el('name').textContent = name;
  el('triangles').textContent = (geometry.getAttribute('position').count / 3).toLocaleString('pt-BR');
  convert();
  viewer?.recenter();
  el('details').hidden = false;
  el('empty').hidden = true;
}

function rotate(axis: 'x' | 'z'): void {
  if (!current) return;
  if (axis === 'x') current.rotateX(Math.PI / 2);
  else current.rotateZ(Math.PI / 2);
  convert();
}

function convert(): void {
  clearTimeout(resizeTimer);
  if (!current) return;
  voxels = voxelize(current.getAttribute('position').array, studs.valueAsNumber);
  const cm = (count: number, mm: number) =>
    ((count * mm) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  el('size').textContent = `${voxels.nx} × ${voxels.nz} pinos, ${voxels.ny} camadas`;
  el('size-cm').textContent =
    `${cm(voxels.nx, STUD_MM)} × ${cm(voxels.nz, STUD_MM)} × ${cm(voxels.ny, LAYER_MM)} cm`;
  const build = buildPieces(voxels);
  pieces = build.pieces;
  el('pieces').textContent = pieces.length.toLocaleString('pt-BR');
  el('sizes').replaceChildren(
    ...SIZES.map((name) => {
      const item = document.createElement('li');
      const count = document.createElement('strong');
      count.textContent = pieces.filter((piece) => sizeName(piece) === name).length.toLocaleString('pt-BR');
      item.append(count, ` de ${name}`);
      return item;
    }),
  );
  const loose = build.groups - 1;
  el('loose').hidden = loose === 0;
  el('loose').textContent =
    loose === 1 ? '1 parte ainda não encaixa no resto.' : `${loose} partes ainda não encaixam no resto.`;
  draw();
}

function draw(): void {
  if (!current || !voxels) return;
  if (asBricks.checked) viewer?.showBricks(voxels, pieces);
  else viewer?.showModel(current);
}

function showStuds(): void {
  el('studs-value').textContent = `${studs.value} pinos`;
}

function setStatus(message: string, isError = false): void {
  status.textContent = message;
  status.classList.toggle('error', isError);
}
