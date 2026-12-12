import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiException, toUserMessage } from '../src/services/errors';

test('frontend exceptions preserve status, code, and retry behavior', () => {
  const error = new ApiException('حاول لاحقاً', { status: 429, code: 'RATE_LIMITED', requestId: 'req-1' });
  assert.equal(error.status, 429);
  assert.equal(error.code, 'RATE_LIMITED');
  assert.equal(error.requestId, 'req-1');
  assert.equal(error.retryable, true);
  assert.equal(toUserMessage(error), 'حاول لاحقاً');
});

test('frontend exceptions provide a safe network fallback', () => {
  assert.equal(toUserMessage(new ApiException('')), 'حدث خطأ غير متوقع. حاول مرة أخرى.');
  assert.equal(toUserMessage(new Error('')), 'حدث خطأ غير متوقع. حاول مرة أخرى.');
});
