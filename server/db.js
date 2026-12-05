import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import bcrypt from 'bcryptjs';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = process.env.GYM_DB_PATH
  ? path.resolve(process.env.GYM_DB_PATH)
  : path.join(DATA_DIR, 'gym-saas.db');
fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });

export const db = new DatabaseSync(DB_FILE);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS tenants (
    id TEXT PRIMARY KEY,
    business_type TEXT NOT NULL DEFAULT 'gym',
    gym_name TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    owner_phone TEXT NOT NULL,
    owner_whatsapp_number TEXT,
    staff_whatsapp_number TEXT,
    gym_address TEXT,
    email TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
    wa_status TEXT NOT NULL DEFAULT 'disconnected',
    wa_phone TEXT,
    wa_last_error TEXT,
    daily_reminder_enabled INTEGER NOT NULL DEFAULT 1,
    daily_reminder_time TEXT NOT NULL DEFAULT '06:00',
    reminder_days_before INTEGER NOT NULL DEFAULT 3,
    daily_report_enabled INTEGER NOT NULL DEFAULT 1,
    last_report_run_date TEXT,
    reminder_template TEXT NOT NULL DEFAULT 'Hi {{name}}, unga {{plan}} membership {{expiry}} anniku mudiyudhu. Renew panna indha message-ku reply pannunga. - {{gym}}',
    daily_checkin_template TEXT NOT NULL DEFAULT 'Good morning {{name}}! Daily workout miss pannadhinga—gym-ku regular-aa vaanga. See you at {{gym}} today!',
    ready_template TEXT,
    expiry_template TEXT NOT NULL DEFAULT 'Hi {{name}}, unga {{plan}} membership {{expiry}} anniku mudiyudhu. Renew panna indha message-ku reply pannunga. - {{gym}}',
    pending_template TEXT,
    expired_template TEXT,
    paid_template TEXT NOT NULL DEFAULT 'Hi {{name}}, unga {{plan}} membership payment (Rs. {{amount}}) received! New expiry: {{expiry}}. Thank you! - {{gym}}',
    message_language TEXT NOT NULL DEFAULT 'tanglish',
    custom_notify_phone TEXT,
    header_image_path TEXT,
    logo_path TEXT,
    last_reminder_run_date TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('admin', 'owner')),
    name TEXT NOT NULL,
    tenant_id TEXT REFERENCES tenants(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS clients (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'Monthly',
    start_date TEXT NOT NULL,
    expiry_date TEXT NOT NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    paid_status TEXT NOT NULL DEFAULT 'Pending' CHECK (paid_status IN ('Paid', 'Pending')),
    workflow_status TEXT,
    extra_data TEXT,
    opt_in INTEGER NOT NULL DEFAULT 1,
    notify_owner INTEGER NOT NULL DEFAULT 0,
    notify_staff INTEGER NOT NULL DEFAULT 0,
    staff_phone TEXT,
    internal_reminder_days INTEGER NOT NULL DEFAULT 3,
    internal_reminded_date TEXT,
    last_reminded_date TEXT,
    last_paid_at TEXT,
    notes TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_clients_tenant ON clients(tenant_id);
  CREATE INDEX IF NOT EXISTS idx_clients_expiry ON clients(tenant_id, expiry_date);

  CREATE TABLE IF NOT EXISTS message_logs (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
    recipient_phone TEXT NOT NULL,
    message_type TEXT NOT NULL,
    message_body TEXT NOT NULL,
    has_image INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL CHECK (status IN ('sent', 'failed')),
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_logs_tenant ON message_logs(tenant_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS payments (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id TEXT REFERENCES clients(id) ON DELETE SET NULL,
    amount INTEGER NOT NULL DEFAULT 0,
    paid_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_payments_tenant_date ON payments(tenant_id, paid_at DESC);

  CREATE TABLE IF NOT EXISTS daily_reports (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    report_date TEXT NOT NULL,
    recipient_phone TEXT NOT NULL,
    total_members INTEGER NOT NULL DEFAULT 0,
    paid_today INTEGER NOT NULL DEFAULT 0,
    pending_payments INTEGER NOT NULL DEFAULT 0,
    unpaid_members INTEGER NOT NULL DEFAULT 0,
    expiring_memberships INTEGER NOT NULL DEFAULT 0,
    expired_memberships INTEGER NOT NULL DEFAULT 0,
    todays_collection INTEGER NOT NULL DEFAULT 0,
    message_body TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'whatsapp_web',
    template_name TEXT,
    meta_message_id TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
    attempts INTEGER NOT NULL DEFAULT 1,
    error TEXT,
    generated_at TEXT NOT NULL DEFAULT (datetime('now')),
    delivered_at TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (tenant_id, report_date)
  );

  CREATE INDEX IF NOT EXISTS idx_daily_reports_date ON daily_reports(report_date, tenant_id);
  CREATE INDEX IF NOT EXISTS idx_daily_reports_tenant ON daily_reports(tenant_id, report_date DESC);

  CREATE TABLE IF NOT EXISTS chat_messages (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    client_id TEXT REFERENCES clients(id) ON DELETE CASCADE,
    log_id TEXT,
    wa_message_id TEXT,
    phone TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('inbound', 'outbound')),
    message_body TEXT NOT NULL DEFAULT '',
    media_path TEXT,
    payment_signal INTEGER NOT NULL DEFAULT 0,
    message_timestamp TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE INDEX IF NOT EXISTS idx_chat_messages_client ON chat_messages(tenant_id, client_id, message_timestamp ASC);
  CREATE INDEX IF NOT EXISTS idx_chat_messages_phone ON chat_messages(tenant_id, phone, message_timestamp ASC);
`);

// Safe additive column migrations for existing databases
const tenantCols = new Set(db.prepare('PRAGMA table_info(tenants)').all().map((c) => c.name));
if (!tenantCols.has('daily_checkin_template')) {
  db.exec(
    "ALTER TABLE tenants ADD COLUMN daily_checkin_template TEXT NOT NULL DEFAULT 'Good morning {{name}}! Daily workout miss pannadhinga—gym-ku regular-aa vaanga. See you at {{gym}} today!'"
  );
}
if (!tenantCols.has('expiry_template')) {
  db.exec(
    "ALTER TABLE tenants ADD COLUMN expiry_template TEXT NOT NULL DEFAULT 'Hi {{name}}, unga {{plan}} membership {{expiry}} anniku mudiyudhu. Renew panna indha message-ku reply pannunga. - {{gym}}'"
  );
}
if (!tenantCols.has('message_language')) {
  db.exec("ALTER TABLE tenants ADD COLUMN message_language TEXT NOT NULL DEFAULT 'tanglish'");
}
if (!tenantCols.has('logo_path')) {
  db.exec('ALTER TABLE tenants ADD COLUMN logo_path TEXT');
}
if (!tenantCols.has('owner_whatsapp_number')) {
  db.exec('ALTER TABLE tenants ADD COLUMN owner_whatsapp_number TEXT');
}
if (!tenantCols.has('gym_address')) {
  db.exec('ALTER TABLE tenants ADD COLUMN gym_address TEXT');
}
if (!tenantCols.has('daily_report_enabled')) {
  db.exec('ALTER TABLE tenants ADD COLUMN daily_report_enabled INTEGER NOT NULL DEFAULT 1');
}
if (!tenantCols.has('last_report_run_date')) {
  db.exec('ALTER TABLE tenants ADD COLUMN last_report_run_date TEXT');
}
if (!tenantCols.has('business_type')) {
  db.exec("ALTER TABLE tenants ADD COLUMN business_type TEXT NOT NULL DEFAULT 'gym'");
}
if (!tenantCols.has('ready_template')) {
  db.exec('ALTER TABLE tenants ADD COLUMN ready_template TEXT');
}
if (!tenantCols.has('pending_template')) {
  db.exec('ALTER TABLE tenants ADD COLUMN pending_template TEXT');
}
if (!tenantCols.has('expired_template')) {
  db.exec('ALTER TABLE tenants ADD COLUMN expired_template TEXT');
}
if (!tenantCols.has('staff_whatsapp_number')) {
  db.exec('ALTER TABLE tenants ADD COLUMN staff_whatsapp_number TEXT');
}

const clientCols = new Set(db.prepare('PRAGMA table_info(clients)').all().map((c) => c.name));
if (!clientCols.has('workflow_status')) {
  db.exec('ALTER TABLE clients ADD COLUMN workflow_status TEXT');
}
if (!clientCols.has('extra_data')) {
  db.exec('ALTER TABLE clients ADD COLUMN extra_data TEXT');
}
if (!clientCols.has('notify_owner')) {
  db.exec('ALTER TABLE clients ADD COLUMN notify_owner INTEGER NOT NULL DEFAULT 0');
}
if (!clientCols.has('notify_staff')) {
  db.exec('ALTER TABLE clients ADD COLUMN notify_staff INTEGER NOT NULL DEFAULT 0');
}
if (!clientCols.has('staff_phone')) {
  db.exec('ALTER TABLE clients ADD COLUMN staff_phone TEXT');
}
if (!clientCols.has('internal_reminder_days')) {
  db.exec('ALTER TABLE clients ADD COLUMN internal_reminder_days INTEGER NOT NULL DEFAULT 3');
}
if (!clientCols.has('internal_reminded_date')) {
  db.exec('ALTER TABLE clients ADD COLUMN internal_reminded_date TEXT');
}

export function seedDefaults() {
  const existingAdmin = db
    .prepare("SELECT id FROM users WHERE role = 'admin' LIMIT 1")
    .get();

  if (!existingAdmin) {
    const adminHash = bcrypt.hashSync(process.env.ADMIN_PASSWORD || 'Admin@123', 10);
    db.prepare(
      `INSERT INTO users (id, email, password_hash, role, name, tenant_id)
       VALUES (?, ?, ?, 'admin', ?, NULL)`
    ).run('usr_admin_1', 'admin@gymsaas.local', adminHash, 'Super Admin');
  }
}

seedDefaults();
