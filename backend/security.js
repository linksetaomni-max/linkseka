import { timingSafeEqual } from 'node:crypto';

export const PASSWORD_MIN_LENGTH = 12;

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

export function sameOriginRequest(request) {
  const origin = request.get('origin');
  if (!origin) return false;

  try {
    return new URL(origin).origin === `${request.protocol}://${request.get('host')}`;
  } catch {
    return false;
  }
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
