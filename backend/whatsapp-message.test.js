import test from 'node:test';
import assert from 'node:assert/strict';
import { extractWhatsAppMessage, extractWhatsAppText } from './whatsapp-message.js';

test('extracts plain text and wrapped WhatsApp messages', () => {
  assert.equal(extractWhatsAppText({ message: { conversation: 'Halo' } }), 'Halo');
  assert.equal(extractWhatsAppText({ message: { extendedTextMessage: { text: 'Apa kabar?' } } }), 'Apa kabar?');
  assert.equal(extractWhatsAppText({ message: { ephemeralMessage: { message: { imageMessage: { caption: 'Lihat ini' } } } } }), 'Lihat ini');
  assert.equal(extractWhatsAppText({ message: { viewOnceMessageV2: { message: { conversation: 'Pesan sekali lihat' } } } }), 'Pesan sekali lihat');
  assert.equal(extractWhatsAppText({ message: { locationMessage: { name: 'Kantor' } } }), '');
  assert.equal(extractWhatsAppText({ message: { protocolMessage: {} } }), '');
});

test('extracts incoming images and stickers, including wrapped content', () => {
  assert.deepEqual(
    extractWhatsAppMessage({
      message: { ephemeralMessage: { message: { imageMessage: { mimetype: 'image/png', caption: 'Foto' } } } },
    }),
    { text: 'Foto', mediaType: 'image', mimeType: 'image/png', mediaUrl: null },
  );
  assert.deepEqual(
    extractWhatsAppMessage({ message: { stickerMessage: {} } }),
    { text: '', mediaType: 'sticker', mimeType: 'image/webp', mediaUrl: null },
  );
  assert.deepEqual(
    extractWhatsAppMessage({
      message: { editedMessage: { message: { imageMessage: { mimetype: 'image/jpeg', caption: 'Foto edit' } } } },
    }),
    { text: 'Foto edit', mediaType: 'image', mimeType: 'image/jpeg', mediaUrl: null },
  );
  assert.deepEqual(
    extractWhatsAppMessage({
      message: { documentWithCaptionMessage: { message: { documentMessage: { mimetype: 'image/png', caption: 'Foto file' } } } },
    }),
    { text: 'Foto file', mediaType: 'image', mimeType: 'image/png', mediaUrl: null },
  );
});

test('extracts standard and live shared locations with validated map coordinates', () => {
  assert.deepEqual(
    extractWhatsAppMessage({
      message: { locationMessage: { degreesLatitude: -6.2, degreesLongitude: 106.8, name: 'Kantor' } },
    }),
    {
      text: 'Kantor',
      mediaType: 'location',
      mimeType: 'image/jpeg',
      mediaUrl: 'https://maps.google.com/?q=-6.2,106.8',
    },
  );
  assert.equal(
    extractWhatsAppMessage({ message: { liveLocationMessage: { degreesLatitude: 91, degreesLongitude: 0 } } }).mediaUrl,
    null,
  );
});
