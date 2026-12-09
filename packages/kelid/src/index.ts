export { createKelid, parseSolution } from './kelid.js';
export type { ChallengeRequest, Kelid, KelidEvent, KelidOptions, VerifyContext } from './kelid.js';
export {
  KELID_FAILURE_REASONS,
  KELID_LEVELS,
  DEFAULT_KELID_TYPES,
  KELID_TYPES,
  KelidError,
  KelidProof,
  type KelidChallenge,
  type KelidFailureReason,
  type KelidInput,
  type KelidLevel,
  type KelidSolution,
  type KelidType,
  type KelidVerdict,
  type PowChallenge,
  type TraceSample,
} from './types.js';
export { POW_ALGORITHM, checkPow, powDigest, solvePow } from './pow.js';
export { TRACE_LIMITS, type TraceLimits } from './puzzle/trace-check.js';
export {
  DEFAULT_STYLE,
  STYLE_BOUNDS,
  defaultStyleSecret,
  deriveStyle,
  type StyleProfile,
} from './puzzle/style.js';
export { registerPromptLocale, type PromptLocale, type PromptSpec } from './puzzle/icons.js';
export { registerPromptGlyphs } from './puzzle/text.js';
export type { PromptGlyph } from './puzzle/prompt-glyphs.js';
export type { Painter } from './puzzle/families.js';
export type { PuzzleRenderer } from './puzzle/puzzle-generator.js';
export type { GeneratedPuzzle, PuzzleAnswer } from './puzzle/types.js';
export type { KelidStore } from './store.js';
export { memoryStore, redisStore } from './stores/index.js';
export type { MemoryStoreOptions, RedisLikeClient, RedisStoreOptions } from './stores/index.js';
export { ipPrefix } from './ip.js';
export {
  createRateLimiter,
  dimensionKeys,
  type RateLimitResult,
  type RateLimitRule,
  type RateLimiter,
  type RateLimiterOptions,
  type RequestKeys,
} from './rate-limit.js';
export {
  DEFAULT_RISK_CONFIG,
  resolveRiskConfig,
  type DeepPartial,
  type Factor,
  type RiskConfig,
} from './risk-config.js';
export { AUTOMATION_UA, levelFor, scoreRisk, EMPTY_SNAPSHOT } from './risk-score.js';
export { createRisk } from './risk.js';
export type {
  ClientSignals,
  Risk,
  RiskAssessment,
  RiskContext,
  RiskKeys,
  RiskLevel,
  RiskOptions,
  RiskSnapshot,
} from './risk.js';
export {
  createClearance,
  type Clearance,
  type ClearanceEndReason,
  type ClearanceOptions,
  type ClearanceScope,
} from './clearance.js';
export {
  KelidGateError,
  createGate,
  type ChallengeLimits,
  type ChallengeRequest as GateChallengeRequest,
  type Gate,
  type GateErrorCode,
  type GateOptions,
  type GateRequest,
  type GateResult,
  type OutOfBandRequest,
} from './gate.js';
export * from './http/index.js';
