/**
 * Unit checks for the 429/503 backoff in src/gemini.js.
 * No network, no key: attemptRound is injected as a fake.
 * Delays are shrunk via env before import so the test runs instantly.
 */
process.env.GEMINI_RETRY_DELAYS_MS = '1,1';
delete process.env.GEMINI_API_KEY;
delete process.env.GEMINI_FALLBACK_MODEL;

const { isRetryableError, roundWithRetry } = await import('../src/gemini.js');

let passed = 0, failed = 0;
function check(name, ok) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  ok ? passed++ : failed++;
}
const err = (status) => Object.assign(new Error(`HTTP ${status}`), { status });
const noop = () => {};

// isRetryableError classification
check('429 retryable', isRetryableError(err(429)));
check('503 retryable', isRetryableError(err(503)));
check('400 not retryable', !isRetryableError(err(400)));
check('500 not retryable', !isRetryableError(err(500)));

// 429 twice, then success -> 3 attempts, result returned
{
  let calls = 0;
  const fake = async () => { calls++; if (calls < 3) throw err(429); return { roundText: 'ok', toolCalls: new Map() }; };
  const r = await roundWithRetry([], noop, { emitted: false }, fake);
  check('429,429,success returns after 3 attempts', calls === 3 && r.roundText === 'ok');
}

// 429 forever -> throws after 1 + 2 retries
{
  let calls = 0;
  const fake = async () => { calls++; throw err(429); };
  let threw = null;
  try { await roundWithRetry([], noop, { emitted: false }, fake); } catch (e) { threw = e; }
  check('persistent 429 throws after 3 attempts', calls === 3 && threw?.status === 429);
}

// Text already emitted -> never retry (would repeat spoken words)
{
  let calls = 0;
  const fake = async () => { calls++; throw err(429); };
  let threw = null;
  try { await roundWithRetry([], noop, { emitted: true }, fake); } catch (e) { threw = e; }
  check('no retry after token emitted', calls === 1 && threw?.status === 429);
}

// Non-retryable error -> immediate throw
{
  let calls = 0;
  const fake = async () => { calls++; throw err(400); };
  let threw = null;
  try { await roundWithRetry([], noop, { emitted: false }, fake); } catch (e) { threw = e; }
  check('400 throws without retry', calls === 1 && threw?.status === 400);
}

console.log(`\n${passed}/${passed + failed} retry checks passed.`);
process.exit(failed ? 1 : 0);
