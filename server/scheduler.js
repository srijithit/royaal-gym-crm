import cron from 'node-cron';
import { db } from './db.js';
import { sendTenantMessage } from './whatsapp.js';
import { addDays, getIstNow, renderTemplate } from './utils.js';
import {
  buildTemplateVars,
  getBusinessPreset,
  getPresetTemplate,
  resolveTemplateKey
} from './businessPresets.js';

export const TEMPLATES_BY_LANG = getBusinessPreset('gym').defaultTemplates;

export const DEFAULT_PENDING_TEMPLATE = TEMPLATES_BY_LANG.tanglish.pending;
export const DEFAULT_EXPIRED_TEMPLATE = TEMPLATES_BY_LANG.tanglish.expired;

export const BATCH_DELAY_MIN_MS = 4000;
export const BATCH_DELAY_MAX_MS = 8000;
export const CHUNK_SIZE = 15;
export const CHUNK_PAUSE_MS = 20000;
export const GROUP_COOLDOWN_MS = 60000;

const activeTenantBatches = new Set();
const groupCooldowns = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRemainingCooldownSec(tenantId, key) {
  const until = groupCooldowns.get(`${tenantId}:${key}`) || 0;
  const diff = until - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export function getBatchProtectionState(tenantId) {
  return {
    activeBatch: activeTenantBatches.has(tenantId),
    delayRangeSec: [BATCH_DELAY_MIN_MS / 1000, BATCH_DELAY_MAX_MS / 1000],
    cooldownSec: GROUP_COOLDOWN_MS / 1000,
    cooldowns: {
      pending: getRemainingCooldownSec(tenantId, 'pending'),
      expiring: getRemainingCooldownSec(tenantId, 'expiring'),
      expired: getRemainingCooldownSec(tenantId, 'expired'),
      daily: getRemainingCooldownSec(tenantId, 'daily')
    }
  };
}

export function clearBatchProtectionForTest(tenantId) {
  activeTenantBatches.delete(tenantId);
  for (const k of ['pending', 'expiring', 'expired', 'daily']) {
    groupCooldowns.delete(`${tenantId}:${k}`);
  }
}

export function pickTemplate(tenant, key, language) {
  const lang =
    language === 'english'
      ? 'english'
      : language === 'tanglish'
        ? 'tanglish'
        : tenant?.message_language === 'english'
          ? 'english'
          : 'tanglish';
  const resolvedKey = resolveTemplateKey(key);
  const tenantLang = tenant?.message_language === 'english' ? 'english' : 'tanglish';

  if (lang === tenantLang) {
    if (resolvedKey === 'daily_checkin' && tenant?.daily_checkin_template) {
      return tenant.daily_checkin_template;
    }
    if (resolvedKey === 'ready_alert' && tenant?.ready_template) {
      return tenant.ready_template;
    }
    if (resolvedKey === 'expiring' && (tenant?.expiry_template || tenant?.reminder_template)) {
      return tenant.expiry_template || tenant.reminder_template;
    }
    if (resolvedKey === 'pending' && tenant?.pending_template) {
      return tenant.pending_template;
    }
    if (resolvedKey === 'expired' && tenant?.expired_template) {
      return tenant.expired_template;
    }
    if (resolvedKey === 'paid' && tenant?.paid_template) {
      return tenant.paid_template;
    }
  }
  return getPresetTemplate(tenant?.business_type, resolvedKey, lang);
}

export async function sendBatchReminders({
  tenant,
  clients,
  template,
  messageType = 'daily_reminder',
  todayStr,
  delayMinMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MIN_MS,
  delayMaxMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MAX_MS
}) {
  const results = [];
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < clients.length; i++) {
    const client = clients[i];
    const text = renderTemplate(template, buildTemplateVars(tenant, client));

    const outcome = await sendTenantMessage({
      tenantId: tenant.id,
      clientId: client.id,
      recipientPhone: client.phone,
      messageType,
      text,
      imagePath: tenant.header_image_path || null
    });

    if (outcome.ok) {
      sent++;
      db.prepare('UPDATE clients SET last_reminded_date = ? WHERE id = ?').run(
        todayStr,
        client.id
      );
    } else {
      failed++;
    }
    results.push({ clientId: client.id, name: client.name, phone: client.phone, ...outcome });

    const notConnected = outcome.error === 'WhatsApp Web is not connected for this gym';
    if (!notConnected && i < clients.length - 1 && delayMaxMs > 0) {
      const jitter =
        delayMinMs + Math.floor(Math.random() * Math.max(0, delayMaxMs - delayMinMs));
      await sleep(jitter);
      if ((i + 1) % CHUNK_SIZE === 0) {
        await sleep(CHUNK_PAUSE_MS);
      }
    }
  }

  return {
    tenantId: tenant.id,
    todayStr,
    matched: clients.length,
    sent,
    failed,
    results
  };
}

function assertNotLockedOrCoolingDown(tenantId, key, enforceCooldown) {
  if (activeTenantBatches.has(tenantId)) {
    const err = new Error('A WhatsApp batch is already sending for this gym. Please wait.');
    err.status = 409;
    throw err;
  }
  if (enforceCooldown) {
    const waitSec = getRemainingCooldownSec(tenantId, key);
    if (waitSec > 0) {
      const err = new Error(
        `Anti-ban cooldown active for ${key} reminders. Please wait ${waitSec}s.`
      );
      err.status = 429;
      err.retryAfterSeconds = waitSec;
      throw err;
    }
  }
}

async function executeGuardedBatch({
  tenant,
  key,
  clients,
  template,
  messageType,
  todayStr,
  enforceCooldown = true,
  allowBackground = true,
  delayMinMs,
  delayMaxMs
}) {
  assertNotLockedOrCoolingDown(tenant.id, key, enforceCooldown);

  if (clients.length === 0) {
    return {
      tenantId: tenant.id,
      todayStr,
      matched: 0,
      sent: 0,
      failed: 0,
      results: [],
      cooldownSeconds: 0
    };
  }

  if (enforceCooldown) {
    groupCooldowns.set(`${tenant.id}:${key}`, Date.now() + GROUP_COOLDOWN_MS);
  }
  activeTenantBatches.add(tenant.id);

  const run = () =>
    sendBatchReminders({
      tenant,
      clients,
      template,
      messageType,
      todayStr,
      delayMinMs,
      delayMaxMs
    }).finally(() => {
      activeTenantBatches.delete(tenant.id);
    });

  // For larger batches (> 6), run in background with 4-8s spacing so the HTTP request never times out
  if (allowBackground && clients.length > 6 && process.env.NODE_ENV !== 'test') {
    run().catch((err) => {
      console.error(`[scheduler] Background batch failed for ${tenant.id}:`, err);
    });
    return {
      tenantId: tenant.id,
      todayStr,
      background: true,
      matched: clients.length,
      estimatedSeconds: clients.length * 6,
      cooldownSeconds: GROUP_COOLDOWN_MS / 1000
    };
  }

  const summary = await run();
  return {
    ...summary,
    cooldownSeconds: enforceCooldown ? GROUP_COOLDOWN_MS / 1000 : 0
  };
}

export async function runTenantDailyReminders(
  tenant,
  { todayStr = null, enforceCooldown = false, dedupeToday = true, delayMinMs, delayMaxMs } = {}
) {
  const ist = getIstNow();
  const effectiveToday = todayStr || ist.dateStr;

  const clients = dedupeToday
    ? db
        .prepare(
          `SELECT * FROM clients
           WHERE tenant_id = ?
             AND opt_in = 1
             AND expiry_date >= ?
             AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))
             AND (last_reminded_date IS NULL OR last_reminded_date != ?)`
        )
        .all(tenant.id, effectiveToday, effectiveToday)
    : db
        .prepare(
          `SELECT * FROM clients
           WHERE tenant_id = ?
             AND opt_in = 1
             AND expiry_date >= ?
             AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))`
        )
        .all(tenant.id, effectiveToday);

  const template = pickTemplate(tenant, 'daily_checkin', tenant.message_language);

  return executeGuardedBatch({
    tenant,
    key: 'daily',
    clients,
    template,
    messageType: 'daily_checkin_reminder',
    todayStr: effectiveToday,
    enforceCooldown,
    delayMinMs,
    delayMaxMs
  });
}

export async function runTenantGroupReminder(
  tenant,
  group,
  { customMessage = null, language = null, enforceCooldown = true, delayMinMs, delayMaxMs } = {}
) {
  const { dateStr: todayStr } = getIstNow();
  const target3Days = addDays(todayStr, tenant.reminder_days_before ?? 3);

  let clients = [];
  let template = pickTemplate(tenant, 'expiring', language);
  let messageType = 'group_reminder';

  if (group === 'pending') {
    clients = db
      .prepare(
        `SELECT * FROM clients
         WHERE tenant_id = ?
           AND opt_in = 1
           AND paid_status = 'Pending'
           AND (workflow_status IS NULL OR workflow_status != 'Cancelled')`
      )
      .all(tenant.id);
    template = customMessage || pickTemplate(tenant, 'pending', language);
    messageType = 'pending_reminder';
  } else if (group === 'expiring') {
    clients = db
      .prepare(
        `SELECT * FROM clients
         WHERE tenant_id = ?
           AND opt_in = 1
           AND expiry_date >= ?
           AND expiry_date <= ?
           AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))`
      )
      .all(tenant.id, todayStr, target3Days);
    template = customMessage || pickTemplate(tenant, 'expiring', language);
    messageType = 'expiring_reminder';
  } else if (group === 'expired') {
    clients = db
      .prepare(
        `SELECT * FROM clients
         WHERE tenant_id = ?
           AND opt_in = 1
           AND expiry_date < ?
           AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))`
      )
      .all(tenant.id, todayStr);
    template = customMessage || pickTemplate(tenant, 'expired', language);
    messageType = 'expired_reminder';
  } else {
    throw new Error('Invalid group; expected pending, expiring, or expired');
  }

  return executeGuardedBatch({
    tenant,
    key: group,
    clients,
    template,
    messageType,
    todayStr,
    enforceCooldown,
    delayMinMs,
    delayMaxMs
  });
}

let schedulerTask = null;

export function startDailyScheduler() {
  if (schedulerTask) return schedulerTask;

  // Check every minute against each tenant's configured IST reminder time (default 06:00).
  schedulerTask = cron.schedule('* * * * *', async () => {
    const { dateStr, timeStr } = getIstNow();
    const dueTenants = db
      .prepare(
        `SELECT * FROM tenants
         WHERE status = 'active'
           AND daily_reminder_enabled = 1
           AND daily_reminder_time = ?
           AND (last_reminder_run_date IS NULL OR last_reminder_run_date != ?)`
      )
      .all(timeStr, dateStr);

    for (const tenant of dueTenants) {
      db.prepare('UPDATE tenants SET last_reminder_run_date = ? WHERE id = ?').run(
        dateStr,
        tenant.id
      );
      try {
        await runTenantDailyReminders(tenant, { todayStr: dateStr });
      } catch (err) {
        console.error(`[scheduler] Failed reminder run for tenant ${tenant.id}:`, err);
      }
    }
  });

  return schedulerTask;
}
