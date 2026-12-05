import fs from 'node:fs';
import path from 'node:path';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  Browsers,
  downloadMediaMessage,
  extractMessageContent,
  getContentType
} from '@whiskeysockets/baileys';
import { db } from './db.js';
import { newId, normalizePhone } from './utils.js';

const SESSIONS_DIR = path.resolve(process.cwd(), 'data', 'sessions');
const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
fs.mkdirSync(SESSIONS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PAYMENT_KEYWORD_RE =
  /\b(paid|payment|gpay|google\s*pay|phonepe|paytm|upi|transfer(?:red)?|sent|done|renewed|receipt|screenshot|utr|credited|transaction|bill|panniten|pannitaen|anupiten|anupitaen|kattiten|katniten|pay\s*panni)\b/i;

export function detectPaymentClaim(text, hasImage = false) {
  if (hasImage) return true;
  return PAYMENT_KEYWORD_RE.test(String(text || ''));
}

export function findMatchingClientIds(tenantId, cleanPhone) {
  if (!cleanPhone) return [];
  const last10 = cleanPhone.slice(-10);
  const rows = db
    .prepare('SELECT id, phone FROM clients WHERE tenant_id = ?')
    .all(tenantId);
  const matched = [];
  for (const row of rows) {
    const p = normalizePhone(row.phone);
    if (!p) continue;
    if (p === cleanPhone || (last10.length === 10 && p.endsWith(last10))) {
      matched.push(row.id);
    }
  }
  return matched;
}

/**
 * Record an inbound or outbound WhatsApp chat message for a tenant and match to gym client(s).
 */
export function ingestChatMessage({
  tenantId,
  clientId = null,
  logId = null,
  waMessageId = null,
  phone,
  direction = 'inbound',
  text = '',
  mediaPath = null,
  timestampIso = new Date().toISOString()
}) {
  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) return null;

  if (waMessageId) {
    const dup = db
      .prepare('SELECT id FROM chat_messages WHERE tenant_id = ? AND wa_message_id = ?')
      .get(tenantId, waMessageId);
    if (dup) return dup.id;
  }

  const targetClients = clientId ? [clientId] : findMatchingClientIds(tenantId, cleanPhone);
  const resolvedClients = targetClients.length > 0 ? targetClients : [null];
  const paymentSignal =
    direction === 'inbound' && detectPaymentClaim(text, Boolean(mediaPath)) ? 1 : 0;

  let firstId = null;
  for (const cId of resolvedClients) {
    const id = newId('chat');
    if (!firstId) firstId = id;
    db.prepare(
      `INSERT INTO chat_messages (
         id, tenant_id, client_id, log_id, wa_message_id, phone,
         direction, message_body, media_path, payment_signal, message_timestamp
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      tenantId,
      cId,
      logId,
      waMessageId,
      cleanPhone,
      direction === 'outbound' ? 'outbound' : 'inbound',
      String(text || ''),
      mediaPath || null,
      paymentSignal,
      timestampIso
    );
  }
  return firstId;
}

const logger = pino({ level: 'silent' });

/**
 * In-memory map of active multi-tenant WhatsApp Web sessions.
 * key: tenantId
 */
const sessions = new Map();

function updateTenantWaDb(tenantId, status, phone = null, lastError = null) {
  db.prepare(
    'UPDATE tenants SET wa_status = ?, wa_phone = ?, wa_last_error = ? WHERE id = ?'
  ).run(status, phone, lastError, tenantId);
}

export function getSessionState(tenantId) {
  const mem = sessions.get(tenantId);
  const row = db
    .prepare('SELECT wa_status, wa_phone, wa_last_error FROM tenants WHERE id = ?')
    .get(tenantId);

  return {
    status: mem?.status || row?.wa_status || 'disconnected',
    phone: mem?.phone || row?.wa_phone || null,
    qrDataUrl: mem?.qrDataUrl || null,
    lastError: mem?.lastError ?? row?.wa_last_error ?? null
  };
}

export async function startTenantSession(tenantId) {
  const existing = sessions.get(tenantId);
  if (existing && (existing.status === 'connected' || existing.status === 'connecting' || existing.status === 'qr_ready')) {
    return getSessionState(tenantId);
  }

  const authDir = path.join(SESSIONS_DIR, tenantId);
  fs.mkdirSync(authDir, { recursive: true });

  const stateObj = {
    sock: null,
    status: 'connecting',
    phone: null,
    qrDataUrl: null,
    lastError: null,
    manualStop: false
  };
  sessions.set(tenantId, stateObj);
  updateTenantWaDb(tenantId, 'connecting', null, null);

  try {
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let version;
    try {
      const latest = await fetchLatestBaileysVersion();
      version = latest.version;
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      browser: Browsers.ubuntu('GymSaaS'),
      printQRInTerminal: false,
      markOnlineOnConnect: false
    });

    stateObj.sock = sock;

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          stateObj.qrDataUrl = await QRCode.toDataURL(qr, { width: 280, margin: 2 });
          stateObj.status = 'qr_ready';
          stateObj.lastError = null;
          updateTenantWaDb(tenantId, 'qr_ready', null, null);
        } catch (err) {
          stateObj.lastError = err.message;
        }
      }

      if (connection === 'open') {
        const rawJid = sock.user?.id || '';
        const phone = rawJid.split(':')[0].split('@')[0] || null;
        stateObj.status = 'connected';
        stateObj.phone = phone;
        stateObj.qrDataUrl = null;
        stateObj.lastError = null;
        updateTenantWaDb(tenantId, 'connected', phone, null);
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const reasonMsg = lastDisconnect?.error?.message || 'Connection closed';

        if (stateObj.manualStop) {
          sessions.delete(tenantId);
          updateTenantWaDb(tenantId, 'disconnected', null, null);
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          fs.rmSync(authDir, { recursive: true, force: true });
          sessions.delete(tenantId);
          updateTenantWaDb(tenantId, 'disconnected', null, 'WhatsApp session logged out');
          return;
        }

        // Reconnect for transient drops or stream restartRequired (515 after QR pair)
        sessions.delete(tenantId);
        updateTenantWaDb(tenantId, 'connecting', stateObj.phone, reasonMsg);
        setTimeout(() => {
          const tenantExists = db
            .prepare("SELECT id FROM tenants WHERE id = ? AND status = 'active'")
            .get(tenantId);
          if (tenantExists) {
            startTenantSession(tenantId).catch(() => {});
          }
        }, statusCode === DisconnectReason.restartRequired ? 500 : 3000);
      }
    });

    sock.ev.on('messages.upsert', async ({ messages: incomingList }) => {
      for (const msg of incomingList || []) {
        try {
          const rawJid = msg.key?.remoteJid || '';
          if (
            !rawJid ||
            rawJid === 'status@broadcast' ||
            rawJid.endsWith('@g.us') ||
            rawJid.endsWith('@newsletter')
          ) {
            continue;
          }

          let phoneJid = msg.key?.remoteJidAlt || rawJid;
          if (phoneJid.endsWith('@lid') && sock.signalRepository?.lidMapping?.getPNForLID) {
            try {
              const mapped = await sock.signalRepository.lidMapping.getPNForLID(phoneJid);
              if (mapped) phoneJid = mapped;
            } catch {
              // ignore LID mapping failure
            }
          }

          const rawDigits = phoneJid.split(':')[0].split('@')[0];
          const cleanPhone = normalizePhone(rawDigits);
          if (!cleanPhone) continue;

          const content = extractMessageContent(msg.message);
          if (!content) continue;

          const type = getContentType(content);
          if (
            !type ||
            type === 'protocolMessage' ||
            type === 'senderKeyDistributionMessage' ||
            type === 'reactionMessage'
          ) {
            continue;
          }

          let text = '';
          if (type === 'conversation') {
            text = content.conversation || '';
          } else if (type === 'extendedTextMessage') {
            text = content.extendedTextMessage?.text || '';
          } else if (type === 'imageMessage') {
            text = content.imageMessage?.caption || '';
          } else if (type === 'documentMessage') {
            text =
              content.documentMessage?.caption ||
              content.documentMessage?.fileName ||
              '[Document]';
          } else if (type === 'videoMessage') {
            text = content.videoMessage?.caption || '[Video]';
          } else if (type === 'audioMessage') {
            text = '[Voice note]';
          }

          let savedMediaPath = null;
          if (type === 'imageMessage') {
            try {
              const buffer = await downloadMediaMessage(msg, 'buffer', {});
              if (buffer && buffer.length > 0 && buffer.length <= 5 * 1024 * 1024) {
                const dir = path.join(UPLOADS_DIR, tenantId);
                fs.mkdirSync(dir, { recursive: true });
                const ext =
                  content.imageMessage?.mimetype?.includes('png')
                    ? '.png'
                    : content.imageMessage?.mimetype?.includes('webp')
                      ? '.webp'
                      : '.jpg';
                const filename = `chat-${Date.now()}-${newId('img')}${ext}`;
                fs.writeFileSync(path.join(dir, filename), buffer);
                savedMediaPath = path.join('data', 'uploads', tenantId, filename);
              }
            } catch {
              // Keep message text even if image download fails
            }
          }

          if (!text && !savedMediaPath) continue;

          const tsSec = Number(msg.messageTimestamp || 0);
          const tsIso = tsSec > 0 ? new Date(tsSec * 1000).toISOString() : new Date().toISOString();

          ingestChatMessage({
            tenantId,
            waMessageId: msg.key?.id || null,
            phone: cleanPhone,
            direction: msg.key?.fromMe ? 'outbound' : 'inbound',
            text: text || (savedMediaPath ? '[Photo]' : ''),
            mediaPath: savedMediaPath,
            timestampIso: tsIso
          });
        } catch {
          // ignore malformed individual message
        }
      }
    });
  } catch (err) {
    stateObj.status = 'disconnected';
    stateObj.lastError = err.message;
    sessions.delete(tenantId);
    updateTenantWaDb(tenantId, 'disconnected', null, err.message);
  }

  return getSessionState(tenantId);
}

export async function disconnectTenantSession(tenantId, { logout = true } = {}) {
  const existing = sessions.get(tenantId);
  const authDir = path.join(SESSIONS_DIR, tenantId);

  if (existing) {
    existing.manualStop = true;
    try {
      if (logout && existing.sock) {
        await existing.sock.logout();
      } else if (existing.sock) {
        existing.sock.end(undefined);
      }
    } catch {
      // ignore close errors
    }
    sessions.delete(tenantId);
  }

  if (logout) {
    fs.rmSync(authDir, { recursive: true, force: true });
  }
  updateTenantWaDb(tenantId, 'disconnected', null, null);
  return getSessionState(tenantId);
}

export async function sendTenantMessage({
  tenantId,
  clientId = null,
  recipientPhone,
  messageType,
  text,
  imagePath = null,
  recordChat = true
}) {
  const cleanPhone = normalizePhone(recipientPhone);
  const absImagePath = imagePath ? path.resolve(process.cwd(), imagePath) : null;
  const hasImage = Boolean(absImagePath && fs.existsSync(absImagePath));

  const logResult = (status, error = null) => {
    const id = newId('log');
    db.prepare(
      `INSERT INTO message_logs (id, tenant_id, client_id, recipient_phone, message_type, message_body, has_image, status, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      tenantId,
      clientId,
      cleanPhone || String(recipientPhone || ''),
      messageType,
      text,
      hasImage ? 1 : 0,
      status,
      error
    );
    return id;
  };

  if (!cleanPhone) {
    const err = 'Invalid phone number';
    logResult('failed', err);
    return { ok: false, error: err };
  }

  const mem = sessions.get(tenantId);
  if (!mem || mem.status !== 'connected' || !mem.sock) {
    const err = 'WhatsApp Web is not connected for this gym';
    logResult('failed', err);
    return { ok: false, error: err };
  }

  try {
    let targetJid = `${cleanPhone}@s.whatsapp.net`;
    let lookupResults = null;
    try {
      if (typeof mem.sock.onWhatsApp === 'function') {
        lookupResults = await mem.sock.onWhatsApp(cleanPhone);
      }
    } catch {
      // Fallback to standard JID if lookup fails unexpectedly
    }

    if (Array.isArray(lookupResults)) {
      const check = lookupResults[0];
      if (!check?.exists) {
        const err = `Phone number ${cleanPhone} is not registered on WhatsApp`;
        logResult('failed', err);
        return { ok: false, error: err };
      }
      if (check.jid) {
        targetJid = check.jid;
      }
    }

    const payload = hasImage
      ? { image: fs.readFileSync(absImagePath), caption: text }
      : { text };

    if (process.env.NODE_ENV !== 'test') {
      try {
        await mem.sock.sendPresenceUpdate('composing', targetJid);
        await new Promise((r) => setTimeout(r, 450 + Math.floor(Math.random() * 450)));
        await mem.sock.sendPresenceUpdate('paused', targetJid);
      } catch {
        // Presence update is best-effort
      }
    }

    const sentMsg = await mem.sock.sendMessage(targetJid, payload);
    const logId = logResult('sent', null);
    if (recordChat) {
      ingestChatMessage({
        tenantId,
        clientId,
        logId,
        waMessageId: sentMsg?.key?.id || null,
        phone: cleanPhone,
        direction: 'outbound',
        text,
        mediaPath: hasImage ? imagePath : null,
        timestampIso: new Date().toISOString()
      });
    }
    return { ok: true, recipientPhone: cleanPhone, hasImage };
  } catch (err) {
    const msg = err?.message || 'Failed to send WhatsApp message';
    logResult('failed', msg);
    return { ok: false, error: msg };
  }
}

/**
 * Restore any previously paired WhatsApp Web sessions when server starts.
 */
export function restoreSavedSessions() {
  const activeTenants = db
    .prepare("SELECT id FROM tenants WHERE status = 'active'")
    .all();

  for (const t of activeTenants) {
    const credsFile = path.join(SESSIONS_DIR, t.id, 'creds.json');
    if (fs.existsSync(credsFile)) {
      startTenantSession(t.id).catch(() => {});
    } else {
      updateTenantWaDb(t.id, 'disconnected', null, null);
    }
  }
}

export function setSessionForTest(tenantId, session) {
  if (process.env.NODE_ENV !== 'test') return;
  if (!session) {
    sessions.delete(tenantId);
  } else {
    sessions.set(tenantId, session);
  }
}
