import { describe, expect, it } from 'vitest';
import type { Candidate, WorkQuery } from '../adapter';
import { msg } from '../i18n';
import type { PivotWork } from '../pivot';
import { normalizeTitle, titleSimilarity } from './normalize';
import { decideMatch, scoreCandidate } from './score';

function cand(id: string, w: Partial<PivotWork> & { title: string }): Candidate {
  return {
    ref: { platform: 'senscritique', id },
    work: { kind: 'movie', externalIds: {}, refs: [{ platform: 'senscritique', id }], ...w },
  };
}

const q = (w: Partial<WorkQuery> & { title: string }): WorkQuery => ({ externalIds: {}, ...w });

describe('normalizeTitle', () => {
  it('ignores accents, case, punctuation and leading article', () => {
    expect(normalizeTitle("L'Étrange Noël de Monsieur Jack")).toBe('etrange noel de monsieur jack');
    expect(normalizeTitle('Les Misérables')).toBe('miserables');
    expect(normalizeTitle('The Hate U Give – La Haine qu’on donne')).toBe('hate u give la haine qu on donne');
    expect(normalizeTitle('Fast & Furious')).toBe(normalizeTitle('Fast and Furious'));
    expect(normalizeTitle('Œdipe roi')).toBe('oedipe roi');
  });
});

describe('titleSimilarity', () => {
  it('is 1 for two equivalent forms and drops with differences', () => {
    expect(titleSimilarity('La Haine', 'la haine')).toBe(1);
    expect(titleSimilarity('Le Fabuleux Destin d’Amélie Poulain', 'Le fabuleux destin d’Amelie Poulain')).toBe(1);
    expect(titleSimilarity('La Haine', 'Marqué par la haine')).toBeLessThan(0.8);
    expect(titleSimilarity('La Haine', 'Matrix')).toBeLessThan(0.2);
  });
});

describe('decideMatch', () => {
  // Data seen on 2026-11-03 on AlloCiné (source) and SensCritique (candidates).
  const laHaine = q({ title: 'La Haine', year: 1995, directors: ['Mathieu Kassovitz'], runtimeMinutes: 95 });
  const scCandidates = [
    cand('472094', { title: 'La Haine', year: 1995, directors: ['Mathieu Kassovitz'], runtimeMinutes: 98 }),
    cand('27658769', { title: 'The Hate U Give – La Haine qu’on donne', originalTitle: 'The Hate U Give', year: 2018 }),
    cand('462757', { title: 'Marqué par la haine', originalTitle: 'Somebody Up There Likes Me', year: 1956 }),
  ];

  it('rates an identical film "sure" despite a 3-minute runtime gap', () => {
    const d = decideMatch(laHaine, scCandidates);
    expect(d.confidence).toBe('sure');
    expect(d.best?.candidate.ref.id).toBe('472094');
    expect(d.ranked).toHaveLength(1); // the other two are ruled out by the year
  });

  it('finds a film by its original title', () => {
    const d = decideMatch(q({ title: 'À l’ombre de la haine', originalTitle: "Monster's Ball", year: 2002 }), [
      cand('374841', { title: "À l'ombre de la haine", originalTitle: "Monster's Ball", year: 2001 }),
    ]);
    expect(d.best?.candidate.ref.id).toBe('374841');
    expect(d.confidence).toBe('review'); // year off by 1 and no other clue
  });

  it('rates "sure" at ±1 year when the director confirms', () => {
    const d = decideMatch(
      q({ title: 'À l’ombre de la haine', originalTitle: "Monster's Ball", year: 2002, directors: ['Marc Forster'] }),
      [cand('374841', { title: "À l'ombre de la haine", year: 2001, directors: ['Marc Forster'] })],
    );
    expect(d.confidence).toBe('sure');
  });

  it('does not rate "sure" a remake released the same year as a namesake', () => {
    const d = decideMatch(q({ title: 'Suspiria', year: 2018 }), [
      cand('1', { title: 'Suspiria', year: 2018, directors: ['Luca Guadagnino'] }),
      cand('2', { title: 'Suspiria', year: 1977, directors: ['Dario Argento'] }),
    ]);
    expect(d.best?.candidate.ref.id).toBe('1');
    expect(d.ranked).toHaveLength(1);
  });

  it('asks for a check when two candidates are too close', () => {
    const d = decideMatch(q({ title: 'Les Misérables', year: 2019 }), [
      cand('a', { title: 'Les Misérables', year: 2019 }),
      cand('b', { title: 'Les Misérables', year: 2019 }),
    ]);
    expect(d.confidence).toBe('review');
    expect(d.reason).toEqual(msg('match.multipleClose'));
  });

  it('never reaches "sure" without a year', () => {
    const d = decideMatch(q({ title: 'La Haine' }), [cand('472094', { title: 'La Haine', year: 1995 })]);
    expect(d.confidence).toBe('review');
  });

  it('penalizes a different director', () => {
    const same = scoreCandidate(laHaine, cand('x', { title: 'La Haine', year: 1995, directors: ['Mathieu Kassovitz'] }))!;
    const other = scoreCandidate(laHaine, cand('y', { title: 'La Haine', year: 1995, directors: ['Quelqu’un d’autre'] }))!;
    expect(other.score).toBeLessThan(0.85);
    expect(same.score).toBeGreaterThan(other.score);
  });

  it('does not let the year make up for an unrelated title', () => {
    const d = decideMatch(q({ title: 'La Haine', year: 1995, runtimeMinutes: 95 }), [
      cand('z', { title: 'Toy Story', year: 1995, runtimeMinutes: 95 }),
    ]);
    expect(d.confidence).toBe('not_found');
  });

  it('trusts a shared external ID and rules out a conflicting one', () => {
    const query = q({ title: 'Hate', externalIds: { imdb: 'tt0113247' } });
    const d = decideMatch(query, [
      cand('ok', { title: 'La Haine', externalIds: { imdb: 'tt0113247' } }),
      cand('ko', { title: 'Hate', year: 1995, externalIds: { imdb: 'tt9999999' } }),
    ]);
    expect(d).toMatchObject({ confidence: 'sure', reason: msg('match.externalId') });
    expect(d.ranked.map((r) => r.candidate.ref.id)).toEqual(['ok']);
  });

  it('returns "not found" without candidates', () => {
    expect(decideMatch(laHaine, [])).toMatchObject({ confidence: 'not_found', reason: msg('match.noCandidate') });
  });
});
