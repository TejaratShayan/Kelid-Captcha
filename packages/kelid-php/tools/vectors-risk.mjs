// Golden vectors for the rate limiter, the risk engine, the clearance and the IP prefix.
// Runs the real Node code (packages/kelid/dist, memory store, fixed clock) over scripted and
// seeded-random sequences and writes inputs plus Node's results (decisions, scores, levels,
// reasons, retry-after, and every store call with its arguments) to tests/Fixtures/risk-vectors.json,
// replayed by tests/Risk/RiskVectorsTest.php.
//
//   node packages/kelid-php/tools/vectors-risk.mjs      (needs `npm run build -w @tejaratshayan/kelid`)
//
// Encoding: undefined is null/absent; non-finite numbers are the strings "NaN", "Infinity", "-Infinity".
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const dist = `file://${resolve(here, '../../kelid/dist')}`;
const { ipPrefix } = await import(`${dist}/ip.js`);
const { createRateLimiter, dimensionKeys } = await import(`${dist}/rate-limit.js`);
const { resolveRiskConfig } = await import(`${dist}/risk-config.js`);
const { scoreRisk, levelFor } = await import(`${dist}/risk-score.js`);
const { createRisk } = await import(`${dist}/risk.js`);
const { createClearance } = await import(`${dist}/clearance.js`);
const { memoryStore } = await import(`${dist}/stores/index.js`);
const { mintProof } = await import(`${dist}/types.js`);

// ---- deterministic randomness (mulberry32) ----
let state = 0x1badc0de;
const random = () => {
  state = (state + 0x6d2b79f5) >>> 0;
  let t = state;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (lo, hi) => lo + Math.floor(random() * (hi - lo + 1));
const pick = (list) => list[int(0, list.length - 1)];
const chance = (p) => random() < p;

const wireNum = (v) => (typeof v === 'number' && !Number.isFinite(v) ? String(v) : v);
const T0 = 1_700_000_000_000;

// ---- instrumented infrastructure: a memory store that logs every call and can be "down" ----
function world() {
  let now = T0;
  const clock = () => now;
  const inner = memoryStore({ clock });
  const w = { calls: [], down: false, errors: 0, clock, advance: (ms) => (now += ms), now: () => now };
  const store = {};
  for (const name of [
    'set', 'get', 'getDel', 'del', 'incr', 'windowHit', 'windowAdd', 'windowCount',
    'distinctAdd', 'distinctCount', 'distinctHas',
  ]) {
    store[name] = (...args) => {
      if (w.down) return Promise.reject(new Error('store down'));
      w.calls.push([name, ...args]);
      return inner[name](...args);
    };
  }
  w.store = store;
  w.onError = () => {
    w.errors += 1;
  };
  w.take = () => {
    const out = { calls: w.calls, errors: w.errors };
    w.calls = [];
    w.errors = 0;
    return out;
  };
  return w;
}

// ---- 1. ip prefix ----
const ipCases = [];
const ipFixed = [
  '203.0.113.77', '0.0.0.0', '255.255.255.255', '::ffff:203.0.113.77', '::FFFF:1.2.3.4', '::ffff:1.2.3.4',
  '2001:db8:abcd:12::1', '2001:DB8:ABCD:12::1', '::1', '::', '1::', '1:2:3:4:5:6:7:8', '1:2:3:4:5:6:7::',
  '::2:3:4:5:6:7:8', 'fe80::1%eth0', 'fe80::1%1', 'fe80::1%', '::ffff:0102:0304', '::1.2.3.4', '64:ff9b::1.2.3.4',
  '2001:db8::', '2001:0db8:0000:0000:0000:ff00:0042:8329', 'not-an-ip', '', ' 1.2.3.4', '1.2.3.4 ', '1.2.3.4\n',
  '01.2.3.4', '1.2.3', '1.2.3.4.5', '256.1.1.1', '::ffff:999.1.1.1', '::ffff:1.2.3', '::ffff:1.2.3.4%x', '1.2.3.4%eth0',
  ':::', '1:::2', 'g::1', '12345::1', '2001:db8:abcd:12:1', '[::1]', '::ffff:1.2.3.4 ', '０.０.０.０', '1.2.3.4/24',
];
for (const input of ipFixed) ipCases.push({ input, expect: ipPrefix(input) });
{
  const seg = () => {
    const l = int(1, 4);
    let x = '';
    for (let i = 0; i < l; i += 1) x += '0123456789abcdefABCDEF'[int(0, 21)];
    return x;
  };
  const v4 = () => Array.from({ length: 4 }, () => pick([int(0, 255), int(0, 255), 0, 255, '01', int(0, 300)])).join('.');
  for (let i = 0; i < 260; i += 1) {
    let t;
    const k = int(0, 4);
    if (k === 0) t = v4();
    else if (k === 1) t = `::ffff:${v4()}`;
    else {
      const total = int(0, 8);
      const parts = Array.from({ length: total }, seg);
      if (total > 0 && chance(0.3)) parts[total - 1] = v4();
      const cut = int(0, total);
      t = chance(0.7) ? `${parts.slice(0, cut).join(':')}::${parts.slice(cut).join(':')}` : parts.join(':');
      if (chance(0.2)) t += `%${pick(['eth0', '1', 'a-b', 'x.y'])}`;
    }
    ipCases.push({ input: t, expect: ipPrefix(t) });
  }
}

// ---- 2. dimension keys ----
const dimensionCases = [
  { ip: '203.0.113.77', device: 'd', account: 'a' }, { ip: '2001:db8:abcd:12::1' }, { device: 'd' }, {},
  { ip: 'garbage', account: 'x' }, { account: 'a', device: 'd' },
].map((keys) => ({ keys, expect: dimensionKeys(keys) }));

// ---- 3. risk config ----
const configCases = [];
const tryConfig = (overrides) => {
  try {
    configCases.push({ overrides: wireDeep(overrides), expect: { config: resolveRiskConfig(overrides) } });
  } catch (error) {
    configCases.push({ overrides: wireDeep(overrides), expect: { error: error.message, code: error.code } });
  }
};
function wireDeep(value) {
  if (typeof value === 'number') return wireNum(value);
  if (value !== null && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, wireDeep(v)]));
  return value;
}
tryConfig({});
tryConfig({ thresholds: { block: 120 }, factors: { ipFailures15m: { cap: 10 } } });
tryConfig({ thresholds: { pow: 70 } });
tryConfig({ thresholds: { pow: 0 } });
tryConfig({ thresholds: { pow: 1, captcha: 2, block: 3 } });
tryConfig({ thresholds: { pow: 1, captcha: 1, block: 3 } });
tryConfig({ thresholds: { captcha: 95 } });
tryConfig({ signals: { webdriver: -1 } });
tryConfig({ signals: { webdriver: 'x' } });
tryConfig({ signals: { webdriver: null } });
tryConfig({ signals: { webdriver: true } });
tryConfig({ signals: { webdriver: 7.5, fastFill: 0 } });
tryConfig({ signals: 4 });
tryConfig({ signals: null });
tryConfig({ factors: { nope: { cap: 1 } } });
tryConfig({ factors: { ipFailures15m: { cap: 1, extra: 2 } } });
tryConfig({ factors: { ipFailures15m: 3 } });
tryConfig({ factors: { ipFailures15m: { cap: Infinity } } });
tryConfig({ factors: { ipFailures15m: { cap: NaN } } });
tryConfig({ factors: { ipFailures15m: { perUnit: -0.5 } } });
tryConfig({ nonsense: 1 });
tryConfig({ checkbox: { threshold: 40, assistedMargin: 5 } });
tryConfig({ checkbox: { threshold: 'a' } });
tryConfig({ minFillTimeMs: 0 });
tryConfig({ minFillTimeMs: -1 });
tryConfig({ attackMode: { windowMinutes: 0 } });
tryConfig({ attackMode: { windowMinutes: 31 } });
tryConfig({ attackMode: { windowMinutes: 30, failuresThreshold: 5, scoreBoost: 0 } });
tryConfig({ attackMode: { unknown: 1 } });
tryConfig({ maxTrackedEntries: 9 });
tryConfig({ maxTrackedEntries: 10 });
tryConfig({ degradedPenalty: 0, blockRetryAfterSeconds: 1, maxKnownDevices: 3 });
tryConfig({ degradedPenalty: -3 });
tryConfig({ thresholds: 5 });
tryConfig({ attackMode: 'x' });
tryConfig({ factors: { accountFailures15m: { perUnit: 1 }, distinctSubjectsPerIp: { cap: 7 } } });
tryConfig({ thresholds: {}, factors: {}, signals: {} });

// ---- 4. pure scoring ----
const UAS = [
  undefined, '', 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120 Safari/537.36', 'curl/8.4.0',
  'python-requests/2.31', 'HeadlessChrome/120', 'Go-http-client/2.0', 'okhttp/3.12', 'okhttp/4.9', 'Mozilla/5.0 Java/17',
  'PostmanRuntime/7.36', 'node-fetch', 'axios/1.6', 'WGET/1.21', 'Mozilla/5.0 (X11) got/12', 'Googlebot/2.1', 'Insomnia/8',
  'MOZILLA Playwright', 'undici', 'Mozilla/5.0 gotcha', 'Deno/1.40', 'bun/1.0',
];
const randomSignals = () => {
  if (chance(0.15)) return undefined;
  const s = {};
  if (chance(0.6)) s.deviceId = pick(['d1', 'd2', 'd3', '']);
  if (chance(0.5)) s.fillTimeMs = pick([0, 100, 799, 800, 801, 5000, 60000, Number.NaN]);
  if (chance(0.3)) s.webdriver = chance(0.5);
  if (chance(0.3)) s.untrusted = chance(0.5);
  if (chance(0.3)) s.tampered = chance(0.5);
  if (chance(0.3)) s.hidden = chance(0.5);
  if (chance(0.8)) s.jsOk = chance(0.8);
  return s;
};
const wireSignals = (s) => {
  if (s === undefined) return null;
  const o = { ...s };
  if ('fillTimeMs' in o) o.fillTimeMs = wireNum(o.fillTimeMs);
  return o;
};
const randomSnapshot = () => {
  const c = () => pick([0, 0, 0, 1, 2, 3, 4, 5, 8, 12, 30, 200, 1000]);
  return {
    accountFailures15m: c(), accountFailures24h: c(), ipFailures15m: c(), ipFailures24h: c(),
    ipPrefixFailures15m: c(), deviceFailures15m: c(), ipVelocity1m: c(), distinctSubjectsPerIp: c(),
    distinctSubjectsPerDevice: c(), clusterFailures: pick([0, 1, 100, 299, 300, 301, 5000]),
    accountHasDevices: chance(0.5), deviceKnown: chance(0.4),
  };
};
const configPool = [
  {}, {}, { thresholds: { block: 120 } }, { factors: { accountFailures15m: { perUnit: 7.3, cap: 61.5 } } },
  { signals: { newDevice: 0.4, noDevice: 2.5 } }, { attackMode: { failuresThreshold: 10, scoreBoost: 12.5 } },
  { minFillTimeMs: 3000, degradedPenalty: 0.5 }, { thresholds: { pow: 10, captcha: 20, block: 30 } },
];
const scoreCases = [];
for (let i = 0; i < 220; i += 1) {
  const overrides = pick(configPool);
  const config = resolveRiskConfig(overrides);
  const snapshot = randomSnapshot();
  const signals = randomSignals();
  const userAgent = pick(UAS);
  const degraded = chance(0.15) ? true : chance(0.5) ? false : undefined;
  const result = scoreRisk({ snapshot, signals, userAgent, ...(degraded === undefined ? {} : { degraded }) }, config);
  scoreCases.push({
    overrides, snapshot, signals: wireSignals(signals), userAgent: userAgent ?? null, degraded: degraded ?? false,
    expect: { score: result.score, level: result.level, reasons: result.reasons, underAttack: result.underAttack, degraded: result.degraded },
  });
}
const levelCases = [];
for (const overrides of [{}, { thresholds: { pow: 10.5, captcha: 20.5, block: 30.5 } }]) {
  const config = resolveRiskConfig(overrides);
  for (const score of [0, 1, 29, 30, 31, 59, 60, 61, 89, 90, 91, 1000, 10, 10.5, 20.5, 30.5, 30.4]) {
    levelCases.push({ overrides, score, expect: levelFor(score, config) });
  }
}

// ---- 5. rate limiter scenarios ----
const rateScenarios = [];
const RULE_SETS = [
  { sms: [3, 60] },
  { ip: [5, 30], device: [2, 3600], account: [10, 86400], 'challenge:ip': [1, 1] },
  { a: [7, 60], b: [1, 120] },
];
const rateWire = (res) => ({ allowed: res.allowed, retryAfterSeconds: res.retryAfterSeconds, remaining: wireNum(res.remaining), rule: res.rule ?? null });
for (let s = 0; s < 8; s += 1) {
  const ruleSet = RULE_SETS[s % RULE_SETS.length];
  const mode = s >= 6 ? 'allow' : 'deny';
  const w = world();
  const rules = Object.fromEntries(Object.entries(ruleSet).map(([k, [limit, windowSeconds]]) => [k, { limit, windowSeconds }]));
  const limiter = createRateLimiter({ store: w.store, rules, clock: w.clock, onStoreError: mode, onError: w.onError });
  const names = Object.keys(rules);
  const keys = ['1.1.1.1', '2.2.2.2', 'user@example.com', 'ｘ', '', 'a\u0000b'];
  const steps = [];
  const stepCount = s >= 5 ? 14 : 22;
  for (let i = 0; i < stepCount; i += 1) {
    const r = random();
    if (r < 0.2) {
      const ms = pick([0, 500, 1000, 9_999, 10_000, 30_000, 31_000, 60_001, 3_600_001]);
      w.advance(ms);
      steps.push({ op: 'advance', ms });
    } else if (r < 0.28 && s >= 5) {
      w.down = !w.down;
      steps.push({ op: 'storeDown', down: w.down });
    } else if (r < 0.45) {
      const pairs = Array.from({ length: int(1, 3) }, () => [pick(names), pick([...keys, undefined])]);
      const res = await limiter.consumeAll(pairs);
      steps.push({ op: 'consumeAll', pairs: pairs.map(([n, k]) => [n, k ?? null]), expect: rateWire(res), ...w.take() });
    } else {
      const rule = pick(names);
      const key = pick(keys);
      const res = await limiter.consume(rule, key);
      steps.push({ op: 'consume', rule, key, expect: rateWire(res), ...w.take() });
    }
  }
  rateScenarios.push({ rules: ruleSet, onStoreError: mode, steps });
}
{
  // Scripted, in the style of the Node unit test: fill, deny with retry-after, recover.
  const w = world();
  const limiter = createRateLimiter({ store: w.store, clock: w.clock, rules: { sms: { limit: 3, windowSeconds: 60 } } });
  const steps = [];
  const consume = async (key) => {
    const res = await limiter.consume('sms', key);
    steps.push({ op: 'consume', rule: 'sms', key, expect: rateWire(res), ...w.take() });
  };
  const advance = (ms) => {
    w.advance(ms);
    steps.push({ op: 'advance', ms });
  };
  await consume('1.1.1.1');
  advance(10_000);
  await consume('1.1.1.1');
  await consume('1.1.1.1');
  await consume('1.1.1.1');
  await consume('2.2.2.2');
  advance(50_001);
  await consume('1.1.1.1');
  for (let i = 0; i < 8; i += 1) {
    advance(1500);
    await consume('3.3.3.3');
  }
  rateScenarios.push({ rules: { sms: [3, 60] }, onStoreError: 'deny', steps });
}

// ---- 6. risk scenarios ----
const IPS = ['203.0.113.5', '203.0.113.77', '198.51.100.9', '2001:db8:abcd:12::1', '2001:db8:abcd:99::7', '::ffff:203.0.113.200', 'not-an-ip', '10.0.0.1'];
const ACCOUNTS = ['bob', 'Bob', ' BOB ', 'ｂｏｂ', 'alice', 'carol', 'İstanbul', 'ΟΔΟΣ', ' bob ', undefined, undefined];
const SUBJECTS = ['bob', 'alice', 'dave', 'erin', '+98912', '+98913', 'Frank ', undefined, undefined];
const DEVICES = ['d1', 'd2', 'd3', 'd4', undefined];
const ACTIONS = ['login', 'sms', 'signup'];
const randomKeys = () => {
  const k = { ip: pick(IPS) };
  const a = pick(ACCOUNTS);
  if (a !== undefined) k.account = a;
  const sub = pick(SUBJECTS);
  if (sub !== undefined) k.subject = sub;
  return k;
};
const randomContext = (humanish) => {
  const ctx = {};
  const dev = pick(DEVICES);
  const signals = humanish
    ? {
        ...(dev === undefined ? {} : { deviceId: dev }), jsOk: true,
        ...(chance(0.1) ? { fillTimeMs: pick([100, 900]) } : {}), ...(chance(0.05) ? { webdriver: true } : {}),
        ...(chance(0.05) ? { untrusted: true } : {}), ...(chance(0.05) ? { tampered: true } : {}),
      }
    : randomSignals();
  if (signals !== undefined) ctx.signals = signals;
  if (chance(0.9)) ctx.userAgent = humanish ? (chance(0.9) ? UAS[2] : pick(UAS)) : pick(UAS);
  return ctx;
};
const wireCtx = (c) => ({ signals: wireSignals(c.signals), userAgent: c.userAgent ?? null });
const assessmentWire = (a) => ({ score: a.score, level: a.level, reasons: a.reasons, underAttack: a.underAttack, degraded: a.degraded });

async function riskSteps(w, risk, count, options = {}) {
  const steps = [];
  for (let i = 0; i < count; i += 1) {
    const r = random();
    if (r < 0.14) {
      const ms = pick([0, 700, 1000, 30_000, 59_999, 60_000, 61_000, 5 * 60_000, 14 * 60_000, 16 * 60_000, 25 * 3_600_000, 91 * 86_400_000]);
      w.advance(ms);
      steps.push({ op: 'advance', ms });
    } else if (r < 0.2 && options.outage) {
      w.down = !w.down;
      steps.push({ op: 'storeDown', down: w.down });
    } else if (r < 0.5) {
      const action = pick(ACTIONS);
      const keys = randomKeys();
      const context = randomContext(chance(0.7));
      const result = await risk.assess(action, keys, context);
      steps.push({ op: 'assess', action, keys, context: wireCtx(context), expect: assessmentWire(result), ...w.take() });
    } else if (r < 0.82) {
      const action = pick(ACTIONS);
      const keys = randomKeys();
      const context = randomContext(true);
      const outcome = chance(options.failureRate ?? 0.75) ? 'failure' : 'success';
      await risk.recordOutcome(action, keys, outcome, context);
      steps.push({ op: 'record', action, keys, outcome, context: wireCtx(context), ...w.take() });
    } else if (r < 0.93) {
      const keys = randomKeys();
      const context = randomContext(true);
      const since = w.now() - pick([0, 60_000, 15 * 60_000, 86_400_000]);
      let expect;
      try {
        expect = { value: await risk.failuresSince(keys, context, since) };
      } catch {
        expect = { throws: true };
      }
      steps.push({ op: 'failuresSince', keys, context: wireCtx(context), since, expect, ...w.take() });
    } else {
      steps.push({ op: 'underAttack', expect: await risk.isUnderAttack(), ...w.take() });
    }
  }
  return steps;
}

const riskScenarios = [];
const riskConfigs = [
  {}, {}, { attackMode: { failuresThreshold: 6, windowMinutes: 3, scoreBoost: 30 } },
  { maxTrackedEntries: 12, maxKnownDevices: 2 }, {}, { attackMode: { failuresThreshold: 4, windowMinutes: 30 } }, {},
];
for (let s = 0; s < riskConfigs.length; s += 1) {
  const w = world();
  const risk = createRisk({ store: w.store, clock: w.clock, config: riskConfigs[s], onError: w.onError });
  const steps = await riskSteps(w, risk, 44, { outage: s >= 4, failureRate: s === 2 || s === 5 ? 0.95 : 0.7 });
  riskScenarios.push({ config: riskConfigs[s], steps });
}
{
  // Respelling cannot dodge the account counters (security-hardening test), recovery after success,
  // enumeration and attack mode.
  const w = world();
  const risk = createRisk({ store: w.store, clock: w.clock, onError: w.onError });
  const steps = [];
  const rec = async (keys, outcome, context = {}) => {
    await risk.recordOutcome('login', keys, outcome, context);
    steps.push({ op: 'record', action: 'login', keys, outcome, context: wireCtx(context), ...w.take() });
  };
  const assess = async (keys, context) => {
    const result = await risk.assess('login', keys, context);
    steps.push({ op: 'assess', action: 'login', keys, context: wireCtx(context), expect: assessmentWire(result), ...w.take() });
  };
  const browser = { signals: { deviceId: 'dev-1', jsOk: true, fillTimeMs: 3000 }, userAgent: UAS[2] };
  for (const spelling of ['Bob', ' bob ', 'ｂｏｂ']) await rec({ ip: '203.0.113.20', account: spelling }, 'failure');
  const since = w.now() - 60_000;
  const respelled = await risk.failuresSince({ ip: '198.51.100.1', account: 'BOB' }, {}, since);
  steps.push({ op: 'failuresSince', keys: { ip: '198.51.100.1', account: 'BOB' }, context: wireCtx({}), since, expect: { value: respelled }, ...w.take() });
  const carol = { ip: '198.51.100.7', account: 'carol', subject: 'carol' };
  for (let i = 0; i < 3; i += 1) await rec(carol, 'failure', browser);
  await assess(carol, browser);
  await rec(carol, 'success', browser);
  await assess(carol, browser);
  await assess(carol, { ...browser, signals: { ...browser.signals, deviceId: 'new-phone' } });
  await assess(carol, { ...browser, signals: { jsOk: true } });
  for (const subject of ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7']) await assess({ ip: '203.0.113.99', subject }, browser);
  for (let i = 0; i < 12; i += 1) await rec({ ip: `198.51.100.${80 + i}` }, 'failure');
  steps.push({ op: 'underAttack', expect: await risk.isUnderAttack(), ...w.take() });
  await assess({ ip: '203.0.113.50' }, browser);
  riskScenarios.push({ config: {}, steps });
}
{
  const w = world();
  const config = { attackMode: { failuresThreshold: 3, windowMinutes: 5, scoreBoost: 30 } };
  const risk = createRisk({ store: w.store, clock: w.clock, config, onError: w.onError });
  const steps = [];
  const ctx = { signals: { deviceId: 'bot-1', jsOk: true, untrusted: true }, userAgent: UAS[2] };
  const result = await risk.assess('login', { ip: '198.51.100.77' }, ctx);
  steps.push({ op: 'assess', action: 'login', keys: { ip: '198.51.100.77' }, context: wireCtx(ctx), expect: assessmentWire(result), ...w.take() });
  for (let i = 0; i < 3; i += 1) {
    await risk.recordOutcome('login', { ip: `198.51.100.${80 + i}` }, 'failure', {});
    steps.push({ op: 'record', action: 'login', keys: { ip: `198.51.100.${80 + i}` }, outcome: 'failure', context: wireCtx({}), ...w.take() });
  }
  steps.push({ op: 'underAttack', expect: await risk.isUnderAttack(), ...w.take() });
  w.advance(6 * 60_000);
  steps.push({ op: 'advance', ms: 6 * 60_000 });
  steps.push({ op: 'underAttack', expect: await risk.isUnderAttack(), ...w.take() });
  riskScenarios.push({ config, steps });
}

// ---- 7. clearance scenarios ----
const clearanceScenarios = [];
const FAMILY = { 'send-sms': 'sms', 'verify-sms': 'sms', 'resend-sms': 'sms' };
const CLEAR_ACTIONS = ['login', 'send-sms', 'verify-sms', 'resend-sms'];
const REASON_POOL = [...Array.from({ length: 24 }, () => []), ['ipFailures15m'], ['accountFailures15m', 'newDevice'], ['webdriver'], ['missingJs'], ['fastFill'], ['automationUserAgent'], ['tampered'], ['untrusted'], ['noDevice']];
const randomAssessment = () => ({
  score: pick([20, 25, 30, 30, 35, 35, 40, 95]),
  underAttack: chance(0.06),
  reasons: pick(REASON_POOL),
  degraded: chance(0.04),
});
const randomScope = (pool) => {
  const scope = { action: pick(pool.actions), ip: pick(pool.ips), deviceId: pick(pool.devices) ?? null };
  const sub = pick(pool.subjects);
  if (sub !== undefined) scope.subject = sub;
  const acct = pick(pool.accounts);
  if (acct !== undefined) scope.account = acct;
  return scope;
};
const nodeScope = (s) => ({ action: s.action, ip: s.ip, deviceId: s.deviceId ?? undefined, subject: s.subject, account: s.account });
const COSTS = [0, 0, 0, 0, 0, 0, 1, 1, 1, 2, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 1e12, -1];

const clearanceConfigs = [
  { opts: {}, risk: true, family: true },
  { opts: { costlyBudget: 1 }, risk: true, family: true },
  { opts: { costlyBudget: 3, maxNewFailures: 0 }, risk: true, family: false },
  { opts: { scoreMargin: 5, ttlSeconds: 120 }, risk: false, family: true },
  { opts: { ttlSeconds: 0 }, risk: true, family: false },
  { opts: {}, risk: true, family: true, outage: true },
  { opts: { costlyBudget: 5, ttlSeconds: 600, maxNewFailures: 4 }, risk: true, family: true },
];
for (const cfg of clearanceConfigs) {
  const w = world();
  const risk = cfg.risk ? createRisk({ store: w.store, clock: w.clock, onError: w.onError }) : undefined;
  const family = cfg.family ? (action) => FAMILY[action] ?? action : undefined;
  const clearance = createClearance({ store: w.store, risk, clock: w.clock, family, onError: w.onError, ...cfg.opts });
  const pool = {
    actions: CLEAR_ACTIONS, ips: ['203.0.113.5', '203.0.113.77', '198.51.100.9', '2001:db8:abcd::1'],
    devices: ['d1', 'd1', 'd2', undefined], subjects: [undefined, undefined, '+98912', ' +98912 ', 'Bob'], accounts: ['bob', 'alice', undefined],
  };
  const steps = [];
  const fixed = randomScope({ ...pool, actions: ['send-sms'], devices: ['d1'], subjects: [undefined], accounts: ['bob'] });
  const emit = (step) => steps.push({ ...step, ...w.take() });
  for (let i = 0; i < 46; i += 1) {
    const scope = chance(0.75) ? fixed : randomScope(pool);
    const r = random();
    if (r < 0.14) {
      const ms = pick([0, 1000, 59_000, 600_000, 1_700_000, 1_801_000, 7_200_000]);
      w.advance(ms);
      steps.push({ op: 'advance', ms });
    } else if (r < 0.19 && cfg.outage) {
      w.down = !w.down;
      steps.push({ op: 'storeDown', down: w.down });
    } else if (r < 0.43) {
      const level = chance(0.85) ? 'captcha' : pick(['pow', 'checkbox']);
      const accessible = chance(0.1);
      const assessment = randomAssessment();
      const cost = pick(COSTS);
      const proof = mintProof(scope.action, level, 'slider', undefined, w.now(), accessible);
      const granted = await clearance.grant(proof, nodeScope(scope), assessment, cost);
      emit({ op: 'grant', proof: { level, accessible, action: scope.action }, scope, assessment, cost: wireNum(cost), expect: granted });
    } else if (r < 0.8) {
      const assessment = randomAssessment();
      const cost = pick(COSTS);
      const ok = await clearance.check(nodeScope(scope), assessment, cost);
      emit({ op: 'check', scope, assessment, cost: wireNum(cost), expect: ok });
    } else if (r < 0.88) {
      await clearance.revoke(nodeScope(scope));
      emit({ op: 'revoke', scope });
    } else if (risk !== undefined) {
      const keys = { ip: scope.ip, ...(scope.account === undefined ? {} : { account: scope.account }) };
      const context = { signals: scope.deviceId === null ? {} : { deviceId: scope.deviceId } };
      await risk.recordOutcome('login', keys, 'failure', context);
      emit({ op: 'record', action: 'login', keys, outcome: 'failure', context: wireCtx(context) });
    }
  }
  clearanceScenarios.push({ options: cfg.opts, risk: cfg.risk, family: cfg.family ? FAMILY : null, steps });
}
{
  // Scripted: grant, spend the budget of 3, then a new puzzle; hostile costs.
  const w = world();
  const risk = createRisk({ store: w.store, clock: w.clock, onError: w.onError });
  const clearance = createClearance({ store: w.store, risk, clock: w.clock, costlyBudget: 3, onError: w.onError });
  const scope = { action: 'send-sms', ip: '203.0.113.9', deviceId: 'dev-1' };
  const ok = { score: 0, underAttack: false, reasons: [], degraded: false };
  const steps = [];
  const grant = async (cost) => {
    const proof = mintProof('send-sms', 'captcha', 'slider', undefined, w.now(), false);
    const expect = await clearance.grant(proof, nodeScope(scope), ok, cost);
    steps.push({ op: 'grant', proof: { level: 'captcha', accessible: false, action: 'send-sms' }, scope, assessment: ok, cost: wireNum(cost), expect, ...w.take() });
  };
  const check = async (cost) => {
    const expect = await clearance.check(nodeScope(scope), ok, cost);
    steps.push({ op: 'check', scope, assessment: ok, cost: wireNum(cost), expect, ...w.take() });
  };
  await grant(1);
  for (let i = 0; i < 4; i += 1) await check(1);
  await grant(1);
  for (let i = 0; i < 5; i += 1) await check(0);
  await grant(0);
  for (const cost of [Number.NaN, Number.POSITIVE_INFINITY, 1e12]) {
    await grant(1);
    await check(cost);
  }
  clearanceScenarios.push({ options: { costlyBudget: 3 }, risk: true, family: null, steps });
}

const out = {
  generatedBy: 'tools/vectors-risk.mjs', t0: T0, ipPrefix: ipCases, dimensionKeys: dimensionCases,
  riskConfig: configCases, levelFor: levelCases, score: scoreCases, rateLimit: rateScenarios, risk: riskScenarios,
  clearance: clearanceScenarios,
};
const target = resolve(here, '../tests/Fixtures/risk-vectors.json');
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, JSON.stringify(out));
const count = (list) => list.reduce((n, s) => n + s.steps.length, 0);
console.log(JSON.stringify({
  ip: ipCases.length, dimension: dimensionCases.length, config: configCases.length, level: levelCases.length,
  score: scoreCases.length, rateSteps: count(rateScenarios), riskSteps: count(riskScenarios), clearanceSteps: count(clearanceScenarios),
}));
