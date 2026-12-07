import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectImageMimeType,
  escapeLikePattern,
  isValidSetupToken,
  isValidUuid,
  PASSWORD_MIN_LENGTH,
  publicUser,
  sameOriginRequest,
  sameOriginSocketRequest,
  validatePassword,
  validateWhatsAppJid,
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

test('UUID, JID, and LIKE wildcard helpers validate and sanitize inputs', () => {
  assert.equal(isValidUuid('2a5a9e85-5631-4ce0-89a8-808ee8f5c27b'), true);
  assert.equal(isValidUuid('../etc/passwd'), false);
  assert.equal(isValidUuid(null), false);

  assert.equal(validateWhatsAppJid('6281234567890@s.whatsapp.net'), true);
  assert.equal(validateWhatsAppJid('120363000000000000@g.us'), true);
  assert.equal(validateWhatsAppJid('bad jid@s.whatsapp.net'), false);
  assert.equal(validateWhatsAppJid('6281234567890@evil.net'), false);

  assert.equal(escapeLikePattern('100%_test\\ok'), '100\\%\\_test\\\\ok');
});

test('sameOriginRequest enforces host hygiene, cross-site fetch metadata, and allowlists', () => {
  const mkReq = (headers, protocol = 'https') => ({
    protocol,
    get: (name) => headers[name.toLowerCase()],
  });
  assert.equal(
    sameOriginRequest(mkReq({ origin: 'https://app.example.test', host: 'app.example.test', 'sec-fetch-site': 'cross-site' })),
    false,
  );
  assert.equal(
    sameOriginRequest(mkReq({ origin: 'javascript:alert(1)', host: 'app.example.test' })),
    false,
  );
  assert.equal(
    sameOriginRequest(mkReq({ origin: 'https://app.example.test', host: 'evil.test/foo' })),
    false,
  );
  assert.equal(
    sameOriginRequest(
      mkReq({ origin: 'https://desktop.example.test', host: 'api.example.test' }),
      ['https://desktop.example.test'],
    ),
    true,
  );
});

test('same-origin socket polling without Origin is allowed but cross-site requests are denied', () => {
  const mkReq = (headers, protocol = 'https') => ({
    protocol,
    get: (name) => headers[name.toLowerCase()],
  });

  assert.equal(
    sameOriginSocketRequest(mkReq({ host: 'app.example.test', 'sec-fetch-site': 'same-origin' })),
    true,
  );
  assert.equal(
    sameOriginSocketRequest(mkReq({ host: 'app.example.test', 'sec-fetch-site': 'cross-site' })),
    false,
  );
  assert.equal(
    sameOriginSocketRequest(mkReq({ host: 'app.example.test' })),
    false,
  );
  assert.equal(
    sameOriginSocketRequest(mkReq({ host: 'evil.test/path', 'sec-fetch-site': 'same-origin' })),
    false,
  );
  assert.equal(
    sameOriginSocketRequest(
      mkReq({ origin: 'https://app.example.test', host: 'app.example.test' }),
    ),
    true,
  );
});

test('detectImageMimeType validates JPEG, PNG, and WebP magic bytes', () => {
  assert.equal(detectImageMimeType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'image/jpeg');
  assert.equal(detectImageMimeType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'image/png');
  assert.equal(detectImageMimeType(Buffer.from('RIFF1234WEBP')), 'image/webp');
  assert.equal(detectImageMimeType(Buffer.from('<html><script>alert(1)</script></html>')), null);
  assert.equal(detectImageMimeType(Buffer.from([1, 2, 3])), null);
});
