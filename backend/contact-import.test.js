import assert from 'node:assert/strict';
import test from 'node:test';
import { getContactImportValues } from './contact-import.js';

test('reads saved WhatsApp contact names and normalizes international numbers', () => {
  assert.deepEqual(
    getContactImportValues({
      'saved name': '  Saved Contact  ',
      'public name': 'WhatsApp Profile',
      'phone number': '+62 817-390-489',
    }),
    { name: 'Saved Contact', phone: '62817390489' },
  );
});

test('falls back to the public name and formatted phone when saved values are absent', () => {
  assert.deepEqual(
    getContactImportValues({
      'saved name': '',
      'public name': 'WhatsApp Profile',
      'formatted phone': '+62 817-390-489',
    }),
    { name: 'WhatsApp Profile', phone: '62817390489' },
  );
});
