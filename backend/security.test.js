import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidSetupToken,
  PASSWORD_MIN_LENGTH,
  publicUser,
  sameOriginRequest,
  validatePassword,
} from './security.js';
import { decodeCursor, encodeCursor } from './cursors.js';

test('setup token comparison rejects missing, empty, and incorrect values', () => {
  assert.equal(isValidSetupToken(undefined, 'secret'), false);
  assert.equal(isValidSetupToken('secret', ''), false);
  assert.equal(isValidSetupToken('other', 'secret'), false);
  assert.equal(isValidSetupToken('secret', 'secret'), true);
});

test('password policy requires a bounded password of at least 12 characters', () => {
  assert.equal(PASSWORD_MIN_LENGTH, 12);
  assert.equal(validatePassword('short'), false);
  assert.equal(validatePassword('long-enough-password'), true);
  assert.equal(validatePassword('x'.repeat(1025)), false);
});

test('unsafe requests require a matching origin and host', () => {
  const request = (origin, protocol = 'https', host = 'app.example.test') => ({
    protocol,
    get: (name) => (name === 'origin' ? origin : host),
  });
  assert.equal(sameOriginRequest(request('https://app.example.test')), true);
  assert.equal(sameOriginRequest(request('https://evil.example.test')), false);
  assert.equal(sameOriginRequest(request(undefined)), false);
  assert.equal(sameOriginRequest(request('not a url')), false);
});

test('public user projection never returns password hashes or auth versions', () => {
  const result = publicUser({
    id: 'id-1',
    name: 'Admin',
    email: 'admin@example.test',
    username: 'admin',
    role: 'admin',
    active: true,
    password_hash: 'private-hash',
    auth_version: 99,
    accounts: ['account-1'],
  });
  assert.deepEqual(result, {
    id: 'id-1',
    name: 'Admin',
    email: 'admin@example.test',
    username: 'admin',
    role: 'admin',
    active: true,
    accounts: ['account-1'],
    lastLoginAt: null,
    lastSeenAt: null,
  });
});

test('chat cursors round-trip timestamp and ID and reject malformed values', () => {
  const row = {
    sort_time: '2026-11-26T10:00:00.000Z',
    id: '2a5a9e85-5631-4ce0-89a8-808ee8f5c27b',
  };
  const cursor = encodeCursor(row);
  assert.deepEqual(decodeCursor(cursor), {
    time: '2026-11-26T10:00:00.000Z',
    id: row.id,
  });
  assert.deepEqual(decodeCursor(undefined), { time: null, id: null });
  assert.throws(() => decodeCursor('not-a-cursor'), /Cursor chat tidak valid/);
});
