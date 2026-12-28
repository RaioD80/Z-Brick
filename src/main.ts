import './style.css';
import * as THREE from 'three';
import { Converter } from './converter';
import { checkSize, formatOf, loadModel, ModelError } from './loadModel';
import { countBySize } from './pieces';
import { reinforcementLabel, sizeInCm, stabilityChecks } from './report';
import { sampleModel } from './sample';
import type { StableModel } from './stability';
import { Viewer } from './viewer';

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = el<HTMLInputElement>('file');
const drop = el('drop');
const status = el('status');
const studs = el<HTMLInputElement>('studs');
const asBricks = el<HTMLInputElement>('as-bricks');
const showReinforced = el<HTMLInputElement>('show-reinforced');
const showFragile = el<HTMLInputElement>('show-fragile');

interface Source {
  name: string;
  geometry: THREE.BufferGeometry;
  /** Como a pessoa virou o modelo na tela. Os pinos giram junto, sem mexer na montagem. */
  turn: THREE.Matrix4;
}

const converter = new Converter();
let viewer: Viewer | undefined;
let current: Source | undefined;
/** O que está na tela: só muda quando a conversão termina. */
let shown: Source | undefined;
let model: StableModel | undefined;
let resizeTimer = 0;
let busyTimer = 0;
let lastRequest = 0;
let manualUrl = '';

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
el('turn-x').addEventListener('click', () => turn(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
el('turn-z').addEventListener('click', () => turn(new THREE.Matrix4().makeRotationZ(Math.PI / 2)));
el('rebuild').addEventListener('click', rebuild);
el('recenter').addEventListener('click', () => viewer?.recenter());
el('as-model').addEventListener('change', draw);
asBricks.addEventListener('change', draw);
showReinforced.addEventListener('change', draw);
showFragile.addEventListener('change', draw);
studs.addEventListener('input', () => {
  showStuds();
  clearTimeout(resizeTimer);
  resizeTimer = window.setTimeout(update, 120); // Espera o dedo parar no controle.
});
el('manual').addEventListener('click', () => void downloadManual());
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
  current?.geometry.dispose();
  current = { name, geometry, turn: new THREE.Matrix4() };
  el('empty').hidden = true;
  showTurn();
  void update();
}

/** Vira o modelo um quarto de volta na tela, com pinos e tudo. */
function turn(quarter: THREE.Matrix4): void {
  if (!current) return;
  const { elements } = current.turn.premultiply(quarter);
  elements.forEach((value, i) => (elements[i] = Math.round(value))); // Só há zeros e uns: tira a sobra das contas.
  showTurn();
  draw();
}

/** Refaz a montagem na posição da tela, com os pinos para cima. */
function rebuild(): void {
  if (!current) return;
  current.geometry.applyMatrix4(current.turn);
  current.turn.identity();
  showTurn();
  if (!asBricks.checked) draw();
  void update();
}

/** Refaz os tijolinhos. Se for chamada de novo antes do fim, só a última chamada continua. */
async function update(): Promise<void> {
  clearTimeout(resizeTimer);
  clearTimeout(busyTimer);
  if (!current) return;
  const source = current;
  busyTimer = window.setTimeout(() => (el('busy').hidden = false), 300);
  try {
    const triangles = source.geometry.getAttribute('position').array;
    model = await converter.run({ triangles, studs: studs.valueAsNumber });
  } catch (error) {
    console.error(error);
    setStatus('Não deu para montar os tijolinhos. Confira sua internet e tente de novo.', true);
    return;
  } finally {
    clearTimeout(busyTimer);
    el('busy').hidden = true;
  }
  showDetails(source, model);
  el('manual-status').textContent = '';
  draw();
  if (shown !== source) viewer?.recenter();
  shown = source;
}

function showDetails({ name, geometry }: Source, stable: StableModel): void {
  const { voxels, pieces, reinforced, fragile } = stable;
  el('name').textContent = name;
  el('triangles').textContent = (geometry.getAttribute('position').count / 3).toLocaleString('pt-BR');
  el('size').textContent = `${voxels.nx} × ${voxels.nz} pinos, ${voxels.ny} camadas`;
  el('size-cm').textContent = sizeInCm(voxels);
  el('pieces').textContent = pieces.length.toLocaleString('pt-BR');
  el('sizes').replaceChildren(
    ...countBySize(pieces).map(({ size, count }) => {
      const item = document.createElement('li');
      const total = document.createElement('strong');
      total.textContent = count.toLocaleString('pt-BR');
      item.append(total, ` de ${size}`);
      return item;
    }),
  );
  el('checks').replaceChildren(
    ...stabilityChecks(stable).map(({ level, text }) => {
      const item = document.createElement('li');
      item.className = level;
      item.textContent = text;
      return item;
    }),
  );
  el('fragile').hidden = fragile.size === 0;
  el('reinforced').hidden = reinforced.size === 0;
  el('reinforced-label').textContent = reinforcementLabel(reinforced.size);
  el('details').hidden = false;
}

/** Gera o PDF página por página, sem travar a tela. */
async function downloadManual(): Promise<void> {
  if (!shown || !model) return;
  const { name } = shown;
  const chosen = model;
  const button = el<HTMLButtonElement>('manual');
  const progress = el('manual-status');
  button.disabled = true;
  progress.textContent = 'Preparando o manual…';
  try {
    // Só quem pede o manual baixa o gerador de PDF.
    const [{ createManual, manualFileName }, { PhotoStudio }] = await Promise.all([import('./manual'), import('./photos')]);
    const studio = new PhotoStudio();
    try {
      const manual = await createManual({
        name,
        model: chosen,
        takePhoto: (photo) => studio.take(photo),
        onPage: async (done, total) => {
          if (model !== chosen) throw new ModelChanged();
          progress.textContent = `Desenhando a página ${done} de ${total}…`;
          await new Promise((resolve) => setTimeout(resolve));
        },
      });
      URL.revokeObjectURL(manualUrl);
      manualUrl = URL.createObjectURL(manual.output('blob'));
      const link = document.createElement('a');
      link.href = manualUrl;
      link.download = manualFileName(name);
      link.textContent = 'baixe por aqui';
      progress.replaceChildren('Manual pronto. Se o download não começou, ', link, '.');
      link.click();
    } finally {
      studio.close();
    }
  } catch (error) {
    if (error instanceof ModelChanged) {
      progress.textContent = 'O modelo mudou. Peça o manual de novo.';
    } else {
      console.error(error);
      progress.textContent = 'Não deu para gerar o manual. Confira sua internet, recarregue a página e tente de novo.';
    }
  } finally {
    button.disabled = false;
  }
}

class ModelChanged extends Error {}

function draw(): void {
  if (!current || !model) return;
  const { geometry, turn } = current;
  if (asBricks.checked) viewer?.showBricks(model, turn, { reinforced: showReinforced.checked, fragile: showFragile.checked });
  else viewer?.showModel(geometry, turn);
}

/** Só oferece refazer a montagem quando o modelo está virado. */
function showTurn(): void {
  const upright = !current || current.turn.equals(new THREE.Matrix4());
  el('rebuild').hidden = upright;
  el('turn-hint').textContent = upright
    ? 'O modelo veio deitado? Gire até ele ficar de pé.'
    : 'Ele fica de pé assim? Então refaça a montagem, para os pinos apontarem para cima.';
}

function showStuds(): void {
  el('studs-value').textContent = `até ${studs.value} pinos`; // Uma ponta fina demais pode ficar de fora.
}

function setStatus(message: string, isError = false): void {
  status.textContent = message;
  status.classList.toggle('error', isError);
}
