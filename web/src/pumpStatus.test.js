import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pumpStatus } from './pumpStatus.js';

test('active alarm takes precedence over run and control state', () => {
  for (const state of ['armed', 'backoff', 'run_backoff', 'disabled', 'settling']) {
    for (const running of [false, true]) {
      assert.equal(pumpStatus({ state, alarm: true, running }), 'fault');
    }
  }
});

test('cleared alarm shows pump run signal without ending back-off', () => {
  for (const state of ['armed', 'backoff', 'run_backoff', 'disabled', 'settling']) {
    assert.equal(pumpStatus({ state, alarm: false, running: false }), 'off');
    assert.equal(pumpStatus({ state, alarm: false, running: true }), 'on');
  }
});
