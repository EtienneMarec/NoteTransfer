import { describe, expect, it } from 'vitest';
import { ADAPTERS } from '../adapters/registry';
import { buildBackup, buildReport } from './export';
import { catalogEntry, defaultLang, errorMsg, LANGS, LocalizedError, MESSAGE_KEYS, msg, raw, render, type Localized } from './i18n';
import type { JobRow, TransferJob } from './job/types';
import { SCALES } from './scales';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('message catalog', () => {
  it.each(MESSAGE_KEYS)('%s exists in both languages, with the same parameters', (key) => {
    const entry = catalogEntry(key);
    for (const lang of LANGS) expect(entry[lang].trim()).not.toBe('');
    expect(placeholders(entry.en)).toEqual(placeholders(entry.fr));
  });

  it('translates a message and its nested parameters', () => {
    const m = msg('err.retriesExhausted', { host: 'x.test', detail: msg('err.statusDetail', { status: 500 }), attempts: 3 });
    expect(render(m, 'en')).toBe('x.test: status 500 after 3 attempts.');
    expect(render(m, 'fr')).toBe('x.test : statut 500 après 3 tentatives.');
  });

  it('leaves raw text and old plain-text data untouched', () => {
    expect(render(raw('Site error {x}'), 'en')).toBe('Site error {x}');
    expect(render('ancien message', 'en')).toBe('ancien message');
    expect(render(undefined, 'en')).toBe('');
  });

  it('keeps the code of a translatable error', () => {
    const m = msg('err.jobNotFound');
    expect(errorMsg(new LocalizedError(m))).toEqual(m);
    expect(render(errorMsg(new Error('boom')), 'fr')).toBe('boom');
  });

  it('picks the browser language', () => {
    expect(defaultLang('fr-CA')).toBe('fr');
    expect(defaultLang('en-US')).toBe('en');
    expect(defaultLang('de-DE')).toBe('en');
    expect(defaultLang(undefined)).toBe('en');
  });
});

describe('adapter texts', () => {
  const texts = ADAPTERS.flatMap((a) =>
    (
      [
        ['notes', a.capabilities.notes],
        ['termsWarning', a.capabilities.termsWarning],
        ['writeSideEffects', a.capabilities.writeSideEffects],
        ['manualWrite', a.manualWrite?.instructions],
        ['exportInstructions', a.exportInstructions],
        ['importInstructions', a.importInstructions],
      ] as Array<[string, Localized | undefined]>
    )
      .filter((t): t is [string, Localized] => !!t[1])
      .map(([name, text]) => [`${a.id}.${name}`, text] as const),
  );

  it.each(texts)('%s is provided in both languages', (_name, text) => {
    for (const lang of LANGS) expect(text[lang].trim()).not.toBe('');
    expect(text.en).not.toBe(text.fr);
  });
});

describe('translated exports', () => {
  const job = { source: 'allocine', destination: 'senscritique' } as TransferJob;
  const rows = [
    {
      rowId: 'a',
      entry: { source: { platform: 'allocine' }, work: { title: 'Film', year: 2000, refs: [] }, rating: { value: 3.5, scale: SCALES.halfStarsOf5 } },
      selected: true,
      action: 'create',
      status: 'done',
      conversion: { value: 7, raw: 7, exact: true },
      match: { confidence: 'sure', reason: raw('x'), candidates: [], confirmedByUser: false, ref: { platform: 'senscritique', id: '1' } },
      outcome: { at: '2026-01-01T00:00:00.000Z', message: msg('outcome.savedVerified'), verified: true },
    },
  ] as unknown as JobRow[];

  it('produces the report in English', () => {
    const [header, line] = buildReport(job, rows, new Date(0), 'en').csv.split('\r\n');
    expect(header).toBe('title,year,source_rating,converted_rating,conversion,existing_rating,match,confidence,result,reason');
    expect(line).toBe('Film,2000,3.5/5,7,,,1,sure,done,saved and verified');
  });

  it('translates the same transfer back into French', () => {
    expect(buildReport(job, rows, new Date(0), 'fr').csv.split('\r\n')[1]).toBe('Film,2000,"3,5/5",7,,,1,sûr,réussi,enregistrée et vérifiée');
  });

  it('translates the backup columns', () => {
    expect(buildBackup(job, rows, new Date(0), 'en').csv.split('\r\n')[0]).toBe('platform,id,url,title,original_title,year,rating,scale_max,rated_at');
  });
});
