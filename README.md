# GymPulse SaaS — Multi-Tenant WhatsApp Gym Automation

## Features
- **Super Admin Portal (`/admin`)**: Create & manage multiple gym owner tenants, monitor live WhatsApp Web connection status across gyms, suspend/activate gyms, and reset passwords.
- **Per-Tenant WhatsApp Web Login**: Every gym owner logs in and scans their own WhatsApp Web QR code (stored per-tenant in `data/sessions/<tenantId>/`).
- **Client Management & Paid Status Alerts**: Add gym members, update `Paid` / `Pending` status, and send WhatsApp confirmations to the member's phone or **any custom phone number** (plus optional extra notification phone & header image).
- **6:00 AM Daily Reminder Scheduler (IST)**: Configurable daily reminder time defaulting to `06:00` (6:00 AM IST), customizable templates, optional header image upload, and a **"Run 6 AM Reminder Now"** button for instant testing.

## Quick Start
```bash
npm run build
npm start
```
Then open `http://localhost:4000`.

### Default Super Admin Login
- **Email:** `admin@gymsaas.local`
- **Password:** `Admin@123`

*(Change `ADMIN_PASSWORD` and `JWT_SECRET` in environment variables before deploying to production.)*
