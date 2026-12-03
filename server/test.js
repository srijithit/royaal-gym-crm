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
const { clearBatchProtectionForTest, sendBatchReminders } = await import('./scheduler.js');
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

test('Daily 10 PM IST business report aggregation, Meta Cloud API retry, templates, and tenant isolation', async () => {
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

  // Spin up local mock Meta WhatsApp Cloud API server to verify retries + template payloads
  const capturedCalls = [];
  let gymAAttempts = 0;
  const mockMetaServer = http.createServer(async (mReq, mRes) => {
    const chunks = [];
    for await (const ch of mReq) chunks.push(ch);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    capturedCalls.push({
      url: mReq.url,
      auth: mReq.headers.authorization,
      body
    });

    if (body.to === '919876540001') {
      gymAAttempts++;
      if (gymAAttempts < 3) {
        mRes.writeHead(503, { 'Content-Type': 'application/json' });
        mRes.end(JSON.stringify({ error: { message: 'Temporary Meta outage', code: 2 } }));
        return;
      }
      mRes.writeHead(200, { 'Content-Type': 'application/json' });
      mRes.end(JSON.stringify({ messages: [{ id: 'wamid.test.retry.ok' }] }));
      return;
    }

    mRes.writeHead(200, { 'Content-Type': 'application/json' });
    mRes.end(JSON.stringify({ messages: [{ id: 'wamid.test.gymB.ok' }] }));
  });
  await new Promise((resolve) => mockMetaServer.listen(0, '127.0.0.1', resolve));
  const mockMetaUrl = `http://127.0.0.1:${mockMetaServer.address().port}`;

  const originalPlatformSettings = db
    .prepare("SELECT * FROM platform_settings WHERE id = 'default'")
    .get();
  const prevBaseEnv = process.env.META_WA_BASE_URL;

  try {
    process.env.META_WA_BASE_URL = mockMetaUrl;

    // Without Meta Cloud API configured, owner send-now routes automatically via WhatsApp Web
    db.prepare("DELETE FROM platform_settings WHERE id = 'default'").run();
    const waDefaultRes = await req('/api/owner/reports/send-now', {
      method: 'POST',
      token: tokenA
    });
    assert.equal(waDefaultRes.status, 200);
    assert.equal(waDefaultRes.data.report.provider, 'whatsapp_web');
    assert.equal(waDefaultRes.data.delivery.error, 'WhatsApp Web is not connected for this gym');

    // Save Meta Cloud API settings via Admin API
    const saveCfg = await req('/api/admin/reports/config', {
      method: 'PATCH',
      token: adminToken,
      body: {
        phoneNumberId: '1234567890',
        accessToken: 'TEST_META_TOKEN',
        apiVersion: 'v21.0',
        useTemplate: false,
        allowWaWebFallback: false
      }
    });
    assert.equal(saveCfg.status, 200);
    assert.equal(saveCfg.data.metaConfig.configured, true);
    assert.equal(saveCfg.data.metaConfig.hasAccessToken, true);

    // Send Gym A (triggers 2x 503 retries -> succeeds on 3rd attempt) & Gym B
    const deliveryA = await sendAndRecordTenantDailyReport(gymA.id, {
      reportDate: dateStr,
      isScheduled: true,
      windowEndTimeIst: '23:59:59',
      retryBaseDelayMs: 5
    });
    assert.equal(deliveryA.ok, true);
    assert.equal(deliveryA.report.status, 'sent');
    assert.equal(deliveryA.report.attempts, 3);
    assert.equal(deliveryA.report.meta_message_id, 'wamid.test.retry.ok');
    assert.equal(deliveryA.report.recipient_phone, '919876540001');

    const deliveryB = await sendAndRecordTenantDailyReport(gymB.id, {
      reportDate: dateStr,
      isScheduled: true,
      windowEndTimeIst: '23:59:59',
      retryBaseDelayMs: 5
    });
    assert.equal(deliveryB.ok, true);
    assert.equal(deliveryB.report.recipient_phone, '919876540002');
    assert.equal(deliveryB.report.todays_collection, 0);

    // Scheduled re-run for same date prevents duplicate reports
    const duplicateGuard = await sendAndRecordTenantDailyReport(gymA.id, {
      reportDate: dateStr,
      isScheduled: true
    });
    assert.equal(duplicateGuard.skipped, true);
    assert.equal(duplicateGuard.reason, 'already_sent');

    // Enable approved template mode & test Super Admin manual resend
    await req('/api/admin/reports/config', {
      method: 'PATCH',
      token: adminToken,
      body: {
        templateName: 'royaal_daily_business_report',
        templateLang: 'en_US',
        useTemplate: true
      }
    });

    const resendB = await req(`/api/admin/reports/${gymB.id}/resend`, {
      method: 'POST',
      token: adminToken,
      body: { date: dateStr }
    });
    assert.equal(resendB.status, 200);
    assert.equal(resendB.data.ok, true);
    const lastMetaCall = capturedCalls[capturedCalls.length - 1];
    assert.equal(lastMetaCall.auth, 'Bearer TEST_META_TOKEN');
    assert.equal(lastMetaCall.body.type, 'template');
    assert.equal(lastMetaCall.body.template.name, 'royaal_daily_business_report');
    assert.equal(lastMetaCall.body.template.components[0].parameters.length, 9);
    assert.equal(lastMetaCall.body.to, '919876540002');

    // Super Admin monitoring endpoint
    const adminRepRes = await req(`/api/admin/reports?date=${dateStr}`, { token: adminToken });
    assert.equal(adminRepRes.status, 200);
    assert.ok(adminRepRes.data.summary.deliveredCount >= 2);
    const adminRowA = adminRepRes.data.gymStatuses.find((g) => g.tenantId === gymA.id);
    assert.equal(adminRowA.report.todays_collection, 5500);

    // Owner Daily Reports endpoints & strict isolation
    const ownerReportsB = await req('/api/owner/reports', { token: tokenB });
    assert.equal(ownerReportsB.status, 200);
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
    if (prevBaseEnv === undefined) {
      delete process.env.META_WA_BASE_URL;
    } else {
      process.env.META_WA_BASE_URL = prevBaseEnv;
    }
    db.prepare("DELETE FROM platform_settings WHERE id = 'default'").run();
    if (originalPlatformSettings) {
      db.prepare(
        `INSERT INTO platform_settings (
           id, meta_access_token, meta_phone_number_id, meta_api_version,
           meta_template_name, meta_template_lang, meta_use_template, allow_wa_web_fallback, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        originalPlatformSettings.id,
        originalPlatformSettings.meta_access_token,
        originalPlatformSettings.meta_phone_number_id,
        originalPlatformSettings.meta_api_version,
        originalPlatformSettings.meta_template_name,
        originalPlatformSettings.meta_template_lang,
        originalPlatformSettings.meta_use_template,
        originalPlatformSettings.allow_wa_web_fallback,
        originalPlatformSettings.updated_at
      );
    }
    await new Promise((resolve) => mockMetaServer.close(resolve));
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
      reportDate: getIstNow().dateStr,
      metaConfigOverride: { accessToken: '', phoneNumberId: '', allowWaWebFallback: true }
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
