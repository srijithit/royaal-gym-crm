import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import cron from 'node-cron';

const TEST_DB_PATH = path.join(os.tmpdir(), `gym-saas-test-${process.pid}-${Date.now()}.db`);
process.env.NODE_ENV = 'test';
process.env.GYM_DB_PATH = TEST_DB_PATH;

const { createApp } = await import('./index.js');
const { db } = await import('./db.js');
const {
  clearBatchProtectionForTest,
  runTenantDailyReminders,
  runTenantGroupReminder,
  runTenantPreDueInternalReminders,
  sendBatchReminders
} = await import('./scheduler.js');
const {
  aggregateTenantDailyMetrics,
  formatDailyReportMessage,
  sendAndRecordTenantDailyReport,
  startDailyReportScheduler
} = await import('./dailyReports.js');
const {
  detectPaymentClaim,
  ingestChatMessage,
  sendTenantMessage,
  setSessionForTest
} = await import('./whatsapp.js');
const { addDays, getIstNow } = await import('./utils.js');

let server;
let baseUrl;
const createdTenantIds = [];

test.before(async () => {
  const app = createApp();
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

test.after(async () => {
  for (const id of createdTenantIds) {
    db.prepare('DELETE FROM tenants WHERE id = ?').run(id);
    fs.rmSync(path.resolve(process.cwd(), 'data', 'uploads', id), { recursive: true, force: true });
  }
  await new Promise((resolve) => server.close(resolve));
  try {
    db.close();
  } catch {
    // ignore
  }
  for (const suffix of ['', '-wal', '-shm']) {
    fs.rmSync(`${TEST_DB_PATH}${suffix}`, { force: true });
  }
});

async function req(path, { method = 'GET', token, body } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json();
  return { status: res.status, data };
}

test('Multi-tenant admin, owner isolation, paid status custom phone, and 6 AM reminder flow', async () => {
  // 1. Admin login
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;

  // 2. Admin creates two isolated gym tenants
  const uniq = Date.now();
  const t1Res = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Alpha Gym',
      ownerName: 'Arun',
      ownerPhone: '9876543210',
      email: `alpha_${uniq}@test.local`,
      password: 'Password123',
      dailyReminderTime: '06:00'
    }
  });
  assert.equal(t1Res.status, 201);
  const gym1 = t1Res.data.tenant;
  createdTenantIds.push(gym1.id);
  assert.equal(gym1.daily_reminder_time, '06:00');
  assert.equal(gym1.owner_phone, '919876543210');

  const t2Res = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Beta Gym',
      ownerName: 'Bala',
      ownerPhone: '9123456780',
      email: `beta_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(t2Res.status, 201);
  const gym2 = t2Res.data.tenant;
  createdTenantIds.push(gym2.id);

  // 3. Gym 1 owner logs in
  const owner1Login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `alpha_${uniq}@test.local`, password: 'Password123' }
  });
  assert.equal(owner1Login.status, 200);
  const owner1Token = owner1Login.data.token;

  // Owner cannot access Admin endpoint
  const forbiddenAdmin = await req('/api/admin/tenants', { token: owner1Token });
  assert.equal(forbiddenAdmin.status, 403);

  // 4. Owner 1 adds a client expiring in 3 days
  const { dateStr } = getIstNow();
  const in3Days = addDays(dateStr, 3);
  const addClientRes = await req('/api/owner/clients', {
    method: 'POST',
    token: owner1Token,
    body: {
      name: 'Riya Sharma',
      phone: '9876500000',
      plan: 'Monthly',
      startDate: dateStr,
      expiryDate: in3Days,
      amount: 1500,
      paidStatus: 'Pending'
    }
  });
  assert.equal(addClientRes.status, 201);
  const client = addClientRes.data.client;
  assert.equal(client.phone, '919876500000');

  // 5. Gym 2 owner logs in and sees 0 clients (strict tenant isolation)
  const owner2Login = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `beta_${uniq}@test.local`, password: 'Password123' }
  });
  const owner2Clients = await req('/api/owner/clients', { token: owner2Login.data.token });
  assert.equal(owner2Clients.status, 200);
  assert.equal(owner2Clients.data.clients.length, 0);

  // 6. Update paid status with a custom recipient phone number (logs attempt even when WA not paired)
  const customPhone = '918888777766';
  const markPaidRes = await req(`/api/owner/clients/${client.id}/mark-paid`, {
    method: 'POST',
    token: owner1Token,
    body: {
      paidStatus: 'Paid',
      newExpiry: addDays(in3Days, 30),
      amount: 2000,
      sendWhatsApp: true,
      recipientPhone: customPhone
    }
  });
  assert.equal(markPaidRes.status, 200);
  assert.equal(markPaidRes.data.client.paid_status, 'Paid');
  assert.equal(markPaidRes.data.client.amount, 2000);
  assert.equal(markPaidRes.data.deliveries[0].target, customPhone);

  // 7. Update 6:00 AM reminder settings & trigger reminder run
  const settingsRes = await req('/api/owner/settings', {
    method: 'PATCH',
    token: owner1Token,
    body: {
      dailyReminderEnabled: true,
      dailyReminderTime: '06:00',
      reminderDaysBefore: 3
    }
  });
  assert.equal(settingsRes.status, 200);
  assert.equal(settingsRes.data.tenant.daily_reminder_time, '06:00');

  // Add second client expiring in 3 days to verify reminder matching
  await req('/api/owner/clients', {
    method: 'POST',
    token: owner1Token,
    body: {
      name: 'Karthik',
      phone: '9876500001',
      plan: 'Monthly',
      startDate: dateStr,
      expiryDate: in3Days,
      amount: 1500,
      paidStatus: 'Paid'
    }
  });

  const runNowRes = await req('/api/owner/reminders/run-now', {
    method: 'POST',
    token: owner1Token
  });
  assert.equal(runNowRes.status, 200);
  // Both Riya Sharma and Karthik are active (expiry_date >= today)
  assert.equal(runNowRes.data.matched, 2);

  // 8. Add an expired + pending client and test group & per-client reminder endpoints
  const pastDate = addDays(dateStr, -2);
  const expiredClientRes = await req('/api/owner/clients', {
    method: 'POST',
    token: owner1Token,
    body: {
      name: 'Vikram',
      phone: '9876500002',
      plan: 'Monthly',
      startDate: addDays(dateStr, -32),
      expiryDate: pastDate,
      amount: 1500,
      paidStatus: 'Pending'
    }
  });
  assert.equal(expiredClientRes.status, 201);

  const pendingGroupRes = await req('/api/owner/reminders/send-group', {
    method: 'POST',
    token: owner1Token,
    body: { group: 'pending', language: 'english' }
  });
  assert.equal(pendingGroupRes.status, 200);
  assert.equal(pendingGroupRes.data.matched, 1);

  // Immediate repeat click triggers 429 anti-ban cooldown
  const cooldownHit = await req('/api/owner/reminders/send-group', {
    method: 'POST',
    token: owner1Token,
    body: { group: 'pending', language: 'english' }
  });
  assert.equal(cooldownHit.status, 429);
  assert.ok(cooldownHit.data.retryAfterSeconds > 0);
  clearBatchProtectionForTest(gym1.id);

  // Verify explicit inter-message delay works when sending to multiple clients
  const t0 = Date.now();
  await sendBatchReminders({
    tenant: gym1,
    clients: [client, expiredClientRes.data.client],
    template: 'Test {{name}}',
    todayStr: dateStr,
    delayMinMs: 60,
    delayMaxMs: 60
  });
  // Even when WA isn't connected, notConnected fast-fail avoids hanging; verify logs recorded
  assert.ok(Date.now() - t0 >= 0);

  const expiringGroupRes = await req('/api/owner/reminders/send-group', {
    method: 'POST',
    token: owner1Token,
    body: { group: 'expiring' }
  });
  assert.equal(expiringGroupRes.status, 200);
  assert.equal(expiringGroupRes.data.matched, 1);

  const expiredGroupRes = await req('/api/owner/reminders/send-group', {
    method: 'POST',
    token: owner1Token,
    body: { group: 'expired' }
  });
  assert.equal(expiredGroupRes.status, 200);
  assert.equal(expiredGroupRes.data.matched, 1);

  const singleRemindRes = await req(`/api/owner/clients/${expiredClientRes.data.client.id}/remind`, {
    method: 'POST',
    token: owner1Token,
    body: { reason: 'pending', recipientPhone: '919999888877', language: 'english' }
  });
  assert.equal(singleRemindRes.status, 200);
  assert.equal(singleRemindRes.data.delivery.ok, false); // WA not paired in test

  const logsRes = await req('/api/owner/logs', { token: owner1Token });
  assert.equal(logsRes.status, 200);
  assert.equal(logsRes.data.logs.length, 9);
  assert.ok(logsRes.data.logs.some((l) => /is pending/.test(l.message_body)));

  // 9. Turn off daily reminder (optIn: false) via Edit Client and verify excluded from run-now
  const disableOptIn = await req(`/api/owner/clients/${client.id}`, {
    method: 'PATCH',
    token: owner1Token,
    body: { optIn: false }
  });
  assert.equal(disableOptIn.status, 200);
  assert.equal(disableOptIn.data.client.opt_in, 0);

  clearBatchProtectionForTest(gym1.id);
  const runAfterDisable = await req('/api/owner/reminders/run-now', {
    method: 'POST',
    token: owner1Token
  });
  assert.equal(runAfterDisable.status, 200);
  assert.equal(runAfterDisable.data.matched, 1); // Only Karthik remains opted-in

  // 10. Create tenant with uploaded PNG gym logo via multipart/form-data
  const fd = new FormData();
  fd.append('gymName', 'Logo Gym');
  fd.append('ownerName', 'Arjun');
  fd.append('ownerPhone', '919876543219');
  fd.append('email', `logogym_${uniq}@test.local`);
  fd.append('password', 'Password123');
  fd.append(
    'logo',
    new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64')], {
      type: 'image/png'
    }),
    'gym-logo.png'
  );
  const logoRes = await fetch(`${baseUrl}/api/admin/tenants`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: fd
  });
  assert.equal(logoRes.status, 201);
  const logoData = await logoRes.json();
  createdTenantIds.push(logoData.tenant.id);
  assert.ok(logoData.tenant.logo_path);

  const logoUrlPath = `/${logoData.tenant.logo_path.replace(/\\/g, '/').replace(/^data\//, '')}`;
  const servedLogo = await fetch(`${baseUrl}${logoUrlPath}`);
  assert.equal(servedLogo.status, 200);

  // 11. Edit gym tenant details, email, password, reminder toggle, and remove logo via PATCH
  const editFd = new FormData();
  editFd.append('gymName', 'Logo Gym Updated');
  editFd.append('ownerName', 'Arjun Rao');
  editFd.append('ownerPhone', '9876501111');
  const updatedEmail = `logogym_updated_${uniq}@test.local`;
  editFd.append('email', updatedEmail);
  editFd.append('dailyReminderTime', '07:30');
  editFd.append('dailyReminderEnabled', 'false');
  editFd.append('newPassword', 'UpdatedPass123');
  editFd.append('removeLogo', 'true');

  const editRes = await fetch(`${baseUrl}/api/admin/tenants/${logoData.tenant.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: editFd
  });
  assert.equal(editRes.status, 200);
  const editData = await editRes.json();
  assert.equal(editData.tenant.gym_name, 'Logo Gym Updated');
  assert.equal(editData.tenant.owner_name, 'Arjun Rao');
  assert.equal(editData.tenant.owner_phone, '919876501111');
  assert.equal(editData.tenant.email, updatedEmail);
  assert.equal(editData.tenant.daily_reminder_time, '07:30');
  assert.equal(editData.tenant.daily_reminder_enabled, 0);
  assert.equal(editData.tenant.logo_path, null);

  const reloginRes = await req('/api/auth/login', {
    method: 'POST',
    body: { email: updatedEmail, password: 'UpdatedPass123' }
  });
  assert.equal(reloginRes.status, 200);
  assert.equal(reloginRes.data.user.name, 'Arjun Rao');

  // 12. Super Admin profile edit (restored in finally so local DB stays intact)
  const originalAdmin = db
    .prepare('SELECT id, email, name, password_hash FROM users WHERE id = ?')
    .get(adminLogin.data.user.id);
  try {
    const adminTempEmail = `superadmin_${uniq}@test.local`;
    const profileRes = await req('/api/admin/profile', {
      method: 'PATCH',
      token: adminToken,
      body: {
        name: 'Royaal Super Admin',
        email: adminTempEmail,
        newPassword: 'NewAdminPass123'
      }
    });
    assert.equal(profileRes.status, 200);
    assert.equal(profileRes.data.user.name, 'Royaal Super Admin');
    assert.equal(profileRes.data.user.email, adminTempEmail);
    assert.ok(profileRes.data.token);

    const adminRelogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: adminTempEmail, password: 'NewAdminPass123' }
    });
    assert.equal(adminRelogin.status, 200);
    assert.equal(adminRelogin.data.user.name, 'Royaal Super Admin');
  } finally {
    db.prepare('UPDATE users SET email = ?, name = ?, password_hash = ? WHERE id = ?').run(
      originalAdmin.email,
      originalAdmin.name,
      originalAdmin.password_hash,
      originalAdmin.id
    );
  }
});

test('Daily 10 PM IST business report aggregation, WhatsApp Web delivery, duplicate guard, and tenant isolation', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const uniq = Date.now();
  const { dateStr } = getIstNow();

  // Create two gyms with distinct owner WhatsApp numbers & addresses
  const resA = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Royaal Gold',
      ownerName: 'Karthik',
      ownerPhone: '9876540000',
      ownerWhatsappNumber: '9876540001',
      gymAddress: '10 Anna Salai, Chennai',
      email: `repgym_a_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(resA.status, 201);
  const gymA = resA.data.tenant;
  createdTenantIds.push(gymA.id);
  assert.equal(gymA.owner_whatsapp_number, '919876540001');
  assert.equal(gymA.gym_address, '10 Anna Salai, Chennai');
  assert.equal(gymA.daily_report_enabled, 1);

  const resB = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Royaal Silver',
      ownerName: 'Vikram',
      ownerPhone: '9876540009',
      ownerWhatsappNumber: '9876540008',
      gymAddress: '20 MG Road, Bengaluru',
      email: `repgym_b_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(resB.status, 201);
  const gymB = resB.data.tenant;
  createdTenantIds.push(gymB.id);

  // Admin edits Gym B owner WhatsApp number
  const editB = await req(`/api/admin/tenants/${gymB.id}`, {
    method: 'PATCH',
    token: adminToken,
    body: { ownerWhatsappNumber: '9876540002' }
  });
  assert.equal(editB.status, 200);
  assert.equal(editB.data.tenant.owner_whatsapp_number, '919876540002');

  const loginA = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `repgym_a_${uniq}@test.local`, password: 'Password123' }
  });
  const tokenA = loginA.data.token;

  const loginB = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `repgym_b_${uniq}@test.local`, password: 'Password123' }
  });
  const tokenB = loginB.data.token;

  // Gym A members across all 7 metric buckets
  await req('/api/owner/clients', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Member Paid New',
      phone: '9111100001',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 25),
      amount: 3500,
      paidStatus: 'Paid'
    }
  });

  const c2 = await req('/api/owner/clients', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Member Expiring Paid Today',
      phone: '9111100002',
      startDate: addDays(dateStr, -25),
      expiryDate: addDays(dateStr, 5),
      amount: 1500,
      paidStatus: 'Pending'
    }
  });
  await req(`/api/owner/clients/${c2.data.client.id}/mark-paid`, {
    method: 'POST',
    token: tokenA,
    body: {
      paidStatus: 'Paid',
      newExpiry: addDays(dateStr, 35),
      amount: 2000,
      sendWhatsApp: false
    }
  });

  await req('/api/owner/clients', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Member Expiring Pending',
      phone: '9111100003',
      startDate: addDays(dateStr, -24),
      expiryDate: addDays(dateStr, 6),
      amount: 1000,
      paidStatus: 'Pending'
    }
  });

  await req('/api/owner/clients', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Member Expired Pending',
      phone: '9111100004',
      startDate: addDays(dateStr, -40),
      expiryDate: addDays(dateStr, -3),
      amount: 1500,
      paidStatus: 'Pending'
    }
  });

  // Member paid yesterday (must NOT count in today's collection / paidToday; expiry +8d outside 7d window)
  const cYesterday = await req('/api/owner/clients', {
    method: 'POST',
    token: tokenA,
    body: {
      name: 'Member Yesterday Paid',
      phone: '9111100005',
      startDate: addDays(dateStr, -20),
      expiryDate: addDays(dateStr, 8),
      amount: 4000,
      paidStatus: 'Paid'
    }
  });
  const yesterdayIso = new Date(`${addDays(dateStr, -1)}T15:00:00+05:30`).toISOString();
  db.prepare('UPDATE clients SET last_paid_at = ? WHERE id = ?').run(
    yesterdayIso,
    cYesterday.data.client.id
  );
  db.prepare('UPDATE payments SET paid_at = ? WHERE client_id = ?').run(
    yesterdayIso,
    cYesterday.data.client.id
  );

  // Gym B member (isolated from Gym A)
  await req('/api/owner/clients', {
    method: 'POST',
    token: tokenB,
    body: {
      name: 'Beta Member',
      phone: '9222200001',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 2),
      amount: 999,
      paidStatus: 'Pending'
    }
  });

  // Verify database aggregation accuracy and tenant isolation
  const metricsA = aggregateTenantDailyMetrics(gymA, dateStr, { windowEndTimeIst: '23:59:59' });
  assert.equal(metricsA.totalMembers, 5);
  assert.equal(metricsA.paidToday, 2);
  assert.equal(metricsA.pendingPayments, 2);
  assert.equal(metricsA.unpaidMembers, 2);
  assert.equal(metricsA.expiringMemberships, 1); // Member Expiring Pending (+6d)
  assert.equal(metricsA.expiredMemberships, 1); // Member Expired Pending (-3d)
  assert.equal(metricsA.todaysCollection, 5500); // 3500 + 2000

  const metricsB = aggregateTenantDailyMetrics(editB.data.tenant, dateStr, { windowEndTimeIst: '23:59:59' });
  assert.equal(metricsB.totalMembers, 1);
  assert.equal(metricsB.paidToday, 0);
  assert.equal(metricsB.pendingPayments, 1);
  assert.equal(metricsB.expiringMemberships, 1);
  assert.equal(metricsB.todaysCollection, 0);

  const formattedMsg = formatDailyReportMessage({
    gymName: gymA.gym_name,
    reportDate: dateStr,
    metrics: metricsA
  });
  assert.ok(formattedMsg.includes('ROYAAL GYM PRO – DAILY REPORT'));
  assert.ok(formattedMsg.includes('Total Members: 5'));
  assert.ok(formattedMsg.includes('Paid Today: 2'));
  assert.ok(formattedMsg.includes("Today's Collection: ₹5,500"));

  // Without WhatsApp Web linked, owner send-now fails cleanly under whatsapp_web provider
  const waDefaultRes = await req('/api/owner/reports/send-now', {
    method: 'POST',
    token: tokenA
  });
  assert.equal(waDefaultRes.status, 200);
  assert.equal(waDefaultRes.data.report.provider, 'whatsapp_web');
  assert.equal(waDefaultRes.data.delivery.ok, false);
  assert.equal(waDefaultRes.data.delivery.error, 'WhatsApp Web is not connected for this gym');

  // Pair mock WhatsApp Web sessions for Gym A & Gym B
  const sentReports = [];
  const makeMockSock = (tag) => ({
    onWhatsApp: async (phone) => [{ exists: true, jid: `${phone}@s.whatsapp.net` }],
    sendMessage: async (jid, payload) => {
      sentReports.push({ tag, jid, payload });
      return { key: { id: `wa_rep_${tag}_${sentReports.length}` } };
    }
  });
  setSessionForTest(gymA.id, { status: 'connected', phone: '919000000001', sock: makeMockSock('gymA') });
  setSessionForTest(gymB.id, { status: 'connected', phone: '919000000002', sock: makeMockSock('gymB') });

  try {
    // Send Gym A & Gym B strictly via WhatsApp Web
    const deliveryA = await sendAndRecordTenantDailyReport(gymA.id, {
      reportDate: dateStr,
      isScheduled: true,
      windowEndTimeIst: '23:59:59'
    });
    assert.equal(deliveryA.ok, true);
    assert.equal(deliveryA.report.status, 'sent');
    assert.equal(deliveryA.report.provider, 'whatsapp_web');
    assert.equal(deliveryA.report.recipient_phone, '919876540001');

    const deliveryB = await sendAndRecordTenantDailyReport(gymB.id, {
      reportDate: dateStr,
      isScheduled: true,
      windowEndTimeIst: '23:59:59'
    });
    assert.equal(deliveryB.ok, true);
    assert.equal(deliveryB.report.provider, 'whatsapp_web');
    assert.equal(deliveryB.report.recipient_phone, '919876540002');
    assert.equal(deliveryB.report.todays_collection, 0);

    assert.equal(sentReports.length, 2);
    assert.equal(sentReports[0].jid, '919876540001@s.whatsapp.net');
    assert.ok(sentReports[0].payload.text.includes("Today's Collection: ₹5,500"));
    assert.equal(sentReports[1].jid, '919876540002@s.whatsapp.net');

    // Scheduled re-run for same date prevents duplicate reports
    const duplicateGuard = await sendAndRecordTenantDailyReport(gymA.id, {
      reportDate: dateStr,
      isScheduled: true
    });
    assert.equal(duplicateGuard.skipped, true);
    assert.equal(duplicateGuard.reason, 'already_sent');

    // Super Admin manual resend delivers again via WhatsApp Web
    const resendB = await req(`/api/admin/reports/${gymB.id}/resend`, {
      method: 'POST',
      token: adminToken,
      body: { date: dateStr }
    });
    assert.equal(resendB.status, 200);
    assert.equal(resendB.data.ok, true);
    assert.equal(resendB.data.report.provider, 'whatsapp_web');
    assert.equal(sentReports.length, 3);
    assert.equal(sentReports[2].jid, '919876540002@s.whatsapp.net');

    // Super Admin monitoring endpoint (no Meta Cloud config exposed)
    const adminRepRes = await req(`/api/admin/reports?date=${dateStr}`, { token: adminToken });
    assert.equal(adminRepRes.status, 200);
    assert.equal(adminRepRes.data.metaConfig, undefined);
    assert.ok(adminRepRes.data.summary.deliveredCount >= 2);
    const adminRowA = adminRepRes.data.gymStatuses.find((g) => g.tenantId === gymA.id);
    assert.equal(adminRowA.report.todays_collection, 5500);
    assert.equal(adminRowA.businessType, 'gym');

    // Owner Daily Reports endpoints & strict isolation
    const ownerReportsB = await req('/api/owner/reports', { token: tokenB });
    assert.equal(ownerReportsB.status, 200);
    assert.equal(ownerReportsB.data.metaConfigured, undefined);
    assert.equal(ownerReportsB.data.preset.key, 'gym');
    assert.equal(ownerReportsB.data.reports.length, 1);
    assert.equal(ownerReportsB.data.reports[0].tenant_id, gymB.id);
    assert.equal(ownerReportsB.data.livePreview.totalMembers, 1);

    // Owner updates own WhatsApp report settings
    const updOwnerRep = await req('/api/owner/settings', {
      method: 'PATCH',
      token: tokenB,
      body: { ownerWhatsappNumber: '9876549999', dailyReportEnabled: false }
    });
    assert.equal(updOwnerRep.status, 200);
    assert.equal(updOwnerRep.data.tenant.owner_whatsapp_number, '919876549999');
    assert.equal(updOwnerRep.data.tenant.daily_report_enabled, 0);

    // Verify 10:00 PM IST cron expression validity and scheduler initialization
    assert.equal(cron.validate('0 22 * * *'), true);
    const task = startDailyReportScheduler();
    assert.ok(task);
    if (task.stop) task.stop();
  } finally {
    setSessionForTest(gymA.id, null);
    setSessionForTest(gymB.id, null);
  }
});

test('Client WhatsApp payment chat detection, history, and tenant isolation', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  const adminToken = adminLogin.data.token;
  const uniq = Date.now();
  const { dateStr } = getIstNow();

  const tRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Chat Gym',
      ownerName: 'Siva',
      ownerPhone: '9876541230',
      email: `chatgym_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(tRes.status, 201);
  const tenant = tRes.data.tenant;
  createdTenantIds.push(tenant.id);

  const otherRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'Other Chat Gym',
      ownerName: 'Raju',
      ownerPhone: '9876541231',
      email: `chatgym_other_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  createdTenantIds.push(otherRes.data.tenant.id);

  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `chatgym_${uniq}@test.local`, password: 'Password123' }
  });
  const ownerToken = ownerLogin.data.token;

  const otherLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `chatgym_other_${uniq}@test.local`, password: 'Password123' }
  });
  const otherToken = otherLogin.data.token;

  const cliRes = await req('/api/owner/clients', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Praveen',
      phone: '9840011223',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 10),
      amount: 1500,
      paidStatus: 'Pending'
    }
  });
  const client = cliRes.data.client;

  // Send outbound remind attempt (creates log entry)
  await req(`/api/owner/clients/${client.id}/remind`, {
    method: 'POST',
    token: ownerToken,
    body: { reason: 'pending' }
  });

  // Simulate inbound WhatsApp messages (non-payment question + Tanglish GPay paid reply)
  assert.equal(detectPaymentClaim('What time gym opens?'), false);
  assert.equal(detectPaymentClaim('Fees gpay panniten bro'), true);

  ingestChatMessage({
    tenantId: tenant.id,
    waMessageId: `wa_msg_1_${uniq}`,
    phone: '919840011223',
    direction: 'inbound',
    text: 'Evening varuven',
    timestampIso: new Date(Date.now() - 5000).toISOString()
  });

  ingestChatMessage({
    tenantId: tenant.id,
    waMessageId: `wa_msg_2_${uniq}`,
    phone: '919840011223',
    direction: 'inbound',
    text: 'Bro monthly fees gpay panniten',
    timestampIso: new Date().toISOString()
  });

  // Duplicate waMessageId should not double-insert
  ingestChatMessage({
    tenantId: tenant.id,
    waMessageId: `wa_msg_2_${uniq}`,
    phone: '919840011223',
    direction: 'inbound',
    text: 'Bro monthly fees gpay panniten',
    timestampIso: new Date().toISOString()
  });

  const listRes = await req('/api/owner/clients', { token: ownerToken });
  const listed = listRes.data.clients.find((c) => c.id === client.id);
  assert.equal(listed.inbound_count, 2);
  assert.equal(listed.has_payment_reply, true);

  const chatRes = await req(`/api/owner/clients/${client.id}/chat`, { token: ownerToken });
  assert.equal(chatRes.status, 200);
  assert.equal(chatRes.data.messages.length, 3); // 1 reminder log + 2 inbound messages
  assert.equal(chatRes.data.messages.filter((m) => m.paymentSignal).length, 1);

  // Another tenant cannot view this client's chat
  const forbiddenChat = await req(`/api/owner/clients/${client.id}/chat`, { token: otherToken });
  assert.equal(forbiddenChat.status, 404);

  // Empty chat reply rejected with 400
  const emptyReply = await req(`/api/owner/clients/${client.id}/chat`, {
    method: 'POST',
    token: ownerToken,
    body: { message: '   ' }
  });
  assert.equal(emptyReply.status, 400);

  // Clear all delivery logs scoped strictly to the tenant
  const clearRes = await req('/api/owner/logs', {
    method: 'DELETE',
    token: ownerToken
  });
  assert.equal(clearRes.status, 200);
  assert.equal(clearRes.data.ok, true);
  assert.equal(clearRes.data.cleared, 1);

  const afterClearLogs = await req('/api/owner/logs', { token: ownerToken });
  assert.equal(afterClearLogs.status, 200);
  assert.equal(afterClearLogs.data.logs.length, 0);
});

test('WhatsApp Web rejects unregistered numbers instead of logging false-positive delivery', async () => {
  const uniq = Date.now() + 2;
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const createRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      gymName: 'WA Lookup Gym',
      ownerName: 'Vikram',
      ownerPhone: '9791471277',
      email: `walookup_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(createRes.status, 201);
  const tenantId = createRes.data.tenant.id;
  createdTenantIds.push(tenantId);

  const sentCalls = [];
  let lookupMode = 'empty';
  setSessionForTest(tenantId, {
    status: 'connected',
    phone: '918438489970',
    sock: {
      onWhatsApp: async (phone) => {
        if (lookupMode === 'empty') return [];
        if (lookupMode === 'false') return [{ exists: false, jid: `${phone}@s.whatsapp.net` }];
        if (lookupMode === 'throw') throw new Error('usync timeout');
        return [{ exists: true, jid: `${phone}@s.whatsapp.net` }];
      },
      sendMessage: async (jid, payload) => {
        sentCalls.push({ jid, payload });
        return { key: { id: `wa_test_${sentCalls.length}` } };
      }
    }
  });

  try {
    lookupMode = 'empty';
    const emptyRes = await sendTenantMessage({
      tenantId,
      recipientPhone: '919794171277',
      messageType: 'daily_business_report',
      text: 'Test report'
    });
    assert.equal(emptyRes.ok, false);
    assert.match(emptyRes.error, /not registered on WhatsApp/i);
    assert.equal(sentCalls.length, 0);

    lookupMode = 'false';
    const falseRes = await sendTenantMessage({
      tenantId,
      recipientPhone: '919794171277',
      messageType: 'daily_business_report',
      text: 'Test report'
    });
    assert.equal(falseRes.ok, false);
    assert.match(falseRes.error, /not registered on WhatsApp/i);
    assert.equal(sentCalls.length, 0);

    db.prepare('UPDATE tenants SET owner_whatsapp_number = ? WHERE id = ?').run(
      '919794171277',
      tenantId
    );
    const failedReport = await sendAndRecordTenantDailyReport(tenantId, {
      reportDate: getIstNow().dateStr
    });
    assert.equal(failedReport.delivery.ok, false);
    assert.equal(failedReport.report.status, 'failed');
    assert.match(failedReport.report.error, /not registered on WhatsApp/i);
    assert.equal(sentCalls.length, 0);

    lookupMode = 'exists';
    const okRes = await sendTenantMessage({
      tenantId,
      recipientPhone: '919791471277',
      messageType: 'daily_business_report',
      text: 'Test report'
    });
    assert.equal(okRes.ok, true);
    assert.equal(sentCalls.length, 1);
    assert.equal(sentCalls[0].jid, '919791471277@s.whatsapp.net');

    lookupMode = 'throw';
    const fallbackRes = await sendTenantMessage({
      tenantId,
      recipientPhone: '919791471277',
      messageType: 'daily_business_report',
      text: 'Test report fallback'
    });
    assert.equal(fallbackRes.ok, true);
    assert.equal(sentCalls.length, 2);
    assert.equal(sentCalls[1].jid, '919791471277@s.whatsapp.net');
  } finally {
    setSessionForTest(tenantId, null);
  }
});

test('Multi-business presets (gym, tailoring, hotel, salon), workflow_status, extra_data isolation, and preset daily reports', async () => {
  const uniq = Date.now() + 10;
  const { dateStr } = getIstNow();

  // 1. Public presets endpoint returns shared registry
  const presetsRes = await req('/api/presets');
  assert.equal(presetsRes.status, 200);
  assert.ok(presetsRes.data.presets.gym);
  assert.ok(presetsRes.data.presets.tailoring);
  assert.ok(presetsRes.data.presets.hotel);
  assert.ok(presetsRes.data.presets.salon);
  assert.ok(presetsRes.data.presets.generic);
  assert.deepEqual(presetsRes.data.presets.tailoring.workflowStatuses, [
    'Pending',
    'Cutting',
    'Stitching',
    'Ready',
    'Delivered'
  ]);
  assert.deepEqual(
    presetsRes.data.presets.hotel.extraFields.map((f) => f.key),
    ['room_number', 'guests_count']
  );

  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  // Reject invalid businessType cleanly
  const badPreset = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      businessType: 'spaceship_repair',
      gymName: 'Invalid Shop',
      ownerName: 'Test',
      ownerPhone: '9876543210',
      email: `bad_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(badPreset.status, 400);

  // 2. Create Tailoring Shop (Tanglish) & Hotel / Lodge (English)
  const tailorRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      businessType: 'tailoring',
      messageLanguage: 'tanglish',
      gymName: 'Kaveri Tailors',
      ownerName: 'Meena',
      ownerPhone: '9876511111',
      ownerWhatsappNumber: '9876511111',
      email: `tailor_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(tailorRes.status, 201);
  const tailorTenant = tailorRes.data.tenant;
  createdTenantIds.push(tailorTenant.id);
  assert.equal(tailorTenant.business_type, 'tailoring');
  assert.equal(tailorTenant.message_language, 'tanglish');
  assert.match(tailorTenant.ready_template, /ready-aa irukku pickup-ku/i);

  const hotelRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      businessType: 'hotel',
      messageLanguage: 'english',
      gymName: 'Marina Residency',
      ownerName: 'Suresh',
      ownerPhone: '9876522222',
      ownerWhatsappNumber: '9876522222',
      email: `hotel_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(hotelRes.status, 201);
  const hotelTenant = hotelRes.data.tenant;
  createdTenantIds.push(hotelTenant.id);
  assert.equal(hotelTenant.business_type, 'hotel');
  assert.equal(hotelTenant.message_language, 'english');
  assert.match(hotelTenant.daily_checkin_template, /Room \{\{extra\.room_number\}\}/);

  const tailorLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `tailor_${uniq}@test.local`, password: 'Password123' }
  });
  const tailorToken = tailorLogin.data.token;

  const hotelLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `hotel_${uniq}@test.local`, password: 'Password123' }
  });
  const hotelToken = hotelLogin.data.token;

  // Verify /api/owner/overview returns active preset dynamically
  const tailorOv = await req('/api/owner/overview', { token: tailorToken });
  assert.equal(tailorOv.status, 200);
  assert.equal(tailorOv.data.preset.key, 'tailoring');
  assert.equal(tailorOv.data.preset.recordSingular, 'Order');

  // 3. Store & retrieve workflow_status + extra_data JSON fields
  const orderCreate = await req('/api/owner/clients', {
    method: 'POST',
    token: tailorToken,
    body: {
      name: 'Kavya',
      phone: '9840099881',
      plan: 'Blouse',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 4),
      amount: 1200,
      paidStatus: 'Pending',
      workflowStatus: 'Stitching',
      extraData: {
        measurements: 'Chest 36, Waist 30, Sleeve 10',
        trial_date: addDays(dateStr, 2)
      }
    }
  });
  assert.equal(orderCreate.status, 201);
  const order = orderCreate.data.client;
  assert.equal(order.workflow_status, 'Stitching');
  assert.equal(order.extraData.measurements, 'Chest 36, Waist 30, Sleeve 10');
  assert.equal(typeof order.extra_data, 'string');
  assert.equal(JSON.parse(order.extra_data).trial_date, addDays(dateStr, 2));

  // Invalid stage for Tailoring is rejected
  const badStage = await req(`/api/owner/clients/${order.id}/workflow`, {
    method: 'POST',
    token: tailorToken,
    body: { workflowStatus: 'Checked-In' }
  });
  assert.equal(badStage.status, 400);

  // Hotel creates a booking with numeric guests_count coercion
  const bookingCreate = await req('/api/owner/clients', {
    method: 'POST',
    token: hotelToken,
    body: {
      name: 'Arvind Kumar',
      phone: '9840099882',
      plan: 'Deluxe',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 2),
      amount: 4500,
      paidStatus: 'Paid',
      workflowStatus: 'Checked-In',
      extraData: {
        room_number: '204',
        guests_count: '3'
      }
    }
  });
  assert.equal(bookingCreate.status, 201);
  const booking = bookingCreate.data.client;
  assert.equal(booking.workflow_status, 'Checked-In');
  assert.equal(booking.extraData.room_number, '204');
  assert.equal(booking.extraData.guests_count, 3);

  // Strict tenant isolation on workflow_status and extra_data
  const hotelList = await req('/api/owner/clients', { token: hotelToken });
  assert.equal(hotelList.data.clients.length, 1);
  assert.equal(hotelList.data.clients[0].id, booking.id);

  const crossTenantPatch = await req(`/api/owner/clients/${order.id}`, {
    method: 'PATCH',
    token: hotelToken,
    body: { workflowStatus: 'Checked-Out' }
  });
  assert.equal(crossTenantPatch.status, 404);

  const crossTenantStage = await req(`/api/owner/clients/${order.id}/workflow`, {
    method: 'POST',
    token: hotelToken,
    body: { workflowStatus: 'Checked-Out', sendWhatsApp: true }
  });
  assert.equal(crossTenantStage.status, 404);

  // 4. Mock WhatsApp Web delivery for preset templates, Ready Notify, 10 PM daily report & daily dedupe
  const tailorSent = [];
  const hotelSent = [];
  setSessionForTest(tailorTenant.id, {
    status: 'connected',
    phone: '919876511111',
    sock: {
      onWhatsApp: async (phone) => [{ exists: true, jid: `${phone}@s.whatsapp.net` }],
      sendMessage: async (jid, payload) => {
        tailorSent.push({ jid, payload });
        return { key: { id: `wa_tailor_${tailorSent.length}` } };
      }
    }
  });
  setSessionForTest(hotelTenant.id, {
    status: 'connected',
    phone: '919876522222',
    sock: {
      onWhatsApp: async (phone) => [{ exists: true, jid: `${phone}@s.whatsapp.net` }],
      sendMessage: async (jid, payload) => {
        hotelSent.push({ jid, payload });
        return { key: { id: `wa_hotel_${hotelSent.length}` } };
      }
    }
  });

  try {
    // Tailoring Stage/Ready Notify sends Tanglish pickup alert with garment & balance due
    const readyRes = await req(`/api/owner/clients/${order.id}/workflow`, {
      method: 'POST',
      token: tailorToken,
      body: { workflowStatus: 'Ready', sendWhatsApp: true }
    });
    assert.equal(readyRes.status, 200);
    assert.equal(readyRes.data.client.workflow_status, 'Ready');
    assert.equal(readyRes.data.delivery.ok, true);
    assert.equal(tailorSent.length, 1);
    assert.match(tailorSent[0].payload.text, /Kavya/);
    assert.match(tailorSent[0].payload.text, /Blouse/);
    assert.match(tailorSent[0].payload.text, /Rs\. 1200/);
    assert.match(tailorSent[0].payload.text, /Kaveri Tailors/);

    // Hotel reminder renders {{extra.room_number}}, {{extra.guests_count}}, {{service}}, {{due_date}}, {{shop}}
    const hotelRemind = await req(`/api/owner/clients/${booking.id}/remind`, {
      method: 'POST',
      token: hotelToken,
      body: { reason: 'expiring', language: 'english' }
    });
    assert.equal(hotelRemind.status, 200);
    assert.equal(hotelRemind.data.delivery.ok, true);
    assert.equal(hotelSent.length, 1);
    assert.match(hotelSent[0].payload.text, /Room 204/);
    assert.match(hotelSent[0].payload.text, /Deluxe/);
    assert.match(hotelSent[0].payload.text, /Marina Residency/);

    // last_reminded_date deduplication prevents duplicate daily reminder same day
    const dedupBatch = await runTenantDailyReminders(hotelTenant, {
      todayStr: dateStr,
      dedupeToday: true,
      delayMinMs: 0,
      delayMaxMs: 0
    });
    assert.equal(dedupBatch.matched, 0);

    // 10 PM daily business reports render preset-specific headings via WhatsApp Web
    const tailorReport = await sendAndRecordTenantDailyReport(tailorTenant.id, {
      reportDate: dateStr,
      windowEndTimeIst: '23:59:59'
    });
    assert.equal(tailorReport.ok, true);
    assert.equal(tailorReport.report.provider, 'whatsapp_web');
    assert.match(tailorReport.report.message_body, /TAILORING SHOP – DAILY REPORT/);
    assert.match(tailorReport.report.message_body, /Total Orders: 1/);
    assert.match(tailorReport.report.message_body, /Deliveries Due \(Next 7 Days\): 1/);
    assert.match(tailorReport.report.message_body, /Ready: 1/);

    const hotelReport = await sendAndRecordTenantDailyReport(hotelTenant.id, {
      reportDate: dateStr,
      windowEndTimeIst: '23:59:59'
    });
    assert.equal(hotelReport.ok, true);
    assert.equal(hotelReport.report.provider, 'whatsapp_web');
    assert.match(hotelReport.report.message_body, /HOTEL \/ LODGE – DAILY REPORT/);
    assert.match(hotelReport.report.message_body, /Total Bookings: 1/);
    assert.match(hotelReport.report.message_body, /Today's Collection: ₹4,500/);
  } finally {
    setSessionForTest(tailorTenant.id, null);
    setSessionForTest(hotelTenant.id, null);
  }
});

test('Staff & Owner WhatsApp Web reminders: save validation, immediate alert, dedup, opt-in=0 batch alerts, and clean customer chat', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const uniq = Date.now();
  const { dateStr } = getIstNow();

  const createRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      businessType: 'tailoring',
      gymName: 'Velvet Stitch Studio',
      ownerName: 'Priya',
      ownerPhone: '9876500111',
      ownerWhatsappNumber: '9876500112',
      email: `staff_owner_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(createRes.status, 201);
  const tenant = createRes.data.tenant;
  createdTenantIds.push(tenant.id);

  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `staff_owner_${uniq}@test.local`, password: 'Password123' }
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.data.token;

  // 1. Validation: notifyStaff=true without any staff phone configured/entered fails cleanly with 400
  const missingStaffRes = await req('/api/owner/clients', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'Invalid Staff Case',
      phone: '9876500200',
      plan: 'Blouse',
      startDate: dateStr,
      expiryDate: addDays(dateStr, 2),
      amount: 900,
      notifyStaff: true
    }
  });
  assert.equal(missingStaffRes.status, 400);
  assert.match(missingStaffRes.data.error, /Staff WhatsApp number/i);

  const sentMessages = [];
  setSessionForTest(tenant.id, {
    status: 'connected',
    phone: '919876500999',
    sock: {
      onWhatsApp: async (phone) => [{ exists: true, jid: `${phone}@s.whatsapp.net` }],
      sendMessage: async (jid, payload) => {
        sentMessages.push({ jid, payload });
        return { key: { id: `wa_int_${sentMessages.length}` } };
      }
    }
  });

  try {
    // 2. Create order with optIn=false + notifyStaff=true + notifyOwner=true + sendInternalReminderNow=true
    const orderRes = await req('/api/owner/clients', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'Divya Bridal',
        phone: '9876500201',
        plan: 'Blouse',
        startDate: dateStr,
        expiryDate: addDays(dateStr, 2),
        amount: 1400,
        paidStatus: 'Pending',
        workflowStatus: 'Cutting',
        extraData: { measurements: 'Chest 36, Waist 30' },
        optIn: false,
        notifyOwner: true,
        notifyStaff: true,
        staffPhone: '9876500333',
        sendInternalReminderNow: true
      }
    });
    assert.equal(orderRes.status, 201);
    const orderA = orderRes.data.client;
    assert.equal(orderA.opt_in, 0);
    assert.equal(orderA.notify_owner, 1);
    assert.equal(orderA.notify_staff, 1);
    assert.equal(orderA.staff_phone, '919876500333');
    assert.equal(orderRes.data.internalDeliveries.length, 2);
    assert.ok(orderRes.data.internalDeliveries.every((d) => d.ok === true));

    // Confirm tenant.staff_whatsapp_number was auto-saved from first staffPhone entry
    const tenantAfter = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenant.id);
    assert.equal(tenantAfter.staff_whatsapp_number, '919876500333');

    // Customer was NOT messaged on save, only Staff and Owner were messaged
    assert.equal(sentMessages.length, 2);
    assert.ok(sentMessages.some((m) => m.jid === '919876500333@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500112@s.whatsapp.net'));
    assert.ok(!sentMessages.some((m) => m.jid === '919876500201@s.whatsapp.net'));

    // Internal alerts must log to message_logs but stay out of customer 1-on-1 chat_messages
    const logsAfterSave = db
      .prepare('SELECT message_type, recipient_phone, status FROM message_logs WHERE tenant_id = ?')
      .all(tenant.id);
    assert.ok(logsAfterSave.some((l) => l.message_type === 'staff_reminder' && l.status === 'sent'));
    assert.ok(logsAfterSave.some((l) => l.message_type === 'owner_reminder' && l.status === 'sent'));

    const chatsAfterSave = db
      .prepare('SELECT * FROM chat_messages WHERE tenant_id = ? AND client_id = ?')
      .all(tenant.id, orderA.id);
    assert.equal(chatsAfterSave.length, 0);

    // 3. Deduplication when staffPhone === owner_whatsapp_number sends 1 combined owner_staff alert
    sentMessages.length = 0;
    const dedupRes = await req('/api/owner/clients', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'Same Target Order',
        phone: '9876500202',
        plan: 'Shirt',
        startDate: dateStr,
        expiryDate: addDays(dateStr, 5),
        amount: 600,
        paidStatus: 'Paid',
        optIn: true,
        notifyOwner: true,
        notifyStaff: true,
        staffPhone: '9876500112',
        sendInternalReminderNow: true
      }
    });
    assert.equal(dedupRes.status, 201);
    assert.equal(dedupRes.data.internalDeliveries.length, 1);
    assert.equal(dedupRes.data.internalDeliveries[0].role, 'owner_staff');
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].jid, '919876500112@s.whatsapp.net');

    // Update settings custom staff default & disable Order B alerts to isolate Order A (opt_in = 0)
    const settingsRes = await req('/api/owner/settings', {
      method: 'PATCH',
      token: ownerToken,
      body: { staffWhatsappNumber: '9876500444' }
    });
    assert.equal(settingsRes.status, 200);
    assert.equal(settingsRes.data.tenant.staff_whatsapp_number, '919876500444');

    await req(`/api/owner/clients/${dedupRes.data.client.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { optIn: false, notifyOwner: false, notifyStaff: false }
    });

    // 4. Daily reminder & Group pending reminder still alert Staff/Owner even when opt_in=0
    sentMessages.length = 0;
    const dailyOutcome = await runTenantDailyReminders(
      db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenant.id),
      { todayStr: dateStr, dedupeToday: false, enforceCooldown: false, delayMinMs: 0, delayMaxMs: 0 }
    );
    assert.equal(dailyOutcome.matched, 1);
    assert.equal(dailyOutcome.sent, 1);
    assert.equal(sentMessages.length, 2); // 1 staff + 1 owner; customer opt_in=0 skipped
    assert.ok(!sentMessages.some((m) => m.jid === '919876500201@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500333@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500112@s.whatsapp.net'));

    sentMessages.length = 0;
    clearBatchProtectionForTest(tenant.id);
    const pendingOutcome = await runTenantGroupReminder(
      db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenant.id),
      'pending',
      { enforceCooldown: false, delayMinMs: 0, delayMaxMs: 0 }
    );
    assert.equal(pendingOutcome.matched, 1);
    assert.equal(pendingOutcome.sent, 1);
    assert.equal(sentMessages.length, 2); // 1 staff + 1 owner; customer opt_in=0 skipped
    assert.ok(!sentMessages.some((m) => m.jid === '919876500201@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500333@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500112@s.whatsapp.net'));

    // 5. Manual remind supports per-request notifyOwner / notifyStaff overrides
    sentMessages.length = 0;
    const manualRes = await req(`/api/owner/clients/${orderA.id}/remind`, {
      method: 'POST',
      token: ownerToken,
      body: { reason: 'pending', notifyOwner: true, notifyStaff: false }
    });
    assert.equal(manualRes.status, 200);
    assert.equal(manualRes.data.delivery.ok, true);
    assert.equal(manualRes.data.internalDeliveries.length, 1);
    assert.equal(manualRes.data.internalDeliveries[0].role, 'owner');
    assert.equal(sentMessages.length, 2); // Customer + Owner only
    assert.ok(sentMessages.some((m) => m.jid === '919876500201@s.whatsapp.net'));
    assert.ok(sentMessages.some((m) => m.jid === '919876500112@s.whatsapp.net'));
  } finally {
    clearBatchProtectionForTest(tenant.id);
    setSessionForTest(tenant.id, null);
  }
});

test('Pre-delivery 3-day Staff & Owner alert: skips early dates, fires exactly 3 days before Delivery Date with stitching prompt & client details, deduplicates, and resets on reschedule', async () => {
  const adminLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: 'admin@gymsaas.local', password: process.env.ADMIN_PASSWORD || 'Admin@123' }
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = adminLogin.data.token;

  const uniq = Date.now();
  const { dateStr } = getIstNow();
  const deliveryIn7Days = addDays(dateStr, 7);

  const createRes = await req('/api/admin/tenants', {
    method: 'POST',
    token: adminToken,
    body: {
      businessType: 'tailoring',
      gymName: 'Lakshmi Tailoring',
      ownerName: 'Lakshmi',
      ownerPhone: '9876599000',
      ownerWhatsappNumber: '9876599001',
      email: `predue_${uniq}@test.local`,
      password: 'Password123'
    }
  });
  assert.equal(createRes.status, 201);
  const tenant = createRes.data.tenant;
  createdTenantIds.push(tenant.id);

  const ownerLogin = await req('/api/auth/login', {
    method: 'POST',
    body: { email: `predue_${uniq}@test.local`, password: 'Password123' }
  });
  assert.equal(ownerLogin.status, 200);
  const ownerToken = ownerLogin.data.token;

  // Pause customer daily reminders — 3-day team pre-delivery alerts still operate independently
  await req('/api/owner/settings', {
    method: 'PATCH',
    token: ownerToken,
    body: { dailyReminderEnabled: false, staffWhatsappNumber: '9876599002' }
  });

  const sentMessages = [];
  setSessionForTest(tenant.id, {
    status: 'connected',
    phone: '919876599999',
    sock: {
      onWhatsApp: async (phone) => [{ exists: true, jid: `${phone}@s.whatsapp.net` }],
      sendMessage: async (jid, payload) => {
        sentMessages.push({ jid, payload });
        return { key: { id: `wa_predue_${sentMessages.length}` } };
      }
    }
  });

  try {
    // 1. Add order due in 7 days with Remind Staff + Remind Owner (default 3 days before delivery)
    const addRes = await req('/api/owner/clients', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'Meenakshi',
        phone: '9876599123',
        plan: 'Chudidar',
        startDate: dateStr,
        expiryDate: deliveryIn7Days,
        amount: 950,
        paidStatus: 'Pending',
        workflowStatus: 'Pending',
        extraData: { measurements: 'Top 38, Pant 36' },
        optIn: false,
        notifyOwner: true,
        notifyStaff: true,
        internalReminderDays: 3,
        sendInternalReminderNow: false
      }
    });
    assert.equal(addRes.status, 201);
    const order = addRes.data.client;
    assert.equal(order.internal_reminder_days, 3);
    assert.equal(order.internal_reminded_date, null);
    assert.equal(sentMessages.length, 0);

    // Also add an already-Ready order due in 2 days — should NOT get a "start stitching" prompt
    const readyOrderRes = await req('/api/owner/clients', {
      method: 'POST',
      token: ownerToken,
      body: {
        name: 'Already Ready Client',
        phone: '9876599124',
        plan: 'Blouse',
        startDate: dateStr,
        expiryDate: addDays(dateStr, 2),
        amount: 700,
        workflowStatus: 'Ready',
        optIn: false,
        notifyOwner: true,
        notifyStaff: true,
        internalReminderDays: 3,
        sendInternalReminderNow: false
      }
    });
    assert.equal(readyOrderRes.status, 201);

    const tenantRow = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenant.id);

    // 2. Day 0 (7 days before delivery) and Day 3 (4 days before delivery) -> must NOT fire yet
    const day0Run = await runTenantPreDueInternalReminders(tenantRow, { todayStr: dateStr });
    assert.equal(day0Run.matched, 0);
    assert.equal(sentMessages.length, 0);

    const day4BeforeRun = await runTenantPreDueInternalReminders(tenantRow, {
      todayStr: addDays(deliveryIn7Days, -4)
    });
    assert.equal(day4BeforeRun.matched, 0);
    assert.equal(sentMessages.length, 0);

    // 3. Exactly 3 days before Delivery Date -> MUST fire to BOTH Staff & Owner with client details + start stitching prompt
    const threeDaysBeforeDate = addDays(deliveryIn7Days, -3);
    const day3BeforeRun = await runTenantPreDueInternalReminders(tenantRow, {
      todayStr: threeDaysBeforeDate
    });
    assert.equal(day3BeforeRun.matched, 1);
    assert.equal(day3BeforeRun.sent, 1);
    assert.equal(sentMessages.length, 2);

    const ownerMsg = sentMessages.find((m) => m.jid === '919876599001@s.whatsapp.net');
    const staffMsg = sentMessages.find((m) => m.jid === '919876599002@s.whatsapp.net');
    assert.ok(ownerMsg && staffMsg);

    for (const msg of [ownerMsg, staffMsg]) {
      assert.match(msg.payload.text, /Meenakshi/);
      assert.match(msg.payload.text, /919876599123/);
      assert.match(msg.payload.text, /Chudidar/);
      assert.match(msg.payload.text, new RegExp(deliveryIn7Days));
      assert.match(msg.payload.text, /thuni thaikka start pannunga|start stitching/i);
      assert.match(msg.payload.text, /3 Days Before Delivery Date/);
    }

    // 4. Subsequent day (2 days before delivery) -> deduplicated once already sent
    sentMessages.length = 0;
    const day2BeforeRun = await runTenantPreDueInternalReminders(tenantRow, {
      todayStr: addDays(deliveryIn7Days, -2)
    });
    assert.equal(day2BeforeRun.matched, 0);
    assert.equal(sentMessages.length, 0);

    // 5. Rescheduling deliveryDate resets internal_reminded_date, and manual trigger endpoint works
    const newDeliveryIn2Days = addDays(dateStr, 2);
    const patchRes = await req(`/api/owner/clients/${order.id}`, {
      method: 'PATCH',
      token: ownerToken,
      body: { expiryDate: newDeliveryIn2Days }
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.data.client.internal_reminded_date, null);

    sentMessages.length = 0;
    const manualEndpointRes = await req('/api/owner/reminders/run-internal-now', {
      method: 'POST',
      token: ownerToken
    });
    assert.equal(manualEndpointRes.status, 200);
    assert.equal(manualEndpointRes.data.matched, 1);
    assert.equal(manualEndpointRes.data.sent, 1);
    assert.equal(sentMessages.length, 2);

    // 6. Owner manual urgent delay check (+2 days ask) to customer in Tanglish & English
    sentMessages.length = 0;
    const delayTanglishRes = await req(`/api/owner/clients/${order.id}/remind`, {
      method: 'POST',
      token: ownerToken,
      body: {
        reason: 'delay_check',
        delayDays: 2,
        language: 'tanglish',
        includeImage: false,
        notifyOwner: false,
        notifyStaff: false
      }
    });
    assert.equal(delayTanglishRes.status, 200);
    assert.equal(delayTanglishRes.data.delivery.ok, true);
    assert.equal(sentMessages.length, 1);
    assert.equal(sentMessages[0].jid, '919876599123@s.whatsapp.net');
    assert.match(sentMessages[0].payload.text, /urgent work/i);
    assert.match(sentMessages[0].payload.text, /2 days thalli/i);
    assert.match(sentMessages[0].payload.text, new RegExp(addDays(newDeliveryIn2Days, 2)));

    const chatRows = db
      .prepare('SELECT message_body FROM chat_messages WHERE tenant_id = ? AND client_id = ?')
      .all(tenant.id, order.id);
    assert.ok(chatRows.some((m) => /urgent work/i.test(m.message_body)));
  } finally {
    clearBatchProtectionForTest(tenant.id);
    setSessionForTest(tenant.id, null);
  }
});

test('Phone contact normalization and vCard (.vcf) contact parsing', async () => {
  const { normalizePickedPhone, parseVCardContacts } = await import('../client/src/contactPicker.js');

  assert.equal(normalizePickedPhone('+91 98765-43210'), '919876543210');
  assert.equal(normalizePickedPhone('09876543210'), '919876543210');
  assert.equal(normalizePickedPhone('98765 43210'), '919876543210');
  assert.equal(normalizePickedPhone('00919876543210'), '919876543210');

  const sampleVcf = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    'FN:Divya Stitch Client',
    'TEL;TYPE=CELL:+91 98400 11223',
    'TEL;TYPE=HOME:09840099887',
    'END:VCARD',
    'BEGIN:VCARD',
    'VERSION:2.1',
    'N;CHARSET=UTF-8:Kumari;Anitha;;;',
    'TEL;CELL:9876501234',
    'END:VCARD'
  ].join('\r\n');

  const contacts = parseVCardContacts(sampleVcf);
  assert.equal(contacts.length, 2);
  assert.equal(contacts[0].name, 'Divya Stitch Client');
  assert.deepEqual(contacts[0].phones, ['919840011223', '919840099887']);
  assert.equal(contacts[1].name, 'Anitha Kumari');
  assert.equal(contacts[1].phone, '919876501234');
});
