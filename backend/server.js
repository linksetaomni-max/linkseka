import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';
import connectPgSimple from 'connect-pg-simple';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import session from 'express-session';
import helmet from 'helmet';
import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { decodeCursor, encodeCursor } from './cursors.js';
import { getContactImportValues } from './contact-import.js';
import { createPool } from './db.js';
import { friendlyGeminiError, generateGeminiReply } from './gemini.js';
import { extractWhatsAppMessage } from './whatsapp-message.js';
import {
  connectWhatsApp,
  deleteWhatsAppChat,
  disconnectAllWhatsApp,
  downloadWhatsAppMedia,
  editWhatsAppMessage,
  getQr,
  getWhatsAppSenderIdentity,
  isWhatsAppConnected,
  logoutWhatsApp,
  readWhatsAppMedia,
  removeWhatsAppMedia,
  restoreWhatsAppSessions,
  revokeWhatsAppMessage,
  saveWhatsAppMedia,
  sendWhatsAppImage,
  sendWhatsAppMessage,
  setWhatsAppTyping,
} from './whatsapp.js';
import {
  escapeLikePattern,
  isValidSetupToken,
  isValidUuid,
  PASSWORD_MIN_LENGTH,
  publicUser,
  sameOriginRequest,
  sameOriginSocketRequest,
  validatePassword,
} from './security.js';

const port = Number(process.env.PORT) || 8787;
const sessionSecret = process.env.SESSION_SECRET || '';
const setupToken = process.env.NEXADESK_SETUP_TOKEN || '';
const production = process.env.NODE_ENV === 'production';
const trustProxy = process.env.TRUST_PROXY === 'true';
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

if (sessionSecret.length < 32 || sessionSecret.startsWith('replace-with-')) {
  throw new Error('SESSION_SECRET must contain at least 32 characters.');
}
if (setupToken && (setupToken.length < 32 || setupToken.startsWith('replace-with-'))) {
  throw new Error('NEXADESK_SETUP_TOKEN must contain at least 32 characters.');
}
if (setupToken && setupToken === sessionSecret) {
  throw new Error('NEXADESK_SETUP_TOKEN must be different from SESSION_SECRET.');
}

const pool = createPool();
const dummyPasswordHash = await argon2.hash(randomBytes(32).toString('hex'), {
  type: argon2.argon2id,
});
const onlineUsers = new Map();
const aiRepliesInFlight = new Set();
let stateVersion = new Date().toISOString();
const touchState = () => {
  stateVersion = new Date().toISOString();
};
const app = express();
const httpServer = createServer(app);
const io = new SocketServer(httpServer, {
  path: '/socket.io',
  serveClient: false,
  allowRequest: (req, callback) => {
    const origin = req.headers.origin;
    if (!origin && !production) return callback(null, true);
    const forwardedProto = trustProxy
      ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
      : '';
    const protocol = forwardedProto || (req.socket?.encrypted ? 'https' : 'http');
    const adapter = {
      protocol,
      get: (name) => req.headers[name.toLowerCase()],
    };
    return callback(null, sameOriginSocketRequest(adapter, allowedOrigins));
  },
});
const PgSessionStore = connectPgSimple(session);
const sessionMiddleware = session({
  name: 'linksenka.sid',
  store: new PgSessionStore({
    pool,
    tableName: 'user_sessions',
    createTableIfMissing: true,
  }),
  secret: sessionSecret,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: 'strict',
    secure: production,
    maxAge: 8 * 60 * 60 * 1000,
  },
});

if (trustProxy) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        baseUri: ["'self'"],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        objectSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    hsts: production ? undefined : false,
  }),
);
const apiLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: Number(process.env.API_RATE_LIMIT_PER_MIN) || 300,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak permintaan. Coba lagi sebentar.' },
});
app.use('/api', apiLimiter);
app.use(express.json({ limit: '6mb', type: 'application/json' }));
app.use('/api', (request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
app.use((request, response, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method) && !sameOriginRequest(request, allowedOrigins)) {
    return response.status(403).json({ error: 'Permintaan lintas-origin ditolak.' });
  }
  next();
});
app.use(sessionMiddleware);
app.param('id', (request, response, next, value) => {
  if (!isValidUuid(value)) {
    return next(httpError(400, 'ID tidak valid.', 'INVALID_ID'));
  }
  next();
});

io.engine.use(sessionMiddleware);
io.use(async (socket, next) => {
  try {
    const storedSession = socket.request.session;
    if (!storedSession?.userId) return next(new Error('Unauthorized'));
    const { rows } = await pool.query(
      'SELECT id, name, email, username, role, active, auth_version FROM users WHERE id = $1',
      [storedSession.userId],
    );
    const user = rows[0];
    if (!user || !user.active || user.auth_version !== storedSession.authVersion) {
      return next(new Error('Unauthorized'));
    }
    let accountIds = [];
    if (user.role !== 'admin') {
      const accountResult = await pool.query(
        'SELECT account_id FROM user_accounts WHERE user_id = $1',
        [user.id],
      );
      accountIds = accountResult.rows.map((row) => row.account_id);
    }
    socket.data.user = publicUser({ ...user, accounts: accountIds });
    next();
  } catch (error) {
    next(error);
  }
});

const asyncRoute = (handler) => (request, response, next) =>
  Promise.resolve(handler(request, response, next)).catch(next);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.' },
});

const passwordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak percobaan ubah password. Coba lagi dalam 15 menit.' },
});

const actionLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak aksi dalam waktu singkat. Coba lagi sebentar.' },
});

function httpError(status, message, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function currentPresence() {
  return Array.from(onlineUsers.entries(), ([userId, info]) => ({ userId, since: info.since }));
}

function emitAccountSync(accountId, payload) {
  touchState();
  if (accountId) {
    io.to('role:admin').to(`account:${accountId}`).emit('sync', payload);
  } else {
    io.emit('sync', payload);
  }
}

function disconnectUserSockets(userId) {
  const entry = onlineUsers.get(userId);
  if (!entry) return;
  for (const socketId of entry.sockets) {
    io.sockets.sockets.get(socketId)?.disconnect(true);
  }
}

async function logActivity(userId, kind, text, accountId = null) {
  try {
    await pool.query(
      'INSERT INTO activity (user_id, kind, detail) VALUES ($1, $2, $3::jsonb)',
      [userId || null, kind, JSON.stringify({ text, ...(accountId ? { accountId } : {}) })],
    );
  } catch (error) {
    console.error('Failed to record activity:', error.message);
  }
}

function invalidateSession(request) {
  if (!request.session) return;
  request.session.destroy((error) => {
    if (error) console.error('Failed to invalidate an expired session:', error.message);
  });
}

function cleanText(value, field, maxLength, { optional = false } = {}) {
  if (optional && (value === undefined || value === null)) return '';
  if (typeof value !== 'string') throw httpError(400, `${field} harus berupa teks.`);
  const text = value.trim();
  if (!text && !optional) throw httpError(400, `${field} wajib diisi.`);
  if (text.length > maxLength) throw httpError(400, `${field} terlalu panjang.`);
  return text;
}

function parseCsv(text) {
  const source = String(text || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (!source.trim()) return [];
  const firstLine = source.split('\n')[0];
  const candidates = [',', ';', '\t'];
  const delimiter = candidates.reduce((best, candidate) =>
    firstLine.split(candidate).length > firstLine.split(best).length ? candidate : best,
  ',');
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        value += '"';
        index += 1;
      } else {
        quoted = !quoted;
      }
    } else if (char === delimiter && !quoted) {
      row.push(value);
      value = '';
    } else if (char === '\n' && !quoted) {
      row.push(value);
      if (row.some((cell) => String(cell).trim())) rows.push(row);
      row = [];
      value = '';
    } else {
      value += char;
    }
  }
  row.push(value);
  if (row.some((cell) => String(cell).trim())) rows.push(row);
  if (!rows.length) return [];
  const headers = rows.shift().map((header) => String(header).trim().toLowerCase());
  return rows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, String(cells[index] || '').trim()])));
}

function cleanRole(value) {
  if (value !== 'admin' && value !== 'agent') {
    throw httpError(400, 'Peran pengguna tidak valid.');
  }
  return value;
}

function formatAccount(row) {
  const qr = getQr(row.id);
  return {
    id: row.id,
    label: row.label,
    status: qr ? 'qr' : row.status,
    qr,
    phone: row.phone,
    mode: row.mode,
    knowledge: row.knowledge,
    hasCreds: row.has_creds,
    connectedAt: row.connected_at ? new Date(row.connected_at).getTime() : null,
  };
}

function formatChat(row) {
  const name = String(row.name || '');
  const chatJid = String(row.wa_jid || '');
  const localJid = chatJid.split('@')[0].split(':')[0];
  const isLid = chatJid.endsWith('@lid') || chatJid.endsWith('@hosted.lid');
  const displayName = isLid && name === localJid.replace(/\D/g, '')
    ? 'Kontak WhatsApp'
    : name;
  return {
    id: row.id,
    accountId: row.account_id,
    name: displayName,
    phone: row.phone || '',
    waJid: row.wa_jid,
    isGroup: row.is_group,
    lastPreview: row.last_preview,
    lastMessageAt: row.last_message_at ? new Date(row.last_message_at).getTime() : 0,
    unread: row.unread,
    modeOverride: row.mode_override,
    effectiveMode: row.mode_override === 'inherit' ? row.account_mode : row.mode_override,
    label: row.label,
  };
}

function formatTicket(row) {
  return {
    id: row.id,
    code: row.code,
    chatId: row.chat_id,
    contactName: row.contact_name || '',
    accountId: row.account_id || null,
    subject: row.subject,
    description: row.description,
    status: row.status,
    priority: row.priority,
    assignee: row.assignee || '',
    assigneeName: row.assignee_name || '',
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
  };
}

async function createSession(request, user) {
  await new Promise((resolve, reject) => {
    request.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
  request.session.userId = user.id;
  request.session.authVersion = user.auth_version;
  await new Promise((resolve, reject) => {
    request.session.save((error) => (error ? reject(error) : resolve()));
  });
}

async function loadUser(request, response, next) {
  try {
    const userId = request.session?.userId;
    if (!userId) throw httpError(401, 'Silakan masuk terlebih dahulu.', 'UNAUTHENTICATED');
    const { rows } = await pool.query(
      `SELECT id, name, email, username, role, active, auth_version,
              last_login_at, last_seen_at
       FROM users WHERE id = $1`,
      [userId],
    );
    const user = rows[0];
    if (!user || !user.active || user.auth_version !== request.session.authVersion) {
      invalidateSession(request);
      throw httpError(401, 'Sesi tidak berlaku. Silakan masuk kembali.', 'UNAUTHENTICATED');
    }
    request.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

function requireAdmin(request, response, next) {
  if (request.user?.role !== 'admin') {
    return next(httpError(403, 'Aksi ini hanya tersedia untuk administrator.', 'FORBIDDEN'));
  }
  next();
}

async function ensureAccountAccess(user, accountId) {
  if (user.role === 'admin') return;
  const { rowCount } = await pool.query(
    'SELECT 1 FROM user_accounts WHERE user_id = $1 AND account_id = $2',
    [user.id, accountId],
  );
  if (!rowCount) throw httpError(404, 'Akun tidak ditemukan.', 'NOT_FOUND');
}

async function getAccessibleChat(user, chatId) {
  const { rows } = await pool.query(
    `SELECT c.*, a.mode AS account_mode, a.label AS account_label, a.status AS account_status
     FROM chats c JOIN accounts a ON a.id = c.account_id
     WHERE c.id = $1
       AND ($2 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua WHERE ua.user_id = $3 AND ua.account_id = a.id
       ))`,
    [chatId, user.role, user.id],
  );
  if (!rows[0]) throw httpError(404, 'Percakapan tidak ditemukan.', 'NOT_FOUND');
  return rows[0];
}

async function maybeReplyWithGemini(accountId, chatId, incomingText) {
  const state = await pool.query(
    `SELECT c.wa_jid, c.is_group, c.mode_override, a.mode AS account_mode,
            a.knowledge AS account_knowledge, s.key, s.value
     FROM chats c JOIN accounts a ON a.id = c.account_id
     LEFT JOIN settings s ON s.key IN ('geminiModel', 'systemPrompt', 'knowledge', 'temperature', 'maxTokens', 'replyDelayMs')
     WHERE c.id = $1 AND a.id = $2`,
    [chatId, accountId],
  );
  if (!state.rows.length) return;
  const chat = state.rows[0];
  const settings = Object.fromEntries(state.rows.filter((row) => row.key).map(({ key, value }) => [key, value]));
  const mode = chat.mode_override === 'inherit' ? chat.account_mode : chat.mode_override;
  if (mode !== 'bot' || chat.is_group || !process.env.GEMINI_API_KEY) return;
  const onceKey = `${accountId}:${chatId}`;
  if (aiRepliesInFlight.has(onceKey)) return;
  aiRepliesInFlight.add(onceKey);
  try {
    const delay = Math.min(Math.max(Number(settings.replyDelayMs ?? 1000), 0), 60000);
    await setWhatsAppTyping(accountId, chat.wa_jid, true);
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    const history = await pool.query(
      `SELECT from_me, text FROM messages
       WHERE chat_id = $1 AND text <> '' AND deleted = false
       ORDER BY created_at DESC LIMIT 12`,
      [chatId],
    );
    const contents = history.rows.reverse().map((row) => ({
      role: row.from_me ? 'model' : 'user',
      parts: [{ text: row.text.slice(0, 4000) }],
    }));
    const systemInstruction = [
      settings.systemPrompt || 'Anda adalah asisten layanan pelanggan yang ramah, jelas, dan menjawab dalam bahasa pelanggan.',
      chat.account_knowledge
        ? `Basis pengetahuan khusus akun WhatsApp ini:\n${chat.account_knowledge}`
        : settings.knowledge ? `Basis pengetahuan umum:\n${settings.knowledge}` : '',
      'Gunakan basis pengetahuan sebagai sumber utama. Jika informasi tidak tersedia, katakan bahwa Anda akan meminta bantuan petugas. Jangan mengarang harga, kebijakan, atau janji.',
    ].filter(Boolean).join('\n\n');
    const generated = await generateGeminiReply({
      apiKey: process.env.GEMINI_API_KEY,
      model: settings.geminiModel || 'gemini-flash-lite-latest',
      contents,
      systemInstruction,
      generationConfig: {
        temperature: Math.min(Math.max(Number(settings.temperature ?? 0.7), 0), 2),
        maxOutputTokens: Math.min(Math.max(Number(settings.maxTokens ?? 1024), 1), 8192),
      },
    });
    if (!isWhatsAppConnected(accountId)) return;
    const sent = await sendWhatsAppMessage(accountId, chat.wa_jid, generated.text);
    const inserted = await pool.query(
      `INSERT INTO messages (chat_id, provider_message_id, from_me, text, ai_generated, ack)
       VALUES ($1, $2, true, $3, true, 'sent') RETURNING id, created_at`,
      [chatId, sent.id, generated.text],
    );
    await pool.query(
      'UPDATE chats SET last_preview = $1, last_message_at = $2, updated_at = now() WHERE id = $3',
      [generated.text.slice(0, 300), inserted.rows[0].created_at, chatId],
    );
    io.to('role:admin').to(`account:${accountId}`).emit('sync', { type: 'message', chatId, accountId });
    await logActivity(null, 'bot', `AI membalas chat di akun ${accountId.slice(0, 8)}`, accountId);
    touchState();
  } catch (error) {
    console.error('AI reply failed:', friendlyGeminiError(error));
  } finally {
    await setWhatsAppTyping(accountId, chat.wa_jid, false).catch(() => {});
    aiRepliesInFlight.delete(onceKey);
  }
}

function toUnixSeconds(timestamp) {
  const numeric = Number(timestamp);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : Math.floor(Date.now() / 1000);
}

async function handleWhatsAppMessage(
  accountId,
  message,
  { allowAiReply = true, isHistory = false, notifySync = true, resolvePhoneForLid } = {},
) {
  const jid = message?.key?.remoteJid;
  if (!jid || jid === 'status@broadcast' || jid.endsWith('@broadcast')) return;
  const fromMe = Boolean(message.key.fromMe);
  const extracted = extractWhatsAppMessage(message);
  const text = extracted.text.trim();
  if (!text && !extracted.mediaType) return;
  let mediaUrl = extracted.mediaUrl;
  if (extracted.mediaType === 'image' || extracted.mediaType === 'sticker') {
    try {
      const buffer = await downloadWhatsAppMedia(accountId, message);
      if (Buffer.isBuffer(buffer) && buffer.length <= 10 * 1024 * 1024) {
        mediaUrl = await saveWhatsAppMedia(buffer, extracted.mimeType);
      } else {
        console.warn('Skipped oversized incoming WhatsApp media.');
      }
    } catch (error) {
      console.error('Failed to download incoming WhatsApp image:', error.message);
    }
  }
  const preview = text || (extracted.mediaType === 'location' ? '📍 Lokasi dibagikan' : 'Gambar');
  const sender = await getWhatsAppSenderIdentity(message, jid, resolvePhoneForLid);
  const pushName = String(message.pushName || '').trim().slice(0, 120);
  const name = jid.endsWith('@g.us') ? '' : (sender.phone || pushName);
  const senderName = fromMe ? '' : (sender.phone || pushName);
  const providerId = message.key.id || null;
  const msgSeconds = toUnixSeconds(message.messageTimestamp);
  const result = await pool.query(
    `INSERT INTO chats (account_id, name, wa_jid, is_group, last_preview, last_message_at, unread, phone)
     VALUES ($1, $2, $3, $4, $5, to_timestamp($6), 0, $8)
     ON CONFLICT (account_id, wa_jid) DO UPDATE SET
       name = CASE
         WHEN EXCLUDED.name = '' THEN chats.name
         WHEN chats.name <> '' AND chats.name <> COALESCE(chats.phone, '') THEN chats.name
         ELSE EXCLUDED.name
       END,
       phone = CASE WHEN EXCLUDED.phone = '' THEN chats.phone ELSE EXCLUDED.phone END,
       last_preview = CASE
         WHEN EXCLUDED.last_message_at >= COALESCE(chats.last_message_at, to_timestamp(0))
           THEN EXCLUDED.last_preview ELSE chats.last_preview END,
       last_message_at = GREATEST(COALESCE(chats.last_message_at, to_timestamp(0)), EXCLUDED.last_message_at),
       archived_at = CASE WHEN $7 THEN chats.archived_at ELSE NULL END,
       updated_at = now()
     RETURNING id`,
    [accountId, name, jid, jid.endsWith('@g.us'), preview.slice(0, 300), msgSeconds, isHistory, jid.endsWith('@g.us') ? '' : sender.phone],
  );
  const chatId = result.rows[0].id;
  try {
    const inserted = await pool.query(
      `INSERT INTO messages (chat_id, provider_message_id, from_me, text, ack, media_url, media_type, sender_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (provider_message_id) DO NOTHING RETURNING id`,
      [chatId, providerId, fromMe, text, fromMe ? 'sent' : 'received', mediaUrl, extracted.mediaType, senderName],
    );
    if (!inserted.rowCount) {
      if (senderName && providerId) {
        await pool.query(
          `UPDATE messages
           SET sender_name = CASE
             WHEN $2 <> '' THEN $2
             WHEN sender_name = '' THEN $1
             ELSE sender_name
           END
           WHERE provider_message_id = $3`,
          [senderName, sender.phone, providerId],
        );
      }
      if (mediaUrl && !mediaUrl.startsWith('http')) await removeWhatsAppMedia(mediaUrl);
      return;
    }
  } catch (error) {
    if (mediaUrl && !mediaUrl.startsWith('http')) await removeWhatsAppMedia(mediaUrl);
    throw error;
  }
  await pool.query(
    `UPDATE chats
     SET last_preview = CASE
           WHEN COALESCE(last_message_at, to_timestamp(0)) <= to_timestamp($2) THEN $1
           ELSE last_preview
         END,
         last_message_at = GREATEST(COALESCE(last_message_at, to_timestamp(0)), to_timestamp($2)),
         unread = unread + CASE WHEN $4 THEN 1 ELSE 0 END,
         archived_at = CASE WHEN $5 THEN archived_at ELSE NULL END,
         updated_at = now()
     WHERE id = $3`,
    [preview.slice(0, 300), msgSeconds, chatId, !fromMe && !isHistory, isHistory],
  );
  if (notifySync) emitAccountSync(accountId, { type: 'message', chatId, accountId });
  if (allowAiReply && !fromMe && text && extracted.mediaType !== 'location') {
    await maybeReplyWithGemini(accountId, chatId, text);
  }
}

async function handleWhatsAppMessageUpdate(accountId, updates) {
  const statusMap = { 2: 'sent', 3: 'delivered', 4: 'read', 5: 'read' };
  for (const item of updates || []) {
    const providerId = item?.key?.id;
    const nextAck = statusMap[item?.update?.status];
    if (!providerId || !nextAck) continue;
    const { rows } = await pool.query(
      `UPDATE messages m SET ack = $1
       FROM chats c
       WHERE m.provider_message_id = $2 AND c.id = m.chat_id AND c.account_id = $3
       RETURNING m.chat_id`,
      [nextAck, providerId, accountId],
    );
    if (rows[0]) {
      emitAccountSync(accountId, { type: 'message', chatId: rows[0].chat_id, accountId, reason: 'ack' });
    }
  }
}

async function deleteRemoteChat(chat) {
  if (chat.is_group) throw httpError(400, 'Hapus dari WhatsApp belum didukung untuk grup.', 'GROUP_CHAT_DELETE_UNSUPPORTED');
  const result = await pool.query(
    `SELECT provider_message_id, from_me, created_at FROM messages
     WHERE chat_id = $1 AND provider_message_id IS NOT NULL
     ORDER BY created_at DESC LIMIT 200`,
    [chat.id],
  );
  const lastMessages = result.rows.map((message) => ({
    key: { remoteJid: chat.wa_jid, fromMe: message.from_me, id: message.provider_message_id },
    messageTimestamp: Math.floor(new Date(message.created_at).getTime() / 1000),
  }));
  await deleteWhatsAppChat(chat.account_id, chat.wa_jid, lastMessages);
  await pool.query('UPDATE chats SET archived_at = now(), updated_at = now() WHERE id = $1', [chat.id]);
  emitAccountSync(chat.account_id, { type: 'chat', chatId: chat.id, accountId: chat.account_id, reason: 'chat-deleted' });
}

async function getQuotedMessage(chatId, messageId) {
  if (!messageId) return null;
  const { rows } = await pool.query(
    `SELECT m.provider_message_id, m.from_me, m.text, m.created_at, m.sender_name,
            c.name
     FROM messages m
     JOIN chats c ON c.id = m.chat_id
     WHERE m.id = $1 AND m.chat_id = $2 AND m.deleted = false AND m.revoked = false`,
    [messageId, chatId],
  );
  const message = rows[0];
  if (!message?.provider_message_id) throw httpError(400, 'Pesan kutipan tidak tersedia dari WhatsApp.');
  return {
    key: { remoteJid: undefined, fromMe: message.from_me, id: message.provider_message_id },
    message: { conversation: message.text || '(media)' },
    messageTimestamp: Math.floor(new Date(message.created_at).getTime() / 1000),
    text: message.text || '(media)',
    from: message.from_me ? 'Anda' : (message.sender_name || message.name || 'Kontak WhatsApp'),
    senderName: message.from_me ? 'Anda' : (message.sender_name || message.name || 'Kontak WhatsApp'),
  };
}

app.get('/healthz', (request, response) => response.json({ status: 'ok' }));
app.get(
  '/readyz',
  asyncRoute(async (request, response) => {
    await pool.query('SELECT 1');
    response.json({ status: 'ready' });
  }),
);

app.get(
  '/api/auth/status',
  asyncRoute(async (request, response) => {
    const { rows } = await pool.query('SELECT count(*)::int AS count FROM users');
    const hasUsers = rows[0].count > 0;
    let user = null;
    if (request.session?.userId) {
      const result = await pool.query(
        `SELECT id, name, email, username, role, active, auth_version,
                last_login_at, last_seen_at
         FROM users WHERE id = $1`,
        [request.session.userId],
      );
      const current = result.rows[0];
      if (current?.active && current.auth_version === request.session.authVersion) {
        user = publicUser(current);
      } else {
        invalidateSession(request);
      }
    }
    response.json({
      user,
      needsSetup: !hasUsers,
      setupTokenRequired: true,
    });
  }),
);

app.post(
  '/api/auth/setup',
  loginLimiter,
  asyncRoute(async (request, response) => {
    if (!setupToken) {
      throw httpError(503, 'Setup awal dinonaktifkan. Administrator server harus mengatur token setup.');
    }
    if (!isValidSetupToken(request.body?.setupToken, setupToken)) {
      throw httpError(403, 'Token setup tidak valid.', 'INVALID_SETUP_TOKEN');
    }
    const name = cleanText(request.body?.name, 'Nama', 120);
    const email = cleanText(request.body?.email, 'Email', 254).toLowerCase();
    const username = cleanText(request.body?.username, 'Username', 64).toLowerCase();
    const password = request.body?.password;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Email tidak valid.');
    if (!/^[a-z0-9._-]{3,64}$/.test(username)) throw httpError(400, 'Username tidak valid.');
    if (!validatePassword(password)) {
      throw httpError(400, `Password harus ${PASSWORD_MIN_LENGTH}–1024 karakter.`);
    }

    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const client = await pool.connect();
    let user;
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock($1)', [711042]);
      const count = await client.query('SELECT count(*)::int AS count FROM users');
      if (count.rows[0].count !== 0) {
        throw httpError(409, 'Akun administrator sudah dibuat.', 'SETUP_CLOSED');
      }
      const result = await client.query(
        `INSERT INTO users (name, email, username, password_hash, role)
         VALUES ($1, $2, $3, $4, 'admin')
         RETURNING id, name, email, username, role, active, auth_version`,
        [name, email, username, passwordHash],
      );
      user = result.rows[0];
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    await createSession(request, user);
    response.status(201).json({ user: publicUser(user) });
  }),
);

app.post(
  '/api/auth/login',
  loginLimiter,
  asyncRoute(async (request, response) => {
    const login = cleanText(request.body?.username, 'Username atau email', 254).toLowerCase();
    const password = request.body?.password;
    if (typeof password !== 'string' || password.length > 1024) {
      throw httpError(400, 'Username atau password tidak valid.');
    }
    const { rows } = await pool.query(
      `SELECT id, name, email, username, password_hash, role, active, auth_version
       FROM users WHERE lower(username) = $1 OR lower(email) = $1`,
      [login],
    );
    const user = rows[0];
    const matches = await argon2.verify(user?.password_hash || dummyPasswordHash, password);
    if (!user || !user.active || !matches) {
      throw httpError(401, 'Username atau password salah.', 'INVALID_CREDENTIALS');
    }
    await pool.query('UPDATE users SET last_login_at = now(), updated_at = now() WHERE id = $1', [
      user.id,
    ]);
    await createSession(request, user);
    response.json({ user: publicUser(user) });
  }),
);

app.post(
  '/api/auth/logout',
  (request, response, next) => {
    if (!request.session) return response.status(204).end();
    request.session.destroy((error) => {
      if (error) return next(error);
      response.clearCookie('linksenka.sid', {
        httpOnly: true,
        sameSite: 'strict',
        secure: production,
      });
      response.status(204).end();
    });
  },
);

app.post('/api/auth/password', passwordLimiter, loadUser, asyncRoute(async (request, response) => {
  const currentPassword = request.body?.currentPassword;
  const newPassword = request.body?.newPassword;
  if (typeof currentPassword !== 'string' || currentPassword.length > 1024) {
    throw httpError(400, 'Password saat ini tidak valid.');
  }
  if (!validatePassword(newPassword)) {
    throw httpError(400, `Password baru harus ${PASSWORD_MIN_LENGTH}–1024 karakter.`);
  }
  const { rows } = await pool.query('SELECT password_hash FROM users WHERE id = $1', [
    request.user.id,
  ]);
  if (!(await argon2.verify(rows[0].password_hash, currentPassword))) {
    throw httpError(400, 'Password saat ini salah.');
  }
  const hash = await argon2.hash(newPassword, { type: argon2.argon2id });
  const { rows: updated } = await pool.query(
    `UPDATE users SET password_hash = $1, auth_version = auth_version + 1,
                      updated_at = now()
     WHERE id = $2
     RETURNING id, name, email, username, role, active, auth_version`,
    [hash, request.user.id],
  );
  await createSession(request, updated[0]);
  response.json({ ok: true });
}));

app.get('/api/state', loadUser, asyncRoute(async (request, response) => {
  if (request.query.since && request.query.since === stateVersion) {
    return response.set('x-state-version', stateVersion).status(304).end();
  }
  const values = [request.user.role, request.user.id];
  const [accountsResult, chatRowsResult, chatStatsResult, ticketsResult, ticketStatsResult, settingsResult, userResult, todayMessagesResult, dailyMessagesResult, activityResult, agentsResult] = await Promise.all([
    pool.query(
      `SELECT a.* FROM accounts a
       WHERE $1 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id
       )
       ORDER BY a.created_at ASC`,
      values,
    ),
    pool.query(
      `SELECT ranked.* FROM (
         SELECT c.*, a.mode AS account_mode,
                COALESCE(c.last_message_at, c.created_at) AS sort_time,
                row_number() OVER (
                  PARTITION BY c.account_id
                  ORDER BY COALESCE(c.last_message_at, c.created_at) DESC, c.id DESC
                ) AS account_row_number
         FROM chats c JOIN accounts a ON a.id = c.account_id
         WHERE c.archived_at IS NULL
           AND ($1 = 'admin' OR EXISTS (
             SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id
           ))
       ) ranked
       WHERE account_row_number <= 101
       ORDER BY account_id, sort_time DESC, id DESC`,
      values,
    ),
    pool.query(
      `SELECT c.account_id, count(*)::int AS chats,
              COALESCE(sum(c.unread), 0)::int AS unread
       FROM chats c JOIN accounts a ON a.id = c.account_id
       WHERE c.archived_at IS NULL
         AND ($1 = 'admin' OR EXISTS (
           SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id
         ))
       GROUP BY c.account_id`,
      values,
    ),
    pool.query(
      `SELECT t.*, c.name AS contact_name, c.account_id, u.name AS assignee_name
       FROM tickets t
       LEFT JOIN chats c ON c.id = t.chat_id
       LEFT JOIN users u ON u.id = t.assignee
       WHERE $1 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua
         WHERE ua.account_id = c.account_id AND ua.user_id = $2
           AND (t.assignee IS NULL OR t.assignee = $2)
       )
       ORDER BY t.updated_at DESC LIMIT 500`,
      values,
    ),
    pool.query(
      `SELECT count(*)::int AS count FROM tickets t
       WHERE t.status <> 'resolved'
         AND ($1 = 'admin' OR EXISTS (
           SELECT 1 FROM chats c
           JOIN user_accounts ua ON ua.account_id = c.account_id
           WHERE c.id = t.chat_id AND ua.user_id = $2
             AND (t.assignee IS NULL OR t.assignee = $2)
         ))`,
      values,
    ),
    pool.query('SELECT key, value FROM settings'),
    pool.query('SELECT count(*)::int AS count FROM users WHERE active = true'),
    pool.query(
      `SELECT count(*)::int AS count,
              count(*) FILTER (WHERE m.ai_generated = true)::int AS ai_count
       FROM messages m JOIN chats c ON c.id = m.chat_id JOIN accounts a ON a.id = c.account_id
       WHERE m.created_at >= date_trunc('day', now())
         AND ($1 = 'admin' OR EXISTS (SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id))`,
      values,
    ),
    pool.query(
      `WITH days AS (
         SELECT generate_series(date_trunc('day', now()) - interval '13 days', date_trunc('day', now()), interval '1 day') AS day
       ), totals AS (
         SELECT date_trunc('day', m.created_at) AS day, count(*)::int AS count
         FROM messages m JOIN chats c ON c.id = m.chat_id JOIN accounts a ON a.id = c.account_id
         WHERE m.created_at >= date_trunc('day', now()) - interval '13 days'
           AND ($1 = 'admin' OR EXISTS (SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id))
         GROUP BY date_trunc('day', m.created_at)
       )
       SELECT to_char(days.day, 'YYYY-MM-DD') AS date, COALESCE(totals.count, 0)::int AS count
       FROM days LEFT JOIN totals ON totals.day = days.day ORDER BY days.day`,
      values,
    ),
    pool.query(
      `SELECT id, kind, detail, created_at FROM activity
       WHERE $1 = 'admin'
          OR (detail ? 'accountId' AND EXISTS (
            SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id::text = detail->>'accountId'
          ))
       ORDER BY created_at DESC LIMIT 20`,
      values,
    ),
    request.user.role === 'admin'
      ? pool.query(
          `SELECT u.id, u.name, u.username,
                  COALESCE(array_agg(ua.account_id) FILTER (WHERE ua.account_id IS NOT NULL), '{}') AS accounts
           FROM users u LEFT JOIN user_accounts ua ON ua.user_id = u.id
           WHERE u.active = true AND u.role = 'agent'
           GROUP BY u.id ORDER BY u.name ASC`,
        )
      : Promise.resolve({ rows: [] }),
  ]);
  const accounts = accountsResult.rows.map(formatAccount);
  const chatsByAccount = new Map(accounts.map((account) => [account.id, []]));
  const rankedChatsByAccount = new Map(accounts.map((account) => [account.id, []]));
  for (const row of chatRowsResult.rows) rankedChatsByAccount.get(row.account_id)?.push(row);
  const chatPages = {};
  for (const account of accounts) {
    const rows = rankedChatsByAccount.get(account.id) || [];
    const visible = rows.filter((row) => Number(row.account_row_number) <= 100);
    chatsByAccount.set(account.id, visible);
    chatPages[account.id] = {
      cursor: visible.length ? encodeCursor(visible[visible.length - 1]) : null,
      hasMore: rows.length > 100,
    };
  }
  const chats = accounts.flatMap((account) =>
    (chatsByAccount.get(account.id) || []).map(formatChat),
  );
  const tickets = ticketsResult.rows.map(formatTicket);
  const settings = Object.fromEntries(settingsResult.rows.map(({ key, value }) => [key, value]));
  const unreadByAccount = Object.fromEntries(
    chatStatsResult.rows.map((row) => [row.account_id, row.unread]),
  );
  const unread = chatStatsResult.rows.reduce((total, row) => total + row.unread, 0);
  const totalChats = chatStatsResult.rows.reduce((total, row) => total + row.chats, 0);
  response.set('x-state-version', stateVersion).json({
    stateVersion,
    me: publicUser(request.user),
    accounts,
    chats,
    chatPages,
    tickets,
    agents: agentsResult.rows,
    activity: activityResult.rows.map((row) => ({
      id: String(row.id),
      kind: row.kind,
      text: row.detail?.text || row.kind,
      at: new Date(row.created_at).getTime(),
    })),
    stats: {
      unread,
      unreadByAccount,
      accounts: accounts.length,
      connected: accounts.filter((account) => account.status === 'connected').length,
      chats: totalChats,
      openTickets: ticketStatsResult.rows[0].count,
      messagesToday: todayMessagesResult.rows[0].count,
      aiToday: todayMessagesResult.rows[0].ai_count,
      daily: dailyMessagesResult.rows,
    },
    settings: {
      hasKey: Boolean(process.env.GEMINI_API_KEY),
      geminiModel: settings.geminiModel || 'gemini-flash-lite-latest',
      systemPrompt: settings.systemPrompt || '',
      defaultPrompt: 'Anda adalah asisten AI ramah.',
      knowledge: settings.knowledge || '',
      temperature: Number(settings.temperature ?? 0.7),
      maxTokens: Number(settings.maxTokens ?? 1024),
      replyDelayMs: Number(settings.replyDelayMs ?? 1000),
      canManageKey: false,
      keyStorage: 'environment',
    },
    models: ['gemini-flash-lite-latest', 'gemini-flash-latest', 'gemini-2.5-flash'],
    online: currentPresence(),
    activeUsers: userResult.rows[0].count,
  });
}));

app.get('/api/users', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const { rows } = await pool.query(
    `SELECT u.id, u.name, u.email, u.username, u.role, u.active,
            u.last_login_at, u.last_seen_at,
            COALESCE(array_agg(ua.account_id) FILTER (WHERE ua.account_id IS NOT NULL), '{}') AS accounts
     FROM users u LEFT JOIN user_accounts ua ON ua.user_id = u.id
     GROUP BY u.id ORDER BY u.created_at`,
  );
  const accounts = await pool.query('SELECT id, label FROM accounts ORDER BY created_at');
  response.json({
    users: rows.map(publicUser),
    accounts: accounts.rows,
    online: currentPresence(),
    meId: request.user.id,
  });
}));

app.post('/api/users', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const name = cleanText(request.body?.name, 'Nama', 120);
  const email = cleanText(request.body?.email, 'Email', 254).toLowerCase();
  const username = cleanText(request.body?.username, 'Username', 64).toLowerCase();
  const password = request.body?.password;
  const role = cleanRole(request.body?.role);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Email tidak valid.');
  if (!/^[a-z0-9._-]{3,64}$/.test(username)) throw httpError(400, 'Username tidak valid.');
  if (!validatePassword(password)) {
    throw httpError(400, `Password harus ${PASSWORD_MIN_LENGTH}–1024 karakter.`);
  }
  const accounts = Array.isArray(request.body?.accounts) ? request.body.accounts : [];
  if (accounts.some((accountId) => !isValidUuid(accountId))) {
    throw httpError(400, 'Daftar akun pengguna tidak valid.');
  }
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const client = await pool.connect();
  let user;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [711042]);
    const result = await client.query(
      `INSERT INTO users (name, email, username, password_hash, role)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, email, username, role, active, auth_version`,
      [name, email, username, passwordHash, role],
    );
    user = result.rows[0];
    if (accounts.length) {
      await client.query(
        `INSERT INTO user_accounts (user_id, account_id)
         SELECT $1, unnest($2::uuid[])`,
        [user.id, accounts],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  touchState();
  await logActivity(request.user.id, 'user', `Menambahkan akun ${user.name} (@${user.username})`);
  response.status(201).json({ user: publicUser({ ...user, accounts }) });
}));

app.patch('/api/users/:id', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const { id } = request.params;
  const patch = request.body || {};
  const allowed = new Set(['name', 'email', 'username', 'role', 'active', 'accounts']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada field pengguna yang tidak didukung.');
  }
  const client = await pool.connect();
  let updated;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [711042]);
    const currentResult = await client.query(
      'SELECT id, role, active FROM users WHERE id = $1 FOR UPDATE',
      [id],
    );
    const current = currentResult.rows[0];
    if (!current) throw httpError(404, 'Pengguna tidak ditemukan.', 'NOT_FOUND');
    const role = patch.role === undefined ? current.role : cleanRole(patch.role);
    const active = patch.active === undefined ? current.active : patch.active;
    if (typeof active !== 'boolean') throw httpError(400, 'Status aktif tidak valid.');
    if (
      current.role === 'admin' &&
      current.active &&
      (role !== 'admin' || !active)
    ) {
      const count = await client.query(
        `SELECT count(*)::int AS count FROM users
         WHERE role = 'admin' AND active = true AND id <> $1`,
        [id],
      );
      if (count.rows[0].count === 0) {
        throw httpError(409, 'Administrator aktif terakhir tidak dapat dinonaktifkan atau diturunkan perannya.');
      }
    }
    const name = patch.name === undefined ? null : cleanText(patch.name, 'Nama', 120);
    const email = patch.email === undefined
      ? null
      : cleanText(patch.email, 'Email', 254).toLowerCase();
    const username = patch.username === undefined
      ? null
      : cleanText(patch.username, 'Username', 64).toLowerCase();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw httpError(400, 'Email tidak valid.');
    }
    if (username && !/^[a-z0-9._-]{3,64}$/.test(username)) {
      throw httpError(400, 'Username tidak valid.');
    }
    const result = await client.query(
      `UPDATE users
       SET name = COALESCE($1, name), email = COALESCE($2, email),
           username = COALESCE($3, username), role = $4, active = $5,
           auth_version = auth_version +
             CASE WHEN role <> $4 OR active <> $5 THEN 1 ELSE 0 END,
           updated_at = now()
       WHERE id = $6
       RETURNING id, name, email, username, role, active, auth_version`,
      [name, email, username, role, active, id],
    );
    updated = result.rows[0];
    if (patch.accounts !== undefined) {
      if (!Array.isArray(patch.accounts) || patch.accounts.some((value) => !isValidUuid(value))) {
        throw httpError(400, 'Daftar akun pengguna tidak valid.');
      }
      await client.query('DELETE FROM user_accounts WHERE user_id = $1', [id]);
      if (patch.accounts.length) {
        await client.query(
          `INSERT INTO user_accounts (user_id, account_id)
           SELECT $1, unnest($2::uuid[])`,
          [id, patch.accounts],
        );
      }
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  touchState();
  if (!updated.active || patch.role !== undefined || patch.accounts !== undefined) {
    disconnectUserSockets(id);
  }
  response.json({ user: publicUser(updated) });
}));

app.post('/api/users/:id/password', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const password = request.body?.password;
  if (!validatePassword(password)) {
    throw httpError(400, `Password harus ${PASSWORD_MIN_LENGTH}–1024 karakter.`);
  }
  const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
  const result = await pool.query(
    `UPDATE users SET password_hash = $1, auth_version = auth_version + 1,
                      updated_at = now()
     WHERE id = $2 RETURNING id`,
    [passwordHash, request.params.id],
  );
  if (!result.rowCount) throw httpError(404, 'Pengguna tidak ditemukan.', 'NOT_FOUND');
  if (request.params.id === request.user.id) {
    const { rows } = await pool.query(
      'SELECT id, name, email, username, role, active, auth_version FROM users WHERE id = $1',
      [request.user.id],
    );
    await createSession(request, rows[0]);
  } else {
    disconnectUserSockets(request.params.id);
  }
  response.json({ ok: true });
}));

function formatContact(row) {
  return {
    id: row.id,
    accountId: row.account_id,
    chatId: row.chat_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    waJid: row.wa_jid,
    notes: row.notes,
    createdAt: new Date(row.created_at).getTime(),
    updatedAt: new Date(row.updated_at).getTime(),
  };
}

async function getAccessibleContact(user, contactId) {
  const { rows } = await pool.query(
    `SELECT c.* FROM contacts c
     WHERE c.id = $1
       AND ($2 = 'admin' OR c.account_id IS NULL OR EXISTS (
         SELECT 1 FROM user_accounts ua
         WHERE ua.user_id = $3 AND ua.account_id = c.account_id
       ))`,
    [contactId, user.role, user.id],
  );
  if (!rows[0]) throw httpError(404, 'Kontak tidak ditemukan.', 'NOT_FOUND');
  return rows[0];
}

app.get('/api/contacts', loadUser, asyncRoute(async (request, response) => {
  const query = request.query.q
    ? escapeLikePattern(cleanText(request.query.q, 'Pencarian', 200, { optional: true }))
    : '';
  const { rows } = await pool.query(
    `SELECT c.* FROM contacts c
     WHERE ($1 = 'admin' OR c.account_id IS NULL OR EXISTS (
       SELECT 1 FROM user_accounts ua
       WHERE ua.user_id = $2 AND ua.account_id = c.account_id
     ))
     AND ($3 = '' OR c.name ILIKE '%' || $3 || '%' ESCAPE '\\'
       OR c.phone ILIKE '%' || $3 || '%' ESCAPE '\\'
       OR c.email ILIKE '%' || $3 || '%' ESCAPE '\\')
     ORDER BY c.name ASC, c.created_at DESC`,
    [request.user.role, request.user.id, query],
  );
  response.json({ contacts: rows.map(formatContact) });
}));

app.post('/api/contacts/sync', loadUser, asyncRoute(async (request, response) => {
  const { rows: chats } = await pool.query(
    `SELECT c.id, c.account_id, c.name, c.phone, c.wa_jid
     FROM chats c
     WHERE c.archived_at IS NULL
       AND c.is_group = false
       AND COALESCE(c.phone, '') <> ''
       AND ($1 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua
         WHERE ua.user_id = $2 AND ua.account_id = c.account_id
       ))`,
    [request.user.role, request.user.id],
  );

  let created = 0;
  let updated = 0;
  for (const chat of chats) {
    const name = String(chat.name || '').trim() || 'Kontak WhatsApp';
    const existing = await pool.query(
      `SELECT id FROM contacts
       WHERE account_id = $1 AND phone = $2 LIMIT 1`,
      [chat.account_id, chat.phone],
    );
    await pool.query(
      `INSERT INTO contacts (account_id, chat_id, name, phone, wa_jid, created_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (account_id, phone) WHERE phone <> ''
       DO UPDATE SET name = EXCLUDED.name, chat_id = EXCLUDED.chat_id,
                     wa_jid = EXCLUDED.wa_jid, updated_at = now()`,
      [chat.account_id, chat.id, name.slice(0, 120), chat.phone.slice(0, 40), chat.wa_jid, request.user.id],
    );
    if (existing.rowCount) updated += 1;
    else created += 1;
  }

  touchState();
  response.json({ ok: true, created, updated, total: chats.length });
}));

app.post('/api/contacts/import', loadUser, asyncRoute(async (request, response) => {
  const csv = cleanText(request.body?.csv, 'Isi CSV', 5 * 1024 * 1024, { optional: false });
  if (request.body?.syncChatNames !== undefined && typeof request.body.syncChatNames !== 'boolean') {
    throw httpError(400, 'Opsi sinkron nama chat tidak valid.', 'INVALID_FIELD');
  }
  const syncChatNames = request.body?.syncChatNames === true;
  const records = parseCsv(csv).slice(0, 5000);
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let chatsUpdated = 0;
  for (const record of records) {
    const { name, phone } = getContactImportValues(record);
    const email = record.email || record['e-mail'] || record['alamat email'] || '';
    const notes = record.notes || record.note || record.catatan || '';
    if (!name) {
      skipped += 1;
      continue;
    }
    if (name.length > 120 || phone.length > 40 || email.length > 160 || notes.length > 1000) {
      skipped += 1;
      continue;
    }
    let existing = null;
    if (phone) {
      const result = await pool.query(
        `SELECT id FROM contacts
         WHERE account_id IS NULL
           AND regexp_replace(phone, '[^0-9]', '', 'g') = $1
         LIMIT 1`,
        [phone],
      );
      existing = result.rows[0] || null;
    }
    if (existing) {
      await pool.query(
        `UPDATE contacts SET name = $1, phone = $2, email = $3, notes = $4, updated_at = now()
         WHERE id = $5`,
        [name.trim(), phone, email, notes, existing.id],
      );
      updated += 1;
    } else {
      await pool.query(
        `INSERT INTO contacts (name, phone, email, notes, created_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [name.trim(), phone, email, notes, request.user.id],
      );
      created += 1;
    }
    if (syncChatNames && phone.length >= 8 && phone.length <= 15) {
      const { rowCount } = await pool.query(
        `UPDATE chats c SET name = $1, updated_at = now()
         WHERE c.is_group = false
           AND regexp_replace(COALESCE(c.phone, ''), '[^0-9]', '', 'g') = $2
           AND ($3 = 'admin' OR EXISTS (
             SELECT 1 FROM user_accounts ua
             WHERE ua.user_id = $4 AND ua.account_id = c.account_id
           ))`,
        [name, phone, request.user.role, request.user.id],
      );
      chatsUpdated += rowCount;
    }
  }
  touchState();
  response.json({ ok: true, created, updated, skipped, chatsUpdated, total: records.length });
}));

app.post('/api/contacts', loadUser, asyncRoute(async (request, response) => {
  const name = cleanText(request.body?.name, 'Nama kontak', 120);
  const phone = cleanText(request.body?.phone, 'Nomor telepon', 40, { optional: true });
  const email = cleanText(request.body?.email, 'Email', 160, { optional: true });
  const notes = cleanText(request.body?.notes, 'Catatan', 1000, { optional: true });
  const accountId = request.body?.accountId || null;
  const chatId = request.body?.chatId || null;
  const waJid = cleanText(request.body?.waJid, 'WhatsApp JID', 120, { optional: true });
  if (accountId) {
    if (!isValidUuid(accountId)) throw httpError(400, 'ID akun tidak valid.', 'INVALID_ID');
    await ensureAccountAccess(request.user, accountId);
  }
  if (chatId) {
    if (!isValidUuid(chatId)) throw httpError(400, 'ID percakapan tidak valid.', 'INVALID_ID');
    await getAccessibleChat(request.user, chatId);
  }
  let result;
  if (phone && accountId) {
    result = await pool.query(
      `INSERT INTO contacts (account_id, chat_id, name, phone, email, wa_jid, notes, created_by)
       VALUES ($1, NULLIF($2, '')::uuid, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (account_id, phone) WHERE phone <> ''
       DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email, wa_jid = EXCLUDED.wa_jid,
                     notes = EXCLUDED.notes, chat_id = COALESCE(EXCLUDED.chat_id, contacts.chat_id),
                     updated_at = now()
       RETURNING *`,
      [accountId, chatId || '', name, phone, email, waJid, notes, request.user.id],
    );
  } else {
    result = await pool.query(
      `INSERT INTO contacts (account_id, chat_id, name, phone, email, wa_jid, notes, created_by)
       VALUES ($1, NULLIF($2, '')::uuid, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [accountId, chatId || '', name, phone, email, waJid, notes, request.user.id],
    );
  }
  touchState();
  response.status(201).json({ contact: formatContact(result.rows[0]) });
}));

app.post('/api/contacts/from-chat/:chatId', loadUser, asyncRoute(async (request, response) => {
  const chat = await getAccessibleChat(request.user, request.params.chatId);
  if (chat.is_group) throw httpError(400, 'Percakapan grup tidak dapat disimpan sebagai kontak pribadi.', 'GROUP_CONTACT_UNSUPPORTED');
  const name = cleanText(request.body?.name || chat.name, 'Nama kontak', 120);
  const phone = cleanText(request.body?.phone || chat.phone, 'Nomor telepon', 40, { optional: true });
  const waJid = chat.wa_jid || '';
  const result = await pool.query(
    `INSERT INTO contacts (account_id, chat_id, name, phone, wa_jid, created_by)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (account_id, phone) WHERE phone <> ''
     DO UPDATE SET name = EXCLUDED.name, chat_id = EXCLUDED.chat_id, wa_jid = EXCLUDED.wa_jid,
                   updated_at = now()
     RETURNING *`,
    [chat.account_id, chat.id, name, phone, waJid, request.user.id],
  );
  touchState();
  response.status(201).json({ contact: formatContact(result.rows[0]) });
}));

app.patch('/api/contacts/:id', loadUser, asyncRoute(async (request, response) => {
  const existing = await getAccessibleContact(request.user, request.params.id);
  const patch = request.body || {};
  const allowed = new Set(['name', 'phone', 'email', 'notes']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada field kontak yang tidak didukung.', 'INVALID_FIELD');
  }
  const name = patch.name === undefined ? existing.name : cleanText(patch.name, 'Nama kontak', 120);
  const phone = patch.phone === undefined ? existing.phone : cleanText(patch.phone, 'Nomor telepon', 40, { optional: true });
  const email = patch.email === undefined ? existing.email : cleanText(patch.email, 'Email', 160, { optional: true });
  const notes = patch.notes === undefined ? existing.notes : cleanText(patch.notes, 'Catatan', 1000, { optional: true });
  const { rows } = await pool.query(
    `UPDATE contacts SET name = $1, phone = $2, email = $3, notes = $4, updated_at = now()
     WHERE id = $5 RETURNING *`,
    [name, phone, email, notes, request.params.id],
  );
  touchState();
  response.json({ contact: formatContact(rows[0]) });
}));

app.delete('/api/contacts/bulk-delete', loadUser, asyncRoute(async (request, response) => {
  const ids = request.body?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 5000 || ids.some((id) => !isValidUuid(id))) {
    throw httpError(400, 'Pilih antara 1 dan 5000 kontak yang valid.');
  }
  const uniqueIds = [...new Set(ids)];
  const { rows } = await pool.query(
    `DELETE FROM contacts c
     WHERE c.id = ANY($1::uuid[])
       AND ($2 = 'admin' OR c.account_id IS NULL OR EXISTS (
         SELECT 1 FROM user_accounts ua
         WHERE ua.user_id = $3 AND ua.account_id = c.account_id
       ))
     RETURNING c.id`,
    [uniqueIds, request.user.role, request.user.id],
  );
  if (rows.length) touchState();
  response.json({ ok: true, deleted: rows.length });
}));

app.delete('/api/contacts/:id', loadUser, asyncRoute(async (request, response) => {
  await getAccessibleContact(request.user, request.params.id);
  await pool.query('DELETE FROM contacts WHERE id = $1', [request.params.id]);
  touchState();
  response.json({ ok: true });
}));

app.get('/api/contacts/export', loadUser, asyncRoute(async (request, response) => {
  const format = String(request.query.format || 'csv').toLowerCase();
  if (!['csv', 'vcf'].includes(format)) throw httpError(400, 'Format ekspor tidak didukung.', 'INVALID_FORMAT');
  const { rows } = await pool.query(
    `SELECT c.* FROM contacts c
     WHERE ($1 = 'admin' OR c.account_id IS NULL OR EXISTS (
       SELECT 1 FROM user_accounts ua
       WHERE ua.user_id = $2 AND ua.account_id = c.account_id
     ))
     ORDER BY c.name ASC`,
    [request.user.role, request.user.id],
  );
  if (format === 'csv') {
    const csvCell = (value) => `"${String(value || '').replace(/"/g, '""').replace(/\r?\n/g, ' ')}"`;
    const csv = [
      '"Nama","Nomor Telepon","Email","Catatan"',
      ...rows.map((row) => [row.name, row.phone, row.email, row.notes].map(csvCell).join(',')),
    ].join('\r\n');
    response.setHeader('Content-Type', 'text/csv; charset=utf-8');
    response.setHeader('Content-Disposition', 'attachment; filename="kontak-linksenka.csv"');
    return response.send(`\uFEFF${csv}`);
  }
  const vcfEscape = (value) => String(value || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
  const cards = rows.map((row) => [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `FN:${vcfEscape(row.name)}`,
    row.phone ? `TEL;TYPE=CELL:${vcfEscape(row.phone)}` : '',
    row.email ? `EMAIL;TYPE=INTERNET:${vcfEscape(row.email)}` : '',
    row.notes ? `NOTE:${vcfEscape(row.notes)}` : '',
    'END:VCARD',
  ].filter(Boolean).join('\r\n')).join('\r\n');
  response.setHeader('Content-Type', 'text/vcard; charset=utf-8');
  response.setHeader('Content-Disposition', 'attachment; filename="kontak-linksenka.vcf"');
  return response.send(cards);
}));

app.get('/api/chats', loadUser, asyncRoute(async (request, response) => {
  const accountId = request.query.accountId || null;
  if (accountId) {
    if (!isValidUuid(accountId)) throw httpError(400, 'ID akun tidak valid.', 'INVALID_ID');
    await ensureAccountAccess(request.user, accountId);
  }
  const query = request.query.q
    ? escapeLikePattern(cleanText(request.query.q, 'Pencarian', 200, { optional: true }))
    : '';
  let cursor;
  try {
    cursor = decodeCursor(request.query.cursor);
  } catch (error) {
    throw httpError(400, error.message);
  }
  const limit = Math.min(Math.max(Number(request.query.limit) || 100, 1), 100);
  const { rows } = await pool.query(
    `SELECT c.*, a.mode AS account_mode,
            COALESCE(c.last_message_at, c.created_at) AS sort_time
     FROM chats c JOIN accounts a ON a.id = c.account_id
     WHERE c.archived_at IS NULL
       AND ($1 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua WHERE ua.user_id = $2 AND ua.account_id = a.id
       ))
       AND ($3::uuid IS NULL OR c.account_id = $3)
       AND ($4::timestamptz IS NULL OR
            (COALESCE(c.last_message_at, c.created_at), c.id) < ($4::timestamptz, $5::uuid))
       AND ($6 = '' OR c.name ILIKE '%' || $6 || '%' ESCAPE '\\' OR c.last_preview ILIKE '%' || $6 || '%' ESCAPE '\\')
     ORDER BY sort_time DESC, c.id DESC
     LIMIT $7`,
    [
      request.user.role,
      request.user.id,
      accountId,
      cursor.time,
      cursor.id,
      query,
      limit + 1,
    ],
  );
  const hasMore = rows.length > limit;
  const visible = rows.slice(0, limit);
  response.json({
    chats: visible.map(formatChat),
    nextCursor: hasMore && visible.length ? encodeCursor(visible[visible.length - 1]) : null,
    hasMore,
  });
}));

app.get('/api/chats/:id/messages', loadUser, asyncRoute(async (request, response) => {
  const chatRow = await getAccessibleChat(request.user, request.params.id);
  if (request.query.before && request.query.after) {
    throw httpError(400, 'Gunakan cursor before atau after, bukan keduanya.');
  }
  const limit = Math.min(Math.max(Number(request.query.limit) || 50, 1), 300);
  const cursorId = request.query.before || request.query.after || null;
  if (cursorId && !isValidUuid(cursorId)) {
    throw httpError(400, 'Cursor pesan tidak valid.');
  }
  let resetRequired = false;
  let effectiveCursorId = cursorId;
  if (cursorId) {
    const cursorCheck = await pool.query(
      'SELECT 1 FROM messages WHERE id = $1 AND chat_id = $2',
      [cursorId, request.params.id],
    );
    if (!cursorCheck.rowCount) {
      resetRequired = true;
      effectiveCursorId = null;
    }
  }
  const after = !resetRequired && Boolean(request.query.after);
  const direction = after ? 'ASC' : 'DESC';
  const { rows } = await pool.query(
    `SELECT id, chat_id, from_me, text, created_at, deleted, revoked, sender_name,
            ai_generated, quoted_text, quoted_from, ack, media_url, media_type,
            created_by, provider_message_id
     FROM messages
     WHERE chat_id = $1
       AND ($2::uuid IS NULL OR
            (created_at, id) ${after ? '>' : '<'} (
              SELECT created_at, id FROM messages WHERE id = $2::uuid AND chat_id = $1
            ))
     ORDER BY created_at ${direction}, id ${direction} LIMIT $3`,
    [request.params.id, effectiveCursorId, limit + 1],
  );
  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit);
  if (!after) messages.reverse();
  response.json({
    chat: formatChat(chatRow),
    account: {
      id: chatRow.account_id,
      label: chatRow.account_label,
      status: chatRow.account_status,
      mode: chatRow.account_mode,
    },
    messages: messages.map((row) => ({
      id: row.id,
      chatId: row.chat_id,
      fromMe: row.from_me,
      text: row.text,
      createdAt: new Date(row.created_at).getTime(),
      deleted: row.deleted,
      revoked: row.revoked,
      aiGenerated: row.ai_generated,
      quotedText: row.quoted_text,
      quotedFrom: row.quoted_from,
      ack: row.ack,
      mediaUrl: row.media_url
        ? row.media_url.startsWith('http') ? row.media_url : `/api/messages/${row.id}/media`
        : null,
      mediaType: row.media_type,
      hasWaId: Boolean(row.provider_message_id),
      senderId: row.created_by,
      senderName: row.from_me
        ? 'Anda'
        : row.sender_name || (chatRow.is_group ? 'Pengirim tidak dikenal' : formatChat(chatRow).name || 'Kontak WhatsApp'),
    })),
    hasMore: !after && hasMore,
    hasMoreOlder: !after && hasMore,
    hasMoreNewer: after && hasMore,
    resetRequired,
  });
}));

app.post('/api/chats/:id/read', loadUser, asyncRoute(async (request, response) => {
  await getAccessibleChat(request.user, request.params.id);
  await pool.query(
    'UPDATE chats SET unread = 0, updated_at = now() WHERE id = $1',
    [request.params.id],
  );
  touchState();
  response.json({ ok: true });
}));

app.post('/api/chats/:id/mode', loadUser, asyncRoute(async (request, response) => {
  await getAccessibleChat(request.user, request.params.id);
  const mode = request.body?.mode;
  if (!['inherit', 'manual', 'bot'].includes(mode)) {
    throw httpError(400, 'Mode percakapan tidak valid.');
  }
  if (mode === 'bot') {
    if (!process.env.GEMINI_API_KEY) throw httpError(503, 'GEMINI_API_KEY belum dikonfigurasi di server.', 'GEMINI_KEY_MISSING');
  }
  await pool.query(
    'UPDATE chats SET mode_override = $1, updated_at = now() WHERE id = $2',
    [mode, request.params.id],
  );
  touchState();
  response.json({ ok: true });
}));

app.patch('/api/chats/:id', loadUser, asyncRoute(async (request, response) => {
  const chat = await getAccessibleChat(request.user, request.params.id);
  const patch = request.body || {};
  const allowed = new Set(['name', 'label']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada field percakapan yang tidak didukung.');
  }
  const name = patch.name === undefined ? null : cleanText(patch.name, 'Nama kontak', 120);
  const label = patch.label === undefined ? null : patch.label;
  if (label !== null && label !== 'follow_up' && label !== 'lost') {
    throw httpError(400, 'Label percakapan tidak valid.');
  }
  const { rows } = await pool.query(
    `UPDATE chats SET name = COALESCE($1, name),
       label = CASE WHEN $2::boolean THEN $3 ELSE label END, updated_at = now()
     WHERE id = $4 RETURNING *`,
    [name, Object.hasOwn(patch, 'label'), label, request.params.id],
  );
  touchState();
  response.json({ chat: formatChat({ ...rows[0], account_mode: chat.account_mode }) });
}));

app.delete('/api/chats/bulk-delete', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const ids = request.body?.ids;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some((id) => !isValidUuid(id))) {
    throw httpError(400, 'Pilih antara 1 dan 100 percakapan yang valid.');
  }
  const uniqueIds = [...new Set(ids)];
  if (request.body?.remote) {
    const { rows: accessible } = await pool.query(
      `SELECT c.id, c.account_id, c.wa_jid, c.is_group FROM chats c
       WHERE c.id = ANY($1::uuid[])`,
      [uniqueIds],
    );
    const deleted = [];
    const failed = [];
    for (const chat of accessible) {
      try {
        await deleteRemoteChat(chat);
        deleted.push(chat.id);
      } catch (error) {
        failed.push({ id: chat.id, error: error.message });
      }
    }
    const accessibleIds = new Set(accessible.map((chat) => chat.id));
    for (const id of uniqueIds) if (!accessibleIds.has(id)) failed.push({ id, error: 'Percakapan tidak ditemukan.' });
    touchState();
    return response.json({ deleted: deleted.length, failed });
  }
  const { rows } = await pool.query(
    `UPDATE chats c SET archived_at = now(), updated_at = now()
     WHERE c.id = ANY($1::uuid[])
     RETURNING c.id`,
    [uniqueIds],
  );
  const deletedIds = new Set(rows.map((row) => row.id));
  touchState();
  response.json({
    deleted: rows.length,
    failed: uniqueIds.filter((id) => !deletedIds.has(id)).map((id) => ({ id })),
  });
}));

app.post('/api/chats/bulk-label', loadUser, asyncRoute(async (request, response) => {
  const ids = request.body?.ids;
  const label = request.body?.label;
  if (!Array.isArray(ids) || ids.length < 1 || ids.length > 100 || ids.some((id) => !isValidUuid(id))) {
    throw httpError(400, 'Pilih antara 1 dan 100 percakapan yang valid.');
  }
  if (!['follow_up', 'lost', null, ''].includes(label)) {
    throw httpError(400, 'Label percakapan tidak valid.');
  }
  const uniqueIds = [...new Set(ids)];
  const { rows } = await pool.query(
    `UPDATE chats c SET label = $1, updated_at = now()
     WHERE c.id = ANY($2::uuid[])
       AND ($3 = 'admin' OR EXISTS (
         SELECT 1 FROM user_accounts ua WHERE ua.user_id = $4 AND ua.account_id = c.account_id
       ))
     RETURNING c.id`,
    [label || null, uniqueIds, request.user.role, request.user.id],
  );
  const updatedIds = new Set(rows.map((row) => row.id));
  touchState();
  response.json({
    updated: rows.length,
    failed: uniqueIds.filter((id) => !updatedIds.has(id)).map((id) => ({ id })),
  });
}));

app.delete('/api/chats/:id', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const chat = await getAccessibleChat(request.user, request.params.id);
  if (request.body?.remote) {
    await deleteRemoteChat(chat);
    touchState();
    return response.json({ ok: true });
  }
  await pool.query(
    'UPDATE chats SET archived_at = now(), updated_at = now() WHERE id = $1',
    [request.params.id],
  );
  emitAccountSync(chat.account_id, { type: 'chat', chatId: chat.id, accountId: chat.account_id, reason: 'chat-deleted' });
  response.json({ ok: true });
}));

app.delete('/api/messages/:id', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const result = await pool.query(
    `UPDATE messages m SET deleted = true, text = ''
     FROM chats c
     WHERE m.id = $1 AND c.id = m.chat_id
     RETURNING m.id, m.media_url, m.chat_id, c.account_id`,
    [request.params.id],
  );
  if (!result.rowCount) throw httpError(404, 'Pesan tidak ditemukan.', 'NOT_FOUND');
  if (result.rows[0].media_url) await removeWhatsAppMedia(result.rows[0].media_url).catch(() => {});
  await pool.query('UPDATE messages SET media_url = NULL WHERE id = $1', [result.rows[0].id]);
  emitAccountSync(result.rows[0].account_id, { type: 'message', chatId: result.rows[0].chat_id, accountId: result.rows[0].account_id, reason: 'edited' });
  response.json({ ok: true });
}));

app.patch('/api/messages/:id', loadUser, asyncRoute(async (request, response) => {
  const text = cleanText(request.body?.text, 'Pesan', 4000);
  const { rows } = await pool.query(
    `SELECT m.id, m.chat_id, m.provider_message_id, c.account_id, c.wa_jid
     FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.id = $1 AND m.from_me = true AND m.deleted = false AND m.revoked = false
       AND m.provider_message_id IS NOT NULL
       AND m.created_at >= now() - interval '15 minutes'
       AND ($2 = 'admin' OR EXISTS (SELECT 1 FROM user_accounts ua WHERE ua.user_id = $3 AND ua.account_id = c.account_id))`,
    [request.params.id, request.user.role, request.user.id],
  );
  const message = rows[0];
  if (!message) throw httpError(404, 'Pesan tidak ditemukan atau tidak dapat diedit.', 'NOT_FOUND');
  await editWhatsAppMessage(message.account_id, message.wa_jid, message.provider_message_id, text);
  await pool.query('UPDATE messages SET text = $1, ack = \'sent\' WHERE id = $2', [text, message.id]);
  emitAccountSync(message.account_id, { type: 'message', chatId: message.chat_id, accountId: message.account_id, reason: 'edited' });
  response.json({ ok: true });
}));

app.patch('/api/accounts/:id', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const patch = request.body || {};
  const allowed = new Set(['label', 'mode', 'knowledge']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada field akun yang tidak didukung.');
  }
  const label = patch.label === undefined ? null : cleanText(patch.label, 'Nama akun', 120);
  const mode = patch.mode === undefined ? null : patch.mode;
  const knowledge = patch.knowledge === undefined
    ? null
    : cleanText(patch.knowledge, 'Basis pengetahuan', 12000, { optional: true });
  if (mode !== null && !['manual', 'bot'].includes(mode)) {
    throw httpError(400, 'Mode akun tidak valid.');
  }
  if (mode === 'bot') {
    if (!process.env.GEMINI_API_KEY) throw httpError(503, 'GEMINI_API_KEY belum dikonfigurasi di server.', 'GEMINI_KEY_MISSING');
  }
  const { rows } = await pool.query(
    `UPDATE accounts
     SET label = COALESCE($1, label), mode = COALESCE($2, mode),
         knowledge = COALESCE($3, knowledge), updated_at = now()
     WHERE id = $4 RETURNING *`,
    [label, mode, knowledge, request.params.id],
  );
  if (!rows[0]) throw httpError(404, 'Akun tidak ditemukan.', 'NOT_FOUND');
  touchState();
  response.json({ account: formatAccount(rows[0]) });
}));

app.post('/api/tickets', loadUser, asyncRoute(async (request, response) => {
  const subject = cleanText(request.body?.subject, 'Subjek tiket', 200);
  const description = cleanText(request.body?.description, 'Deskripsi', 10000, { optional: true });
  const priority = request.body?.priority || 'normal';
  if (!['low', 'normal', 'high', 'urgent'].includes(priority)) {
    throw httpError(400, 'Prioritas tiket tidak valid.');
  }
  const chatId = request.body?.chatId;
  if (!isValidUuid(chatId)) {
    throw httpError(400, 'Tiket harus terkait ke percakapan yang dapat diakses.');
  }
  const chat = await getAccessibleChat(request.user, chatId);
  const assignee = request.body?.assignee || null;
  if (assignee !== null && !isValidUuid(assignee)) {
    throw httpError(400, 'ID agen penanggung jawab tidak valid.');
  }
  if (assignee && request.user.role !== 'admin') {
    throw httpError(403, 'Hanya administrator yang dapat menetapkan penanggung jawab tiket.', 'FORBIDDEN');
  }
  if (assignee) {
    const assignedUser = await pool.query(
      `SELECT 1 FROM users u
       JOIN user_accounts ua ON ua.user_id = u.id
       WHERE u.id = $1 AND u.active = true AND u.role = 'agent'
         AND ua.account_id = $2`,
      [assignee, chat.account_id],
    );
    if (!assignedUser.rowCount) {
      throw httpError(400, 'Agen penanggung jawab harus aktif dan memiliki akses ke akun percakapan.');
    }
  }
  const code = `LS-${randomUUID().slice(0, 8).toUpperCase()}`;
  const { rows } = await pool.query(
    `WITH inserted AS (
       INSERT INTO tickets (code, chat_id, subject, description, priority, assignee, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *
     )
     SELECT t.*, c.name AS contact_name, c.account_id, u.name AS assignee_name
     FROM inserted t
     LEFT JOIN chats c ON c.id = t.chat_id
     LEFT JOIN users u ON u.id = t.assignee`,
    [
      code,
      chatId,
      subject,
      description,
      priority,
      assignee,
      request.user.id,
    ],
  );
  touchState();
  await logActivity(request.user.id, 'ticket', `Tiket ${code} dibuat: ${subject}`, chat.account_id);
  response.status(201).json({ ticket: formatTicket(rows[0]) });
}));

app.patch('/api/tickets/:id', loadUser, asyncRoute(async (request, response) => {
  const patch = request.body || {};
  const allowed = new Set(['subject', 'description', 'status', 'priority', 'assignee']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada field tiket yang tidak didukung.');
  }
  if (patch.status !== undefined && !['open', 'in_progress', 'resolved'].includes(patch.status)) {
    throw httpError(400, 'Status tiket tidak valid.');
  }
  if (patch.priority !== undefined && !['low', 'normal', 'high', 'urgent'].includes(patch.priority)) {
    throw httpError(400, 'Prioritas tiket tidak valid.');
  }
  const existingTicketResult = await pool.query(
    `SELECT t.id, t.chat_id, t.assignee, c.account_id
     FROM tickets t LEFT JOIN chats c ON c.id = t.chat_id
     WHERE t.id = $1`,
    [request.params.id],
  );
  const existingTicket = existingTicketResult.rows[0];
  if (!existingTicket) {
    throw httpError(404, 'Tiket tidak ditemukan atau akses ditolak.', 'NOT_FOUND');
  }
  const hasAssigneeField = Object.hasOwn(patch, 'assignee');
  const requestedAssignee = patch.assignee || null;
  if (requestedAssignee !== null && !isValidUuid(requestedAssignee)) {
    throw httpError(400, 'ID agen penanggung jawab tidak valid.');
  }
  const assigneeChanged = hasAssigneeField && (requestedAssignee || null) !== (existingTicket.assignee || null);
  if (assigneeChanged && request.user.role !== 'admin') {
    throw httpError(403, 'Hanya administrator yang dapat menetapkan penanggung jawab tiket.', 'FORBIDDEN');
  }
  const subject = patch.subject === undefined ? null : cleanText(patch.subject, 'Subjek tiket', 200);
  const description = patch.description === undefined
    ? null
    : cleanText(patch.description, 'Deskripsi', 10000, { optional: true });
  if (requestedAssignee && assigneeChanged) {
    if (!existingTicket.chat_id || !existingTicket.account_id) {
      throw httpError(400, 'Tiket ini tidak terhubung ke percakapan yang aktif.');
    }
    const assignedUser = await pool.query(
      `SELECT 1 FROM users u
       JOIN user_accounts ua ON ua.user_id = u.id
       WHERE u.id = $1 AND u.active = true AND u.role = 'agent'
         AND ua.account_id = $2`,
      [requestedAssignee, existingTicket.account_id],
    );
    if (!assignedUser.rowCount) {
      throw httpError(400, 'Agen penanggung jawab harus aktif dan memiliki akses ke akun percakapan.');
    }
  }
  const { rows } = await pool.query(
    `WITH updated AS (
       UPDATE tickets
       SET subject = COALESCE($1, subject), description = COALESCE($2, description),
           status = COALESCE($3, status), priority = COALESCE($4, priority),
           assignee = CASE WHEN $5::boolean THEN $6::uuid ELSE assignee END,
           updated_at = now()
       WHERE id = $7
         AND ($9 = 'admin' OR EXISTS (
           SELECT 1 FROM chats c
           JOIN user_accounts ua ON ua.account_id = c.account_id
           WHERE c.id = tickets.chat_id AND ua.user_id = $8
             AND (tickets.assignee IS NULL OR tickets.assignee = $8)
         ))
       RETURNING *
     )
     SELECT t.*, c.name AS contact_name, c.account_id, u.name AS assignee_name
     FROM updated t
     LEFT JOIN chats c ON c.id = t.chat_id
     LEFT JOIN users u ON u.id = t.assignee`,
    [
      subject,
      description,
      patch.status || null,
      patch.priority || null,
      assigneeChanged,
      requestedAssignee,
      request.params.id,
      request.user.id,
      request.user.role,
    ],
  );
  if (!rows[0]) throw httpError(404, 'Tiket tidak ditemukan atau akses ditolak.', 'NOT_FOUND');
  touchState();
  await logActivity(request.user.id, 'ticket', `Tiket ${rows[0].code} diperbarui (${rows[0].status})`, existingTicket.account_id);
  response.json({ ticket: formatTicket(rows[0]) });
}));

app.delete('/api/tickets/:id', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const result = await pool.query('DELETE FROM tickets WHERE id = $1', [request.params.id]);
  if (!result.rowCount) throw httpError(404, 'Tiket tidak ditemukan.', 'NOT_FOUND');
  touchState();
  response.json({ ok: true });
}));

app.patch('/api/settings', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const patch = request.body || {};
  if (Object.hasOwn(patch, 'geminiApiKey')) {
    throw httpError(400, 'Kunci AI tidak disimpan melalui API; atur GEMINI_API_KEY di secret server.');
  }
  const allowed = new Set(['geminiModel', 'systemPrompt', 'knowledge', 'temperature', 'maxTokens', 'replyDelayMs']);
  if (Object.keys(patch).some((key) => !allowed.has(key))) {
    throw httpError(400, 'Ada pengaturan yang tidak didukung.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const [key, value] of Object.entries(patch)) {
      let normalized;
      if (key === 'temperature') {
        normalized = Number(value);
        if (!Number.isFinite(normalized) || normalized < 0 || normalized > 2) {
          throw httpError(400, 'Nilai temperature harus antara 0 dan 2.');
        }
      } else if (key === 'maxTokens') {
        normalized = Number(value);
        if (!Number.isInteger(normalized) || normalized < 1 || normalized > 8192) {
          throw httpError(400, 'maxTokens harus antara 1 dan 8192.');
        }
      } else if (key === 'replyDelayMs') {
        normalized = Number(value);
        if (!Number.isInteger(normalized) || normalized < 0 || normalized > 60000) {
          throw httpError(400, 'replyDelayMs tidak valid.');
        }
      } else {
        const maxLength = key === 'knowledge' ? 12000 : key === 'systemPrompt' ? 10000 : 100;
        normalized = cleanText(value, key, maxLength, {
          optional: true,
        });
      }
      await client.query(
        `INSERT INTO settings (key, value, updated_by)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value,
           updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [key, String(normalized), request.user.id],
      );
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
  touchState();
  await logActivity(request.user.id, 'settings', 'Pengaturan AI diperbarui');
  response.json({ ok: true });
}));

app.post('/api/chats/:id/send', loadUser, actionLimiter, asyncRoute(async (request, response) => {
  const chat = await getAccessibleChat(request.user, request.params.id);
  const text = cleanText(request.body?.text, 'Pesan', 4000);
  if (request.body?.replyTo && !isValidUuid(request.body.replyTo)) {
    throw httpError(400, 'ID pesan kutipan tidak valid.');
  }
  if (!isWhatsAppConnected(chat.account_id)) throw httpError(503, 'Nomor WhatsApp belum terhubung.', 'WHATSAPP_DISCONNECTED');
  const quoted = await getQuotedMessage(chat.id, request.body?.replyTo);
  if (quoted) quoted.key.remoteJid = chat.wa_jid;
  const sent = await sendWhatsAppMessage(chat.account_id, chat.wa_jid, text, { quoted });
  const { rows } = await pool.query(
    `INSERT INTO messages (chat_id, provider_message_id, from_me, text, ack, created_by, quoted_text, quoted_from)
     VALUES ($1, $2, true, $3, 'sent', $4, $5, $6) RETURNING id, created_at`,
    [chat.id, sent.id, text, request.user.id, quoted?.text || null, quoted?.from || null],
  );
  await pool.query(
    'UPDATE chats SET last_preview = $1, last_message_at = $2, updated_at = now() WHERE id = $3',
    [text.slice(0, 300), rows[0].created_at, chat.id],
  );
  emitAccountSync(chat.account_id, { type: 'message', chatId: chat.id, accountId: chat.account_id });
  response.status(201).json({ message: { id: rows[0].id, providerMessageId: sent.id } });
}));
app.post('/api/chats/:id/media', loadUser, actionLimiter, express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), asyncRoute(async (request, response) => {
  const chat = await getAccessibleChat(request.user, request.params.id);
  if (!Buffer.isBuffer(request.body) || request.body.length === 0) throw httpError(400, 'File gambar kosong atau format tidak didukung.');
  if (request.query.replyTo && !isValidUuid(request.query.replyTo)) {
    throw httpError(400, 'ID pesan kutipan tidak valid.');
  }
  if (!isWhatsAppConnected(chat.account_id)) throw httpError(503, 'Nomor WhatsApp belum terhubung.', 'WHATSAPP_DISCONNECTED');
  const mimeType = String(request.get('content-type') || '').split(';')[0].toLowerCase();
  const caption = cleanText(request.query.caption || '', 'Caption', 1000, { optional: true });
  const quoted = await getQuotedMessage(chat.id, request.query.replyTo);
  if (quoted) quoted.key.remoteJid = chat.wa_jid;
  const fileId = await saveWhatsAppMedia(request.body, mimeType);
  try {
    const sent = await sendWhatsAppImage(chat.account_id, chat.wa_jid, request.body, caption, { quoted });
    const { rows } = await pool.query(
      `INSERT INTO messages (chat_id, provider_message_id, from_me, text, ack, media_url, media_type, created_by, quoted_text, quoted_from)
       VALUES ($1, $2, true, $3, 'sent', $4, $5, $6, $7, $8) RETURNING id, created_at`,
      [chat.id, sent.id, caption, fileId, 'image', request.user.id, quoted?.text || null, quoted?.from || null],
    );
    await pool.query('UPDATE chats SET last_preview = $1, last_message_at = $2, updated_at = now() WHERE id = $3', [caption || 'Gambar', rows[0].created_at, chat.id]);
    emitAccountSync(chat.account_id, { type: 'message', chatId: chat.id, accountId: chat.account_id });
    response.status(201).json({ message: { id: rows[0].id } });
  } catch (error) {
    await removeWhatsAppMedia(fileId).catch(() => {});
    throw error;
  }
}));
app.post('/api/chats/start', loadUser, actionLimiter, asyncRoute(async (request, response) => {
  const accountId = cleanText(request.body?.accountId, 'Akun WhatsApp', 64);
  if (!isValidUuid(accountId)) throw httpError(400, 'ID akun tidak valid.', 'INVALID_ID');
  await ensureAccountAccess(request.user, accountId);
  let digits = String(request.body?.phone || '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  if (digits.length < 8 || digits.length > 15) throw httpError(400, 'Nomor WhatsApp harus memakai kode negara, misalnya 62812...');
  const jid = `${digits}@s.whatsapp.net`;
  const name = cleanText(request.body?.name || digits, 'Nama kontak', 120);
  const { rows } = await pool.query(
    `INSERT INTO chats (account_id, name, wa_jid, phone)
     VALUES ($1, $2, $3, $4) ON CONFLICT (account_id, wa_jid) DO UPDATE SET archived_at = NULL, updated_at = now()
     RETURNING id, account_id, name`,
    [accountId, name, jid, digits],
  );
  const chat = rows[0];
  const text = cleanText(request.body?.text || '', 'Pesan', 4000, { optional: true });
  if (text) {
    if (!isWhatsAppConnected(accountId)) throw httpError(503, 'Nomor WhatsApp belum terhubung.', 'WHATSAPP_DISCONNECTED');
    const sent = await sendWhatsAppMessage(accountId, jid, text);
    await pool.query(
      `INSERT INTO messages (chat_id, provider_message_id, from_me, text, ack, created_by)
       VALUES ($1, $2, true, $3, 'sent', $4)`,
      [chat.id, sent.id, text, request.user.id],
    );
    await pool.query('UPDATE chats SET last_preview = $1, last_message_at = now(), updated_at = now() WHERE id = $2', [text.slice(0, 300), chat.id]);
  }
  emitAccountSync(accountId, { type: 'chat', chatId: chat.id, accountId });
  response.status(201).json({ chat: { id: chat.id, name: chat.name } });
}));
app.post('/api/accounts/:id/connect', loadUser, requireAdmin, actionLimiter, asyncRoute(async (request, response) => {
  const { rows } = await pool.query('SELECT id, label FROM accounts WHERE id = $1', [request.params.id]);
  if (!rows.length) throw httpError(404, 'Akun WhatsApp tidak ditemukan.');
  await connectWhatsApp(
    pool,
    request.params.id,
    handleWhatsAppMessage,
    (accountId) => {
      emitAccountSync(accountId, { type: 'account', accountId });
    },
    handleWhatsAppMessageUpdate,
  );
  touchState();
  await logActivity(request.user.id, 'connect', `Menghubungkan ${rows[0].label}`, request.params.id);
  response.status(202).json({ ok: true });
}));
app.post('/api/accounts/:id/logout', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const { rows } = await pool.query('SELECT id, label FROM accounts WHERE id = $1', [request.params.id]);
  if (!rows.length) throw httpError(404, 'Akun WhatsApp tidak ditemukan.');
  await logoutWhatsApp(pool, request.params.id);
  emitAccountSync(request.params.id, { type: 'account', accountId: request.params.id });
  await logActivity(request.user.id, 'logout', `Memutuskan sesi ${rows[0].label}`, request.params.id);
  response.json({ ok: true });
}));
app.post('/api/messages/:id/revoke', loadUser, requireAdmin, asyncRoute(async (request, response) => {
  const { rows } = await pool.query(
    `SELECT m.id, m.chat_id, m.provider_message_id, c.account_id, c.wa_jid
     FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.id = $1 AND m.from_me = true AND m.deleted = false AND m.revoked = false
       AND m.provider_message_id IS NOT NULL
       AND m.created_at >= now() - interval '15 minutes'`,
    [request.params.id],
  );
  const message = rows[0];
  if (!message) throw httpError(404, 'Pesan tidak ditemukan atau tidak dapat ditarik.', 'NOT_FOUND');
  await revokeWhatsAppMessage(message.account_id, message.wa_jid, message.provider_message_id);
  const { rows: revokedRows } = await pool.query(
    `UPDATE messages SET revoked = true, text = 'Pesan ini telah dihapus', ack = 'sent'
     WHERE id = $1 RETURNING media_url`,
    [message.id],
  );
  if (revokedRows[0]?.media_url) {
    await removeWhatsAppMedia(revokedRows[0].media_url).catch(() => {});
    await pool.query('UPDATE messages SET media_url = NULL WHERE id = $1', [message.id]);
  }
  emitAccountSync(message.account_id, { type: 'message', chatId: message.chat_id, accountId: message.account_id, reason: 'revoked' });
  response.json({ ok: true });
}));

app.get('/api/messages/:id/media', loadUser, asyncRoute(async (request, response) => {
  const { rows } = await pool.query(
    `SELECT m.media_url FROM messages m JOIN chats c ON c.id = m.chat_id
     WHERE m.id = $1 AND m.media_url IS NOT NULL
       AND ($2 = 'admin' OR EXISTS (SELECT 1 FROM user_accounts ua WHERE ua.user_id = $3 AND ua.account_id = c.account_id))`,
    [request.params.id, request.user.role, request.user.id],
  );
  if (!rows[0] || rows[0].media_url.startsWith('http')) {
    throw httpError(404, 'Lampiran tidak ditemukan.', 'NOT_FOUND');
  }
  const media = await readWhatsAppMedia(rows[0].media_url);
  response
    .set('Cache-Control', 'private, max-age=3600')
    .set('Content-Disposition', 'inline')
    .type(media.mimeType)
    .send(media.buffer);
}));
app.post('/api/settings/test', loadUser, requireAdmin, actionLimiter, asyncRoute(async (request, response) => {
  if (!process.env.GEMINI_API_KEY) {
    return response.status(503).json({ error: 'GEMINI_API_KEY belum dikonfigurasi di secret server.' });
  }
  const { rows } = await pool.query("SELECT key, value FROM settings WHERE key IN ('geminiModel', 'temperature', 'maxTokens')");
  const settings = Object.fromEntries(rows.map(({ key, value }) => [key, value]));
  const startedAt = Date.now();
  try {
    const result = await generateGeminiReply({
      apiKey: process.env.GEMINI_API_KEY,
      model: settings.geminiModel || 'gemini-flash-lite-latest',
      contents: [{ role: 'user', parts: [{ text: 'Balas satu kata: siap.' }] }],
      generationConfig: {
        temperature: Math.min(Math.max(Number(settings.temperature ?? 0.2), 0), 2),
        maxOutputTokens: Math.min(Math.max(Number(settings.maxTokens ?? 24), 8), 64),
      },
    });
    response.json({ ok: true, model: result.model, latencyMs: Date.now() - startedAt, reply: result.text });
  } catch (error) {
    response.status(error.status === 429 ? 429 : error.status === 401 || error.status === 403 ? 503 : 502)
      .json({ error: friendlyGeminiError(error), code: error.code || 'GEMINI_REQUEST_FAILED' });
  }
}));

app.use('/api', (request, response) => {
  response.status(501).json({
    error: 'Operasi ini belum tersedia di backend production. Tidak ada perubahan yang dilakukan.',
    code: 'NOT_IMPLEMENTED',
  });
});

const frontendDist = fileURLToPath(new URL('../frontend/dist/', import.meta.url));
if (production && existsSync(frontendDist)) {
  app.use(express.static(frontendDist, { index: false, maxAge: '1h' }));
  app.get('*path', (request, response, next) => {
    if (request.path.startsWith('/api') || request.path.startsWith('/socket.io')) return next();
    response.sendFile(path.join(frontendDist, 'index.html'));
  });
}

app.use((error, request, response, next) => {
  if (response.headersSent) return next(error);
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ error: 'Ukuran payload melebihi batas.', code: 'PAYLOAD_TOO_LARGE' });
  }
  if (error.code === '23505') {
    const duplicateMessage = error.constraint?.includes('users')
      ? 'Email atau username sudah digunakan.'
      : 'Data duplikat sudah ada.';
    return response.status(409).json({ error: duplicateMessage, code: 'DUPLICATE' });
  }
  if (error.code === '23503' || error.code === '22P02' || error.code === '23514') {
    return response.status(400).json({ error: 'Data yang dikirim tidak valid.', code: 'INVALID_DATA' });
  }
  const status = Number(error.status) || 500;
  if (status >= 500) console.error('Request failed:', error.message);
  response.status(status).json({
    error: status >= 500 ? 'Terjadi kesalahan server.' : error.message,
    ...(error.code ? { code: error.code } : {}),
  });
});

io.on('connection', (socket) => {
  const user = socket.data.user;
  const userId = user.id;
  if (user.role === 'admin') {
    socket.join('role:admin');
  } else {
    for (const accountId of user.accounts || []) {
      socket.join(`account:${accountId}`);
    }
  }
  const existing = onlineUsers.get(userId);
  if (existing) {
    existing.sockets.add(socket.id);
  } else {
    onlineUsers.set(userId, { sockets: new Set([socket.id]), since: Date.now() });
  }
  touchState();
  io.emit('presence', currentPresence());
  socket.on('disconnect', () => {
    const entry = onlineUsers.get(userId);
    if (entry) {
      entry.sockets.delete(socket.id);
      if (entry.sockets.size === 0) {
        onlineUsers.delete(userId);
        pool.query('UPDATE users SET last_seen_at = now() WHERE id = $1', [userId]).catch(() => {});
      }
    }
    touchState();
    io.emit('presence', currentPresence());
  });
});

async function startServer() {
  await pool.query(
    `INSERT INTO accounts (label)
     SELECT slots.label FROM (VALUES ('Nomor WhatsApp 1'), ('Nomor WhatsApp 2'), ('Nomor WhatsApp 3')) AS slots(label)
     WHERE NOT EXISTS (SELECT 1 FROM accounts)`,
  );
  await pool.query(
    "UPDATE accounts SET status = 'disconnected', updated_at = now() WHERE status = 'connecting'",
  );
  await restoreWhatsAppSessions(
    pool,
    handleWhatsAppMessage,
    (accountId) => {
      emitAccountSync(accountId, { type: 'account', accountId });
    },
    handleWhatsAppMessageUpdate,
  );
  httpServer.listen(port, () => {
    console.log(`LINKSENKA API listening on port ${port}`);
  });
}

startServer().catch((error) => {
  console.error('Failed to start LINKSENKA API:', error.message);
  process.exitCode = 1;
});

let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.info(`Received ${signal}, shutting down gracefully...`);
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  disconnectAllWhatsApp();
  io.close();
  httpServer.close(async () => {
    await pool.end().catch(() => {});
    process.exit(0);
  });
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => shutdown(signal));
}

process.on('unhandledRejection', (reason) => {
  console.error('Unhandled promise rejection:', reason instanceof Error ? reason.message : reason);
});

export { app, httpServer, pool };
