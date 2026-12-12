import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeRateLimit } from '../worker/rate-limit';

test('global rate limiter allows the configured burst and blocks the next request', () => {
  let state = undefined;
  for (let i = 0; i < 20; i++) {
    const result = consumeRateLimit(state, 1000, 20, 60);
    assert.equal(result.allowed, true);
    state = result.state;
  }
  assert.equal(consumeRateLimit(state, 1000, 20, 60).allowed, false);
});

test('global rate limiter resets the window after expiry', () => {
  const first = consumeRateLimit(undefined, 1000, 1, 60);
  assert.equal(first.allowed, true);
  assert.equal(consumeRateLimit(first.state, 61000, 1, 60).allowed, true);
});
