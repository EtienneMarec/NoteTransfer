import { describe, expect, it } from 'vitest';
import { LANGS } from '../../core/i18n';
import { createI18n, uiEntry, UI_KEYS } from './i18n';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('UI texts', () => {
  it.each(UI_KEYS)('%s exists in both languages, with the same parameters', (key) => {
    const entry = uiEntry(key);
    for (const lang of LANGS) expect(entry[lang].trim()).not.toBe('');
    expect(placeholders(entry.en)).toEqual(placeholders(entry.fr));
  });

  it('fills in parameters in the chosen language', () => {
    expect(createI18n('en').t('job.running', { done: 1, total: 2 })).toBe('1 / 2 rating(s) processed');
    expect(createI18n('fr').t('job.running', { done: 1, total: 2 })).toBe('1 / 2 note(s) traitée(s)');
  });
});
