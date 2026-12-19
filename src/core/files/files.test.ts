import { describe, expect, it } from 'vitest';
import { csvRecords, parseCsv, pick } from './csv';
import { makeZip } from './make-zip.testutil';
import { isZip, listZip, readZipText } from './zip';

describe('parseCsv', () => {
  it('handles quotes, doubled quotes, commas and line breaks inside a field', () => {
    expect(parseCsv('﻿a,b,c\r\n"x, y","il a dit ""oui""","ligne\nsuite"\r\n1,,3\n')).toEqual([
      ['a', 'b', 'c'],
      ['x, y', 'il a dit "oui"', 'ligne\nsuite'],
      ['1', '', '3'],
    ]);
  });

  it('skips empty lines and accepts a last line without a line ending', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

describe('csvRecords / pick', () => {
  it('accepts header variants', () => {
    const { records } = csvRecords('Const,Your Rating,Date Rated\ntt0113247,8,2024-01-02\n');
    expect(pick(records[0]!, 'your rating')).toBe('8');
    expect(pick(records[0]!, 'YourRating')).toBe('8');
    expect(pick(records[0]!, 'Absente', 'Const')).toBe('tt0113247');
    expect(pick(records[0]!, 'Absente')).toBeUndefined();
  });
});

describe('zip', () => {
  it('lists and reads stored and compressed entries', async () => {
    const zip = await makeZip([
      { name: 'profile.csv', content: 'a\n1', deflate: false },
      { name: 'ratings.csv', content: 'Name,Rating\nLa Haine,4.5\n'.repeat(3), deflate: true },
    ]);
    expect(isZip(zip)).toBe(true);
    expect(listZip(zip).map((e) => e.name)).toEqual(['profile.csv', 'ratings.csv']);
    expect(await readZipText(zip, (n) => n === 'ratings.csv')).toBe('Name,Rating\nLa Haine,4.5\n'.repeat(3));
    expect(await readZipText(zip, (n) => n === 'absent.csv')).toBeUndefined();
  });

  it('rejects a file that is not an archive', () => {
    const bytes = new TextEncoder().encode('Name,Rating\n');
    expect(isZip(bytes)).toBe(false);
    expect(() => listZip(bytes)).toThrow(/ZIP/);
  });
});
