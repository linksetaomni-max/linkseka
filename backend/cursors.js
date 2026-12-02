const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function encodeCursor(row) {
  return Buffer.from(`${new Date(row.sort_time).toISOString()}|${row.id}`).toString('base64url');
}

export function decodeCursor(value) {
  if (!value) return { time: null, id: null };
  if (typeof value !== 'string' || value.length > 256) {
    throw new Error('Cursor chat tidak valid.');
  }
  try {
    const [time, id, ...extra] = Buffer.from(value, 'base64url').toString('utf8').split('|');
    if (extra.length || !Number.isFinite(Date.parse(time)) || !UUID_PATTERN.test(id)) {
      throw new Error('Invalid cursor.');
    }
    return { time: new Date(time).toISOString(), id };
  } catch {
    throw new Error('Cursor chat tidak valid.');
  }
}
