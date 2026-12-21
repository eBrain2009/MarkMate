import assert from 'node:assert/strict';
import test from 'node:test';
import { getNextTheme, resolveInitialTheme } from './theme.ts';

test('resolveInitialTheme honors explicit stored preferences over system preference', () => {
  assert.equal(resolveInitialTheme({ stored: 'dark', prefersDark: false }), 'dark');
  assert.equal(resolveInitialTheme({ stored: 'light', prefersDark: true }), 'light');
});

test('resolveInitialTheme falls back to system preference when stored value is missing or invalid', () => {
  assert.equal(resolveInitialTheme({ stored: null, prefersDark: true }), 'dark');
  assert.equal(resolveInitialTheme({ stored: null, prefersDark: false }), 'light');
  assert.equal(resolveInitialTheme({ stored: 'sepia', prefersDark: true }), 'dark');
  assert.equal(resolveInitialTheme({ stored: undefined, prefersDark: false }), 'light');
});

test('getNextTheme toggles cleanly between light and dark', () => {
  assert.equal(getNextTheme('light'), 'dark');
  assert.equal(getNextTheme('dark'), 'light');
});
