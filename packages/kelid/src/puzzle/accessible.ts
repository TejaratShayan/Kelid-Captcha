function randomInt(min: number, max: number): number {
  const span = max - min;
  const limit = Math.floor(0x1_0000_0000 / span) * span;
  const buf = new Uint32Array(1);
  let value: number;
  do {
    globalThis.crypto.getRandomValues(buf);
    value = buf[0] ?? 0;
  } while (value >= limit);
  return min + (value % span);
}

export interface AccessibleChallenge {
  readonly prompt: string;
  /** Already normalized with `normalizeAccessibleAnswer`. */
  readonly expected: string;
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/**
 * Normalizes a user's answer for an accessible non-visual challenge:
 * trims whitespace, lowercases, converts Persian/Arabic digits to ASCII `0-9`,
 * and normalizes Arabic Kaf/Yeh (`ك`/`ي`) to Persian (`ک`/`ی`).
 */
export function normalizeAccessibleAnswer(raw: string): string {
  let out = raw.trim().replace(/\s+/g, ' ').toLowerCase();
  out = out
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGITS.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_DIGITS.indexOf(ch)))
    .replace(/ك/g, 'ک')
    .replace(/ي/g, 'ی');
  return out;
}

const EN_NUMBERS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
] as const;

const FA_NUMBERS = [
  'صفر',
  'یک',
  'دو',
  'سه',
  'چهار',
  'پنج',
  'شش',
  'هفت',
  'هشت',
  'نه',
  'ده',
  'یازده',
  'دوازده',
] as const;

const EN_WORDS = [
  'apple',
  'river',
  'cloud',
  'stone',
  'garden',
  'bridge',
  'forest',
  'window',
  'candle',
  'harbor',
  'meadow',
  'lantern',
] as const;

const FA_WORDS = [
  'سیب',
  'رود',
  'ابر',
  'سنگ',
  'باغ',
  'پل',
  'جنگل',
  'پنجره',
  'شمع',
  'دریا',
  'دشت',
  'فانوس',
] as const;

const EN_ORDINALS = ['first', 'second', 'third', 'fourth'] as const;
const FA_ORDINALS = ['اول', 'دوم', 'سوم', 'چهارم'] as const;

function toPersianDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

function sampleDistinct<T>(pool: readonly T[], count: number): T[] {
  const copy = [...pool];
  const picked: T[] = [];
  for (let i = 0; i < count && copy.length > 0; i += 1) {
    const idx = randomInt(0, copy.length);
    picked.push(copy.splice(idx, 1)[0] as T);
  }
  return picked;
}

/**
 * Generates an opt-in non-visual text/spoken challenge for screen-reader and low-vision users.
 * Relies on PoW, rate limiting, and risk scoring rather than visual obfuscation.
 */
export function generateAccessibleChallenge(locale = 'en'): AccessibleChallenge {
  const isFa = locale.toLowerCase().startsWith('fa');
  const kind = randomInt(0, 3);

  if (kind === 0) {
    const add = randomInt(0, 2) === 0;
    const a = randomInt(3, 13);
    const b = add ? randomInt(1, 10) : randomInt(1, a);
    const result = add ? a + b : a - b;
    if (isFa) {
      const prompt = add
        ? `حاصل جمع ${FA_NUMBERS[a]} و ${FA_NUMBERS[b]} چند است؟ (فقط عدد را بنویسید)`
        : `اگر ${FA_NUMBERS[b]} را از ${FA_NUMBERS[a]} کم کنیم چند می‌شود؟ (فقط عدد را بنویسید)`;
      return { prompt, expected: String(result) };
    }
    const prompt = add
      ? `What is ${EN_NUMBERS[a]} plus ${EN_NUMBERS[b]}? (Type the number)`
      : `What is ${EN_NUMBERS[a]} minus ${EN_NUMBERS[b]}? (Type the number)`;
    return { prompt, expected: String(result) };
  }

  if (kind === 1) {
    const words = sampleDistinct(isFa ? FA_WORDS : EN_WORDS, 4);
    const idx = randomInt(0, words.length);
    const target = words[idx] as string;
    const prompt = isFa
      ? `کلمه‌ی ${FA_ORDINALS[idx]} را بنویسید: ${words.join('، ')}`
      : `Type the ${EN_ORDINALS[idx]} word: ${words.join(', ')}`;
    return { prompt, expected: normalizeAccessibleAnswer(target) };
  }

  const nums = new Set<number>();
  while (nums.size < 3) nums.add(randomInt(11, 99));
  const list = [...nums];
  const largest = randomInt(0, 2) === 0;
  const answer = largest ? Math.max(...list) : Math.min(...list);
  if (isFa) {
    const display = list.map(toPersianDigits).join('، ');
    const prompt = largest
      ? `بزرگ‌ترین عدد را بنویسید: ${display}`
      : `کوچک‌ترین عدد را بنویسید: ${display}`;
    return { prompt, expected: String(answer) };
  }
  const prompt = largest
    ? `Type the largest number: ${list.join(', ')}`
    : `Type the smallest number: ${list.join(', ')}`;
  return { prompt, expected: String(answer) };
}
