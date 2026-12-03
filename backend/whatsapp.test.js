import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchWhatsAppMessages, restoreWhatsAppSessions } from './whatsapp.js';

test('resets persisted connection statuses before restoring sessions', async () => {
  const statuses = new Map([
    ['account-1', 'connected'],
    ['account-2', 'connecting'],
  ]);
  const queries = [];
  const pool = {
    async query(sql) {
      queries.push(sql);
      if (sql.startsWith('UPDATE accounts SET status')) {
        for (const accountId of statuses.keys()) statuses.set(accountId, 'disconnected');
        return { rows: [] };
      }
      if (sql.startsWith('SELECT id FROM accounts WHERE has_creds = true')) {
        return { rows: [] };
      }
      throw new Error(`Unexpected query: ${sql}`);
    },
  };

  await restoreWhatsAppSessions(pool, () => {}, () => {});

  assert.deepEqual([...statuses.values()], ['disconnected', 'disconnected']);
  assert.match(queries[0], /UPDATE accounts SET status = 'disconnected'/);
});

test('dispatches incoming notify messages and enables AI replies', () => {
  const received = [];
  const session = {
    onIncoming: async (...args) => received.push(args),
  };
  const message = { key: { id: 'notify-1' } };

  dispatchWhatsAppMessages('account-1', session, { type: 'notify', messages: [message] });

  assert.deepEqual(received, [['account-1', message, { allowAiReply: true }]]);
});

test('dispatches offline append messages without triggering AI replies', () => {
  const received = [];
  const session = {
    onIncoming: async (...args) => received.push(args),
  };
  const message = { key: { id: 'append-1' } };

  dispatchWhatsAppMessages('account-1', session, { type: 'append', messages: [message] });

  assert.deepEqual(received, [['account-1', message, { allowAiReply: false }]]);
});

test('ignores unsupported upsert types and sessions without a handler', () => {
  let received = false;
  const session = { onIncoming: () => { received = true; } };
  const message = { key: { id: 'history-sync-1' } };

  dispatchWhatsAppMessages('account-1', session, { type: 'other', messages: [message] });
  dispatchWhatsAppMessages('account-1', {}, { type: 'notify', messages: [message] });

  assert.equal(received, false);
});
