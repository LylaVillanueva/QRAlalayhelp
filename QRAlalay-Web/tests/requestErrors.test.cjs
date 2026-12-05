const { test } = require('node:test');
const assert = require('node:assert/strict');

test('request capability failures are not mislabeled as internet failures or cancellation', async () => {
  const { friendlyRequestError } = await import('../src/services/requestErrors.js');
  const t = (key) => key;

  assert.equal(friendlyRequestError({ status: 404, code: 'REQUEST_NOT_FOUND' }, t), 'requestNotFound');
  assert.equal(friendlyRequestError({ status: 404, code: 'P0002' }, t), 'requestNotFound');
  assert.equal(friendlyRequestError({ status: 409, code: 'CANCELLATION_WINDOW_EXPIRED' }, t), 'cancellationWindowExpired');
  assert.equal(friendlyRequestError({ status: 409, code: 'CANCELLATION_NOT_ALLOWED_PROGRESS' }, t), 'cancellationProgressed');
  assert.equal(friendlyRequestError({ status: 503 }, t), 'serverUnavailable');
});
