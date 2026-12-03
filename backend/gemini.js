const GEMINI_API_ROOT = 'https://generativelanguage.googleapis.com/v1beta/models';

export async function generateGeminiReply({ apiKey, model, contents, systemInstruction, generationConfig = {} }) {
  if (!apiKey) throw Object.assign(new Error('GEMINI_API_KEY belum dikonfigurasi.'), { code: 'GEMINI_KEY_MISSING' });
  const modelName = String(model || 'gemini-flash-lite-latest').replace(/^models\//, '');
  const response = await fetch(`${GEMINI_API_ROOT}/${encodeURIComponent(modelName)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents,
      ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
      generationConfig,
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error?.message || `Gemini mengembalikan HTTP ${response.status}.`);
    error.status = response.status;
    error.code = result.error?.status || 'GEMINI_REQUEST_FAILED';
    throw error;
  }
  const text = (result.candidates?.[0]?.content?.parts || [])
    .map((part) => part.text || '')
    .join('')
    .trim();
  if (!text) throw Object.assign(new Error('Gemini tidak mengembalikan teks.'), { code: 'GEMINI_EMPTY_RESPONSE' });
  return { text, model: result.modelVersion || modelName, finishReason: result.candidates?.[0]?.finishReason || null };
}

export function friendlyGeminiError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'Gemini tidak merespons dalam 30 detik.';
  if (error?.status === 400) return 'Permintaan ke Gemini tidak valid. Periksa model dan pengaturan AI.';
  if (error?.status === 401 || error?.status === 403) return 'Key Gemini tidak valid atau belum memiliki akses API.';
  if (error?.status === 404) return 'Model Gemini tidak ditemukan atau belum tersedia untuk key ini.';
  if (error?.status === 429) return 'Kuota atau batas permintaan Gemini tercapai.';
  if (error?.status >= 500) return 'Layanan Gemini sedang bermasalah. Coba lagi sebentar.';
  return 'Tidak dapat menghubungi Gemini.';
}
