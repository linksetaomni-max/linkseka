import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  downloadMediaMessage,
  useMultiFileAuthState,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';

const sessions = new Map();
const dataRoot = process.env.LINKSENKA_DATA_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'LINKSENKA', 'whatsapp');

function authPath(accountId) {
  return path.join(dataRoot, accountId);
}

export function dispatchWhatsAppMessages(accountId, session, event) {
  const { messages, type } = event || {};
  if ((type !== 'notify' && type !== 'append') || !session.onIncoming) return;
  const allowAiReply = type === 'notify';
  for (const message of messages || []) {
    Promise.resolve(session.onIncoming(accountId, message, { allowAiReply })).catch((error) => {
      console.error('WhatsApp incoming message failed:', error.message);
    });
  }
}

export function getQr(accountId) {
  return sessions.get(accountId)?.qr || '';
}

export async function connectWhatsApp(pool, accountId, onIncoming, onStateChange) {
  const existing = sessions.get(accountId);
  if (existing?.socket) {
    if (onIncoming) existing.onIncoming = onIncoming;
    if (onStateChange) existing.onStateChange = onStateChange;
    return;
  }
  const session = existing || { socket: null, qr: '', stopping: false, starting: false, onIncoming, onStateChange };
  if (onIncoming) session.onIncoming = onIncoming;
  if (onStateChange) session.onStateChange = onStateChange;
  sessions.set(accountId, session);
  session.stopping = false;
  session.qr = '';
  await startSocket(pool, accountId, session);
}

async function startSocket(pool, accountId, session) {
  if (session.starting || session.stopping) return;
  session.starting = true;
  try {
    await mkdir(authPath(accountId), { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(authPath(accountId));
    const socket = makeWASocket({ auth: state, logger: pino({ level: 'warn' }), browser: ['LINKSENKA', 'Chrome', '1.0.0'] });
    session.socket = socket;
    socket.ev.on('creds.update', async () => {
      await saveCreds();
      await pool.query('UPDATE accounts SET has_creds = true, updated_at = now() WHERE id = $1', [accountId]);
    });
    socket.ev.on('messages.upsert', ({ messages, type }) => {
      dispatchWhatsAppMessages(accountId, session, { messages, type });
    });
    socket.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      console.info('WhatsApp connection update:', accountId, {
        connection: connection || 'pending',
        qr: Boolean(qr),
        disconnectCode: lastDisconnect?.error?.output?.statusCode || null,
        error: lastDisconnect?.error?.message || null,
      });
      if (qr) {
        try {
          session.qr = await QRCode.toDataURL(qr, { margin: 1, width: 320 });
          await pool.query("UPDATE accounts SET status = 'connecting', updated_at = now() WHERE id = $1", [accountId]);
        } catch (error) {
          session.qr = '';
          console.error('Gagal membuat QR WhatsApp:', error.message);
        }
        session.onStateChange?.(accountId);
      }
      if (connection === 'open') {
        session.qr = '';
        const phone = String(socket.user?.id || '').split(':')[0].replace(/\D/g, '');
        await pool.query(
          "UPDATE accounts SET status = 'connected', phone = $2, has_creds = true, connected_at = now(), updated_at = now() WHERE id = $1",
          [accountId, phone],
        );
        session.onStateChange?.(accountId);
      }
      if (connection === 'close') {
        session.socket = null;
        const loggedOut = lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut;
        if (loggedOut) {
          session.qr = '';
          await rm(authPath(accountId), { recursive: true, force: true });
          await pool.query("UPDATE accounts SET status = 'disconnected', phone = '', has_creds = false, connected_at = NULL, updated_at = now() WHERE id = $1", [accountId]);
        } else if (!session.stopping) {
          session.qr = '';
          await pool.query("UPDATE accounts SET status = 'connecting', updated_at = now() WHERE id = $1", [accountId]);
          setTimeout(() => startSocket(pool, accountId, session), 2500).unref();
        }
        session.onStateChange?.(accountId);
      }
    });
  } finally {
    session.starting = false;
  }
}

export async function logoutWhatsApp(pool, accountId) {
  const session = sessions.get(accountId);
  if (session) {
    session.stopping = true;
    session.qr = '';
    try {
      if (session.socket) await session.socket.logout();
    } catch {
      session.socket?.end(undefined);
    }
    sessions.delete(accountId);
  }
  await rm(authPath(accountId), { recursive: true, force: true });
  await pool.query(
    "UPDATE accounts SET status = 'disconnected', phone = '', has_creds = false, connected_at = NULL, updated_at = now() WHERE id = $1",
    [accountId],
  );
}

export async function restoreWhatsAppSessions(pool, onIncoming, onStateChange) {
  await pool.query("UPDATE accounts SET status = 'disconnected', updated_at = now()");
  const { rows } = await pool.query('SELECT id FROM accounts WHERE has_creds = true ORDER BY created_at');
  if (!rows.length) return;
  await mkdir(dataRoot, { recursive: true });
  for (const { id } of rows) {
    if (!existsSync(authPath(id))) continue;
    const session = { socket: null, qr: '', stopping: false, starting: false, onIncoming, onStateChange };
    sessions.set(id, session);
    await startSocket(pool, id, session);
  }
}

export async function sendWhatsAppMessage(accountId, jid, text, options = {}) {
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  const payload = options.image
    ? { image: options.image, caption: text || undefined }
    : { text };
  const result = await socket.sendMessage(jid, payload, options.quoted ? { quoted: options.quoted } : {});
  return { id: result?.key?.id || null };
}

export async function sendWhatsAppImage(accountId, jid, image, caption, options = {}) {
  return sendWhatsAppMessage(accountId, jid, caption, { ...options, image });
}

export function isWhatsAppConnected(accountId) {
  return Boolean(sessions.get(accountId)?.socket?.user);
}

export async function setWhatsAppTyping(accountId, jid, typing) {
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) return;
  await socket.sendPresenceUpdate(typing ? 'composing' : 'paused', jid);
}

export async function downloadWhatsAppMedia(accountId, message) {
  const socket = sessions.get(accountId)?.socket;
  return downloadMediaMessage(message, 'buffer', {}, {
    logger: socket?.logger || pino({ level: 'silent' }),
    reuploadRequest: (mediaMessage) => {
      if (!socket?.user) {
        throw Object.assign(new Error('Akun WhatsApp terputus saat mengunduh media.'), {
          code: 'WHATSAPP_DISCONNECTED',
        });
      }
      return socket.updateMediaMessage(mediaMessage);
    },
  });
}

export async function saveWhatsAppMedia(buffer, mimeType) {
  const extensions = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
  const extension = extensions[mimeType];
  if (!extension) throw Object.assign(new Error('Format gambar tidak didukung.'), { code: 'INVALID_MEDIA' });
  const fileId = `${randomUUID()}.${extension}`;
  const directory = path.join(dataRoot, 'attachments');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, fileId), buffer, { flag: 'wx' });
  return fileId;
}

export async function readWhatsAppMedia(fileId) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileId)) throw Object.assign(new Error('Lampiran tidak ditemukan.'), { code: 'NOT_FOUND' });
  const mimeType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[fileId.split('.').at(-1)];
  const buffer = await readFile(path.join(dataRoot, 'attachments', fileId));
  return { buffer, mimeType };
}

export async function removeWhatsAppMedia(fileId) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileId)) return;
  await rm(path.join(dataRoot, 'attachments', fileId), { force: true });
}

export async function revokeWhatsAppMessage(accountId, jid, messageId) {
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  return socket.sendMessage(jid, { delete: { remoteJid: jid, fromMe: true, id: messageId } });
}

export async function editWhatsAppMessage(accountId, jid, messageId, text) {
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  return socket.sendMessage(jid, { text, edit: { remoteJid: jid, fromMe: true, id: messageId } });
}

export async function deleteWhatsAppChat(accountId, jid, lastMessages) {
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  await socket.chatModify({ delete: true, lastMessages }, jid);
}
