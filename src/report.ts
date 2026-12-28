import type { StableModel } from './stability';

export interface Check {
  level: 'ok' | 'warning' | 'problem';
  text: string;
}

/** Traduz a análise de estabilidade em frases para a pessoa que vai montar. */
export function stabilityChecks({ floating, standing, weakSpots, balance }: StableModel): Check[] {
  return [attachment(floating.length, standing), firmness(weakSpots), standingUp(standing, balance)];
}

function attachment(floating: number, standing: number): Check {
  if (floating > 0) {
    const what =
      floating === 1
        ? '1 parte flutua, longe do resto. Ela está em vermelho na prévia.'
        : `${floating.toLocaleString('pt-BR')} partes flutuam, longe do resto. Elas estão em vermelho na prévia.`;
    return { level: 'problem', text: `${what} Mudar o tamanho às vezes fecha o vão.` };
  }
  const parts = standing === 1 ? '' : `, em ${standing.toLocaleString('pt-BR')} partes separadas`;
  return { level: 'ok', text: `Todas as peças ficam presas${parts}.` };
}

function firmness(weakSpots: number): Check {
  if (weakSpots === 0) return { level: 'ok', text: 'Nenhuma parte grande depende de um pino só.' };
  const what =
    weakSpots === 1
      ? '1 ponto frágil: um pino só segura uma parte inteira.'
      : `${weakSpots.toLocaleString('pt-BR')} pontos frágeis: em cada um, um pino só segura uma parte inteira.`;
  return { level: 'warning', text: `${what} Cole ali ou monte com cuidado.` };
}

function standingUp(standing: number, balance: StableModel['balance']): Check {
  const who = standing === 1 ? 'O modelo' : 'Uma das partes';
  switch (balance) {
    case 'falls':
      return {
        level: 'problem',
        text: `${who} não para em pé: o peso fica fora do apoio. Monte sobre uma placa de base ou gire o modelo.`,
      };
    case 'wobbly':
      return { level: 'warning', text: `${who} para em pé, mas cai fácil. Uma placa de base deixa firme.` };
    case 'firm':
      return { level: 'ok', text: standing === 1 ? 'O modelo para em pé sozinho.' : 'Todas as partes param em pé.' };
  }
}

export function reinforcementLabel(count: number): string {
  return count === 1 ? 'Destacar em azul a peça de reforço' : `Destacar em azul as ${count.toLocaleString('pt-BR')} peças de reforço`;
}
