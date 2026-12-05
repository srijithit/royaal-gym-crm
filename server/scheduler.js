import cron from 'node-cron';
import { db } from './db.js';
import { sendTenantMessage } from './whatsapp.js';
import { addDays, diffDays, getIstNow, normalizePhone, renderTemplate } from './utils.js';
import {
  buildTemplateVars,
  formatInternalTeamReminderMessage,
  getBusinessPreset,
  getPresetTemplate,
  parseExtraData,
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
const internalRetryCooldowns = new Map();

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
  internalRetryCooldowns.delete(tenantId);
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

export function formatInternalStaffOwnerAlert({
  tenant,
  client,
  role = 'staff',
  reasonLabel = null,
  daysLeft = null
}) {
  return formatInternalTeamReminderMessage({
    tenant,
    client,
    role,
    reasonLabel,
    daysLeft
  });
}

export function isClientInPreDueInternalWindow(client, todayStr) {
  if (!client?.expiry_date || (!client.notify_owner && !client.notify_staff)) return false;
  if (
    client.workflow_status &&
    ['Ready', 'Delivered', 'Checked-Out', 'Completed', 'Cancelled'].includes(
      client.workflow_status
    )
  ) {
    return false;
  }
  const daysBefore = Math.max(0, Math.min(30, Number(client.internal_reminder_days ?? 3)));
  const triggerDate = addDays(client.expiry_date, -daysBefore);
  return todayStr >= triggerDate;
}

export async function dispatchInternalAlertsForClient({
  tenant,
  client,
  notifyOwnerOverride = null,
  notifyStaffOverride = null,
  staffPhoneOverride = null,
  reasonLabel = null,
  daysLeft = null
}) {
  const wantOwner =
    notifyOwnerOverride !== null ? Boolean(notifyOwnerOverride) : Boolean(client.notify_owner);
  const wantStaff =
    notifyStaffOverride !== null ? Boolean(notifyStaffOverride) : Boolean(client.notify_staff);

  if (!wantOwner && !wantStaff) return [];

  const effectiveDaysLeft =
    daysLeft !== null && daysLeft !== undefined
      ? daysLeft
      : client?.expiry_date
        ? diffDays(getIstNow().dateStr, client.expiry_date)
        : null;

  const ownerPhone = normalizePhone(tenant?.owner_whatsapp_number || tenant?.owner_phone);
  const staffPhone = normalizePhone(
    staffPhoneOverride || client?.staff_phone || tenant?.staff_whatsapp_number
  );

  const deliveries = [];

  if (wantOwner && wantStaff && ownerPhone && staffPhone && ownerPhone === staffPhone) {
    const text = formatInternalStaffOwnerAlert({
      tenant,
      client,
      role: 'owner_staff',
      reasonLabel,
      daysLeft: effectiveDaysLeft
    });
    const outcome = await sendTenantMessage({
      tenantId: tenant.id,
      clientId: null,
      recipientPhone: ownerPhone,
      messageType: 'owner_staff_reminder',
      text,
      imagePath: null,
      recordChat: false
    });
    deliveries.push({ role: 'owner_staff', target: ownerPhone, ...outcome });
    return deliveries;
  }

  if (wantOwner) {
    if (!ownerPhone) {
      deliveries.push({
        role: 'owner',
        target: '',
        ok: false,
        error: 'Owner WhatsApp number is not configured'
      });
    } else {
      const text = formatInternalStaffOwnerAlert({
        tenant,
        client,
        role: 'owner',
        reasonLabel,
        daysLeft: effectiveDaysLeft
      });
      const outcome = await sendTenantMessage({
        tenantId: tenant.id,
        clientId: null,
        recipientPhone: ownerPhone,
        messageType: 'owner_reminder',
        text,
        imagePath: null,
        recordChat: false
      });
      deliveries.push({ role: 'owner', target: ownerPhone, ...outcome });
    }
  }

  if (wantStaff) {
    if (!staffPhone) {
      deliveries.push({
        role: 'staff',
        target: '',
        ok: false,
        error: 'Staff WhatsApp number is not configured'
      });
    } else {
      const text = formatInternalStaffOwnerAlert({
        tenant,
        client,
        role: 'staff',
        reasonLabel,
        daysLeft: effectiveDaysLeft
      });
      const outcome = await sendTenantMessage({
        tenantId: tenant.id,
        clientId: null,
        recipientPhone: staffPhone,
        messageType: 'staff_reminder',
        text,
        imagePath: null,
        recordChat: false
      });
      deliveries.push({ role: 'staff', target: staffPhone, ...outcome });
    }
  }

  return deliveries;
}

export async function sendBatchReminders({
  tenant,
  clients,
  template,
  messageType = 'daily_reminder',
  todayStr,
  dedupeInternal = true,
  delayMinMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MIN_MS,
  delayMaxMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MAX_MS
}) {
  const results = [];
  let sent = 0;
  let failed = 0;

  for (let i = 0; i < clients.length; i++) {
    const client = clients[i];
    let customerOutcome = null;

    if (client.opt_in !== 0) {
      const text = renderTemplate(template, buildTemplateVars(tenant, client));
      customerOutcome = await sendTenantMessage({
        tenantId: tenant.id,
        clientId: client.id,
        recipientPhone: client.phone,
        messageType,
        text,
        imagePath: tenant.header_image_path || null
      });
    }

    const isDailyBatch = messageType === 'daily_checkin_reminder';
    const shouldDispatchInternal =
      (client.notify_owner || client.notify_staff) &&
      (!isDailyBatch ||
        (isClientInPreDueInternalWindow(client, todayStr) &&
          (!dedupeInternal || !client.internal_reminded_date)));

    const daysLeft = diffDays(todayStr, client.expiry_date);
    const internalOutcomes = shouldDispatchInternal
      ? await dispatchInternalAlertsForClient({
          tenant,
          client,
          reasonLabel: isDailyBatch ? null : messageType.replace(/_/g, ' '),
          daysLeft
        })
      : [];

    const internalOk = internalOutcomes.some((d) => d.ok);
    const anyOk = Boolean(customerOutcome?.ok) || internalOk;
    const primaryOutcome = customerOutcome || internalOutcomes[0] || {
      ok: false,
      error: 'No recipient enabled'
    };

    if (internalOk) {
      db.prepare('UPDATE clients SET internal_reminded_date = ? WHERE id = ?').run(
        todayStr,
        client.id
      );
    }

    if (anyOk) {
      sent++;
      if (customerOutcome?.ok) {
        db.prepare('UPDATE clients SET last_reminded_date = ? WHERE id = ?').run(
          todayStr,
          client.id
        );
      }
    } else {
      failed++;
    }
    results.push({
      clientId: client.id,
      name: client.name,
      phone: client.phone,
      ...primaryOutcome,
      ...(internalOutcomes.length > 0 ? { internalDeliveries: internalOutcomes } : {})
    });

    const notConnected =
      primaryOutcome.error === 'WhatsApp Web is not connected for this gym';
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
  dedupeInternal = true,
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
      dedupeInternal,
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

  const rawClients = dedupeToday
    ? db
        .prepare(
          `SELECT * FROM clients
           WHERE tenant_id = ?
             AND (opt_in = 1 OR notify_owner = 1 OR notify_staff = 1)
             AND expiry_date >= ?
             AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))
             AND (last_reminded_date IS NULL OR last_reminded_date != ?)`
        )
        .all(tenant.id, effectiveToday, effectiveToday)
    : db
        .prepare(
          `SELECT * FROM clients
           WHERE tenant_id = ?
             AND (opt_in = 1 OR notify_owner = 1 OR notify_staff = 1)
             AND expiry_date >= ?
             AND (workflow_status IS NULL OR workflow_status NOT IN ('Delivered', 'Checked-Out', 'Completed', 'Cancelled'))`
        )
        .all(tenant.id, effectiveToday);

  const clients = rawClients.filter((c) => {
    if (c.opt_in === 1) return true;
    return (
      isClientInPreDueInternalWindow(c, effectiveToday) &&
      (!dedupeToday || !c.internal_reminded_date)
    );
  });

  const template = pickTemplate(tenant, 'daily_checkin', tenant.message_language);

  return executeGuardedBatch({
    tenant,
    key: 'daily',
    clients,
    template,
    messageType: 'daily_checkin_reminder',
    todayStr: effectiveToday,
    dedupeInternal: dedupeToday,
    enforceCooldown,
    delayMinMs,
    delayMaxMs
  });
}

/**
 * Automatically alerts Staff and/or Owner N days before Due/Delivery Date (default 3 days).
 * Runs independently of customer daily opt-in so Tailoring/Service shops get timely work prompts.
 */
export async function runTenantPreDueInternalReminders(
  tenant,
  {
    todayStr = null,
    includeAlreadySent = false,
    delayMinMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MIN_MS,
    delayMaxMs = process.env.NODE_ENV === 'test' ? 0 : BATCH_DELAY_MAX_MS
  } = {}
) {
  const ist = getIstNow();
  const effectiveToday = todayStr || ist.dateStr;

  const candidates = db
    .prepare(
      `SELECT * FROM clients
       WHERE tenant_id = ?
         AND (notify_owner = 1 OR notify_staff = 1)
         AND (workflow_status IS NULL OR workflow_status NOT IN ('Ready', 'Delivered', 'Checked-Out', 'Completed', 'Cancelled'))`
    )
    .all(tenant.id);

  const dueClients = candidates.filter((c) => {
    if (!includeAlreadySent && c.internal_reminded_date) return false;
    return isClientInPreDueInternalWindow(c, effectiveToday);
  });

  let sent = 0;
  let failed = 0;
  const results = [];

  for (let i = 0; i < dueClients.length; i++) {
    const client = dueClients[i];
    const daysLeft = diffDays(effectiveToday, client.expiry_date);
    const deliveries = await dispatchInternalAlertsForClient({
      tenant,
      client,
      reasonLabel: null,
      daysLeft
    });
    const anyOk = deliveries.some((d) => d.ok);
    if (anyOk) {
      sent++;
      db.prepare('UPDATE clients SET internal_reminded_date = ? WHERE id = ?').run(
        effectiveToday,
        client.id
      );
    } else {
      failed++;
    }
    results.push({
      clientId: client.id,
      name: client.name,
      phone: client.phone,
      daysLeft,
      deliveries
    });
    const notConnected = deliveries.some(
      (d) => d.error === 'WhatsApp Web is not connected for this gym'
    );
    if (!notConnected && i < dueClients.length - 1 && delayMaxMs > 0) {
      const jitter =
        delayMinMs + Math.floor(Math.random() * Math.max(0, delayMaxMs - delayMinMs));
      await sleep(jitter);
    }
  }

  return {
    tenantId: tenant.id,
    todayStr: effectiveToday,
    matched: dueClients.length,
    sent,
    failed,
    results
  };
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
           AND (opt_in = 1 OR notify_owner = 1 OR notify_staff = 1)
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
           AND (opt_in = 1 OR notify_owner = 1 OR notify_staff = 1)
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
           AND (opt_in = 1 OR notify_owner = 1 OR notify_staff = 1)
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

    // Run 3-day pre-delivery Staff & Owner reminders automatically once the shop's daily time is reached
    const activeTenants = db.prepare("SELECT * FROM tenants WHERE status = 'active'").all();
    for (const tenant of activeTenants) {
      const triggerAfter = tenant.daily_reminder_time || '06:00';
      if (timeStr < triggerAfter) continue;
      if (activeTenantBatches.has(tenant.id)) continue;
      const retryAt = internalRetryCooldowns.get(tenant.id) || 0;
      if (Date.now() < retryAt) continue;

      try {
        const summary = await runTenantPreDueInternalReminders(tenant, { todayStr: dateStr });
        if (summary.matched > 0 && summary.sent === 0 && summary.failed > 0) {
          internalRetryCooldowns.set(tenant.id, Date.now() + 15 * 60 * 1000);
        }
      } catch (err) {
        console.error(`[scheduler] Failed pre-due team alert for tenant ${tenant.id}:`, err);
      }
    }
  });

  return schedulerTask;
}
