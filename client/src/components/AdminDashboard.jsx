import React, { useEffect, useState } from 'react';
import {
  Building2,
  Plus,
  LogOut,
  Trash2,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Users,
  Wifi,
  LayoutDashboard,
  Search,
  Clock,
  Camera,
  Pencil,
  BarChart3,
  RefreshCw,
  Send,
  CheckCircle2,
  AlertCircle,
  Eye,
  MessageCircle
} from 'lucide-react';
import { api } from '../api.js';
import {
  BUSINESS_PRESETS,
  BUSINESS_PRESET_LIST,
  getBusinessPreset
} from '../../../server/businessPresets.js';

const BADGE_TONE_CLASSES = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200'
};

function resolvePreset(businessType, presetsMap = BUSINESS_PRESETS) {
  return presetsMap?.[businessType] || getBusinessPreset(businessType);
}

function BusinessTypeBadge({ businessType, presetsMap }) {
  const preset = resolvePreset(businessType, presetsMap);
  const toneCls = BADGE_TONE_CLASSES[preset.badgeTone] || BADGE_TONE_CLASSES.slate;
  return (
    <span
      className={`inline-flex items-center text-[10px] font-semibold px-2 py-0.5 rounded-full border ${toneCls}`}
    >
      {preset.label}
    </span>
  );
}

function WhatsAppStatusBadge({ liveWa }) {
  const status = liveWa?.status || 'disconnected';
  if (status === 'connected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
        <span>connected{liveWa?.phone ? ` (${liveWa.phone})` : ''}</span>
      </span>
    );
  }
  if (status === 'qr_ready') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-sky-50 text-sky-700">
        <span className="w-1.5 h-1.5 rounded-full bg-sky-500 animate-pulse" />
        <span>qr_ready</span>
      </span>
    );
  }
  if (status === 'connecting') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-700">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
        <span>connecting</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
      <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
      <span>disconnected</span>
    </span>
  );
}

function buildPresetTemplateFields(businessType, language, presetsMap = BUSINESS_PRESETS) {
  const preset = resolvePreset(businessType, presetsMap);
  const lang = language === 'english' ? 'english' : 'tanglish';
  const tpls = preset.defaultTemplates?.[lang] || preset.defaultTemplates?.tanglish || {};
  return {
    dailyCheckinTemplate: tpls.daily_checkin || '',
    readyTemplate: tpls.ready_alert || '',
    expiryTemplate: tpls.expiring || '',
    pendingTemplate: tpls.pending || '',
    expiredTemplate: tpls.expired || '',
    paidTemplate: tpls.paid || ''
  };
}

function logoUrlFromPath(p) {
  return p ? `/${p.replace(/\\/g, '/').replace(/^data\//, '')}` : null;
}

function formatIstTimestamp(iso) {
  if (!iso) return '—';
  const normalized = String(iso).includes('T') ? String(iso) : `${String(iso).replace(' ', 'T')}Z`;
  const dt = new Date(normalized);
  if (Number.isNaN(dt.getTime())) return String(iso);
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  });
}

function initials(name) {
  return String(name || 'G')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
}

function ownerWhatsAppUrl(tenant) {
  const digits = String(tenant?.owner_whatsapp_number || tenant?.owner_phone || '').replace(/\D/g, '');
  if (!digits) return null;
  const phone = digits.length === 10 ? `91${digits}` : digits;
  return `https://wa.me/${phone}`;
}

function OwnerWhatsAppChatButton({ tenant, className = '' }) {
  const waUrl = ownerWhatsAppUrl(tenant);
  const label = tenant?.owner_whatsapp_number || tenant?.owner_phone;

  if (!waUrl) {
    return (
      <button
        type="button"
        disabled
        title="No owner WhatsApp number set"
        className={`inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-400 opacity-60 cursor-not-allowed ${className}`}
      >
        <MessageCircle className="w-3.5 h-3.5" /> Chat
      </button>
    );
  }

  return (
    <a
      href={waUrl}
      target="_blank"
      rel="noopener noreferrer"
      title={`Chat with ${tenant.owner_name || tenant.gym_name} on WhatsApp (${label})`}
      className={`inline-flex items-center justify-center gap-1 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 transition cursor-pointer ${className}`}
    >
      <MessageCircle className="w-3.5 h-3.5" /> Chat
    </a>
  );
}

export default function AdminDashboard({ user, onLogout, onUserUpdate }) {
  const makeEmptyForm = (presetsMap = BUSINESS_PRESETS) => ({
    businessType: 'gym',
    messageLanguage: 'tanglish',
    gymName: '',
    ownerName: '',
    ownerPhone: '',
    ownerWhatsappNumber: '',
    gymAddress: '',
    email: '',
    password: '',
    dailyReminderTime: '06:00',
    status: 'active',
    dailyReminderEnabled: true,
    dailyReportEnabled: true,
    ...buildPresetTemplateFields('gym', 'tanglish', presetsMap)
  });

  const [presetsMap, setPresetsMap] = useState(BUSINESS_PRESETS);
  const [presetList, setPresetList] = useState(BUSINESS_PRESET_LIST);
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [search, setSearch] = useState('');
  const [showTenantModal, setShowTenantModal] = useState(false);
  const [editingTenant, setEditingTenant] = useState(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileForm, setProfileForm] = useState({ name: '', email: '', newPassword: '' });
  const [resetTarget, setResetTarget] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [section, setSection] = useState('dashboard');

  const [reportData, setReportData] = useState(null);
  const [reportDate, setReportDate] = useState('');
  const [loadingReports, setLoadingReports] = useState(false);
  const [runningAllReports, setRunningAllReports] = useState(false);
  const [resendingTenantId, setResendingTenantId] = useState('');
  const [previewReport, setPreviewReport] = useState(null);

  const [form, setForm] = useState(() => makeEmptyForm(BUSINESS_PRESETS));
  const [showTemplateFields, setShowTemplateFields] = useState(false);
  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState('');
  const [removeExistingLogo, setRemoveExistingLogo] = useState(false);

  async function loadPresets() {
    try {
      const data = await api('/api/presets');
      if (data.presets) setPresetsMap(data.presets);
      if (Array.isArray(data.presetList) && data.presetList.length > 0) {
        setPresetList(data.presetList);
      }
    } catch {
      // Fallback to shared module presets
    }
  }

  async function loadTenants() {
    try {
      const data = await api('/api/admin/tenants');
      setTenants(data.tenants || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadReports(dateOverride = null) {
    setLoadingReports(true);
    try {
      const targetDate = dateOverride !== null ? dateOverride : reportDate;
      const qs = targetDate ? `?date=${encodeURIComponent(targetDate)}` : '';
      const data = await api(`/api/admin/reports${qs}`);
      setReportData(data);
      if (!targetDate && data.date) setReportDate(data.date);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoadingReports(false);
    }
  }

  useEffect(() => {
    loadPresets();
    loadTenants();
    loadReports('');
  }, []);

  async function handleResendReport(tenantId, gymName) {
    setError('');
    setNotice('');
    setResendingTenantId(tenantId);
    try {
      const res = await api(`/api/admin/reports/${tenantId}/resend`, {
        method: 'POST',
        body: reportDate ? { date: reportDate } : {}
      });
      if (res.ok) {
        setNotice(`Daily report delivered to ${gymName} (${res.report?.recipient_phone}).`);
      } else {
        setError(`Report failed for ${gymName}: ${res.delivery?.error || res.report?.error || 'Delivery error'}`);
      }
      await loadReports();
    } catch (err) {
      setError(err.message);
    } finally {
      setResendingTenantId('');
    }
  }

  async function handleRunAllReports() {
    setError('');
    setNotice('');
    setRunningAllReports(true);
    try {
      const res = await api('/api/admin/reports/run-all', {
        method: 'POST',
        body: reportDate ? { date: reportDate } : {}
      });
      const sent = (res.results || []).filter((r) => r.ok).length;
      const failed = (res.results || []).filter((r) => !r.ok && !r.skipped).length;
      setNotice(`Executed daily report batch for ${res.reportDate}: ${sent} delivered, ${failed} failed.`);
      await loadReports();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningAllReports(false);
    }
  }

  function handleSelectLogo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
    setRemoveExistingLogo(false);
  }

  function clearSelectedLogo() {
    if (logoPreview) URL.revokeObjectURL(logoPreview);
    setLogoFile(null);
    setLogoPreview('');
  }

  function openAddModal() {
    setEditingTenant(null);
    setForm(makeEmptyForm(presetsMap));
    setShowTemplateFields(true);
    clearSelectedLogo();
    setRemoveExistingLogo(false);
    setShowTenantModal(true);
  }

  function openEditModal(tenant) {
    const bType = tenant.business_type || 'gym';
    const lang = tenant.message_language === 'english' ? 'english' : 'tanglish';
    const defaults = buildPresetTemplateFields(bType, lang, presetsMap);
    setEditingTenant(tenant);
    setForm({
      businessType: bType,
      messageLanguage: lang,
      gymName: tenant.gym_name || '',
      ownerName: tenant.owner_name || '',
      ownerPhone: tenant.owner_phone || '',
      ownerWhatsappNumber: tenant.owner_whatsapp_number || '',
      gymAddress: tenant.gym_address || '',
      email: tenant.email || '',
      password: '',
      dailyReminderTime: tenant.daily_reminder_time || '06:00',
      status: tenant.status || 'active',
      dailyReminderEnabled: Boolean(tenant.daily_reminder_enabled),
      dailyReportEnabled: tenant.daily_report_enabled !== 0,
      dailyCheckinTemplate: tenant.daily_checkin_template || defaults.dailyCheckinTemplate,
      readyTemplate: tenant.ready_template || defaults.readyTemplate,
      expiryTemplate: tenant.expiry_template || tenant.reminder_template || defaults.expiryTemplate,
      pendingTemplate: tenant.pending_template || defaults.pendingTemplate,
      expiredTemplate: tenant.expired_template || defaults.expiredTemplate,
      paidTemplate: tenant.paid_template || defaults.paidTemplate
    });
    setShowTemplateFields(false);
    clearSelectedLogo();
    setRemoveExistingLogo(false);
    setShowTenantModal(true);
  }

  function handleFormBusinessTypeChange(nextType) {
    if (!editingTenant) {
      setForm((prev) => ({
        ...prev,
        businessType: nextType,
        ...buildPresetTemplateFields(nextType, prev.messageLanguage, presetsMap)
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        businessType: nextType,
        ...buildPresetTemplateFields(nextType, prev.messageLanguage, presetsMap)
      }));
    }
  }

  function handleFormLanguageChange(nextLang) {
    setForm((prev) => ({
      ...prev,
      messageLanguage: nextLang,
      ...buildPresetTemplateFields(prev.businessType, nextLang, presetsMap)
    }));
  }

  function handleApplyPresetTemplates() {
    setForm((prev) => ({
      ...prev,
      ...buildPresetTemplateFields(prev.businessType, prev.messageLanguage, presetsMap)
    }));
  }

  function closeTenantModal() {
    setShowTenantModal(false);
    setEditingTenant(null);
    clearSelectedLogo();
    setRemoveExistingLogo(false);
  }

  async function handleUploadExistingLogo(tenantId, e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await api(`/api/admin/tenants/${tenantId}/logo`, { method: 'POST', body: fd });
      setNotice('Updated gym logo.');
      await loadTenants();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveTenant(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (editingTenant) {
        let body;
        if (logoFile) {
          const fd = new FormData();
          fd.append('businessType', form.businessType);
          fd.append('messageLanguage', form.messageLanguage);
          fd.append('gymName', form.gymName);
          fd.append('ownerName', form.ownerName);
          fd.append('ownerPhone', form.ownerPhone);
          fd.append('ownerWhatsappNumber', form.ownerWhatsappNumber);
          fd.append('gymAddress', form.gymAddress);
          fd.append('email', form.email);
          fd.append('dailyReminderTime', form.dailyReminderTime);
          fd.append('status', form.status);
          fd.append('dailyReminderEnabled', String(form.dailyReminderEnabled));
          fd.append('dailyReportEnabled', String(form.dailyReportEnabled));
          fd.append('dailyCheckinTemplate', form.dailyCheckinTemplate);
          fd.append('readyTemplate', form.readyTemplate);
          fd.append('expiryTemplate', form.expiryTemplate);
          fd.append('pendingTemplate', form.pendingTemplate);
          fd.append('expiredTemplate', form.expiredTemplate);
          fd.append('paidTemplate', form.paidTemplate);
          if (form.password) fd.append('newPassword', form.password);
          fd.append('logo', logoFile);
          body = fd;
        } else {
          body = {
            businessType: form.businessType,
            messageLanguage: form.messageLanguage,
            gymName: form.gymName,
            ownerName: form.ownerName,
            ownerPhone: form.ownerPhone,
            ownerWhatsappNumber: form.ownerWhatsappNumber,
            gymAddress: form.gymAddress,
            email: form.email,
            dailyReminderTime: form.dailyReminderTime,
            status: form.status,
            dailyReminderEnabled: form.dailyReminderEnabled,
            dailyReportEnabled: form.dailyReportEnabled,
            dailyCheckinTemplate: form.dailyCheckinTemplate,
            readyTemplate: form.readyTemplate,
            expiryTemplate: form.expiryTemplate,
            pendingTemplate: form.pendingTemplate,
            expiredTemplate: form.expiredTemplate,
            paidTemplate: form.paidTemplate,
            ...(form.password ? { newPassword: form.password } : {}),
            ...(removeExistingLogo ? { removeLogo: true } : {})
          };
        }
        await api(`/api/admin/tenants/${editingTenant.id}`, { method: 'PATCH', body });
        setNotice(`Updated "${form.gymName}".`);
      } else {
        let body;
        if (logoFile) {
          const fd = new FormData();
          fd.append('businessType', form.businessType);
          fd.append('messageLanguage', form.messageLanguage);
          fd.append('gymName', form.gymName);
          fd.append('ownerName', form.ownerName);
          fd.append('ownerPhone', form.ownerPhone);
          fd.append('ownerWhatsappNumber', form.ownerWhatsappNumber);
          fd.append('gymAddress', form.gymAddress);
          fd.append('email', form.email);
          fd.append('password', form.password);
          fd.append('dailyReminderTime', form.dailyReminderTime);
          fd.append('dailyReportEnabled', String(form.dailyReportEnabled));
          fd.append('dailyCheckinTemplate', form.dailyCheckinTemplate);
          fd.append('readyTemplate', form.readyTemplate);
          fd.append('expiryTemplate', form.expiryTemplate);
          fd.append('pendingTemplate', form.pendingTemplate);
          fd.append('expiredTemplate', form.expiredTemplate);
          fd.append('paidTemplate', form.paidTemplate);
          fd.append('logo', logoFile);
          body = fd;
        } else {
          body = form;
        }
        await api('/api/admin/tenants', { method: 'POST', body });
        setNotice(`Shop "${form.gymName}" created. Owner login: ${form.email}`);
      }
      setForm(makeEmptyForm(presetsMap));
      closeTenantModal();
      await Promise.all([loadTenants(), loadReports()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function toggleStatus(tenant) {
    const next = tenant.status === 'active' ? 'suspended' : 'active';
    try {
      await api(`/api/admin/tenants/${tenant.id}`, {
        method: 'PATCH',
        body: { status: next }
      });
      await loadTenants();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleResetPassword(e) {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api(`/api/admin/tenants/${resetTarget.id}`, {
        method: 'PATCH',
        body: { newPassword }
      });
      setNotice(`Password updated for ${resetTarget.gym_name}.`);
      setResetTarget(null);
      setNewPassword('');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(tenant) {
    if (!window.confirm(`Delete "${tenant.gym_name}" and all its clients and logs?`)) return;
    try {
      await api(`/api/admin/tenants/${tenant.id}`, { method: 'DELETE' });
      setNotice(`Deleted "${tenant.gym_name}".`);
      await loadTenants();
    } catch (err) {
      setError(err.message);
    }
  }

  function openProfileModal() {
    setProfileForm({
      name: user.name || 'Super Admin',
      email: user.email || '',
      newPassword: ''
    });
    setShowProfileModal(true);
  }

  async function handleSaveProfile(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const data = await api('/api/admin/profile', {
        method: 'PATCH',
        body: {
          name: profileForm.name,
          email: profileForm.email,
          ...(profileForm.newPassword ? { newPassword: profileForm.newPassword } : {})
        }
      });
      onUserUpdate?.(data.user, data.token);
      setNotice('Super Admin profile updated.');
      setShowProfileModal(false);
    } catch (err) {
      setError(err.message);
    }
  }

  const filteredTenants = tenants.filter((t) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const preset = resolvePreset(t.business_type, presetsMap);
    return (
      t.gym_name.toLowerCase().includes(q) ||
      t.owner_name.toLowerCase().includes(q) ||
      t.email.toLowerCase().includes(q) ||
      t.owner_phone.includes(q) ||
      preset.key.toLowerCase().includes(q) ||
      preset.label.toLowerCase().includes(q)
    );
  });

  const savedEditingLogoUrl =
    editingTenant && !removeExistingLogo ? logoUrlFromPath(editingTenant.logo_path) : '';
  const activeLogoPreview = logoPreview || savedEditingLogoUrl;

  const totalClients = tenants.reduce((acc, t) => acc + (t.client_count || 0), 0);
  const connectedWa = tenants.filter((t) => t.liveWa?.status === 'connected').length;
  const activeGyms = tenants.filter((t) => t.status === 'active').length;
  const inactiveGyms = tenants.length - activeGyms;
  const totalSent = tenants.reduce((acc, t) => acc + (t.sent_count || 0), 0);

  return (
    <div className="min-h-screen flex bg-[#F4F6FB]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 bg-black text-neutral-300 flex-col justify-between shrink-0 border-r border-neutral-800">
        <div>
          <div className="h-16 px-4 flex items-center gap-3 border-b border-neutral-800">
            <img
              src="/royaal-logo.jpg"
              alt="Royaal Tech"
              className="w-10 h-10 rounded-lg object-cover border border-neutral-800 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-semibold text-sm text-white leading-tight truncate">
                Royaal Tech
              </div>
              <div className="text-[11px] text-neutral-400 truncate">Multi-Business WhatsApp</div>
            </div>
          </div>

          <nav className="p-3.5 space-y-1.5">
            <button
              onClick={() => setSection('dashboard')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                section === 'dashboard'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
              }`}
            >
              <LayoutDashboard className="w-4 h-4" />
              Dashboard
            </button>
            <button
              onClick={() => setSection('gyms')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                section === 'gyms'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
              }`}
            >
              <Building2 className="w-4 h-4" />
              Shop Management
            </button>
            <button
              onClick={() => {
                setSection('reports');
                loadReports();
              }}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                section === 'reports'
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              Daily Reports
            </button>
          </nav>
        </div>

        <div className="p-4 space-y-3 border-t border-neutral-800">
          <div className="rounded-xl bg-neutral-900 border border-neutral-800 p-3.5 space-y-2">
            <div className="text-xs font-semibold text-white">Multi-Tenant Console</div>
            <div className="text-[11px] text-neutral-400 leading-relaxed">
              {connectedWa}/{tenants.length} WhatsApp sessions active · {totalSent} msgs sent
            </div>
          </div>
          <div className="flex items-center justify-between px-1">
            <span className="text-xs font-mono text-neutral-400 truncate">{user.email}</span>
            <button
              onClick={onLogout}
              title="Sign out"
              className="text-neutral-400 hover:text-white p-1 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Top Bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-10">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <img
              src="/royaal-logo.jpg"
              alt="Royaal Tech"
              className="md:hidden w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
            />
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder="Search shops, business types, owners..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm focus:outline-none focus:border-indigo-500 focus:bg-white"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <button
              onClick={openAddModal}
              className="md:hidden inline-flex items-center gap-1.5 bg-indigo-600 text-white text-xs font-medium px-3 py-2 rounded-xl cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Shop
            </button>
            <button
              type="button"
              onClick={openProfileModal}
              title="Edit Super Admin profile"
              className="md:hidden w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-semibold text-xs flex items-center justify-center shrink-0 cursor-pointer"
            >
              {initials(user.name || 'Super Admin')}
            </button>
            <button
              type="button"
              onClick={openProfileModal}
              title="Edit Super Admin profile"
              className="hidden md:flex items-center gap-2.5 pl-3 border-l border-slate-200 hover:bg-slate-50 rounded-xl pr-2 py-1 transition cursor-pointer group"
            >
              <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-700 font-semibold text-xs flex items-center justify-center">
                {initials(user.name || 'Super Admin')}
              </div>
              <div className="text-left">
                <div className="text-xs font-semibold text-slate-900 leading-tight">
                  {user.name || 'Super Admin'}
                </div>
                <div className="text-[11px] font-mono text-slate-500">{user.email}</div>
              </div>
              <Pencil className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-600 ml-1" />
            </button>
          </div>
        </header>

        <main className="p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5">
          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-medium text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-medium text-emerald-800">
              {notice}
            </div>
          )}

          {/* Desktop Hero Row */}
          {section === 'dashboard' && (
            <div className="hidden md:block space-y-4">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                  Welcome Back, {user.name || 'Super Admin'}
                </h1>
                <p className="text-sm text-slate-500 mt-0.5">
                  Here is your live multi-business WhatsApp Web SaaS overview.
                </p>
              </div>

              <div className="grid grid-cols-4 gap-3.5">
                <DesktopKpi
                  label="Total Shops"
                  value={tenants.length}
                  icon={<Building2 className="w-5 h-5 text-indigo-600" />}
                  bg="bg-indigo-50/80 border-indigo-100"
                  iconBg="bg-indigo-100"
                />
                <DesktopKpi
                  label="Active Shops"
                  value={activeGyms}
                  icon={<PlayCircle className="w-5 h-5 text-emerald-600" />}
                  bg="bg-emerald-50/70 border-emerald-100"
                  iconBg="bg-emerald-100"
                />
                <DesktopKpi
                  label="Total Records"
                  value={totalClients}
                  icon={<Users className="w-5 h-5 text-sky-600" />}
                  bg="bg-sky-50/70 border-sky-100"
                  iconBg="bg-sky-100"
                />
                <DesktopKpi
                  label="Suspended"
                  value={inactiveGyms}
                  icon={<PauseCircle className="w-5 h-5 text-amber-600" />}
                  bg="bg-amber-50/70 border-amber-100"
                  iconBg="bg-amber-100"
                />
              </div>
            </div>
          )}

          {/* Mobile 2x2 KPI Cards */}
          <div className={`grid grid-cols-2 gap-3 md:hidden ${section === 'gyms' || section === 'reports' ? 'hidden' : ''}`}>
            <MobileKpi
              label="Total Shops"
              value={tenants.length}
              icon={<Building2 className="w-4 h-4 text-indigo-600" />}
              tint="bg-indigo-50"
            />
            <MobileKpi
              label="Active Shops"
              value={activeGyms}
              icon={<PlayCircle className="w-4 h-4 text-emerald-700" />}
              tint="bg-emerald-50"
            />
            <MobileKpi
              label="Total Records"
              value={totalClients}
              icon={<Users className="w-4 h-4 text-amber-700" />}
              tint="bg-amber-50"
            />
            <MobileKpi
              label="WA Linked"
              value={connectedWa}
              icon={<Wifi className="w-4 h-4 text-emerald-700" />}
              tint="bg-emerald-50"
            />
          </div>

          {/* Mobile Card Directory */}
          <div className={`md:hidden space-y-3 ${section === 'reports' ? 'hidden' : ''}`}>
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Shop Tenants ({filteredTenants.length})
              </h2>
              <button
                onClick={() => setSection(section === 'gyms' ? 'dashboard' : 'gyms')}
                className="text-xs font-medium text-indigo-600"
              >
                {section === 'gyms' ? 'Show Stats' : 'View All'}
              </button>
            </div>

            {loading ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                Loading...
              </div>
            ) : filteredTenants.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                <p className="text-sm text-slate-600">No shop tenants found.</p>
                <button
                  onClick={openAddModal}
                  className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-medium cursor-pointer"
                >
                  + Add Shop Tenant
                </button>
              </div>
            ) : (
              filteredTenants.map((t) => {
                const preset = resolvePreset(t.business_type, presetsMap);
                return (
                  <div
                    key={t.id}
                    className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3"
                  >
                    <div className="flex items-center gap-3">
                      <label className="relative cursor-pointer shrink-0" title="Change shop logo">
                        {t.logo_path ? (
                          <img
                            src={logoUrlFromPath(t.logo_path)}
                            alt={t.gym_name}
                            className="w-10 h-10 rounded-full object-cover border border-slate-200"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded-full bg-indigo-600 text-white font-semibold text-xs flex items-center justify-center">
                            {initials(t.gym_name)}
                          </div>
                        )}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleUploadExistingLogo(t.id, e)}
                          className="hidden"
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="font-semibold text-sm text-slate-900 truncate">
                            {t.gym_name}
                          </h3>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded-full shrink-0 ${
                              t.status === 'active'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-red-50 text-red-600'
                            }`}
                          >
                            {t.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <BusinessTypeBadge businessType={t.business_type} presetsMap={presetsMap} />
                          <WhatsAppStatusBadge liveWa={t.liveWa} />
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-1">
                          {t.owner_name} · {t.email}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                      <div>
                        <span className="text-slate-400 block">Owner WA</span>
                        <span className="font-mono text-slate-700 truncate block">
                          {t.owner_whatsapp_number || 'Not set'}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">{preset.recordPlural}</span>
                        <span className="font-semibold tabular-nums text-slate-900">
                          {t.client_count}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block">Daily / 10 PM</span>
                        <span className="font-mono text-slate-700">
                          {t.daily_reminder_enabled ? t.daily_reminder_time : 'Off'} ·{' '}
                          {t.daily_report_enabled !== 0 ? 'On' : 'Off'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <OwnerWhatsAppChatButton tenant={t} />
                      <button
                        onClick={() => openEditModal(t)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        onClick={() => toggleStatus(t)}
                        className="flex-1 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                      >
                        {t.status === 'active' ? 'Suspend' : 'Activate'}
                      </button>
                      <button
                        onClick={() => setResetTarget(t)}
                        className="flex-1 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700"
                      >
                        Reset Key
                      </button>
                      <button
                        onClick={() => handleDelete(t)}
                        className="px-3 py-1.5 rounded-lg border border-red-200 text-red-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Main Table */}
          {section !== 'reports' && (
            <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Shop Tenants ({filteredTenants.length})
                  </h2>
                  <p className="text-xs text-slate-500">
                    Manage shop business presets, WhatsApp Web sessions, and reminder schedules.
                  </p>
                </div>
                <button
                  onClick={openAddModal}
                  className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-3.5 py-2 rounded-xl cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Shop Tenant
                </button>
              </div>

              {loading ? (
                <div className="p-10 text-center text-xs text-slate-500">Loading...</div>
              ) : filteredTenants.length === 0 ? (
                <div className="p-12 text-center space-y-3">
                  <p className="text-sm text-slate-600">No shop tenants match your search.</p>
                  <button
                    onClick={openAddModal}
                    className="inline-flex items-center gap-1.5 bg-indigo-600 text-white text-xs font-semibold px-4 py-2 rounded-xl cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Shop Tenant
                  </button>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-5 py-3">Shop &amp; Preset</th>
                        <th className="px-5 py-3">Owner &amp; Login</th>
                        <th className="px-5 py-3">WhatsApp Web</th>
                        <th className="px-5 py-3">Records</th>
                        <th className="px-5 py-3">Status</th>
                        <th className="px-5 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTenants.map((t) => {
                        const preset = resolvePreset(t.business_type, presetsMap);
                        return (
                          <tr key={t.id} className="hover:bg-slate-50/70">
                            <td className="px-5 py-3.5">
                              <div className="flex items-center gap-3">
                                <label
                                  className="relative group cursor-pointer shrink-0"
                                  title="Click to upload/change shop logo"
                                >
                                  {t.logo_path ? (
                                    <img
                                      src={logoUrlFromPath(t.logo_path)}
                                      alt={t.gym_name}
                                      className="w-9 h-9 rounded-lg object-cover border border-slate-200"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg bg-slate-900 text-white text-xs font-semibold flex items-center justify-center">
                                      {initials(t.gym_name)}
                                    </div>
                                  )}
                                  <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-white border border-slate-200 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                    <Camera className="w-2.5 h-2.5 text-slate-600" />
                                  </span>
                                  <input
                                    type="file"
                                    accept="image/*"
                                    onChange={(e) => handleUploadExistingLogo(t.id, e)}
                                    className="hidden"
                                  />
                                </label>
                                <div>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-semibold text-slate-900">{t.gym_name}</span>
                                    <BusinessTypeBadge
                                      businessType={t.business_type}
                                      presetsMap={presetsMap}
                                    />
                                  </div>
                                  <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                                    {t.daily_reminder_enabled ? `${t.daily_reminder_time} IST` : 'Paused'}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3.5">
                              <div className="text-xs font-medium text-slate-800">{t.owner_name}</div>
                              <div className="text-xs font-mono text-slate-500">{t.email}</div>
                              <div className="text-[11px] font-mono text-slate-400">
                                Report WA: {t.owner_whatsapp_number || 'Not set'}
                              </div>
                            </td>
                            <td className="px-5 py-3.5 whitespace-nowrap">
                              <WhatsAppStatusBadge liveWa={t.liveWa} />
                            </td>
                            <td className="px-5 py-3.5 text-xs tabular-nums text-slate-700 whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{t.client_count}</span>{' '}
                              <span className="text-slate-500">{preset.recordPlural.toLowerCase()}</span>
                              {t.pending_count > 0 && (
                                <span className="ml-1.5 text-amber-700">
                                  ({t.pending_count} due)
                                </span>
                              )}
                            </td>
                            <td className="px-5 py-3.5">
                              <span
                                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                                  t.status === 'active'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : 'bg-red-50 text-red-600'
                                }`}
                              >
                                {t.status}
                              </span>
                            </td>
                            <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                              <OwnerWhatsAppChatButton tenant={t} />
                              <button
                                onClick={() => openEditModal(t)}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" /> Edit
                              </button>
                              <button
                                onClick={() => toggleStatus(t)}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                {t.status === 'active' ? (
                                  <>
                                    <PauseCircle className="w-3.5 h-3.5" /> Suspend
                                  </>
                                ) : (
                                  <>
                                    <PlayCircle className="w-3.5 h-3.5" /> Activate
                                  </>
                                )}
                              </button>
                              <button
                                onClick={() => setResetTarget(t)}
                                className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                              >
                                <KeyRound className="w-3.5 h-3.5" /> Key
                              </button>
                              <button
                                onClick={() => handleDelete(t)}
                                className="inline-flex items-center text-xs p-1.5 rounded-lg border border-slate-200 hover:bg-red-50 hover:border-red-200 text-slate-500 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Daily Reports Management Section */}
          {section === 'reports' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                    Daily Reports Management
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                    Automated 10:00 PM IST daily shop performance summaries sent exclusively via WhatsApp Web.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="date"
                    value={reportDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setReportDate(nextDate);
                      loadReports(nextDate);
                    }}
                    className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-mono text-slate-700"
                  />
                  <button
                    type="button"
                    disabled={runningAllReports}
                    onClick={handleRunAllReports}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {runningAllReports ? 'Running...' : 'Run All Due Now'}
                  </button>
                </div>
              </div>

              {/* Summary KPIs */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <DesktopKpi
                  label="Generated Today"
                  value={`${reportData?.summary?.totalReportsToday ?? 0} / ${reportData?.summary?.totalGyms ?? tenants.length}`}
                  icon={<BarChart3 className="w-5 h-5 text-indigo-600" />}
                  bg="bg-indigo-50/80 border-indigo-100"
                  iconBg="bg-indigo-100"
                />
                <DesktopKpi
                  label="Delivered"
                  value={reportData?.summary?.deliveredCount ?? 0}
                  icon={<CheckCircle2 className="w-5 h-5 text-emerald-600" />}
                  bg="bg-emerald-50/70 border-emerald-100"
                  iconBg="bg-emerald-100"
                />
                <DesktopKpi
                  label="Failed"
                  value={reportData?.summary?.failedCount ?? 0}
                  icon={<AlertCircle className="w-5 h-5 text-red-600" />}
                  bg="bg-red-50/70 border-red-100"
                  iconBg="bg-red-100"
                />
                <div className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5 text-slate-700" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-600">Last Report Time</div>
                    <div className="text-xs font-semibold text-slate-900 mt-1 truncate">
                      {formatIstTimestamp(reportData?.summary?.lastGeneratedAt)}
                    </div>
                  </div>
                </div>
              </div>

              {/* Gym-Wise Report Status Table */}
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xs">
                <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Shop-Wise Delivery Status ({reportData?.date || reportDate || 'Today'})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Each shop owner receives only their isolated business metrics at 10:00 PM IST via WhatsApp Web.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => loadReports()}
                    className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingReports ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                {!reportData?.gymStatuses?.length ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    No gym tenants found.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-200">
                        <tr>
                          <th className="px-5 py-3">Shop</th>
                          <th className="px-5 py-3">Owner WhatsApp</th>
                          <th className="px-5 py-3">Metrics Summary</th>
                          <th className="px-5 py-3">Delivery Status</th>
                          <th className="px-5 py-3">Generated At (IST)</th>
                          <th className="px-5 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {reportData.gymStatuses.map((g) => {
                          const rep = g.report;
                          const sendingThis = resendingTenantId === g.tenantId;
                          const preset = resolvePreset(g.businessType, presetsMap);
                          return (
                            <tr key={g.tenantId} className="hover:bg-slate-50/70">
                              <td className="px-5 py-3.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-semibold text-slate-900 text-xs sm:text-sm">
                                    {g.gymName}
                                  </span>
                                  <BusinessTypeBadge
                                    businessType={g.businessType}
                                    presetsMap={presetsMap}
                                  />
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {g.ownerName} · {g.dailyReportEnabled ? 'Auto 10 PM On' : 'Auto Off'}
                                </div>
                              </td>
                              <td className="px-5 py-3.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                                {g.ownerWhatsappNumber || (
                                  <span className="text-amber-700 font-sans font-medium">Not set</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-xs text-slate-600">
                                {rep ? (
                                  <div className="space-y-0.5 tabular-nums">
                                    <div>
                                      {preset.recordPlural}: <strong className="text-slate-900">{rep.total_members}</strong> · Paid Today:{' '}
                                      <strong className="text-emerald-700">{rep.paid_today}</strong> · Pending:{' '}
                                      <strong className="text-amber-700">{rep.pending_payments}</strong>
                                    </div>
                                    <div className="text-[11px] text-slate-500">
                                      Collection: ₹{Number(rep.todays_collection || 0).toLocaleString('en-IN')} · {preset.ui?.dueSoonBadge || 'Due Soon'} 7d:{' '}
                                      {rep.expiring_memberships} · {preset.ui?.overdueBadge || 'Overdue'}: {rep.expired_memberships}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-slate-400">Not generated for this date</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5">
                                {rep ? (
                                  <div className="space-y-1">
                                    <span
                                      className={`inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full ${
                                        rep.status === 'sent'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-red-50 text-red-600'
                                      }`}
                                    >
                                      {rep.status === 'sent' ? 'Delivered' : 'Failed'}
                                      {rep.attempts > 1 ? ` (${rep.attempts}x)` : ''}
                                    </span>
                                    {rep.error && (
                                      <div className="text-[11px] text-red-600 max-w-xs">{rep.error}</div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-xs px-2.5 py-1 rounded-full bg-slate-100 text-slate-600">
                                    Pending 10:00 PM IST
                                  </span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                                {rep ? formatIstTimestamp(rep.generated_at) : '—'}
                              </td>
                              <td className="px-5 py-3.5 text-right space-x-1.5 whitespace-nowrap">
                                {rep && (
                                  <button
                                    type="button"
                                    onClick={() => setPreviewReport({ ...rep, gymName: g.gymName })}
                                    className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" /> View
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={sendingThis}
                                  onClick={() => handleResendReport(g.tenantId, g.gymName)}
                                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-medium cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  {sendingThis ? 'Sending...' : rep ? 'Resend' : 'Send Now'}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 grid grid-cols-5 h-16 z-30">
        <button
          onClick={() => setSection('dashboard')}
          className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
            section === 'dashboard' ? 'text-indigo-600' : 'text-slate-400'
          }`}
        >
          <LayoutDashboard className="w-4 h-4" />
          Dashboard
        </button>
        <button
          onClick={() => setSection('gyms')}
          className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
            section === 'gyms' ? 'text-indigo-600' : 'text-slate-400'
          }`}
        >
          <Building2 className="w-4 h-4" />
          Shops
        </button>
        <button
          onClick={() => {
            setSection('reports');
            loadReports();
          }}
          className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium ${
            section === 'reports' ? 'text-indigo-600' : 'text-slate-400'
          }`}
        >
          <BarChart3 className="w-4 h-4" />
          Reports
        </button>
        <button
          onClick={openAddModal}
          className="flex flex-col items-center justify-center gap-1 text-[10px] font-medium text-slate-500"
        >
          <Plus className="w-4 h-4" />
          Add Shop
        </button>
        <button
          onClick={onLogout}
          className="flex flex-col items-center justify-center gap-1 text-[10px] font-medium text-slate-400"
        >
          <LogOut className="w-4 h-4" />
          Sign out
        </button>
      </nav>

      {showTenantModal && (
        <Modal
          maxWidth="max-w-xl"
          title={editingTenant ? `Edit Shop Tenant — ${editingTenant.gym_name}` : 'Add Shop Tenant'}
          subtitle={
            editingTenant
              ? 'Update business type, shop details, WhatsApp templates, or owner login.'
              : 'Creates an isolated shop workspace with its own business preset & WhatsApp Web session.'
          }
          onClose={closeTenantModal}
        >
          <form onSubmit={handleSaveTenant} className="space-y-3">
            <div className="flex flex-col items-center pb-1">
              <label className="relative cursor-pointer group">
                {activeLogoPreview ? (
                  <img
                    src={activeLogoPreview}
                    alt="Shop logo preview"
                    className="w-20 h-20 rounded-full object-cover border-2 border-indigo-200"
                  />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-indigo-50 border-2 border-dashed border-indigo-200 flex flex-col items-center justify-center text-indigo-600 group-hover:bg-indigo-100 transition">
                    <Camera className="w-5 h-5" />
                    <span className="text-[10px] font-medium mt-0.5">Shop Logo</span>
                  </div>
                )}
                <span className="absolute bottom-0 right-0 w-6 h-6 rounded-full bg-indigo-600 text-white flex items-center justify-center border-2 border-white shadow-xs">
                  <Plus className="w-3.5 h-3.5" />
                </span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleSelectLogo}
                  className="hidden"
                />
              </label>
              <div className="flex items-center gap-2 mt-1.5">
                <span className="text-[11px] text-slate-400">
                  {logoFile
                    ? logoFile.name
                    : removeExistingLogo
                      ? 'Logo will be removed on save'
                      : savedEditingLogoUrl
                        ? 'Current logo (click to replace)'
                        : 'Optional PNG / JPG / WEBP'}
                </span>
                {logoFile ? (
                  <button
                    type="button"
                    onClick={clearSelectedLogo}
                    className="text-[11px] text-red-600 underline cursor-pointer"
                  >
                    Remove
                  </button>
                ) : savedEditingLogoUrl ? (
                  <button
                    type="button"
                    onClick={() => setRemoveExistingLogo(true)}
                    className="text-[11px] text-red-600 underline cursor-pointer"
                  >
                    Remove
                  </button>
                ) : editingTenant?.logo_path && removeExistingLogo ? (
                  <button
                    type="button"
                    onClick={() => setRemoveExistingLogo(false)}
                    className="text-[11px] text-indigo-600 underline cursor-pointer"
                  >
                    Undo
                  </button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Type Preset
                </label>
                <select
                  aria-label="Business Type"
                  value={form.businessType}
                  onChange={(e) => handleFormBusinessTypeChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-indigo-600"
                >
                  {presetList.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Default Template Language
                </label>
                <select
                  aria-label="Default Template Language"
                  value={form.messageLanguage}
                  onChange={(e) => handleFormLanguageChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-indigo-600"
                >
                  <option value="tanglish">Tanglish</option>
                  <option value="english">English</option>
                </select>
              </div>
            </div>

            <Field label="Shop / Business Name" value={form.gymName} onChange={(v) => setForm({ ...form, gymName: v })} placeholder="e.g. Royal Tailors / IronWorks" required />
            <Field label="Owner Name" value={form.ownerName} onChange={(v) => setForm({ ...form, ownerName: v })} placeholder="Karthik Raja" required />
            <Field label="Owner Mobile Number (91...)" type="tel" value={form.ownerPhone} onChange={(v) => setForm({ ...form, ownerPhone: v })} placeholder="e.g. 919876543210" required />
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">
                  Owner WhatsApp Number (for 10 PM Daily Report)
                </label>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, ownerWhatsappNumber: form.ownerPhone })}
                  className="text-[11px] text-indigo-600 hover:underline cursor-pointer"
                >
                  Same as mobile
                </button>
              </div>
              <input
                type="tel"
                required
                value={form.ownerWhatsappNumber}
                onChange={(e) => setForm({ ...form, ownerWhatsappNumber: e.target.value })}
                placeholder="e.g. 919876543210"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600"
              />
            </div>
            <Field label="Shop Address" value={form.gymAddress} onChange={(v) => setForm({ ...form, gymAddress: v })} placeholder="12 MG Road, Chennai" />
            <Field label="Login Email" type="email" value={form.email} onChange={(v) => setForm({ ...form, email: v })} placeholder="owner@shop.in" required />
            <Field
              label={editingTenant ? 'New Password (optional, min 6 chars)' : 'Password (min 6 chars)'}
              type="password"
              value={form.password}
              onChange={(v) => setForm({ ...form, password: v })}
              placeholder={editingTenant ? 'Leave blank to keep current password' : ''}
              required={!editingTenant}
            />
            <Field label="Daily Reminder Time (IST)" type="time" value={form.dailyReminderTime} onChange={(v) => setForm({ ...form, dailyReminderTime: v })} />

            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-800">
                    Preset WhatsApp Templates ({resolvePreset(form.businessType, presetsMap).label} ·{' '}
                    <span className="capitalize">{form.messageLanguage}</span>)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Auto-filled from preset. Customize per shop or leave defaults.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleApplyPresetTemplates}
                    className="text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                  >
                    Reset defaults
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowTemplateFields((v) => !v)}
                    className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 cursor-pointer"
                  >
                    {showTemplateFields ? 'Hide' : 'Customize'}
                  </button>
                </div>
              </div>

              {showTemplateFields && (
                <div className="space-y-2.5 pt-1">
                  <TemplateTextarea
                    label="Daily Check-In / Status Update"
                    value={form.dailyCheckinTemplate}
                    onChange={(v) => setForm({ ...form, dailyCheckinTemplate: v })}
                  />
                  <TemplateTextarea
                    label="Stage / Ready Alert"
                    value={form.readyTemplate}
                    onChange={(v) => setForm({ ...form, readyTemplate: v })}
                  />
                  <TemplateTextarea
                    label="Upcoming Due / Expiry"
                    value={form.expiryTemplate}
                    onChange={(v) => setForm({ ...form, expiryTemplate: v })}
                  />
                  <TemplateTextarea
                    label="Pending Fee / Balance"
                    value={form.pendingTemplate}
                    onChange={(v) => setForm({ ...form, pendingTemplate: v })}
                  />
                  <TemplateTextarea
                    label="Overdue / Expired"
                    value={form.expiredTemplate}
                    onChange={(v) => setForm({ ...form, expiredTemplate: v })}
                  />
                  <TemplateTextarea
                    label="Paid Receipt Confirmation"
                    value={form.paidTemplate}
                    onChange={(v) => setForm({ ...form, paidTemplate: v })}
                  />
                </div>
              )}
            </div>

            {editingTenant && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Account Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:border-indigo-600"
                  >
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                  </select>
                </div>
                <div className="flex flex-col justify-end gap-2 pb-1">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.dailyReminderEnabled}
                      onChange={(e) => setForm({ ...form, dailyReminderEnabled: e.target.checked })}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Daily Reminder On
                  </label>
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.dailyReportEnabled}
                      onChange={(e) => setForm({ ...form, dailyReportEnabled: e.target.checked })}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    Daily 10 PM Report On
                  </label>
                </div>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-3">
              <button type="button" onClick={closeTenantModal} className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer">
                {editingTenant ? 'Save Changes' : 'Create Shop Tenant'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {previewReport && (
        <Modal
          title={`Daily Report — ${previewReport.gymName || ''}`}
          subtitle={`Report Date: ${previewReport.report_date} · Recipient: ${previewReport.recipient_phone || 'Not set'}`}
          onClose={() => setPreviewReport(null)}
        >
          <div className="space-y-3">
            <pre className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
              {previewReport.message_body}
            </pre>
            <div className="text-[11px] text-slate-500 space-y-0.5">
              <div>
                Status: <strong>{previewReport.status}</strong> · Delivery: <strong>WhatsApp Web</strong> · Attempts:{' '}
                <strong>{previewReport.attempts}</strong>
              </div>
              {previewReport.error && <div className="text-red-600">Error: {previewReport.error}</div>}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setPreviewReport(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showProfileModal && (
        <Modal
          title="Edit Super Admin Profile"
          subtitle="Update your admin display name, login email, or password."
          onClose={() => setShowProfileModal(false)}
        >
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <Field
              label="Display Name"
              value={profileForm.name}
              onChange={(v) => setProfileForm({ ...profileForm, name: v })}
              placeholder="Super Admin"
              required
            />
            <Field
              label="Login Email"
              type="email"
              value={profileForm.email}
              onChange={(v) => setProfileForm({ ...profileForm, email: v })}
              placeholder="admin@gymsaas.local"
              required
            />
            <Field
              label="New Password (optional, min 6 chars)"
              type="password"
              value={profileForm.newPassword}
              onChange={(v) => setProfileForm({ ...profileForm, newPassword: v })}
              placeholder="Leave blank to keep current password"
            />
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </Modal>
      )}

      {resetTarget && (
        <Modal
          title={`Reset Password — ${resetTarget.gym_name}`}
          subtitle={resetTarget.email}
          onClose={() => {
            setResetTarget(null);
            setNewPassword('');
          }}
        >
          <form onSubmit={handleResetPassword} className="space-y-3">
            <Field label="New Password (min 6 chars)" type="password" value={newPassword} onChange={setNewPassword} required />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResetTarget(null);
                  setNewPassword('');
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-xl border border-slate-200 text-slate-600 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 text-white cursor-pointer">
                Save Password
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function DesktopKpi({ label, value, icon, bg, iconBg }) {
  return (
    <div className={`rounded-2xl border p-4 flex items-center gap-3 ${bg}`}>
      <div className={`w-10 h-10 rounded-xl ${iconBg} flex items-center justify-center shrink-0`}>
        {icon}
      </div>
      <div>
        <div className="text-xs font-medium text-slate-600">{label}</div>
        <div className="text-2xl font-bold tabular-nums text-slate-900 leading-tight mt-0.5">
          {value}
        </div>
      </div>
    </div>
  );
}

function MobileKpi({ label, value, icon, tint }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
      <div className={`w-8 h-8 rounded-lg ${tint} flex items-center justify-center`}>{icon}</div>
      <div className="text-xl font-bold tabular-nums text-slate-900">{value}</div>
      <div className="text-[11px] font-medium text-slate-500">{label}</div>
    </div>
  );
}

function Modal({ title, subtitle, onClose, children, maxWidth = 'max-w-md' }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50" onClick={onClose}>
      <div className={`bg-white rounded-t-2xl sm:rounded-2xl ${maxWidth} w-full p-6 border border-slate-200 shadow-lg max-h-[90vh] overflow-y-auto`} onClick={(e) => e.stopPropagation()}>
        <h3 className="text-base font-semibold text-slate-900">{title}</h3>
        {subtitle && <p className="text-xs text-slate-500 mt-0.5 mb-4">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function TemplateTextarea({ label, value, onChange }) {
  return (
    <div>
      <label className="block text-[11px] font-medium text-slate-600 mb-1">{label}</label>
      <textarea
        rows={2}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 focus:outline-none focus:border-indigo-600"
      />
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', placeholder = '', required = false }) {
  return (
    <div>
      <label className="block text-xs font-medium text-slate-700 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-indigo-600"
      />
    </div>
  );
}
