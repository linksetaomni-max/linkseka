import { timingSafeEqual } from 'node:crypto';

export const PASSWORD_MIN_LENGTH = 12;
export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOST_PATTERN = /^[a-z0-9.-]+(:\d{1,5})?$/i;

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isValidSetupToken(candidate, expected) {
  if (typeof candidate !== 'string' || typeof expected !== 'string' || !expected) {
    return false;
  }

  const candidateBuffer = Buffer.from(candidate);
  const expectedBuffer = Buffer.from(expected);
  return (
    candidateBuffer.length === expectedBuffer.length &&
    timingSafeEqual(candidateBuffer, expectedBuffer)
  );
}

export function validatePassword(password) {
  return (
    typeof password === 'string' &&
    password.length >= PASSWORD_MIN_LENGTH &&
    password.length <= 1024
  );
}

export function sameOriginRequest(request, allowedOrigins = []) {
  const origin = request.get('origin');
  if (!origin) return false;
  const secFetchSite = request.get('sec-fetch-site');
  if (secFetchSite === 'cross-site' && !allowedOrigins.includes(origin)) return false;

  try {
    const parsedOrigin = new URL(origin);
    if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') return false;
    if (allowedOrigins.includes(parsedOrigin.origin)) return true;
    const host = request.get('host');
    if (typeof host !== 'string' || !HOST_PATTERN.test(host)) return false;
    return parsedOrigin.origin === `${request.protocol}://${host}`;
  } catch {
    return false;
  }
}

export function sameOriginSocketRequest(request, allowedOrigins = []) {
  const origin = request.get('origin');
  if (origin) return sameOriginRequest(request, allowedOrigins);
  if (request.get('sec-fetch-site') !== 'same-origin') return false;

  const host = request.get('host');
  return (
    typeof host === 'string' &&
    HOST_PATTERN.test(host) &&
    (request.protocol === 'http' || request.protocol === 'https')
  );
}

export function detectImageMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function escapeLikePattern(value) {
  return String(value || '').replace(/[\\%_]/g, '\\$&');
}

export function validateWhatsAppJid(jid) {
  return typeof jid === 'string' && /^[^\s@]{1,100}@(s\.whatsapp\.net|g\.us|lid)$/.test(jid);
}

export function publicUser(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    username: row.username,
    role: row.role,
    active: row.active,
    accounts: row.accounts || [],
    lastLoginAt: row.last_login_at ? new Date(row.last_login_at).getTime() : null,
    lastSeenAt: row.last_seen_at ? new Date(row.last_seen_at).getTime() : null,
  };
}
