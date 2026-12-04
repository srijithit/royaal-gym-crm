import cron from 'node-cron';
import { db } from './db.js';
import { sendTenantMessage } from './whatsapp.js';
import { addDays, getIstNow, newId, normalizePhone } from './utils.js';
import { getBusinessPreset } from './businessPresets.js';

const activeReportLocks = new Set();

export function formatIstDisplayDate(dateStr) {
  const [year, month, day] = String(dateStr || '').split('-');
  if (!year || !month || !day) return String(dateStr || '');
  return `${day}-${month}-${year}`;
}

/**
 * Compute UTC ISO boundary timestamps corresponding to an IST date window
 * (default 12:00 AM IST to 10:00 PM IST).
 */
export function getIstReportWindowUtc(dateStr, { endTimeIst = '22:00:59' } = {}) {
  const startUtc = new Date(`${dateStr}T00:00:00+05:30`).toISOString();
  const endUtc = new Date(`${dateStr}T${endTimeIst}+05:30`).toISOString();
  return { startUtc, endUtc };
}

/**
 * Aggregate daily business metrics strictly scoped to a single gym tenant.
 */
export function aggregateTenantDailyMetrics(
  tenant,
  dateStr,
  { windowEndTimeIst = '22:00:59' } = {}
) {
  const tenantId = tenant.id;
  const next7DaysStr = addDays(dateStr, 7);
  const { startUtc, endUtc } = getIstReportWindowUtc(dateStr, { endTimeIst: windowEndTimeIst });

  const clientStats = db
    .prepare(
      `SELECT
         COUNT(*) AS total_members,
         COALESCE(SUM(CASE WHEN paid_status = 'Pending' THEN 1 ELSE 0 END), 0) AS pending_payments,
         COALESCE(SUM(CASE WHEN paid_status != 'Paid' THEN 1 ELSE 0 END), 0) AS unpaid_members,
         COALESCE(SUM(CASE WHEN expiry_date >= ? AND expiry_date <= ? THEN 1 ELSE 0 END), 0) AS expiring_memberships,
         COALESCE(SUM(CASE WHEN expiry_date < ? THEN 1 ELSE 0 END), 0) AS expired_memberships
       FROM clients
       WHERE tenant_id = ?`
    )
    .get(dateStr, next7DaysStr, dateStr, tenantId);

  const ledgerStats = db
    .prepare(
      `SELECT
         COUNT(DISTINCT CASE WHEN client_id IS NOT NULL THEN client_id ELSE id END) AS paid_count,
         COALESCE(SUM(amount), 0) AS collected_sum
       FROM payments
       WHERE tenant_id = ?
         AND datetime(paid_at) >= datetime(?)
         AND datetime(paid_at) <= datetime(?)`
    )
    .get(tenantId, startUtc, endUtc);

  // Also capture any Paid clients whose last_paid_at falls in today's IST window without a payments ledger row
  const legacyPaidStats = db
    .prepare(
      `SELECT
         COUNT(*) AS paid_count,
         COALESCE(SUM(amount), 0) AS collected_sum
       FROM clients c
       WHERE c.tenant_id = ?
         AND c.paid_status = 'Paid'
         AND c.last_paid_at IS NOT NULL
         AND datetime(c.last_paid_at) >= datetime(?)
         AND datetime(c.last_paid_at) <= datetime(?)
         AND NOT EXISTS (
           SELECT 1 FROM payments p
           WHERE p.tenant_id = c.tenant_id
             AND p.client_id = c.id
             AND datetime(p.paid_at) >= datetime(?)
             AND datetime(p.paid_at) <= datetime(?)
         )`
    )
    .get(tenantId, startUtc, endUtc, startUtc, endUtc);

  const preset = getBusinessPreset(tenant.business_type);
  let workflowBreakdown = null;
  if (Array.isArray(preset.workflowStatuses) && preset.workflowStatuses.length > 0) {
    const stageRows = db
      .prepare(
        `SELECT COALESCE(workflow_status, ?) AS stage, COUNT(*) AS cnt
         FROM clients
         WHERE tenant_id = ?
         GROUP BY stage`
      )
      .all(preset.workflowStatuses[0], tenantId);
    workflowBreakdown = {};
    for (const s of preset.workflowStatuses) {
      workflowBreakdown[s] = 0;
    }
    for (const r of stageRows) {
      workflowBreakdown[r.stage] = Number(r.cnt || 0);
    }
  }

  return {
    gymName: tenant.gym_name,
    businessType: preset.key,
    businessLabel: preset.label,
    reportLabels: preset.dailyReportLabels,
    reportDate: dateStr,
    displayDate: formatIstDisplayDate(dateStr),
    totalMembers: Number(clientStats?.total_members || 0),
    paidToday: Number(ledgerStats?.paid_count || 0) + Number(legacyPaidStats?.paid_count || 0),
    pendingPayments: Number(clientStats?.pending_payments || 0),
    unpaidMembers: Number(clientStats?.unpaid_members || 0),
    expiringMemberships: Number(clientStats?.expiring_memberships || 0),
    expiredMemberships: Number(clientStats?.expired_memberships || 0),
    todaysCollection:
      Number(ledgerStats?.collected_sum || 0) + Number(legacyPaidStats?.collected_sum || 0),
    workflowBreakdown
  };
}

/**
 * Format the clean professional WhatsApp business summary message using the business preset labels.
 */
export function formatDailyReportMessage({ gymName, businessType, reportDate, metrics }) {
  const preset = getBusinessPreset(businessType || metrics?.businessType || 'gym');
  const labels = preset.dailyReportLabels;
  const displayDate = metrics.displayDate || formatIstDisplayDate(reportDate);
  const collectionFormatted = `₹${Number(metrics.todaysCollection || 0).toLocaleString('en-IN')}`;

  const lines = [
    labels.reportTitle,
    '',
    `${labels.shopLabel}: ${gymName}`,
    `Date: ${displayDate}`,
    '',
    'DAILY SUMMARY',
    '',
    `${labels.totalRecords}: ${metrics.totalMembers}`,
    '',
    `${labels.paidToday}: ${metrics.paidToday}`,
    `${labels.pendingPayments}: ${metrics.pendingPayments}`,
    `${labels.unpaidRecords}: ${metrics.unpaidMembers}`,
    '',
    `${labels.dueSoon}: ${metrics.expiringMemberships}`,
    `${labels.overdue}: ${metrics.expiredMemberships}`,
    ''
  ];

  if (metrics?.workflowBreakdown && Object.keys(metrics.workflowBreakdown).length > 0) {
    const stageSummary = Object.entries(metrics.workflowBreakdown)
      .map(([k, v]) => `${k}: ${v}`)
      .join(' · ');
    lines.push(`Stages: ${stageSummary}`, '');
  }

  lines.push(
    `${labels.todaysCollection}: ${collectionFormatted}`,
    '',
    '----------------------------',
    '',
    labels.footerNote,
    '',
    preset.key === 'gym'
      ? 'Thank you for using Royaal Gym Pro.'
      : 'Thank you for using Royaal Business Pro.'
  );

  return lines.join('\n');
}

function recordReportLogMessage({ tenantId, recipientPhone, messageText, status, error = null }) {
  db.prepare(
    `INSERT INTO message_logs (id, tenant_id, client_id, recipient_phone, message_type, message_body, has_image, status, error)
     VALUES (?, ?, NULL, ?, 'daily_business_report', ?, 0, ?, ?)`
  ).run(newId('log'), tenantId, recipientPhone || '', messageText, status, error);
}

/**
 * Generate, send strictly via WhatsApp Web (@whiskeysockets/baileys), and persist a single tenant's daily report.
 */
export async function sendAndRecordTenantDailyReport(
  tenantOrId,
  {
    reportDate = null,
    isScheduled = false,
    windowEndTimeIst = '22:00:59'
  } = {}
) {
  const tenantId = typeof tenantOrId === 'string' ? tenantOrId : tenantOrId?.id;
  const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
  if (!tenant) {
    throw new Error('Shop tenant not found');
  }

  const effectiveDate = reportDate || getIstNow().dateStr;

  if (activeReportLocks.has(tenant.id)) {
    return { skipped: true, reason: 'already_in_progress', tenantId: tenant.id, reportDate: effectiveDate };
  }

  if (isScheduled) {
    if (tenant.status !== 'active' || !tenant.daily_report_enabled) {
      return { skipped: true, reason: 'disabled_or_suspended', tenantId: tenant.id, reportDate: effectiveDate };
    }
    const existingSent = db
      .prepare("SELECT id FROM daily_reports WHERE tenant_id = ? AND report_date = ? AND status = 'sent'")
      .get(tenant.id, effectiveDate);
    if (existingSent) {
      return { skipped: true, reason: 'already_sent', tenantId: tenant.id, reportDate: effectiveDate };
    }
  }

  activeReportLocks.add(tenant.id);
  try {
    const metrics = aggregateTenantDailyMetrics(tenant, effectiveDate, { windowEndTimeIst });
    const messageBody = formatDailyReportMessage({
      gymName: tenant.gym_name,
      businessType: tenant.business_type,
      reportDate: effectiveDate,
      metrics
    });

    const recipientPhone = normalizePhone(tenant.owner_whatsapp_number);
    let delivery;

    if (!recipientPhone) {
      delivery = {
        ok: false,
        provider: 'whatsapp_web',
        attempts: 0,
        templateName: null,
        metaMessageId: null,
        error: 'Owner WhatsApp number is not configured for this shop'
      };
      recordReportLogMessage({
        tenantId: tenant.id,
        recipientPhone: '',
        messageText: messageBody,
        status: 'failed',
        error: delivery.error
      });
    } else {
      const waOutcome = await sendTenantMessage({
        tenantId: tenant.id,
        clientId: null,
        recipientPhone,
        messageType: 'daily_business_report',
        text: messageBody,
        imagePath: null
      });
      delivery = {
        ok: waOutcome.ok,
        provider: 'whatsapp_web',
        attempts: 1,
        templateName: null,
        metaMessageId: null,
        error: waOutcome.error || null
      };
    }

    const reportStatus = delivery.ok ? 'sent' : 'failed';
    const deliveredAt = delivery.ok ? new Date().toISOString() : null;
    const reportId = newId('rep');

    db.prepare(
      `INSERT INTO daily_reports (
         id, tenant_id, report_date, recipient_phone,
         total_members, paid_today, pending_payments, unpaid_members,
         expiring_memberships, expired_memberships, todays_collection,
         message_body, provider, template_name, meta_message_id,
         status, attempts, error, generated_at, delivered_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, datetime('now'))
       ON CONFLICT(tenant_id, report_date) DO UPDATE SET
         recipient_phone = excluded.recipient_phone,
         total_members = excluded.total_members,
         paid_today = excluded.paid_today,
         pending_payments = excluded.pending_payments,
         unpaid_members = excluded.unpaid_members,
         expiring_memberships = excluded.expiring_memberships,
         expired_memberships = excluded.expired_memberships,
         todays_collection = excluded.todays_collection,
         message_body = excluded.message_body,
         provider = excluded.provider,
         template_name = excluded.template_name,
         meta_message_id = excluded.meta_message_id,
         status = excluded.status,
         attempts = excluded.attempts,
         error = excluded.error,
         generated_at = datetime('now'),
         delivered_at = excluded.delivered_at,
         updated_at = datetime('now')`
    ).run(
      reportId,
      tenant.id,
      effectiveDate,
      recipientPhone || '',
      metrics.totalMembers,
      metrics.paidToday,
      metrics.pendingPayments,
      metrics.unpaidMembers,
      metrics.expiringMemberships,
      metrics.expiredMemberships,
      metrics.todaysCollection,
      messageBody,
      'whatsapp_web',
      null,
      null,
      reportStatus,
      delivery.attempts || 1,
      delivery.error || null,
      deliveredAt
    );

    db.prepare('UPDATE tenants SET last_report_run_date = ? WHERE id = ?').run(
      effectiveDate,
      tenant.id
    );

    const savedReport = db
      .prepare('SELECT * FROM daily_reports WHERE tenant_id = ? AND report_date = ?')
      .get(tenant.id, effectiveDate);

    return {
      skipped: false,
      ok: delivery.ok,
      report: savedReport,
      metrics,
      delivery
    };
  } finally {
    activeReportLocks.delete(tenant.id);
  }
}

/**
 * Execute daily report generation & delivery for all active shops independently via WhatsApp Web.
 */
export async function runScheduledDailyReports({
  reportDate = null,
  isScheduled = true,
  windowEndTimeIst = '22:00:59'
} = {}) {
  const effectiveDate = reportDate || getIstNow().dateStr;
  const activeTenants = db
    .prepare("SELECT * FROM tenants WHERE status = 'active' AND daily_report_enabled = 1")
    .all();

  const results = [];
  for (const tenant of activeTenants) {
    try {
      const res = await sendAndRecordTenantDailyReport(tenant, {
        reportDate: effectiveDate,
        isScheduled,
        windowEndTimeIst
      });
      results.push({ tenantId: tenant.id, gymName: tenant.gym_name, ...res });
    } catch (err) {
      console.error(`[daily-reports] Failed report run for tenant ${tenant.id}:`, err);
      results.push({
        tenantId: tenant.id,
        gymName: tenant.gym_name,
        skipped: false,
        ok: false,
        error: err.message
      });
    }
  }

  return {
    reportDate: effectiveDate,
    totalTenants: activeTenants.length,
    results
  };
}

let reportSchedulerTask = null;

/**
 * Start the automated 10:00 PM IST (0 22 * * * Asia/Kolkata) daily business report scheduler.
 */
export function startDailyReportScheduler() {
  if (reportSchedulerTask) return reportSchedulerTask;

  reportSchedulerTask = cron.schedule(
    '0 22 * * *',
    async () => {
      const { dateStr } = getIstNow();
      try {
        await runScheduledDailyReports({
          reportDate: dateStr,
          isScheduled: true,
          windowEndTimeIst: '22:00:59'
        });
      } catch (err) {
        console.error('[daily-reports] Cron run failed:', err);
      }
    },
    { timezone: 'Asia/Kolkata' }
  );

  return reportSchedulerTask;
}
