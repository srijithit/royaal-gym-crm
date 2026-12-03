import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import { db } from './db.js';
import { requireAdmin, requireAuth, requireOwner, signToken } from './auth.js';
import {
  disconnectTenantSession,
  getSessionState,
  restoreSavedSessions,
  sendTenantMessage,
  startTenantSession
} from './whatsapp.js';
import {
  getBatchProtectionState,
  pickTemplate,
  runTenantDailyReminders,
  runTenantGroupReminder,
  startDailyScheduler
} from './scheduler.js';
import {
  aggregateTenantDailyMetrics,
  formatDailyReportMessage,
  runScheduledDailyReports,
  sendAndRecordTenantDailyReport,
  startDailyReportScheduler
} from './dailyReports.js';
import { getPublicMetaCloudConfig, saveMetaCloudConfig } from './metaWhatsapp.js';
import { getIstNow, newId, normalizePhone, renderTemplate } from './utils.js';

const UPLOADS_DIR = path.resolve(process.cwd(), 'data', 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const dir = path.join(UPLOADS_DIR, req.user.tenant_id);
    fs.mkdirSync(dir, { recursive: true });
    cb(null, dir);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
    cb(null, `header-${Date.now()}${ext}`);
  }
});

const imageFileFilter = (_req, file, cb) => {
  if (/^image\/(png|jpe?g|webp)$/i.test(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only PNG, JPEG, or WEBP images are allowed'));
  }
};

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter
});

const uploadMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: imageFileFilter
});

function deleteUploadedFile(relPath) {
  if (!relPath) return;
  const abs = path.resolve(process.cwd(), relPath);
  if (fs.existsSync(abs)) fs.rmSync(abs, { force: true });
}

function parseBoolFlag(val) {
  if (val === true || val === 1 || val === 'true' || val === '1' || val === 'on') return 1;
  if (val === false || val === 0 || val === 'false' || val === '0' || val === 'off') return 0;
  return null;
}

function optionalLogoUpload(req, res, next) {
  if (req.is('multipart/form-data')) {
    return uploadMemory.single('logo')(req, res, next);
  }
  return next();
}

function saveTenantLogoBuffer(tenantId, file, existingRelPath = null) {
  if (!file) return existingRelPath;
  deleteUploadedFile(existingRelPath);
  const dir = path.join(UPLOADS_DIR, tenantId);
  fs.mkdirSync(dir, { recursive: true });
  const ext = path.extname(file.originalname || '').toLowerCase() || '.png';
  const filename = `logo-${Date.now()}${ext}`;
  fs.writeFileSync(path.join(dir, filename), file.buffer);
  return path.join('data', 'uploads', tenantId, filename);
}

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use('/uploads', express.static(UPLOADS_DIR));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ist: getIstNow() });
  });

  // --- Auth ---
  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const user = db.prepare('SELECT * FROM users WHERE lower(email) = ?').get(email);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    let tenant = null;
    if (user.role === 'owner' && user.tenant_id) {
      tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(user.tenant_id);
      if (!tenant || tenant.status !== 'active') {
        return res.status(403).json({ error: 'Your gym account is suspended' });
      }
    }

    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
        tenantId: user.tenant_id
      },
      tenant
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const tenant = req.user.tenant_id
      ? db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id)
      : null;
    res.json({ user: req.user, tenant });
  });

  // --- Super Admin (Multi-Tenant Management) ---
  app.patch('/api/admin/profile', requireAuth, requireAdmin, (req, res) => {
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Admin account not found' });
    }

    const { name, email, newPassword } = req.body || {};
    const nextName = name !== undefined ? String(name).trim() : existing.name;
    if (!nextName) {
      return res.status(400).json({ error: 'Display name is required' });
    }

    const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
    if (!nextEmail) {
      return res.status(400).json({ error: 'Email is required' });
    }

    if (nextEmail !== existing.email) {
      const dupUser = db
        .prepare('SELECT id FROM users WHERE lower(email) = ? AND id != ?')
        .get(nextEmail, existing.id);
      const dupTenant = db
        .prepare('SELECT id FROM tenants WHERE lower(email) = ?')
        .get(nextEmail);
      if (dupUser || dupTenant) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }
    }

    const rawPassword = newPassword !== undefined ? String(newPassword) : '';
    if (rawPassword.length > 0 && rawPassword.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }

    if (rawPassword.length >= 6) {
      const hash = bcrypt.hashSync(rawPassword, 10);
      db.prepare('UPDATE users SET name = ?, email = ?, password_hash = ? WHERE id = ?').run(
        nextName,
        nextEmail,
        hash,
        existing.id
      );
    } else {
      db.prepare('UPDATE users SET name = ?, email = ? WHERE id = ?').run(
        nextName,
        nextEmail,
        existing.id
      );
    }

    const updated = db
      .prepare('SELECT id, email, role, name, tenant_id FROM users WHERE id = ?')
      .get(existing.id);

    res.json({
      token: signToken(updated),
      user: {
        id: updated.id,
        email: updated.email,
        role: updated.role,
        name: updated.name,
        tenantId: updated.tenant_id || null
      }
    });
  });

  app.get('/api/admin/tenants', requireAuth, requireAdmin, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT t.*,
          (SELECT COUNT(*) FROM clients c WHERE c.tenant_id = t.id) AS client_count,
          (SELECT COUNT(*) FROM clients c WHERE c.tenant_id = t.id AND c.paid_status = 'Pending') AS pending_count,
          (SELECT COUNT(*) FROM message_logs m WHERE m.tenant_id = t.id AND m.status = 'sent') AS sent_count
         FROM tenants t
         ORDER BY t.created_at DESC`
      )
      .all();

    const enriched = rows.map((t) => ({
      ...t,
      liveWa: getSessionState(t.id)
    }));
    res.json({ tenants: enriched });
  });

  app.post(
    '/api/admin/tenants',
    requireAuth,
    requireAdmin,
    optionalLogoUpload,
    (req, res) => {
      const {
        gymName,
        ownerName,
        ownerPhone,
        ownerWhatsappNumber,
        gymAddress = '',
        email,
        password,
        dailyReminderTime = '06:00',
        dailyReportEnabled = true
      } = req.body || {};

      const cleanEmail = String(email || '').trim().toLowerCase();
      const cleanPhone = normalizePhone(ownerPhone);
      const cleanWaPhone = normalizePhone(ownerWhatsappNumber);
      const cleanAddress = String(gymAddress || '').trim();
      const parsedReportEnabled = parseBoolFlag(dailyReportEnabled);
      const reportEnabledFlag = parsedReportEnabled === null ? 1 : parsedReportEnabled;

      if (!gymName || !ownerName || !cleanPhone || !cleanEmail || !password) {
        return res.status(400).json({
          error: 'gymName, ownerName, ownerPhone, email, and password are required'
        });
      }

      if (String(password).length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const dup = db.prepare('SELECT id FROM users WHERE lower(email) = ?').get(cleanEmail);
      if (dup) {
        return res.status(409).json({ error: 'An account with this email already exists' });
      }

      const tenantId = newId('gym');
      const userId = newId('usr');
      const passwordHash = bcrypt.hashSync(String(password), 10);
      const validTime = /^\d{2}:\d{2}$/.test(dailyReminderTime) ? dailyReminderTime : '06:00';
      const logoPath = req.file ? saveTenantLogoBuffer(tenantId, req.file) : null;

      db.exec('BEGIN');
      try {
        db.prepare(
          `INSERT INTO tenants (
             id, gym_name, owner_name, owner_phone, owner_whatsapp_number, gym_address,
             email, daily_reminder_time, daily_report_enabled, logo_path
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          tenantId,
          gymName.trim(),
          ownerName.trim(),
          cleanPhone,
          cleanWaPhone || null,
          cleanAddress || null,
          cleanEmail,
          validTime,
          reportEnabledFlag,
          logoPath
        );

        db.prepare(
          `INSERT INTO users (id, email, password_hash, role, name, tenant_id)
           VALUES (?, ?, ?, 'owner', ?, ?)`
        ).run(userId, cleanEmail, passwordHash, ownerName.trim(), tenantId);

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: err.message });
      }

      const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
      res.status(201).json({ tenant });
    }
  );

  app.post(
    '/api/admin/tenants/:id/logo',
    requireAuth,
    requireAdmin,
    uploadMemory.single('logo'),
    (req, res) => {
      const existing = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.id);
      if (!existing) {
        return res.status(404).json({ error: 'Gym tenant not found' });
      }
      if (!req.file) {
        return res.status(400).json({ error: 'Logo image file is required' });
      }
      const logoPath = saveTenantLogoBuffer(existing.id, req.file, existing.logo_path);
      db.prepare('UPDATE tenants SET logo_path = ? WHERE id = ?').run(logoPath, existing.id);
      const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(existing.id);
      res.json({ tenant: updated });
    }
  );

  app.patch(
    '/api/admin/tenants/:id',
    requireAuth,
    requireAdmin,
    optionalLogoUpload,
    async (req, res) => {
      const { id } = req.params;
      const existing = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
      if (!existing) {
        return res.status(404).json({ error: 'Gym tenant not found' });
      }

      const {
        gymName,
        ownerName,
        ownerPhone,
        ownerWhatsappNumber,
        gymAddress,
        email,
        status,
        dailyReminderTime,
        dailyReminderEnabled,
        dailyReportEnabled,
        newPassword,
        removeLogo
      } = req.body || {};

      const nextGymName = gymName !== undefined ? String(gymName).trim() : existing.gym_name;
      if (!nextGymName) {
        return res.status(400).json({ error: 'Gym name cannot be empty' });
      }

      const nextOwnerName = ownerName !== undefined ? String(ownerName).trim() : existing.owner_name;
      if (!nextOwnerName) {
        return res.status(400).json({ error: 'Owner name cannot be empty' });
      }

      const nextOwnerPhone =
        ownerPhone !== undefined ? normalizePhone(ownerPhone) : existing.owner_phone;
      if (!nextOwnerPhone) {
        return res.status(400).json({ error: 'Owner phone cannot be empty' });
      }

      const nextWaPhone =
        ownerWhatsappNumber !== undefined
          ? normalizePhone(ownerWhatsappNumber) || null
          : existing.owner_whatsapp_number;

      const nextAddress =
        gymAddress !== undefined ? String(gymAddress || '').trim() || null : existing.gym_address;

      const nextEmail = email !== undefined ? String(email).trim().toLowerCase() : existing.email;
      if (!nextEmail) {
        return res.status(400).json({ error: 'Email cannot be empty' });
      }

      if (nextEmail !== existing.email) {
        const dupUser = db
          .prepare(
            'SELECT id FROM users WHERE lower(email) = ? AND (tenant_id IS NULL OR tenant_id != ?)'
          )
          .get(nextEmail, id);
        const dupTenant = db
          .prepare('SELECT id FROM tenants WHERE lower(email) = ? AND id != ?')
          .get(nextEmail, id);
        if (dupUser || dupTenant) {
          return res.status(409).json({ error: 'An account with this email already exists' });
        }
      }

      const rawPassword = newPassword !== undefined ? String(newPassword) : '';
      if (rawPassword.length > 0 && rawPassword.length < 6) {
        return res.status(400).json({ error: 'Password must be at least 6 characters' });
      }

      const nextStatus =
        status === 'suspended' ? 'suspended' : status === 'active' ? 'active' : existing.status;

      const nextTime =
        dailyReminderTime && /^\d{2}:\d{2}$/.test(String(dailyReminderTime))
          ? String(dailyReminderTime)
          : existing.daily_reminder_time;

      const parsedEnabled = parseBoolFlag(dailyReminderEnabled);
      const nextEnabled = parsedEnabled === null ? existing.daily_reminder_enabled : parsedEnabled;

      const parsedReportEnabled = parseBoolFlag(dailyReportEnabled);
      const nextReportEnabled =
        parsedReportEnabled === null ? existing.daily_report_enabled : parsedReportEnabled;

      let nextLogoPath = existing.logo_path;
      if (req.file) {
        nextLogoPath = saveTenantLogoBuffer(id, req.file, existing.logo_path);
      } else if (parseBoolFlag(removeLogo) === 1) {
        deleteUploadedFile(existing.logo_path);
        nextLogoPath = null;
      }

      db.exec('BEGIN');
      try {
        db.prepare(
          `UPDATE tenants
           SET gym_name = ?, owner_name = ?, owner_phone = ?, owner_whatsapp_number = ?,
               gym_address = ?, email = ?, status = ?, daily_reminder_time = ?,
               daily_reminder_enabled = ?, daily_report_enabled = ?, logo_path = ?
           WHERE id = ?`
        ).run(
          nextGymName,
          nextOwnerName,
          nextOwnerPhone,
          nextWaPhone,
          nextAddress,
          nextEmail,
          nextStatus,
          nextTime,
          nextEnabled,
          nextReportEnabled,
          nextLogoPath,
          id
        );

        db.prepare(
          "UPDATE users SET email = ?, name = ? WHERE tenant_id = ? AND role = 'owner'"
        ).run(nextEmail, nextOwnerName, id);

        if (rawPassword.length >= 6) {
          const hash = bcrypt.hashSync(rawPassword, 10);
          db.prepare("UPDATE users SET password_hash = ? WHERE tenant_id = ? AND role = 'owner'").run(
            hash,
            id
          );
        }

        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        return res.status(500).json({ error: err.message });
      }

      if (nextStatus === 'suspended') {
        await disconnectTenantSession(id, { logout: false });
      }

      const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
      res.json({ tenant: updated });
    }
  );

  app.delete('/api/admin/tenants/:id', requireAuth, requireAdmin, async (req, res) => {
    const { id } = req.params;
    const existing = db.prepare('SELECT * FROM tenants WHERE id = ?').get(id);
    if (!existing) {
      return res.status(404).json({ error: 'Gym tenant not found' });
    }
    await disconnectTenantSession(id, { logout: true });
    fs.rmSync(path.join(UPLOADS_DIR, id), { recursive: true, force: true });
    db.prepare('DELETE FROM tenants WHERE id = ?').run(id);
    res.json({ ok: true });
  });

  // --- Daily Business Reports Management (Super Admin) ---
  app.get('/api/admin/reports', requireAuth, requireAdmin, (req, res) => {
    const ist = getIstNow();
    const dateParam = String(req.query.date || ist.dateStr).trim();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : ist.dateStr;

    const tenants = db.prepare('SELECT * FROM tenants ORDER BY gym_name ASC').all();
    const reportsForDate = db
      .prepare('SELECT * FROM daily_reports WHERE report_date = ? ORDER BY generated_at DESC')
      .all(targetDate);
    const byTenant = new Map(reportsForDate.map((r) => [r.tenant_id, r]));

    const gymStatuses = tenants.map((t) => {
      const report = byTenant.get(t.id) || null;
      return {
        tenantId: t.id,
        gymName: t.gym_name,
        ownerName: t.owner_name,
        ownerWhatsappNumber: t.owner_whatsapp_number || null,
        status: t.status,
        dailyReportEnabled: Boolean(t.daily_report_enabled),
        logoPath: t.logo_path || null,
        report
      };
    });

    const deliveredCount = reportsForDate.filter((r) => r.status === 'sent').length;
    const failedCount = reportsForDate.filter((r) => r.status === 'failed').length;
    const lastGeneratedAt = reportsForDate[0]?.generated_at || null;

    const recentHistory = db
      .prepare(
        `SELECT dr.*, t.gym_name, t.owner_name
         FROM daily_reports dr
         JOIN tenants t ON t.id = dr.tenant_id
         ORDER BY dr.report_date DESC, dr.generated_at DESC
         LIMIT 50`
      )
      .all();

    res.json({
      date: targetDate,
      ist,
      summary: {
        totalGyms: tenants.length,
        totalReportsToday: reportsForDate.length,
        deliveredCount,
        failedCount,
        lastGeneratedAt
      },
      gymStatuses,
      recentHistory,
      metaConfig: getPublicMetaCloudConfig()
    });
  });

  app.patch('/api/admin/reports/config', requireAuth, requireAdmin, (req, res) => {
    const updated = saveMetaCloudConfig(req.body || {});
    res.json({ metaConfig: updated });
  });

  app.post('/api/admin/reports/run-all', requireAuth, requireAdmin, async (req, res) => {
    const ist = getIstNow();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || ''))
      ? String(req.body.date)
      : ist.dateStr;
    const result = await runScheduledDailyReports({
      reportDate: targetDate,
      isScheduled: false,
      windowEndTimeIst: '23:59:59'
    });
    res.json(result);
  });

  app.post('/api/admin/reports/:tenantId/resend', requireAuth, requireAdmin, async (req, res) => {
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.params.tenantId);
    if (!tenant) {
      return res.status(404).json({ error: 'Gym tenant not found' });
    }
    const ist = getIstNow();
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.date || ''))
      ? String(req.body.date)
      : ist.dateStr;

    const outcome = await sendAndRecordTenantDailyReport(tenant, {
      reportDate: targetDate,
      isScheduled: false,
      windowEndTimeIst: '23:59:59'
    });
    res.json(outcome);
  });

  // --- Gym Owner Portal (Tenant-Scoped) ---
  app.get('/api/owner/overview', requireAuth, requireOwner, (req, res) => {
    const tenantId = req.user.tenant_id;
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const { dateStr } = getIstNow();
    const clients = db.prepare('SELECT * FROM clients WHERE tenant_id = ?').all(tenantId);

    const active = clients.filter((c) => c.expiry_date >= dateStr).length;
    const expired = clients.filter((c) => c.expiry_date < dateStr).length;
    const pending = clients.filter((c) => c.paid_status === 'Pending').length;

    res.json({
      tenant,
      ist: getIstNow(),
      whatsapp: getSessionState(tenantId),
      batchProtection: getBatchProtectionState(tenantId),
      stats: {
        total: clients.length,
        active,
        expired,
        pending
      }
    });
  });

  app.patch('/api/owner/settings', requireAuth, requireOwner, (req, res) => {
    const tenantId = req.user.tenant_id;
    const existing = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const {
      gymName,
      ownerPhone,
      ownerWhatsappNumber,
      dailyReminderEnabled,
      dailyReminderTime,
      reminderDaysBefore,
      dailyReportEnabled,
      reminderTemplate,
      dailyCheckinTemplate,
      expiryTemplate,
      paidTemplate,
      messageLanguage,
      customNotifyPhone
    } = req.body || {};

    const nextEnabled =
      dailyReminderEnabled === undefined
        ? existing.daily_reminder_enabled
        : dailyReminderEnabled
          ? 1
          : 0;

    const nextReportEnabled =
      dailyReportEnabled === undefined
        ? existing.daily_report_enabled
        : dailyReportEnabled
          ? 1
          : 0;

    const nextWaPhone =
      ownerWhatsappNumber !== undefined
        ? normalizePhone(ownerWhatsappNumber) || null
        : existing.owner_whatsapp_number;

    const nextTime =
      dailyReminderTime && /^\d{2}:\d{2}$/.test(dailyReminderTime)
        ? dailyReminderTime
        : existing.daily_reminder_time;

    const nextDays =
      reminderDaysBefore !== undefined && !Number.isNaN(Number(reminderDaysBefore))
        ? Math.max(0, Math.min(30, Number(reminderDaysBefore)))
        : existing.reminder_days_before;

    const nextLang =
      messageLanguage === 'english' || messageLanguage === 'tanglish'
        ? messageLanguage
        : existing.message_language || 'tanglish';

    db.prepare(
      `UPDATE tenants
       SET gym_name = ?, owner_phone = ?, owner_whatsapp_number = ?,
           daily_reminder_enabled = ?, daily_reminder_time = ?,
           reminder_days_before = ?, daily_report_enabled = ?,
           reminder_template = ?, daily_checkin_template = ?,
           expiry_template = ?, paid_template = ?, message_language = ?, custom_notify_phone = ?
       WHERE id = ?`
    ).run(
      gymName ? String(gymName).trim() : existing.gym_name,
      ownerPhone ? normalizePhone(ownerPhone) : existing.owner_phone,
      nextWaPhone,
      nextEnabled,
      nextTime,
      nextDays,
      nextReportEnabled,
      reminderTemplate !== undefined ? String(reminderTemplate) : existing.reminder_template,
      dailyCheckinTemplate !== undefined
        ? String(dailyCheckinTemplate)
        : existing.daily_checkin_template,
      expiryTemplate !== undefined ? String(expiryTemplate) : existing.expiry_template,
      paidTemplate !== undefined ? String(paidTemplate) : existing.paid_template,
      nextLang,
      customNotifyPhone !== undefined ? normalizePhone(customNotifyPhone) : existing.custom_notify_phone,
      tenantId
    );

    const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    res.json({ tenant: updated });
  });

  app.post(
    '/api/owner/header-image',
    requireAuth,
    requireOwner,
    upload.single('image'),
    (req, res) => {
      if (!req.file) {
        return res.status(400).json({ error: 'Image file is required' });
      }
      const relPath = path.join('data', 'uploads', req.user.tenant_id, req.file.filename);
      db.prepare('UPDATE tenants SET header_image_path = ? WHERE id = ?').run(
        relPath,
        req.user.tenant_id
      );
      const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
      res.json({
        tenant: updated,
        imageUrl: `/uploads/${req.user.tenant_id}/${req.file.filename}`
      });
    }
  );

  app.delete('/api/owner/header-image', requireAuth, requireOwner, (req, res) => {
    const tenant = db.prepare('SELECT header_image_path FROM tenants WHERE id = ?').get(req.user.tenant_id);
    deleteUploadedFile(tenant?.header_image_path);
    db.prepare('UPDATE tenants SET header_image_path = NULL WHERE id = ?').run(req.user.tenant_id);
    const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    res.json({ tenant: updated });
  });

  app.post(
    '/api/owner/logo',
    requireAuth,
    requireOwner,
    uploadMemory.single('logo'),
    (req, res) => {
      if (!req.file) {
        return res.status(400).json({ error: 'Logo image file is required' });
      }
      const existing = db.prepare('SELECT logo_path FROM tenants WHERE id = ?').get(req.user.tenant_id);
      const logoPath = saveTenantLogoBuffer(req.user.tenant_id, req.file, existing?.logo_path);
      db.prepare('UPDATE tenants SET logo_path = ? WHERE id = ?').run(logoPath, req.user.tenant_id);
      const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
      res.json({ tenant: updated });
    }
  );

  app.delete('/api/owner/logo', requireAuth, requireOwner, (req, res) => {
    const existing = db.prepare('SELECT logo_path FROM tenants WHERE id = ?').get(req.user.tenant_id);
    deleteUploadedFile(existing?.logo_path);
    db.prepare('UPDATE tenants SET logo_path = NULL WHERE id = ?').run(req.user.tenant_id);
    const updated = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    res.json({ tenant: updated });
  });

  // --- Per-Tenant WhatsApp Web Session ---
  app.get('/api/owner/whatsapp/status', requireAuth, requireOwner, (req, res) => {
    res.json(getSessionState(req.user.tenant_id));
  });

  app.post('/api/owner/whatsapp/connect', requireAuth, requireOwner, async (req, res) => {
    const state = await startTenantSession(req.user.tenant_id);
    res.json(state);
  });

  app.post('/api/owner/whatsapp/disconnect', requireAuth, requireOwner, async (req, res) => {
    const state = await disconnectTenantSession(req.user.tenant_id, { logout: true });
    res.json(state);
  });

  app.post('/api/owner/whatsapp/test', requireAuth, requireOwner, async (req, res) => {
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    const { phone, message, includeImage = true } = req.body || {};
    if (!phone || !message) {
      return res.status(400).json({ error: 'phone and message are required' });
    }
    const result = await sendTenantMessage({
      tenantId: tenant.id,
      recipientPhone: phone,
      messageType: 'test',
      text: String(message),
      imagePath: includeImage ? tenant.header_image_path : null
    });
    if (!result.ok) {
      return res.status(400).json(result);
    }
    res.json(result);
  });

  // --- Clients (Scoped by tenant_id) ---
  app.get('/api/owner/clients', requireAuth, requireOwner, (req, res) => {
    const tenantId = req.user.tenant_id;
    const rawClients = db
      .prepare('SELECT * FROM clients WHERE tenant_id = ? ORDER BY expiry_date ASC, created_at DESC')
      .all(tenantId);

    const chatRows = db
      .prepare(
        `SELECT client_id, phone, direction, message_body, payment_signal, message_timestamp
         FROM chat_messages
         WHERE tenant_id = ?
         ORDER BY message_timestamp DESC, rowid DESC`
      )
      .all(tenantId);

    const clients = rawClients.map((c) => {
      const cPhone = normalizePhone(c.phone);
      const last10 = cPhone.slice(-10);
      const matching = chatRows.filter(
        (m) =>
          m.client_id === c.id ||
          (last10.length === 10 && normalizePhone(m.phone).endsWith(last10))
      );
      const inbound = matching.filter((m) => m.direction === 'inbound');
      return {
        ...c,
        inbound_count: inbound.length,
        has_payment_reply: inbound.some((m) => m.payment_signal === 1),
        latest_inbound_text: inbound[0]?.message_body || null,
        latest_inbound_at: inbound[0]?.message_timestamp || null,
        total_chat_count: matching.length
      };
    });

    res.json({ clients });
  });

  app.post('/api/owner/clients', requireAuth, requireOwner, (req, res) => {
    const {
      name,
      phone,
      plan = 'Monthly',
      startDate,
      expiryDate,
      amount = 1500,
      paidStatus = 'Pending',
      optIn = true,
      notes = ''
    } = req.body || {};

    const cleanPhone = normalizePhone(phone);
    if (!name || !cleanPhone || !startDate || !expiryDate) {
      return res.status(400).json({ error: 'name, phone, startDate, and expiryDate are required' });
    }

    const id = newId('cli');
    const status = paidStatus === 'Paid' ? 'Paid' : 'Pending';
    const paidAtIso = status === 'Paid' ? new Date().toISOString() : null;
    const numericAmount = Number(amount || 0);

    db.prepare(
      `INSERT INTO clients (id, tenant_id, name, phone, plan, start_date, expiry_date, amount, paid_status, opt_in, last_paid_at, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      req.user.tenant_id,
      String(name).trim(),
      cleanPhone,
      String(plan).trim(),
      String(startDate),
      String(expiryDate),
      numericAmount,
      status,
      optIn ? 1 : 0,
      paidAtIso,
      String(notes || '')
    );

    if (status === 'Paid') {
      db.prepare('INSERT INTO payments (id, tenant_id, client_id, amount, paid_at) VALUES (?, ?, ?, ?, ?)').run(
        newId('pay'),
        req.user.tenant_id,
        id,
        numericAmount,
        paidAtIso
      );
    }

    const client = db.prepare('SELECT * FROM clients WHERE id = ?').get(id);
    res.status(201).json({ client });
  });

  app.patch('/api/owner/clients/:id', requireAuth, requireOwner, (req, res) => {
    const existing = db
      .prepare('SELECT * FROM clients WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, req.user.tenant_id);

    if (!existing) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const { name, phone, plan, startDate, expiryDate, amount, paidStatus, optIn, notes } =
      req.body || {};

    const nextPaidStatus =
      paidStatus === 'Paid' ? 'Paid' : paidStatus === 'Pending' ? 'Pending' : existing.paid_status;
    const nextAmount = amount !== undefined ? Number(amount) : existing.amount;
    const becamePaid = existing.paid_status !== 'Paid' && nextPaidStatus === 'Paid';
    const nextLastPaidAt = becamePaid ? new Date().toISOString() : existing.last_paid_at;

    db.prepare(
      `UPDATE clients
       SET name = ?, phone = ?, plan = ?, start_date = ?, expiry_date = ?,
           amount = ?, paid_status = ?, opt_in = ?, last_paid_at = ?, notes = ?
       WHERE id = ? AND tenant_id = ?`
    ).run(
      name ? String(name).trim() : existing.name,
      phone ? normalizePhone(phone) : existing.phone,
      plan ? String(plan).trim() : existing.plan,
      startDate || existing.start_date,
      expiryDate || existing.expiry_date,
      nextAmount,
      nextPaidStatus,
      optIn === undefined ? existing.opt_in : optIn ? 1 : 0,
      nextLastPaidAt,
      notes !== undefined ? String(notes) : existing.notes,
      existing.id,
      req.user.tenant_id
    );

    if (becamePaid) {
      db.prepare('INSERT INTO payments (id, tenant_id, client_id, amount, paid_at) VALUES (?, ?, ?, ?, ?)').run(
        newId('pay'),
        req.user.tenant_id,
        existing.id,
        nextAmount,
        nextLastPaidAt
      );
    }

    const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(existing.id);
    res.json({ client: updated });
  });

  app.post('/api/owner/clients/:id/mark-paid', requireAuth, requireOwner, async (req, res) => {
    const tenantId = req.user.tenant_id;
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const client = db
      .prepare('SELECT * FROM clients WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId);

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const {
      newExpiry,
      amount,
      paidStatus = 'Paid',
      sendWhatsApp = true,
      recipientPhone,
      customMessage,
      language,
      includeImage = true
    } = req.body || {};

    const nextStatus = paidStatus === 'Pending' ? 'Pending' : 'Paid';
    const nextExpiry = newExpiry || client.expiry_date;
    const nextAmount = amount !== undefined && amount !== '' ? Number(amount) : client.amount;
    const paidAtIso = nextStatus === 'Paid' ? new Date().toISOString() : client.last_paid_at;

    db.prepare(
      `UPDATE clients
       SET paid_status = ?, expiry_date = ?, amount = ?, last_paid_at = ?, last_reminded_date = NULL
       WHERE id = ? AND tenant_id = ?`
    ).run(
      nextStatus,
      nextExpiry,
      nextAmount,
      paidAtIso,
      client.id,
      tenantId
    );

    if (nextStatus === 'Paid') {
      db.prepare('INSERT INTO payments (id, tenant_id, client_id, amount, paid_at) VALUES (?, ?, ?, ?, ?)').run(
        newId('pay'),
        tenantId,
        client.id,
        nextAmount,
        paidAtIso
      );
    }

    const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(client.id);
    const deliveries = [];

    if (sendWhatsApp && nextStatus === 'Paid') {
      const targetPhone = normalizePhone(recipientPhone || client.phone);
      const messageText = customMessage
        ? String(customMessage)
        : renderTemplate(pickTemplate(tenant, 'paid', language), {
            name: updated.name,
            plan: updated.plan,
            amount: updated.amount,
            expiry: updated.expiry_date,
            gym: tenant.gym_name
          });

      const primaryDelivery = await sendTenantMessage({
        tenantId,
        clientId: updated.id,
        recipientPhone: targetPhone,
        messageType: 'paid_confirmation',
        text: messageText,
        imagePath: includeImage ? tenant.header_image_path : null
      });
      deliveries.push({ target: targetPhone, role: 'primary', ...primaryDelivery });

      const extraNotify = normalizePhone(tenant.custom_notify_phone);
      if (extraNotify && extraNotify !== targetPhone) {
        const alertText = `[${tenant.gym_name}] Payment Marked Paid: ${updated.name} (${updated.phone}) - Rs. ${updated.amount}, Expiry: ${updated.expiry_date}`;
        const copyDelivery = await sendTenantMessage({
          tenantId,
          clientId: updated.id,
          recipientPhone: extraNotify,
          messageType: 'paid_confirmation',
          text: alertText,
          imagePath: null
        });
        deliveries.push({ target: extraNotify, role: 'custom_notify', ...copyDelivery });
      }
    }

    res.json({ client: updated, deliveries });
  });

  app.delete('/api/owner/clients/:id', requireAuth, requireOwner, (req, res) => {
    const info = db
      .prepare('DELETE FROM clients WHERE id = ? AND tenant_id = ?')
      .run(req.params.id, req.user.tenant_id);
    if (info.changes === 0) {
      return res.status(404).json({ error: 'Client not found' });
    }
    res.json({ ok: true });
  });

  // --- Reminders & Logs ---
  app.post('/api/owner/reminders/run-now', requireAuth, requireOwner, async (req, res) => {
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    try {
      const summary = await runTenantDailyReminders(tenant, { enforceCooldown: true });
      res.json(summary);
    } catch (err) {
      res.status(err.status || 500).json({
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds
      });
    }
  });

  app.post('/api/owner/reminders/send-group', requireAuth, requireOwner, async (req, res) => {
    const { group, customMessage, language } = req.body || {};
    if (!['pending', 'expiring', 'expired'].includes(group)) {
      return res.status(400).json({ error: 'group must be pending, expiring, or expired' });
    }
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    try {
      const summary = await runTenantGroupReminder(tenant, group, {
        customMessage,
        language,
        enforceCooldown: true
      });
      res.json(summary);
    } catch (err) {
      res.status(err.status || 500).json({
        error: err.message,
        retryAfterSeconds: err.retryAfterSeconds
      });
    }
  });

  app.post('/api/owner/clients/:id/remind', requireAuth, requireOwner, async (req, res) => {
    const tenantId = req.user.tenant_id;
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const client = db
      .prepare('SELECT * FROM clients WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId);

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const { dateStr: todayStr } = getIstNow();
    const { recipientPhone, customMessage, includeImage = true, reason, language } = req.body || {};

    let templateKey = 'expiring';
    let messageType = 'manual_reminder';
    if (reason === 'pending' || (!reason && client.paid_status === 'Pending' && client.expiry_date >= todayStr)) {
      templateKey = 'pending';
      messageType = 'pending_reminder';
    } else if (reason === 'expired' || (!reason && client.expiry_date < todayStr)) {
      templateKey = 'expired';
      messageType = 'expired_reminder';
    }

    const template = pickTemplate(tenant, templateKey, language);

    const text = customMessage
      ? String(customMessage)
      : renderTemplate(template, {
          name: client.name,
          plan: client.plan,
          expiry: client.expiry_date,
          amount: client.amount,
          gym: tenant.gym_name
        });

    const targetPhone = normalizePhone(recipientPhone || client.phone);
    const outcome = await sendTenantMessage({
      tenantId,
      clientId: client.id,
      recipientPhone: targetPhone,
      messageType,
      text,
      imagePath: includeImage ? tenant.header_image_path : null
    });

    if (outcome.ok) {
      db.prepare('UPDATE clients SET last_reminded_date = ? WHERE id = ?').run(todayStr, client.id);
    }

    const updated = db.prepare('SELECT * FROM clients WHERE id = ?').get(client.id);
    res.json({ client: updated, delivery: outcome });
  });

  app.get('/api/owner/clients/:id/chat', requireAuth, requireOwner, (req, res) => {
    const tenantId = req.user.tenant_id;
    const client = db
      .prepare('SELECT * FROM clients WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId);

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const cPhone = normalizePhone(client.phone);
    const last10 = cPhone.slice(-10);
    const toIso = (ts) => {
      if (!ts) return new Date().toISOString();
      const s = String(ts);
      return s.includes('T') ? s : `${s.replace(' ', 'T')}Z`;
    };
    const toUploadUrl = (p) => (p ? `/${String(p).replace(/\\/g, '/').replace(/^data\//, '')}` : null);

    const rawChat = db
      .prepare(
        `SELECT * FROM chat_messages
         WHERE tenant_id = ?
         ORDER BY message_timestamp ASC, rowid ASC`
      )
      .all(tenantId)
      .filter(
        (m) =>
          m.client_id === client.id ||
          (last10.length === 10 && normalizePhone(m.phone).endsWith(last10))
      );

    const recordedLogIds = new Set(rawChat.map((m) => m.log_id).filter(Boolean));
    const seenIds = new Set();
    const messages = [];

    for (const m of rawChat) {
      if (seenIds.has(m.id)) continue;
      seenIds.add(m.id);
      messages.push({
        id: m.id,
        direction: m.direction,
        text: m.message_body,
        mediaUrl: toUploadUrl(m.media_path),
        paymentSignal: Boolean(m.payment_signal),
        status: 'sent',
        timestamp: toIso(m.message_timestamp),
        source: 'chat'
      });
    }

    const legacyLogs = db
      .prepare(
        `SELECT * FROM message_logs
         WHERE tenant_id = ? AND (client_id = ? OR recipient_phone = ?)
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(tenantId, client.id, cPhone);

    for (const l of legacyLogs) {
      if (recordedLogIds.has(l.id)) continue;
      messages.push({
        id: l.id,
        direction: 'outbound',
        text: l.message_body,
        mediaUrl: null,
        hasImage: Boolean(l.has_image),
        paymentSignal: false,
        status: l.status,
        error: l.error || null,
        messageType: l.message_type,
        timestamp: toIso(l.created_at),
        source: 'log'
      });
    }

    messages.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    res.json({
      client,
      whatsapp: getSessionState(tenantId),
      messages
    });
  });

  app.post('/api/owner/clients/:id/chat', requireAuth, requireOwner, async (req, res) => {
    const tenantId = req.user.tenant_id;
    const client = db
      .prepare('SELECT * FROM clients WHERE id = ? AND tenant_id = ?')
      .get(req.params.id, tenantId);

    if (!client) {
      return res.status(404).json({ error: 'Client not found' });
    }

    const text = String(req.body?.message || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Message text is required' });
    }

    const outcome = await sendTenantMessage({
      tenantId,
      clientId: client.id,
      recipientPhone: client.phone,
      messageType: 'manual_chat',
      text,
      imagePath: null
    });

    if (!outcome.ok) {
      return res.status(400).json({ error: outcome.error || 'Failed to send WhatsApp message', delivery: outcome });
    }

    res.json({ ok: true, delivery: outcome });
  });

  app.get('/api/owner/logs', requireAuth, requireOwner, (req, res) => {
    const logs = db
      .prepare(
        'SELECT * FROM message_logs WHERE tenant_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100'
      )
      .all(req.user.tenant_id);
    res.json({ logs });
  });

  app.delete('/api/owner/logs', requireAuth, requireOwner, (req, res) => {
    const info = db.prepare('DELETE FROM message_logs WHERE tenant_id = ?').run(req.user.tenant_id);
    res.json({ ok: true, cleared: info.changes });
  });

  // --- Daily Business Reports (Tenant-Scoped) ---
  app.get('/api/owner/reports', requireAuth, requireOwner, (req, res) => {
    const tenantId = req.user.tenant_id;
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(tenantId);
    const ist = getIstNow();

    const reports = db
      .prepare(
        'SELECT * FROM daily_reports WHERE tenant_id = ? ORDER BY report_date DESC, generated_at DESC LIMIT 60'
      )
      .all(tenantId);

    const liveMetrics = aggregateTenantDailyMetrics(tenant, ist.dateStr, {
      windowEndTimeIst: '23:59:59'
    });
    const messageBody = formatDailyReportMessage({
      gymName: tenant.gym_name,
      reportDate: ist.dateStr,
      metrics: liveMetrics
    });

    res.json({
      reports,
      livePreview: {
        ...liveMetrics,
        messageBody
      },
      ist,
      tenant,
      metaConfigured: getPublicMetaCloudConfig().configured
    });
  });

  app.post('/api/owner/reports/send-now', requireAuth, requireOwner, async (req, res) => {
    const tenant = db.prepare('SELECT * FROM tenants WHERE id = ?').get(req.user.tenant_id);
    const { dateStr } = getIstNow();
    const outcome = await sendAndRecordTenantDailyReport(tenant, {
      reportDate: dateStr,
      isScheduled: false,
      windowEndTimeIst: '23:59:59'
    });
    res.json(outcome);
  });

  // Serve built frontend in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/|\/uploads\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isMainModule =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMainModule) {
  const PORT = Number(process.env.PORT || 4000);
  const app = createApp();
  app.listen(PORT, () => {
    console.log(`Gym SaaS server running on http://localhost:${PORT}`);
    restoreSavedSessions();
    startDailyScheduler();
    startDailyReportScheduler();
  });
}
