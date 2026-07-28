// Unit tests for the credit guard — no network, deterministic clock.
import assert from 'node:assert';
import { preflight, guardStatus, __reset } from '../lib/guard.js';

// Force live-ish env so getCredits() is short-circuited to null (no network),
// which means the balance floor is skipped and we test the counters directly.
process.env.FASHN_API_KEY = '';
process.env.GUARD_FALLBACK_TO_MOCK = 'false'; // hard-deny so we can see limits
process.env.MAX_TRYONS_PER_DAY = '3';
process.env.MAX_TRYONS_PER_IP_PER_HOUR = '2';
process.env.MAX_CONCURRENT_TRYONS = '5';

const T0 = Date.UTC(2026, 6, 28, 12, 0, 0);

async function main() {
  __reset();

  // Per-IP hourly cap = 2: third from same IP is denied.
  let d1 = await preflight('1.1.1.1', T0);
  d1.release();
  let d2 = await preflight('1.1.1.1', T0 + 1000);
  d2.release();
  let d3 = await preflight('1.1.1.1', T0 + 2000);
  assert.strictEqual(d3.mode, 'mock');
  assert.strictEqual(d3.deny, true, 'third same-IP call should be denied');
  assert.strictEqual(d3.status, 429);
  console.log('✓ per-IP hourly cap enforced');

  // A different IP still works, until the global daily cap (3) is hit.
  let a = await preflight('2.2.2.2', T0 + 3000); a.release();      // day=3 now
  let b = await preflight('3.3.3.3', T0 + 4000);
  assert.strictEqual(b.deny, true, 'daily cap should block the 4th live call');
  console.log('✓ global daily cap enforced');

  // IP window resets after an hour.
  __reset();
  process.env.MAX_TRYONS_PER_DAY = '100';
  let e = await preflight('9.9.9.9', T0); e.release();
  let f = await preflight('9.9.9.9', T0 + 1000); f.release();
  let g = await preflight('9.9.9.9', T0 + 2000);
  assert.strictEqual(g.deny, true, 'blocked within the hour');
  let h = await preflight('9.9.9.9', T0 + 60 * 60 * 1000 + 1);
  assert.notStrictEqual(h.deny, true, 'allowed after the hour window slides');
  h.release && h.release();
  console.log('✓ per-IP window slides after an hour');

  // Daily counter resets across the UTC day boundary.
  __reset();
  process.env.MAX_TRYONS_PER_DAY = '1';
  process.env.MAX_TRYONS_PER_IP_PER_HOUR = '100';
  let i = await preflight('4.4.4.4', T0); i.release();
  let j = await preflight('4.4.4.4', T0 + 1000);
  assert.strictEqual(j.deny, true, 'second call same day blocked');
  const nextDay = T0 + 24 * 60 * 60 * 1000;
  let k = await preflight('4.4.4.4', nextDay);
  assert.notStrictEqual(k.deny, true, 'next UTC day resets the daily counter');
  k.release && k.release();
  console.log('✓ daily counter resets on UTC day change');

  // Failed-call release refunds the daily quota.
  __reset();
  process.env.MAX_TRYONS_PER_DAY = '1';
  let m = await preflight('5.5.5.5', T0);
  m.release({ failed: true });               // refund
  let n = await preflight('5.5.5.5', T0 + 1000);
  assert.notStrictEqual(n.deny, true, 'a failed call should not consume daily quota');
  n.release && n.release();
  console.log('✓ failed calls refund the daily quota');

  // guardStatus reports sane numbers.
  const st = guardStatus(T0);
  assert.ok(st.maxPerDay >= 1 && st.remainingToday <= st.maxPerDay);
  console.log('✓ guardStatus snapshot ok');

  console.log('All guard tests passed.');
}

main().catch((err) => {
  console.error('✗ guard test failed:', err);
  process.exit(1);
});
