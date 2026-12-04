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
import {
  detectImageMimeType,
  isValidUuid,
  validateWhatsAppJid,
} from './security.js';

const sessions = new Map();
const MAX_MEDIA_BYTES = 10 * 1024 * 1024;
const MAX_HISTORY_CHATS = 100;
const MAX_HISTORY_MESSAGES_PER_CHAT = 25;
const ALLOWED_IMAGE_EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const dataRoot = process.env.LINKSENKA_DATA_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'LINKSENKA', 'whatsapp');

function phoneNumberFromJid(jid) {
  const [user, server] = String(jid || '').split('@');
  if (!['s.whatsapp.net', 'hosted', 'c.us'].includes(server)) return '';
  const phone = user.split(':')[0].replace(/\D/g, '');
  return phone.length >= 7 && phone.length <= 15 ? phone : '';
}

function isLidJid(jid) {
  return String(jid || '').endsWith('@lid') || String(jid || '').endsWith('@hosted.lid');
}

export async function resolveWhatsAppPhoneNumber(jid, resolvePhoneForLid) {
  const phone = phoneNumberFromJid(jid);
  if (phone || !isLidJid(jid) || !resolvePhoneForLid) return phone;
  try {
    return phoneNumberFromJid(await resolvePhoneForLid(jid));
  } catch (error) {
    console.error('WhatsApp LID phone lookup failed:', error.message);
    return '';
  }
}

export async function getWhatsAppSenderIdentity(message, chatJid, resolvePhoneForLid) {
  const key = message?.key || {};
  const isGroup = String(chatJid || '').endsWith('@g.us');
  const jidCandidates = isGroup
    ? [key.participantAlt, key.participant, key.remoteJidAlt, key.remoteJid]
    : [key.remoteJidAlt, key.remoteJid, chatJid];

  let phone = '';
  for (const candidate of jidCandidates) {
    if (!candidate || String(candidate).endsWith('@g.us') || String(candidate).endsWith('@broadcast')) continue;
    phone = await resolveWhatsAppPhoneNumber(candidate, resolvePhoneForLid);
    if (phone) break;
  }

  const pushName = String(message?.pushName || '').trim().slice(0, 120);
  return {
    phone,
    name: phone || pushName || 'Kontak WhatsApp',
  };
}

function authPath(accountId) {
  if (!isValidUuid(accountId)) {
    throw Object.assign(new Error('ID akun WhatsApp tidak valid.'), { status: 400, code: 'INVALID_DATA' });
  }
  return path.join(dataRoot, accountId);
}

async function updateLidChatPhoneNumbers(pool, accountId, session) {
  if (!session.resolvePhoneForLid) return;
  const { rows } = await pool.query(
    `SELECT id, wa_jid FROM chats
     WHERE account_id = $1 AND phone = ''
       AND (wa_jid LIKE '%@lid' OR wa_jid LIKE '%@hosted.lid')
     ORDER BY COALESCE(last_message_at, created_at) DESC
     LIMIT $2`,
    [accountId, MAX_HISTORY_CHATS],
  );
  for (const chat of rows) {
    const phone = await resolveWhatsAppPhoneNumber(chat.wa_jid, session.resolvePhoneForLid);
    if (!phone) continue;
    await pool.query(
      "UPDATE chats SET phone = $1, updated_at = now() WHERE id = $2 AND phone = ''",
      [phone, chat.id],
    );
  }
}

function assertValidJid(jid) {
  if (!validateWhatsAppJid(jid)) {
    throw Object.assign(new Error('JID WhatsApp tidak valid.'), { status: 400, code: 'INVALID_JID' });
  }
}

export function dispatchWhatsAppMessages(accountId, session, event) {
  const { messages, type } = event || {};
  if ((type !== 'notify' && type !== 'append') || !session.onIncoming) return;
  if (type === 'append') return dispatchWhatsAppHistory(accountId, session, { messages });
  const allowAiReply = type === 'notify';
  for (const message of messages || []) {
    const resolveOptions = session.resolvePhoneForLid
      ? { resolvePhoneForLid: session.resolvePhoneForLid }
      : {};
    Promise.resolve(session.onIncoming(accountId, message, { allowAiReply, ...resolveOptions })).catch((error) => {
      console.error('WhatsApp incoming message failed:', error.message);
    });
  }
}

export async function dispatchWhatsAppHistory(accountId, session, event) {
  if (!session.onIncoming) return;
  const historyChatIds = session.historyChatIds || (session.historyChatIds = new Set());
  const historyMessageCounts = session.historyMessageCounts || (session.historyMessageCounts = new Map());
  const messages = Array.isArray(event?.messages) ? event.messages : [];
  const chatIds = [
    ...(Array.isArray(event?.chats) ? event.chats.map((chat) => chat?.id) : []),
    ...messages.map((message) => message?.key?.remoteJid),
  ];

  for (const jid of chatIds) {
    if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast')) continue;
    if (!historyChatIds.has(jid) && historyChatIds.size >= MAX_HISTORY_CHATS) continue;
    historyChatIds.add(jid);
  }

  const messagesByChat = new Map();
  for (const message of messages) {
    const jid = message?.key?.remoteJid;
    if (!historyChatIds.has(jid)) continue;
    const chatMessages = messagesByChat.get(jid) || [];
    chatMessages.push(message);
    messagesByChat.set(jid, chatMessages);
  }

  const selectedMessages = [];
  for (const [jid, chatMessages] of messagesByChat) {
    const syncedCount = historyMessageCounts.get(jid) || 0;
    const remaining = MAX_HISTORY_MESSAGES_PER_CHAT - syncedCount;
    if (remaining <= 0) continue;
    chatMessages.sort((left, right) => Number(right.messageTimestamp || 0) - Number(left.messageTimestamp || 0));
    const selected = chatMessages.slice(0, remaining);
    historyMessageCounts.set(jid, syncedCount + selected.length);
    selectedMessages.push(...selected);
  }

  for (let index = 0; index < selectedMessages.length; index += 1) {
    try {
      await session.onIncoming(accountId, selectedMessages[index], {
        allowAiReply: false,
        isHistory: true,
        notifySync: index === selectedMessages.length - 1,
        ...(session.resolvePhoneForLid ? { resolvePhoneForLid: session.resolvePhoneForLid } : {}),
      });
    } catch (error) {
      console.error('WhatsApp history message failed:', error.message);
    }
  }
}

export function getQr(accountId) {
  return sessions.get(accountId)?.qr || '';
}

export async function connectWhatsApp(pool, accountId, onIncoming, onStateChange, onMessageUpdate) {
  if (!isValidUuid(accountId)) {
    throw Object.assign(new Error('ID akun WhatsApp tidak valid.'), { status: 400, code: 'INVALID_DATA' });
  }
  const existing = sessions.get(accountId);
  if (existing?.socket) {
    if (onIncoming) existing.onIncoming = onIncoming;
    if (onStateChange) existing.onStateChange = onStateChange;
    if (onMessageUpdate) existing.onMessageUpdate = onMessageUpdate;
    return;
  }
  const session = existing || {
    socket: null,
    qr: '',
    stopping: false,
    starting: false,
    reconnectAttempts: 0,
    reconnectTimer: null,
    historyChatIds: new Set(),
    historyMessageCounts: new Map(),
    onIncoming,
    onStateChange,
    onMessageUpdate,
  };
  if (onIncoming) session.onIncoming = onIncoming;
  if (onStateChange) session.onStateChange = onStateChange;
  if (onMessageUpdate) session.onMessageUpdate = onMessageUpdate;
  sessions.set(accountId, session);
  session.stopping = false;
  session.qr = '';
  if (session.reconnectTimer) {
    clearTimeout(session.reconnectTimer);
    session.reconnectTimer = null;
  }
  await startSocket(pool, accountId, session);
}

async function startSocket(pool, accountId, session) {
  if (session.starting || session.stopping) return;
  session.starting = true;
  session.historyChatIds = new Set();
  session.historyMessageCounts = new Map();
  try {
    await mkdir(authPath(accountId), { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(authPath(accountId));
    const socket = makeWASocket({
      auth: state,
      logger: pino({ level: 'warn' }),
      browser: ['LINKSENKA', 'Chrome', '1.0.0'],
      syncFullHistory: false,
    });
    session.socket = socket;
    session.resolvePhoneForLid = socket.signalRepository.lidMapping.getPNForLID.bind(socket.signalRepository.lidMapping);
    socket.ev.on('creds.update', async () => {
      try {
        await saveCreds();
        await pool.query('UPDATE accounts SET has_creds = true, updated_at = now() WHERE id = $1', [accountId]);
      } catch (error) {
        console.error('WhatsApp creds.update failed:', error.message);
      }
    });
    socket.ev.on('messages.upsert', ({ messages, type }) => {
      Promise.resolve(dispatchWhatsAppMessages(accountId, session, { messages, type })).catch((error) => {
        console.error('WhatsApp messages.upsert failed:', error.message);
      });
    });
    socket.ev.on('messaging-history.set', (event) => {
      dispatchWhatsAppHistory(accountId, session, event)
        .then(() => updateLidChatPhoneNumbers(pool, accountId, session))
        .catch((error) => {
          console.error('WhatsApp history sync failed:', error.message);
        });
    });
    socket.ev.on('messages.update', (updates) => {
      if (!session.onMessageUpdate) return;
      Promise.resolve(session.onMessageUpdate(accountId, updates)).catch((error) => {
        console.error('WhatsApp message update failed:', error.message);
      });
    });
    socket.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      try {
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
          session.reconnectAttempts = 0;
          const phone = String(socket.user?.id || '').split(':')[0].replace(/\D/g, '');
          await pool.query(
            "UPDATE accounts SET status = 'connected', phone = $2, has_creds = true, connected_at = now(), updated_at = now() WHERE id = $1",
            [accountId, phone],
          );
          await updateLidChatPhoneNumbers(pool, accountId, session).catch((error) => {
            console.error('WhatsApp chat phone sync failed:', error.message);
          });
          session.onStateChange?.(accountId);
        }
        if (connection === 'close') {
          session.socket = null;
          session.resolvePhoneForLid = null;
          const loggedOut = lastDisconnect?.error?.output?.statusCode === DisconnectReason.loggedOut;
          if (loggedOut) {
            session.qr = '';
            session.reconnectAttempts = 0;
            await rm(authPath(accountId), { recursive: true, force: true });
            await pool.query("UPDATE accounts SET status = 'disconnected', phone = '', has_creds = false, connected_at = NULL, updated_at = now() WHERE id = $1", [accountId]);
          } else if (!session.stopping) {
            session.qr = '';
            await pool.query("UPDATE accounts SET status = 'connecting', updated_at = now() WHERE id = $1", [accountId]);
            const baseDelay = Math.min(60_000, 2500 * (2 ** Math.min(session.reconnectAttempts, 5)));
            const jitter = Math.floor(Math.random() * 500);
            session.reconnectAttempts += 1;
            if (session.reconnectTimer) clearTimeout(session.reconnectTimer);
            session.reconnectTimer = setTimeout(() => {
              session.reconnectTimer = null;
              startSocket(pool, accountId, session).catch((error) => {
                console.error('WhatsApp reconnect failed:', error.message);
              });
            }, baseDelay + jitter);
            session.reconnectTimer.unref();
          }
          session.onStateChange?.(accountId);
        }
      } catch (error) {
        console.error('WhatsApp connection.update handler failed:', error.message);
      }
    });
  } finally {
    session.starting = false;
  }
}

export async function logoutWhatsApp(pool, accountId) {
  if (!isValidUuid(accountId)) {
    throw Object.assign(new Error('ID akun WhatsApp tidak valid.'), { status: 400, code: 'INVALID_DATA' });
  }
  const session = sessions.get(accountId);
  if (session) {
    session.stopping = true;
    session.qr = '';
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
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

export function disconnectAllWhatsApp() {
  for (const session of sessions.values()) {
    session.stopping = true;
    session.qr = '';
    if (session.reconnectTimer) {
      clearTimeout(session.reconnectTimer);
      session.reconnectTimer = null;
    }
    try {
      session.socket?.end(undefined);
    } catch {
      // Ignore socket close errors during shutdown.
    }
    session.socket = null;
  }
  sessions.clear();
}

export async function restoreWhatsAppSessions(pool, onIncoming, onStateChange, onMessageUpdate) {
  await mkdir(dataRoot, { recursive: true });
  const { rows } = await pool.query('SELECT id FROM accounts WHERE has_creds = true ORDER BY created_at');
  for (const { id } of rows) {
    if (!isValidUuid(id) || !existsSync(authPath(id))) continue;
    const session = {
      socket: null,
      qr: '',
      stopping: false,
      starting: false,
      reconnectAttempts: 0,
      reconnectTimer: null,
      historyChatIds: new Set(),
      historyMessageCounts: new Map(),
      onIncoming,
      onStateChange,
      onMessageUpdate,
    };
    sessions.set(id, session);
    await startSocket(pool, id, session);
  }
}

export async function sendWhatsAppMessage(accountId, jid, text, options = {}) {
  assertValidJid(jid);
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
  assertValidJid(jid);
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
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw Object.assign(new Error('File gambar kosong atau tidak valid.'), { status: 400, code: 'INVALID_MEDIA' });
  }
  if (buffer.length > MAX_MEDIA_BYTES) {
    throw Object.assign(new Error('Ukuran gambar melebihi batas maksimal 10 MB.'), { status: 413, code: 'MEDIA_TOO_LARGE' });
  }
  const normalizedMime = String(mimeType || '').split(';')[0].trim().toLowerCase();
  const detectedMime = detectImageMimeType(buffer);
  if (!detectedMime || (normalizedMime && ALLOWED_IMAGE_EXTENSIONS[normalizedMime] && detectedMime !== normalizedMime)) {
    throw Object.assign(new Error('Format gambar tidak valid atau file rusak.'), { status: 400, code: 'INVALID_MEDIA' });
  }
  const extension = ALLOWED_IMAGE_EXTENSIONS[detectedMime];
  if (!extension) throw Object.assign(new Error('Format gambar tidak didukung.'), { status: 400, code: 'INVALID_MEDIA' });
  const fileId = `${randomUUID()}.${extension}`;
  const directory = path.join(dataRoot, 'attachments');
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, fileId), buffer, { flag: 'wx' });
  return fileId;
}

export async function readWhatsAppMedia(fileId) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileId)) {
    throw Object.assign(new Error('Lampiran tidak ditemukan.'), { status: 404, code: 'NOT_FOUND' });
  }
  const mimeType = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }[fileId.split('.').at(-1)];
  try {
    const buffer = await readFile(path.join(dataRoot, 'attachments', fileId));
    return { buffer, mimeType };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw Object.assign(new Error('Lampiran tidak ditemukan.'), { status: 404, code: 'NOT_FOUND' });
    }
    throw error;
  }
}

export async function removeWhatsAppMedia(fileId) {
  if (!/^[0-9a-f-]{36}\.(jpg|png|webp)$/.test(fileId)) return;
  await rm(path.join(dataRoot, 'attachments', fileId), { force: true });
}

export async function revokeWhatsAppMessage(accountId, jid, messageId) {
  assertValidJid(jid);
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  return socket.sendMessage(jid, { delete: { remoteJid: jid, fromMe: true, id: messageId } });
}

export async function editWhatsAppMessage(accountId, jid, messageId, text) {
  assertValidJid(jid);
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  return socket.sendMessage(jid, { text, edit: { remoteJid: jid, fromMe: true, id: messageId } });
}

export async function deleteWhatsAppChat(accountId, jid, lastMessages) {
  assertValidJid(jid);
  const socket = sessions.get(accountId)?.socket;
  if (!socket?.user) throw Object.assign(new Error('Akun WhatsApp belum terhubung.'), { code: 'WHATSAPP_DISCONNECTED' });
  await socket.chatModify({ delete: true, lastMessages }, jid);
}
