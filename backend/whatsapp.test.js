import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchWhatsAppHistory,
  dispatchWhatsAppMessages,
  getWhatsAppSenderIdentity,
  readWhatsAppMedia,
  removeWhatsAppMedia,
  saveWhatsAppMedia,
} from './whatsapp.js';

test('uses verified phone JIDs and resolves numeric LIDs instead of displaying them as phone numbers', async () => {
  const direct = await getWhatsAppSenderIdentity({
    key: { remoteJid: '628123456789@s.whatsapp.net' },
    pushName: 'Nama Kontak',
  }, '628123456789@s.whatsapp.net');
  assert.equal(direct.phone, '628123456789');
  assert.equal(direct.name, '628123456789');

  const lid = await getWhatsAppSenderIdentity({
    key: {
      remoteJid: '123456789@lid',
      remoteJidAlt: '628987654321@s.whatsapp.net',
    },
  }, '123456789@lid');
  assert.equal(lid.phone, '628987654321');
  assert.equal(lid.name, '628987654321');

  const resolvedLid = await getWhatsAppSenderIdentity({
    key: { remoteJid: '123456789@lid' },
    pushName: 'Nama Kontak',
  }, '123456789@lid', async () => '628111222333@s.whatsapp.net');
  assert.equal(resolvedLid.phone, '628111222333');
  assert.equal(resolvedLid.name, '628111222333');

  const unresolvedLid = await getWhatsAppSenderIdentity({
    key: { remoteJid: '123456789@lid' },
    pushName: 'Nama Kontak',
  }, '123456789@lid');
  assert.equal(unresolvedLid.phone, '');
  assert.equal(unresolvedLid.name, 'Nama Kontak');

  const groupSender = await getWhatsAppSenderIdentity({
    key: {
      remoteJid: 'group@g.us',
      participant: '987654321@lid',
      participantAlt: '628222333444@s.whatsapp.net',
    },
  }, 'group@g.us');
  assert.equal(groupSender.phone, '628222333444');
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

test('dispatches offline append messages without triggering AI replies', async () => {
  const received = [];
  const session = {
    onIncoming: async (...args) => received.push(args),
  };
  const message = { key: { id: 'append-1', remoteJid: 'contact@s.whatsapp.net' } };

  await dispatchWhatsAppMessages('account-1', session, { type: 'append', messages: [message] });

  assert.deepEqual(received, [['account-1', message, {
    allowAiReply: false,
    isHistory: true,
    notifySync: true,
  }]]);
});

test('ignores unsupported upsert types and sessions without a handler', () => {
  let received = false;
  const session = { onIncoming: () => { received = true; } };
  const message = { key: { id: 'history-sync-1' } };

  dispatchWhatsAppMessages('account-1', session, { type: 'other', messages: [message] });
  dispatchWhatsAppMessages('account-1', {}, { type: 'notify', messages: [message] });

  assert.equal(received, false);
});

test('limits history sync to 100 chats and 50 most recent messages per chat across batches', async () => {
  const received = [];
  const session = {
    onIncoming: async (...args) => received.push(args),
  };
  const chats = Array.from({ length: 101 }, (_, index) => ({ id: `chat-${index}@s.whatsapp.net` }));
  const messages = Array.from({ length: 60 }, (_, index) => ({
    key: { remoteJid: 'chat-0@s.whatsapp.net', id: `message-${index}` },
    messageTimestamp: index + 1,
  }));

  await dispatchWhatsAppHistory('account-1', session, { chats, messages });
  await dispatchWhatsAppHistory('account-1', session, {
    chats: [{ id: 'chat-100@s.whatsapp.net' }],
    messages: [
      { key: { remoteJid: 'chat-100@s.whatsapp.net', id: 'excluded-chat' }, messageTimestamp: 61 },
      { key: { remoteJid: 'chat-0@s.whatsapp.net', id: 'excluded-message' }, messageTimestamp: 61 },
    ],
  });

  assert.equal(received.length, 50);
  assert.equal(session.historyChatIds.size, 100);
  assert.equal(session.historyChatIds.has('chat-99@s.whatsapp.net'), true);
  assert.equal(session.historyChatIds.has('chat-100@s.whatsapp.net'), false);
  assert.deepEqual(
    received.map(([, message]) => message.key.id),
    Array.from({ length: 50 }, (_, index) => `message-${59 - index}`),
  );
  assert.equal(received.at(-1)[2].notifySync, true);
  assert.equal(received.slice(0, -1).every(([, , options]) => options.notifySync === false), true);
});
