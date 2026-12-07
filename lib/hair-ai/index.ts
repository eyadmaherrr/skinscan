import { hairCvEngine } from './engine';
import type { HairAnalysisEngine } from './types';

/**
 * The engine SkinScan's Hair Analysis uses. To swap in a validated model,
 * implement HairAnalysisEngine (lib/hair-ai/types.ts) and return it here;
 * nothing else changes (images, review, reports store whatever the engine
 * returns, with its id and version).
 */
export function currentHairEngine(): HairAnalysisEngine {
  return hairCvEngine;
}

export type * from './types';
