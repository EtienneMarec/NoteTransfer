import { describe, expect, it } from 'vitest';
import { makeZip } from '../../core/files/make-zip.testutil';
import { parseCsv } from '../../core/files/csv';
import type { PivotWork } from '../../core/pivot';
// REAL export of a test account (2026-11-03): only ratings.csv is kept, without the profile.
import realCsv from './__fixtures__/ratings.real.csv?raw';
// SYNTHETIC fixture in the same format, for a title containing a comma.
import fixture from './__fixtures__/ratings.synthetic.csv?raw';
import { buildLetterboxdImport, letterboxd, MAX_IMPORT_BYTES, MAX_IMPORT_ROWS, parseLetterboxdRatings } from './index';

const work = (w: Partial<PivotWork> & { title: string }): PivotWork => ({ kind: 'movie', externalIds: {}, refs: [], ...w });

describe('parseLetterboxdRatings (real export of a test account)', () => {
  it('reads ratings.csv as Letterboxd exports it', () => {
    const entries = parseLetterboxdRatings(realCsv, '');
    expect(entries.map((e) => [e.work.title, e.work.year, e.rating?.value])).toEqual([
      ['Men in Black II', 2002, 4],
      ['American History X', 1998, 4.5],
      ['Despicable Me', 2010, 2.5],
      ['Breathless', 1960, 3.5],
      ['Forrest Gump', 1994, 3],
      ['The Blair Witch Project', 1999, 5],
      ['La Haine', 1995, 4],
    ]);
    expect(entries[6]!.work.refs[0]).toEqual({ platform: 'letterboxd', id: 'https://boxd.it/2as8', url: 'https://boxd.it/2as8' });
    expect(entries[6]!.rating?.ratedAt).toBe('2026-11-04');
  });
});

describe('parseLetterboxdRatings', () => {
  it('reads ratings.csv: title, year, URI, rating out of 5 and date', () => {
    const entries = parseLetterboxdRatings(fixture, '2026-11-03T00:00:00Z');
    expect(entries).toHaveLength(4);
    expect(entries[2]).toEqual({
      work: {
        kind: 'movie',
        title: 'Crouching Tiger, Hidden Dragon',
        year: 2000,
        externalIds: {},
        refs: [{ platform: 'letterboxd', id: 'https://boxd.it/synth3', url: 'https://boxd.it/synth3' }],
      },
      rating: { value: 4, scale: { min: 0.5, max: 5, step: 0.5 }, ratedAt: '2023-11-02' },
      source: { platform: 'letterboxd', fetchedAt: '2026-11-03T00:00:00Z' },
    });
    expect(entries.map((e) => e.rating?.value)).toEqual([4.5, 3, 4, 0.5]);
  });

  it('ignores an out-of-scale rating', () => {
    const [e] = parseLetterboxdRatings('Name,Year,Letterboxd URI,Rating\nX,2000,https://boxd.it/a,7\n', '');
    expect(e!.rating).toBeUndefined();
  });

  it('rejects another file', () => {
    expect(() => parseLetterboxdRatings('Const,Your Rating\ntt1,8\n', '')).toThrow(/ratings\.csv/);
  });
});

describe('letterboxd.parseExport', () => {
  it('opens the export ZIP directly', async () => {
    const zip = await makeZip([
      { name: 'profile.csv', content: 'Username\nxxx\n', deflate: false },
      { name: 'ratings.csv', content: fixture, deflate: true },
    ]);
    await expect(letterboxd.parseExport!({ name: 'letterboxd-export.zip', bytes: zip })).resolves.toHaveLength(4);
  });

  it('accepte aussi ratings.csv seul', async () => {
    await expect(letterboxd.parseExport!({ name: 'ratings.csv', bytes: new TextEncoder().encode(fixture) })).resolves.toHaveLength(4);
  });

  it('reports a ZIP without ratings.csv', async () => {
    const zip = await makeZip([{ name: 'other.csv', content: 'a\n', deflate: false }]);
    await expect(letterboxd.parseExport!({ name: 'x.zip', bytes: zip })).rejects.toThrow(/ratings\.csv/);
  });
});

describe('buildLetterboxdImport', () => {
  it('produces the documented format: original title, year, directors, rating out of 5', () => {
    const [file] = buildLetterboxdImport([
      { work: work({ title: 'Moi, moche et méchant', originalTitle: 'Despicable Me', year: 2010, directors: ['Chris Renaud', 'Pierre Coffin'] }), value: 2.5 },
      { work: work({ title: 'La Haine', year: 1995 }), value: 4.5 },
      { work: work({ title: 'Il a dit "oui"', year: 2001 }), value: 3 },
    ]);
    expect(file!.name).toBe('letterboxd-import.csv');
    expect(file!.content).toBe(
      'Title,Year,Directors,Rating\n' +
        'Despicable Me,2010,"Chris Renaud, Pierre Coffin",2.5\n' +
        'La Haine,1995,,4.5\n' +
        '"Il a dit \\"oui\\"",2001,,3\n',
    );
    // No space after a separating comma.
    expect(file!.content).not.toMatch(/\d, \d/);
  });

  it('adds the imdbID column when IDs are known (IMDb export)', () => {
    const [file] = buildLetterboxdImport([
      { work: work({ title: 'Hate', originalTitle: 'La haine', year: 1995, externalIds: { imdb: 'tt0113247' } }), value: 4 },
      { work: work({ title: 'Sans ID', year: 2000 }), value: 3 },
    ]);
    expect(parseCsv(file!.content)).toEqual([
      ['imdbID', 'Title', 'Year', 'Directors', 'Rating'],
      ['tt0113247', 'La haine', '1995', '', '4'],
      ['', 'Sans ID', '2000', '', '3'],
    ]);
  });

  it('splits beyond 1,900 titles', () => {
    const rows = Array.from({ length: 4000 }, (_, i) => ({ work: work({ title: `Film ${i}`, year: 2000 }), value: 3 }));
    const files = buildLetterboxdImport(rows);
    expect(files.map((f) => f.content.trim().split('\n').length - 1)).toEqual([MAX_IMPORT_ROWS, MAX_IMPORT_ROWS, 200]);
  });

  it('splits beyond 1 MB and repeats the header', () => {
    const long = 'x'.repeat(1000);
    const rows = Array.from({ length: 2000 }, (_, i) => ({ work: work({ title: `${long}${i}`, year: 2000 }), value: 3 }));
    const files = buildLetterboxdImport(rows);
    expect(files.length).toBeGreaterThan(1);
    for (const f of files) {
      expect(new TextEncoder().encode(f.content).length).toBeLessThanOrEqual(MAX_IMPORT_BYTES);
      expect(f.content.startsWith('Title,Year,Directors,Rating\n')).toBe(true);
    }
    expect(files.reduce((n, f) => n + f.content.trim().split('\n').length - 1, 0)).toBe(2000);
    expect(files.map((f) => f.name)).toEqual(files.map((_, i) => `letterboxd-import-${i + 1}.csv`));
  });
});
