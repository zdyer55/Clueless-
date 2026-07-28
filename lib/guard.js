// Credit guard — protects your FASHN API credits from runaway spend.
//
// It sits in front of every LIVE try-on and enforces, in order:
//   1. Kill switch      — TRYON_DISABLE_LIVE forces mock (handled in tryon.js).
//   2. Concurrency cap   — no more than N live generations in flight at once.
//   3. Global daily cap  — at most N live generations per UTC day.
//   4. Per-IP hourly cap — one visitor can't drain the whole budget.
//   5. Low-balance floor — stop calling once credits reach a reserve threshold.
//
// When a limit is hit the default is to gracefully fall back to the local mock
// (so the site never breaks) unless GUARD_FALLBACK_TO_MOCK=false, in which case
// the request is refused with HTTP 429. All counters are in-memory, which is
// correct for a single always-on instance (Render / Railway / Fly / a VM).
// Multi-instance or serverless deploys would need a shared store (Redis); this
// is called out in the README.
import { getCredits } from './tryon.js';

const HOUR = 60 * 60 * 1000;

function int(v, dflt) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n >= 0 ? n : dflt;
}

export function guardConfig() {
  return {
    maxPerDay: int(process.env.MAX_TRYONS_PER_DAY, 50),
    maxPerIpPerHour: int(process.env.MAX_TRYONS_PER_IP_PER_HOUR, 8),
    maxConcurrent: int(process.env.MAX_CONCURRENT_TRYONS, 2),
    minCreditsReserve: int(process.env.MIN_CREDITS_RESERVE, 3),
    // Each live generation is assumed to cost this many credits (guard math only).
    creditsPerTryon: int(process.env.CREDITS_PER_TRYON, 1),
    // Graceful fallback to the mock on a limit hit is the default; opt out with
    // GUARD_FALLBACK_TO_MOCK=false to hard-refuse (HTTP 429) instead.
    fallbackToMock: process.env.GUARD_FALLBACK_TO_MOCK !== 'false',
    balanceCacheMs: int(process.env.CREDITS_CACHE_MS, 60_000),
  };
}

// ---- in-memory state ----
const state = {
  dayKey: '',
  dayCount: 0,
  active: 0,
  ipHits: new Map(), // ip -> number[] (timestamps within the last hour)
  balance: { value: null, at: 0 },
};

function utcDayKey(now) {
  return new Date(now).toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}
function rollDay(now) {
  const key = utcDayKey(now);
  if (key !== state.dayKey) {
    state.dayKey = key;
    state.dayCount = 0;
  }
}
function pruneIp(list, now) {
  return list.filter((t) => now > 0 && t > now - HOUR);
}

async function cachedBalance(now, cacheMs) {
  if (state.balance.value !== null && now - state.balance.at < cacheMs) {
    return state.balance.value;
  }
  const credits = await getCredits(); // null on error / not-live
  state.balance = { value: credits, at: now };
  return credits;
}

/**
 * Decide whether a live try-on may proceed for this request.
 * Reserves a concurrency slot + counters when it returns mode 'live'; the
 * caller MUST invoke the returned release() in a finally block.
 *
 * @param {string} ip
 * @param {number} now  Epoch ms (injectable for tests).
 * @returns {Promise<{mode:'live'|'mock', status?:number, reason?:string,
 *          retryAfter?:number, release:()=>void}>}
 */
export async function preflight(ip, now = Date.now()) {
  const cfg = guardConfig();
  const noop = () => {};
  const fallbackOrDeny = (reason, retryAfter) =>
    cfg.fallbackToMock
      ? { mode: 'mock', reason, release: noop }
      : { mode: 'mock', status: 429, reason, retryAfter, release: noop, deny: true };

  rollDay(now);

  // 2. Concurrency
  if (state.active >= cfg.maxConcurrent) {
    return fallbackOrDeny('Too many try-ons in progress right now.', 5);
  }
  // 3. Daily cap
  if (state.dayCount >= cfg.maxPerDay) {
    return fallbackOrDeny(
      `Daily live-try-on limit reached (${cfg.maxPerDay}). Resets at UTC midnight.`,
      secondsToUtcMidnight(now)
    );
  }
  // 4. Per-IP hourly cap
  const hits = pruneIp(state.ipHits.get(ip) || [], now);
  if (hits.length >= cfg.maxPerIpPerHour) {
    state.ipHits.set(ip, hits);
    return fallbackOrDeny(
      `Hourly limit reached for your connection (${cfg.maxPerIpPerHour}/hour).`,
      3600
    );
  }
  // 5. Low-balance floor
  const credits = await cachedBalance(now, cfg.balanceCacheMs);
  if (credits && typeof credits.total === 'number') {
    if (credits.total - cfg.creditsPerTryon < cfg.minCreditsReserve) {
      return fallbackOrDeny(
        `Credit balance is low (${credits.total}); holding the reserve of ${cfg.minCreditsReserve}.`,
        0
      );
    }
  }

  // Allow — reserve slot + counters.
  state.active += 1;
  state.dayCount += 1;
  hits.push(now);
  state.ipHits.set(ip, hits);
  // Optimistically decrement the cached balance so bursts see the drop
  // before the 60s cache refresh.
  if (state.balance.value?.total != null) {
    state.balance.value = {
      ...state.balance.value,
      total: state.balance.value.total - cfg.creditsPerTryon,
    };
  }

  let released = false;
  const release = ({ failed = false } = {}) => {
    if (released) return;
    released = true;
    state.active = Math.max(0, state.active - 1);
    if (failed) {
      // A call that never generated shouldn't burn our internal daily quota.
      state.dayCount = Math.max(0, state.dayCount - 1);
    }
  };
  return { mode: 'live', release };
}

function secondsToUtcMidnight(now) {
  const d = new Date(now);
  const next = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
  return Math.max(1, Math.round((next - now) / 1000));
}

/** Snapshot for the /api/config transparency panel. */
export function guardStatus(now = Date.now()) {
  rollDay(now);
  const cfg = guardConfig();
  return {
    maxPerDay: cfg.maxPerDay,
    usedToday: state.dayCount,
    remainingToday: Math.max(0, cfg.maxPerDay - state.dayCount),
    maxPerIpPerHour: cfg.maxPerIpPerHour,
    maxConcurrent: cfg.maxConcurrent,
    minCreditsReserve: cfg.minCreditsReserve,
    fallbackToMock: cfg.fallbackToMock,
    creditsRemaining: state.balance.value?.total ?? null,
  };
}

// Exposed for tests.
export function __reset() {
  state.dayKey = '';
  state.dayCount = 0;
  state.active = 0;
  state.ipHits = new Map();
  state.balance = { value: null, at: 0 };
}
