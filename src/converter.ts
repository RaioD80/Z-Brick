import type { ConvertRequest } from './convert';
import type { StableModel } from './stability';

/** Converte em segundo plano, para a página não travar. Só o último pedido vale. */
export class Converter {
  private worker: Worker | undefined;
  private busy = false;

  /** Se outro pedido chegar antes do fim, este é abandonado e nunca responde. */
  run(request: ConvertRequest): Promise<StableModel> {
    if (this.busy) this.stop();
    const worker = (this.worker ??= new Worker(new URL('./convert.worker.ts', import.meta.url), { type: 'module' }));
    this.busy = true;
    return new Promise((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<StableModel>) => {
        this.busy = false;
        resolve(data);
      };
      worker.onerror = (event) => {
        this.stop();
        reject(new Error(event.message || 'A conversão não pôde começar.'));
      };
      worker.postMessage(request);
    });
  }

  private stop(): void {
    this.worker?.terminate();
    this.worker = undefined;
    this.busy = false;
  }
}
