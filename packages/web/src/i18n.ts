export type BuiltInLocale = 'fa' | 'en' | 'ar';
export type Locale = BuiltInLocale | (string & {});

export interface Messages {
  title: string;
  loading: string;
  solving: string;
  confirm: string;
  refresh: string;
  retry: string;
  verified: string;
  wrong: string;
  expired: string;
  help: string;
  imageAlt: string;
  error: string;
  tooMany: string;
  slider: { text: string; handle: string; role: string; position: string; keys: string };
  rotate: { text: string; handle: string; left: string; right: string };
  icons: { text: string; stage: string; progress: string; undo: string; keys: string };
  link: { progress: string; first: string; second: string; reset: string };
  swap: { text: string; stage: string; keys: string };
  pair: { text: string; stage: string; keys: string };
  shadow: { text: string; stage: string; keys: string };
}

export const MESSAGES: Record<BuiltInLocale, Messages> = {
  en: {
    title: 'Security check',
    loading: 'Loading a new puzzle…',
    solving: 'Checking…',
    confirm: 'Confirm',
    refresh: 'Another puzzle',
    retry: 'Try again',
    verified: 'Verified',
    wrong: 'That was not right; a new puzzle has been loaded.',
    expired: 'This puzzle timed out; a fresh one has been loaded for you.',
    help: 'If the puzzle is hard for you, tap "Another puzzle".',
    imageAlt: 'Security check puzzle picture',
    error: 'The security check could not be loaded.',
    tooMany: 'Too many requests. Try again in {seconds} s.',
    slider: {
      text: 'Drag the piece onto the matching spot in the picture. Several holes look alike; only one fits exactly.',
      handle: 'Puzzle piece',
      role: 'draggable piece',
      position: 'position {x}, {y}',
      keys: 'Move the piece in any direction with the arrow keys (Shift for bigger steps) and press Enter to confirm.',
    },
    rotate: {
      text: 'Turn the picture upright: sky on top, ground below. Drag it or use the buttons.',
      handle: 'Picture rotation',
      left: 'Turn left',
      right: 'Turn right',
    },
    icons: {
      text: 'Tap the shapes in the order shown in the strip at the top of the picture.',
      stage: 'Picture with shapes',
      progress: '{done} of {count} shapes chosen',
      undo: 'Undo last',
      keys: 'Use the arrow keys to move the marker and Enter or Space to tap.',
    },
    link: {
      progress: '{done} of {count} points chosen',
      first: 'choose the first point',
      second: 'now choose the second point',
      reset: 'Start again',
    },
    swap: {
      text: 'In this picture two tiles have traded places. Tap both of them, or drag one onto the other.',
      stage: 'Picture cut into tiles',
      keys: 'Use the arrow keys to move from tile to tile, Enter or Space to choose and Backspace to undo the last choice.',
    },
    pair: {
      text: 'Find the two shapes that are exactly alike: the same shape facing the same way; only their colour differs. A shape that is turned or flipped is not a match. Tap both, or drag from one to the other.',
      stage: 'Picture with shapes',
      keys: 'Use the arrow keys to move the marker, Enter or Space to choose and Backspace to undo the last choice.',
    },
    shadow: {
      text: 'Drag the object that fits the dark silhouette onto it, or tap the object first and then the silhouette.',
      stage: 'Picture with a silhouette and objects',
      keys: 'Use the arrow keys to move the marker; press Enter or Space on the object, then on the silhouette. Backspace undoes the last choice.',
    },
  },
  fa: {
    title: 'تأیید امنیتی',
    loading: 'در حال دریافت پازل تازه…',
    solving: 'در حال بررسی…',
    confirm: 'تأیید',
    refresh: 'پازل دیگر',
    retry: 'تلاش دوباره',
    verified: 'تأیید شد',
    wrong: 'پاسخ درست نبود؛ پازل تازه‌ای آمده است.',
    expired: 'زمان این پازل تمام شد؛ یک پازل تازه برایتان آمد.',
    help: 'اگر حل پازل برایتان دشوار است، «پازل دیگر» را بزنید.',
    imageAlt: 'تصویر پازل تأیید امنیتی',
    error: 'بارگذاری تأیید امنیتی ممکن نشد.',
    tooMany: 'درخواست‌ها زیاد است. {seconds} ثانیه‌ی دیگر دوباره تلاش کنید.',
    slider: {
      text: 'قطعه را بکشید و روی همان جای خالیِ هم‌شکلِ آن در تصویر رها کنید. چند جای خالی شبیه هم هست و فقط یکی درست است.',
      handle: 'قطعه‌ی پازل',
      role: 'قطعه‌ی قابل کشیدن',
      position: 'موقعیت {x} و {y}',
      keys: 'با کلیدهای جهت‌دار قطعه را به هر سو ببرید (با Shift گام بزرگ‌تر) و با Enter تأیید کنید.',
    },
    rotate: {
      text: 'تصویر را بچرخانید تا راست بایستد: آسمان بالا و زمین پایین. می‌توانید آن را بکشید یا از دکمه‌ها استفاده کنید.',
      handle: 'چرخش تصویر',
      left: 'چرخش به چپ',
      right: 'چرخش به راست',
    },
    icons: {
      text: 'شکل‌ها را به همان ترتیبی که در نوار بالای تصویر آمده است لمس کنید.',
      stage: 'تصویر شکل‌ها',
      progress: '{done} از {count} شکل انتخاب شد',
      undo: 'برگرداندن آخری',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید و با Enter یا فاصله لمس کنید.',
    },
    link: {
      progress: '{done} از {count} نقطه انتخاب شد',
      first: 'نقطه‌ی اول را انتخاب کنید',
      second: 'حالا نقطه‌ی دوم را انتخاب کنید',
      reset: 'شروع دوباره',
    },
    swap: {
      text: 'در این تصویر جای دو تکه با هم عوض شده است. هر دو تکه را لمس کنید، یا یکی را روی دیگری بکشید.',
      stage: 'تصویر تکه‌تکه',
      keys: 'با کلیدهای جهت‌دار از تکه‌ای به تکه‌ی دیگر بروید، با Enter یا فاصله انتخاب کنید و با Backspace انتخاب آخر را بردارید.',
    },
    pair: {
      text: 'دو شکلی را پیدا کنید که دقیقاً مثل هم‌اند: همان شکل و همان جهت، فقط رنگشان فرق دارد. شکلی که چرخیده یا برعکس است جفت حساب نمی‌شود. هر دو را لمس کنید، یا از یکی تا دیگری بکشید.',
      stage: 'تصویر شکل‌ها',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید، با Enter یا فاصله انتخاب کنید و با Backspace انتخاب آخر را بردارید.',
    },
    shadow: {
      text: 'شیئی را که با سایه‌ی تیره جور است روی همان سایه بکشید؛ یا اول شیء و سپس سایه را لمس کنید.',
      stage: 'تصویر سایه و شیءها',
      keys: 'با کلیدهای جهت‌دار نشانه را حرکت دهید؛ نخست روی شیء و بعد روی سایه Enter یا فاصله بزنید. Backspace انتخاب آخر را برمی‌دارد.',
    },
  },
  ar: {
    title: 'تحقق أمني',
    loading: 'جارٍ تحميل لغز جديد…',
    solving: 'جارٍ التحقق…',
    confirm: 'تأكيد',
    refresh: 'لغز آخر',
    retry: 'حاول مجدداً',
    verified: 'تم التحقق',
    wrong: 'الإجابة غير صحيحة؛ تم تحميل لغز جديد.',
    expired: 'انتهت مهلة هذا اللغز؛ تم تحميل لغز جديد لك.',
    help: 'إذا كان اللغز صعباً، اضغط على «لغز آخر».',
    imageAlt: 'صورة لغز التحقق الأمني',
    error: 'تعذّر تحميل التحقق الأمني.',
    tooMany: 'طلبات كثيرة جداً. حاول مرة أخرى خلال {seconds} ثانية.',
    slider: {
      text: 'اسحب القطعة وأفلتها في المكان المطابق لها في الصورة. توجد عدة فتحات متشابهة وواحدة فقط تطابقها.',
      handle: 'قطعة اللغز',
      role: 'قطعة قابلة للسحب',
      position: 'الموضع {x}، {y}',
      keys: 'حرّك القطعة بمفاتيح الأسهم (مع Shift لخطوات أكبر) واضغط Enter للتأكيد.',
    },
    rotate: {
      text: 'أدر الصورة حتى تستقيم: السماء في الأعلى والأرض في الأسفل. اسحبها أو استخدم الأزرار.',
      handle: 'تدوير الصورة',
      left: 'تدوير لليسار',
      right: 'تدوير لليمين',
    },
    icons: {
      text: 'اضغط على الأشكال بنفس الترتيب الظاهر في الشريط أعلى الصورة.',
      stage: 'صورة الأشكال',
      progress: 'تم اختيار {done} من {count} أشكال',
      undo: 'تراجع عن الأخير',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر وEnter أو المسافة للاختيار.',
    },
    link: {
      progress: 'تم اختيار {done} من {count} نقطتين',
      first: 'اختر النقطة الأولى',
      second: 'الآن اختر النقطة الثانية',
      reset: 'ابدأ من جديد',
    },
    swap: {
      text: 'تبدّل مكان قطعتين في هذه الصورة. اضغط عليهما أو اسحب إحداهما فوق الأخرى.',
      stage: 'صورة مقسّمة إلى مربعات',
      keys: 'استخدم مفاتيح الأسهم للتنقل بين المربعات وEnter أو المسافة للاختيار وBackspace للتراجع.',
    },
    pair: {
      text: 'ابحث عن الشكلين المتطابقين تماماً في الشكل والاتجاه بغضّ النظر عن اللون. اضغط عليهما أو اسحب من أحدهما للآخر.',
      stage: 'صورة الأشكال',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر وEnter أو المسافة للاختيار وBackspace للتراجع.',
    },
    shadow: {
      text: 'اسحب الشكل الذي يطابق الظل الداكن فوقه؛ أو اضغط على الشكل أولاً ثم على الظل.',
      stage: 'صورة الظل والأشكال',
      keys: 'استخدم مفاتيح الأسهم لتحريك المؤشر؛ اضغط Enter أو المسافة على الشكل ثم على الظل. Backspace للتراجع.',
    },
  },
};

const CUSTOM_LOCALES = new Map<string, { messages: Messages; dir: 'ltr' | 'rtl' }>();
const RTL_LOCALES = new Set<string>(['fa', 'ar', 'he', 'ur']);

/**
 * Registers a custom language pack (merges missing keys from English) so applications can add
 * any locale (`tr`, `de`, `fr`, ...) without forking `@kelid/web`.
 */
export function registerLocale(
  code: string,
  overrides: MessageOverrides,
  dir: 'ltr' | 'rtl' = 'ltr',
): void {
  const key = code.trim().toLowerCase();
  if (key === '') return;
  CUSTOM_LOCALES.set(key, { messages: resolveMessages('en', overrides), dir });
  if (dir === 'rtl') RTL_LOCALES.add(key);
  else RTL_LOCALES.delete(key);
}

/** Layout direction for a locale (`rtl` for Persian, Arabic, or any registered RTL locale). */
export function localeDirection(locale: Locale): 'ltr' | 'rtl' {
  const key = locale.toLowerCase();
  const custom = CUSTOM_LOCALES.get(key);
  if (custom !== undefined) return custom.dir;
  return RTL_LOCALES.has(key) ? 'rtl' : 'ltr';
}

export type MessageOverrides = {
  [K in keyof Messages]?: Messages[K] extends string ? string : Partial<Messages[K]>;
};

/** Merges overrides into the built-in or registered texts of a locale (shallow per group). */
export function resolveMessages(locale: Locale, overrides: MessageOverrides = {}): Messages {
  const key = locale.toLowerCase();
  const base =
    CUSTOM_LOCALES.get(key)?.messages ??
    (key in MESSAGES ? MESSAGES[key as BuiltInLocale] : MESSAGES.en);
  const out: Record<string, unknown> = { ...base };
  for (const [entryKey, value] of Object.entries(overrides)) {
    const original = (base as unknown as Record<string, unknown>)[entryKey];
    out[entryKey] =
      typeof original === 'object' && original !== null && typeof value === 'object'
        ? { ...original, ...value }
        : value;
  }
  return out as unknown as Messages;
}

/** `{name}` placeholders. */
export function format(text: string, values: Record<string, string | number> = {}): string {
  return text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`));
}

/** The locale to use: an explicit one, else the page language, else English. */
export function detectLocale(
  explicit: string | null | undefined,
  lang: string | undefined,
): Locale {
  const wanted = (explicit ?? lang ?? '').trim().toLowerCase();
  if (wanted === '') return 'en';
  const primary = wanted.split('-')[0] ?? wanted;
  if (CUSTOM_LOCALES.has(wanted)) return wanted;
  if (CUSTOM_LOCALES.has(primary)) return primary;
  if (primary === 'fa' || primary === 'ar' || primary === 'en') return primary;
  return 'en';
}
