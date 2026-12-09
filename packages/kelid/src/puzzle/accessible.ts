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

const EN_ORDINALS = ['first', 'second', 'third', 'fourth'] as const;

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
 *
 * Always in English, whatever the widget's language: the prompt is also read aloud, and browsers
 * often have no voice for other languages (Persian is not read at all on most systems). Answers
 * typed with Persian or Arabic digits are still accepted (see `normalizeAccessibleAnswer`).
 */
export function generateAccessibleChallenge(): AccessibleChallenge {
  const kind = randomInt(0, 3);

  if (kind === 0) {
    const add = randomInt(0, 2) === 0;
    const a = randomInt(3, 13);
    const b = add ? randomInt(1, 10) : randomInt(1, a);
    const result = add ? a + b : a - b;
    const prompt = add
      ? `What is ${EN_NUMBERS[a]} plus ${EN_NUMBERS[b]}? (Type the number)`
      : `What is ${EN_NUMBERS[a]} minus ${EN_NUMBERS[b]}? (Type the number)`;
    return { prompt, expected: String(result) };
  }

  if (kind === 1) {
    const words = sampleDistinct(EN_WORDS, 4);
    const idx = randomInt(0, words.length);
    const target = words[idx] as string;
    const prompt = `Type the ${EN_ORDINALS[idx]} word: ${words.join(', ')}`;
    return { prompt, expected: normalizeAccessibleAnswer(target) };
  }

  const nums = new Set<number>();
  while (nums.size < 3) nums.add(randomInt(11, 99));
  const list = [...nums];
  const largest = randomInt(0, 2) === 0;
  const answer = largest ? Math.max(...list) : Math.min(...list);
  const prompt = largest
    ? `Type the largest number: ${list.join(', ')}`
    : `Type the smallest number: ${list.join(', ')}`;
  return { prompt, expected: String(answer) };
}
