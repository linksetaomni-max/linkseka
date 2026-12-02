import test from 'node:test';
import assert from 'node:assert/strict';
import { friendlyGeminiError, generateGeminiReply } from './gemini.js';

test('Gemini REST wrapper sends server key and returns generated text', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      modelVersion: 'gemini-flash-lite-latest',
      candidates: [{ content: { parts: [{ text: 'Siap.' }] }, finishReason: 'STOP' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const result = await generateGeminiReply({
    apiKey: 'test-secret', model: 'models/gemini-flash-lite-latest',
    contents: [{ role: 'user', parts: [{ text: 'Halo' }] }],
  });
  assert.equal(result.text, 'Siap.');
  assert.equal(result.model, 'gemini-flash-lite-latest');
  assert.equal(request.options.headers['x-goog-api-key'], 'test-secret');
  assert.equal(request.url.includes('test-secret'), false);
});

test('Gemini wrapper maps quota errors to a useful message', async (t) => {
  const previousFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = previousFetch; });
  globalThis.fetch = async () => new Response(JSON.stringify({ error: { message: 'quota', status: 'RESOURCE_EXHAUSTED' } }), { status: 429 });
  await assert.rejects(
    generateGeminiReply({ apiKey: 'test-secret', model: 'gemini-flash-lite-latest', contents: [] }),
    (error) => error.status === 429 && friendlyGeminiError(error).includes('Kuota'),
  );
});
