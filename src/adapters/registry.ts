import { canBeDestination, canBeSource, type PlatformAdapter } from '../core/adapter';
import type { PlatformId } from '../core/pivot';
import { allocine } from './allocine';
import { imdb } from './imdb';
import { letterboxd } from './letterboxd';
import { senscritique } from './senscritique';

/** To add a platform: write its adapter, add it here and declare its origins in core/permissions.ts. */
export const ADAPTERS: readonly PlatformAdapter[] = [allocine, senscritique, letterboxd, imdb];

export function getAdapter(id: PlatformId): PlatformAdapter {
  const a = ADAPTERS.find((x) => x.id === id);
  if (!a) throw new Error(`Plateforme inconnue : ${id}`);
  return a;
}

export const sources = () => ADAPTERS.filter(canBeSource);

/** Possible destinations for a given source (never the source itself). */
export const destinationsFor = (source: PlatformId) => ADAPTERS.filter((a) => canBeDestination(a) && a.id !== source);
