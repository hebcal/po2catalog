import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {stripNikud} from '../src/nikud.js';
import {goQuote} from '../src/goEmit.js';
import {LOCALES} from '../src/localeMap.js';
import {readPoFiles} from '../src/poReader.js';
import {mergeCatalog, readDayjsNames} from '../src/dayjsNames.js';

test('stripNikud removes vowel points and accents', () => {
  // יִשְׂרָאֵל (with niqqud) -> ישראל (bare letters)
  assert.equal(stripNikud('יִשְׂרָאֵל'), 'ישראל');
  // לוּחַ עִבְרִי -> לוח עברי
  assert.equal(stripNikud('לוּחַ עִבְרִי'), 'לוח עברי');
});

test('stripNikud preserves maqaf (U+05BE) but strips rafe (U+05BF)', () => {
  assert.equal(stripNikud('א־ב'), 'א־ב'); // maqaf kept
  assert.equal(stripNikud('אֿב'), 'אב'); // rafe stripped
});

test('stripNikud leaves non-Hebrew untouched', () => {
  assert.equal(stripNikud('Shabbat Shalom'), 'Shabbat Shalom');
});

test('ashkenazi tags anchor on und, never he', () => {
  // he-x-* would make x/text treat these as children of "he", so a missing
  // ashkenazi key would wrongly fall back to the Hebrew catalogue instead of
  // the English key. They must anchor on the neutral "und" root.
  const ashkenazi = LOCALES.filter((l) => l.name.startsWith('ashkenazi'));
  assert.ok(ashkenazi.length > 0, 'expected ashkenazi locales');
  for (const l of ashkenazi) {
    assert.ok(
      l.tag.startsWith('und-x-'),
      `${l.name} should map to an und-x-* tag, got ${l.tag}`,
    );
    // Every private-use subtag must still fit BCP-47's 8-char limit.
    for (const sub of l.tag.split('-')) {
      assert.ok(sub.length <= 8, `subtag ${sub} of ${l.tag} exceeds 8 chars`);
    }
  }
});

test('readPoFiles aliases "Tamuz" msgids to canonical "Tammuz"', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po2cat-'));
  const file = path.join(dir, 'ru.po');
  fs.writeFileSync(
    file,
    [
      'msgid ""',
      'msgstr ""',
      '"Language: ru\\n"',
      '"Plural-Forms: nplurals=3; plural=0;\\n"',
      '',
      'msgid "Tamuz"',
      'msgstr "Тамуз"',
      '',
      'msgid "Rosh Chodesh Tamuz"',
      'msgstr "Рош Ходеш Тамуз"',
      '',
    ].join('\n'),
  );

  const dict = readPoFiles([file]).get('ru')!;
  // Both spellings present, same translation.
  assert.equal(dict.get('Tamuz'), 'Тамуз');
  assert.equal(dict.get('Tammuz'), 'Тамуз');
  // Aliasing also applies inside compound keys.
  assert.equal(dict.get('Rosh Chodesh Tamuz'), 'Рош Ходеш Тамуз');
  assert.equal(dict.get('Rosh Chodesh Tammuz'), 'Рош Ходеш Тамуз');

  fs.rmSync(dir, {recursive: true, force: true});
});

test('readPoFiles keeps an explicit "Tammuz" translation over the alias', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po2cat-'));
  const file = path.join(dir, 'he.po');
  fs.writeFileSync(
    file,
    [
      'msgid ""',
      'msgstr ""',
      '"Language: he\\n"',
      '"Plural-Forms: nplurals=2; plural=(n != 1);\\n"',
      '',
      'msgid "Tammuz"',
      'msgstr "canonical"',
      '',
      'msgid "Tamuz"',
      'msgstr "alias-source"',
      '',
    ].join('\n'),
  );

  const dict = readPoFiles([file]).get('he')!;
  assert.equal(dict.get('Tamuz'), 'alias-source');
  // The real "Tammuz" entry must not be clobbered by the "Tamuz" alias.
  assert.equal(dict.get('Tammuz'), 'canonical');

  fs.rmSync(dir, {recursive: true, force: true});
});

test('goQuote escapes special characters', () => {
  assert.equal(goQuote('plain'), '"plain"');
  assert.equal(goQuote('a"b\\c'), '"a\\"b\\\\c"');
  assert.equal(goQuote('line1\nline2\t!'), '"line1\\nline2\\t!"');
  // UTF-8 passes through unescaped
  assert.equal(goQuote('שלום'), '"שלום"');
});

test('readDayjsNames gives standalone, declined, short and weekday names', () => {
  const {catalog, version} = readDayjsNames(['en', 'ru', 'he'], 'node_modules');
  assert.match(version, /^\d+\.\d+\.\d+/);
  const en = catalog.get('en')!;
  assert.equal(en.get('MONTH:January'), 'January');
  assert.equal(en.get('MONTH_SHORT:September'), 'Sep');
  assert.equal(en.get('WEEKDAY:Sunday'), 'Sunday');
  assert.equal(en.size, 12 * 3 + 7);
  const ru = catalog.get('ru')!;
  // Russian declines a month after a day number: "ноябрь" but "15 ноября".
  assert.equal(ru.get('MONTH:November'), 'ноябрь');
  assert.equal(ru.get('MONTH_AFTER_DAY:November'), 'ноября');
  assert.equal(ru.get('WEEKDAY:Saturday'), 'суббота');
  assert.equal(catalog.get('he')!.get('MONTH:March'), 'מרץ');
});

test('mergeCatalog adds locales and warns when it replaces a .po entry', () => {
  const base = new Map([['de', new Map([['MONTH:March', 'po'], ['Shabbat', 'Schabbat']])]]);
  const warnings: string[] = [];
  mergeCatalog(base, new Map([
    ['de', new Map([['MONTH:March', 'März']])],
    ['fi', new Map([['MONTH:March', 'maaliskuu']])],
  ]), (m) => warnings.push(m));
  assert.equal(base.get('de')!.get('MONTH:March'), 'März');
  assert.equal(base.get('de')!.get('Shabbat'), 'Schabbat');
  assert.equal(base.get('fi')!.get('MONTH:March'), 'maaliskuu');
  assert.equal(warnings.length, 1);
});
