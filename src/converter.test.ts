import { beforeEach, expect, it, vi } from 'vitest';
import { Converter } from './converter';
import type { StableModel } from './stability';

/** Faz de conta que é um worker: só responde quando o teste manda. */
class FakeWorker {
  static all: FakeWorker[] = [];
  onmessage?: (event: unknown) => void;
  onerror?: (event: unknown) => void;
  terminated = false;
  constructor() {
    FakeWorker.all.push(this);
  }
  postMessage(): void {}
  terminate(): void {
    this.terminated = true;
  }
}

const request = { triangles: [], studs: 8 };
const answer = {} as StableModel;

beforeEach(() => {
  FakeWorker.all = [];
  vi.stubGlobal('Worker', FakeWorker);
});

it('reaproveita o mesmo worker quando ele está livre', async () => {
  const converter = new Converter();
  for (let i = 0; i < 3; i++) {
    const result = converter.run(request);
    FakeWorker.all[0].onmessage!({ data: answer });
    expect(await result).toBe(answer);
  }
  expect(FakeWorker.all.length).toBe(1);
});

it('abandona o pedido anterior quando chega outro', async () => {
  const converter = new Converter();
  const first = vi.fn();
  void converter.run(request).then(first, first);
  const second = converter.run(request);
  expect(FakeWorker.all.map(({ terminated }) => terminated)).toEqual([true, false]);
  FakeWorker.all[1].onmessage!({ data: answer });
  expect(await second).toBe(answer);
  expect(first).not.toHaveBeenCalled();
});

it('avisa quando falha e funciona de novo no próximo pedido', async () => {
  const converter = new Converter();
  const failed = converter.run(request);
  FakeWorker.all[0].onerror!({});
  await expect(failed).rejects.toThrow('não pôde começar');
  const retry = converter.run(request);
  expect(FakeWorker.all.length).toBe(2);
  FakeWorker.all[1].onmessage!({ data: answer });
  expect(await retry).toBe(answer);
});
