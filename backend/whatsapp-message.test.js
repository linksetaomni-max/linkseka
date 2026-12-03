import test from 'node:test';
import assert from 'node:assert/strict';
import { extractWhatsAppText } from './whatsapp-message.js';

test('extracts plain text and wrapped WhatsApp messages', () => {
  assert.equal(extractWhatsAppText({ message: { conversation: 'Halo' } }), 'Halo');
  assert.equal(extractWhatsAppText({ message: { extendedTextMessage: { text: 'Apa kabar?' } } }), 'Apa kabar?');
  assert.equal(extractWhatsAppText({ message: { ephemeralMessage: { message: { imageMessage: { caption: 'Lihat ini' } } } } }), 'Lihat ini');
  assert.equal(extractWhatsAppText({ message: { viewOnceMessageV2: { message: { conversation: 'Pesan sekali lihat' } } } }), 'Pesan sekali lihat');
  assert.equal(extractWhatsAppText({ message: { protocolMessage: {} } }), '');
});
