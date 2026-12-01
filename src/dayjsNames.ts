import path from 'node:path';
import {createRequire} from 'node:module';
import type {Catalog, Dict} from './poReader.js';

/**
 * Gregorian month and weekday names taken from the dayjs locales.
 *
 * hebcal-web prints dates with dayjs (the locales `src/dayjs-locales.js`
 * imports, reached through `localeMap` in `src/lang.js`). Generating the same
 * strings into the catalogue lets Go code read them with LookupTranslation
 * instead of carrying a hand-maintained copy that drifts.
 *
 * Every key is namespaced and ends in the English name, so a Go caller can
 * build it from time.Month.String() or time.Weekday.String():
 *
 *   MONTH:<January>            standalone full name, as in a page title (MMMM)
 *   MONTH_AFTER_DAY:<January>  the full name as written after a day number
 *                              ("15 ноября"), declined where the language
 *                              declines it (D MMMM)
 *   MONTH_SHORT:<January>      abbreviated name (MMM)
 *   WEEKDAY:<Sunday>           full weekday name (dddd)
 *
 * English gets entries too ("MONTH_SHORT:January" -> "Jan"), so the keys never
 * depend on en's pass-through behaviour.
 */
export const MONTH_PREFIX = 'MONTH:';
export const MONTH_AFTER_DAY_PREFIX = 'MONTH_AFTER_DAY:';
export const MONTH_SHORT_PREFIX = 'MONTH_SHORT:';
export const WEEKDAY_PREFIX = 'WEEKDAY:';

/** Every key namespace this module emits. */
export const DAYJS_PREFIXES = [
  MONTH_PREFIX,
  MONTH_AFTER_DAY_PREFIX,
  MONTH_SHORT_PREFIX,
  WEEKDAY_PREFIX,
] as const;

const EN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const EN_WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The subset of the dayjs API used here. */
interface DayjsLike {
  locale(lc: string): DayjsLike;
  format(fmt: string): string;
  add(n: number, unit: 'day'): DayjsLike;
}
type DayjsFn = (d?: Date | string) => DayjsLike;

export interface DayjsNamesResult {
  /** Entries per catalogue locale name. */
  catalog: Catalog;
  /** Installed dayjs version, for the generated file header. */
  version: string;
}

/**
 * Build the month and weekday entries for each dayjs locale, loading dayjs
 * and its locale files from `nodeModules`.
 *
 * Each locale name must be both a dayjs locale and a catalogue locale. The
 * baked he-x-NoNikud dictionary inherits he's entries (dayjs's Hebrew carries
 * no niqqud), so it needs no entry of its own.
 */
export function readDayjsNames(locales: readonly string[], nodeModules: string): DayjsNamesResult {
  const req = createRequire(path.resolve(nodeModules, 'noop.js'));
  const dayjs = req('dayjs') as DayjsFn;
  const {version} = req('dayjs/package.json') as {version: string};

  const catalog: Catalog = new Map();
  for (const lc of locales) {
    if (lc !== 'en') req(`dayjs/locale/${lc}.js`);
    catalog.set(lc, namesFor(dayjs, lc));
  }
  return {catalog, version};
}

function namesFor(dayjs: DayjsFn, lc: string): Dict {
  const dict: Dict = new Map();
  for (let m = 0; m < 12; m++) {
    // A mid-month date: locales with declined forms give the standalone
    // spelling for MMMM, and only the "D MMMM" form declines.
    const d = dayjs(new Date(2026, m, 15)).locale(lc);
    const en = EN_MONTHS[m];
    dict.set(MONTH_PREFIX + en, d.format('MMMM'));
    dict.set(MONTH_AFTER_DAY_PREFIX + en, d.format('D MMMM').replace(/^15 /, ''));
    dict.set(MONTH_SHORT_PREFIX + en, d.format('MMM'));
  }
  const sunday = dayjs('2026-01-04').locale(lc); // a Sunday
  for (let i = 0; i < 7; i++) {
    dict.set(WEEKDAY_PREFIX + EN_WEEKDAYS[i], sunday.add(i, 'day').format('dddd'));
  }
  return dict;
}

/**
 * Merge `extra` into `catalog` in place. A key already present from a .po
 * file is reported through `warn` and replaced: the dayjs namespaces are
 * reserved for this generator.
 */
export function mergeCatalog(catalog: Catalog, extra: Catalog, warn: (msg: string) => void): void {
  for (const [lc, dict] of extra) {
    let target = catalog.get(lc);
    if (!target) {
      target = new Map();
      catalog.set(lc, target);
    }
    for (const [key, val] of dict) {
      if (target.has(key) && target.get(key) !== val) {
        warn(`${lc}: .po entry "${key}" replaced by the dayjs name`);
      }
      target.set(key, val);
    }
  }
}
