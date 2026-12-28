import { buildPieces } from './pieces';
import { stabilize, type StableModel } from './stability';
import { voxelize } from './voxelize';

export interface ConvertRequest {
  /** Triângulos do modelo, 9 números cada. */
  triangles: ArrayLike<number>;
  studs: number;
}

/** Transforma o modelo em peças de montar, já conferidas. */
export function convert({ triangles, studs }: ConvertRequest): StableModel {
  const voxels = voxelize(triangles, studs);
  return stabilize(voxels, buildPieces(voxels).pieces);
}
