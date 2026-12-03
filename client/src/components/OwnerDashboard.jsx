import React, { useEffect, useRef, useState } from 'react';
import {
  Users,
  QrCode,
  Clock,
  MessageSquare,
  LogOut,
  Plus,
  Send,
  Trash2,
  Play,
  Image as ImageIcon,
  RefreshCw,
  Check,
  CheckCheck,
  X,
  Home,
  CheckCircle2,
  ChevronRight,
  Wifi,
  Calendar,
  Pencil,
  BarChart3,
  Eye,
  AlertCircle,
  MessageCircle
} from 'lucide-react';
import { api } from '../api.js';

function todayIso() {
  return new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
}

function formatIstDisplayDate(dateStr) {
  const [y, m, d] = String(dateStr || '').split('-');
  return y && m && d ? `${d}-${m}-${y}` : String(dateStr || '');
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

function addDaysIso(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function renderPreview(tpl, vars) {
  return String(tpl || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => vars[k] ?? '');
}

function initials(name) {
  return String(name || 'M')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
}

const LANG_TEMPLATES = {
  tanglish: {
    daily_checkin:
      'Good morning {{name}}! Daily workout miss pannadhinga—gym-ku regular-aa vaanga. See you at {{gym}} today!',
    expiring:
      'Hi {{name}}, unga {{plan}} membership {{expiry}} anniku mudiyudhu. Renew panna indha message-ku reply pannunga. - {{gym}}',
    pending:
      'Hi {{name}}, unga {{plan}} membership fee (Rs. {{amount}}) pending-la irukku. Payment mudikka indha message-ku reply pannunga. - {{gym}}',
    expired:
      'Hi {{name}}, unga {{plan}} membership {{expiry}} anniku expire aayiduchu. Renew panna indha message-ku reply pannunga. - {{gym}}',
    paid:
      'Hi {{name}}, unga {{plan}} membership payment (Rs. {{amount}}) received! New expiry: {{expiry}}. Thank you! - {{gym}}'
  },
  english: {
    daily_checkin:
      'Good morning {{name}}! Stay consistent with your workouts and hit the gym today. See you at {{gym}}!',
    expiring:
      'Hi {{name}}, your {{plan}} membership expires on {{expiry}}. Reply to this message to renew. - {{gym}}',
    pending:
      'Hi {{name}}, your {{plan}} membership fee (Rs. {{amount}}) is pending. Please reply to this message to complete payment. - {{gym}}',
    expired:
      'Hi {{name}}, your {{plan}} membership expired on {{expiry}}. Reply to this message to renew your plan. - {{gym}}',
    paid:
      'Hi {{name}}, we received your {{plan}} membership payment (Rs. {{amount}}). New expiry: {{expiry}}. Thank you! - {{gym}}'
  }
};

export default function OwnerDashboard({ user, onLogout }) {
  const [tab, setTab] = useState('home');
  const [overview, setOverview] = useState(null);
  const [clients, setClients] = useState([]);
  const [logs, setLogs] = useState([]);
  const [waState, setWaState] = useState({ status: 'disconnected', qrDataUrl: null, phone: null });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [showAddClient, setShowAddClient] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [clientForm, setClientForm] = useState({
    name: '',
    phone: '',
    plan: 'Monthly',
    startDate: todayIso(),
    expiryDate: addDaysIso(todayIso(), 30),
    amount: '1500',
    paidStatus: 'Pending',
    optIn: true
  });

  const [paidModal, setPaidModal] = useState(null);
  const [paidReceipt, setPaidReceipt] = useState(null);
  const [paidForm, setPaidForm] = useState({
    paidStatus: 'Paid',
    newExpiry: '',
    amount: '',
    sendWhatsApp: true,
    recipientPhone: '',
    language: 'tanglish',
    includeImage: true
  });
  const [markingPaid, setMarkingPaid] = useState(false);

  const [testPhone, setTestPhone] = useState('');
  const [testMessage, setTestMessage] = useState('');
  const [sendingTest, setSendingTest] = useState(false);

  const [settingsForm, setSettingsForm] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [runningReminder, setRunningReminder] = useState(false);
  const [sendingGroup, setSendingGroup] = useState('');
  const [cooldowns, setCooldowns] = useState({ pending: 0, expiring: 0, expired: 0, daily: 0 });
  const [activeBatch, setActiveBatch] = useState(false);
  const [messageLanguage, setMessageLanguage] = useState('tanglish');
  const [remindModal, setRemindModal] = useState(null);
  const [remindForm, setRemindForm] = useState({
    recipientPhone: '',
    customMessage: '',
    language: 'tanglish',
    includeImage: true,
    reason: 'expiring'
  });
  const [sendingOne, setSendingOne] = useState(false);

  const [dailyReportData, setDailyReportData] = useState(null);
  const [reportConfigForm, setReportConfigForm] = useState({
    ownerWhatsappNumber: '',
    dailyReportEnabled: true
  });
  const [savingReportConfig, setSavingReportConfig] = useState(false);
  const [sendingOwnerReport, setSendingOwnerReport] = useState(false);
  const [reportPreviewModal, setReportPreviewModal] = useState(null);

  const [chatModalClient, setChatModalClient] = useState(null);
  const [chatMessages, setChatMessages] = useState([]);
  const [loadingChat, setLoadingChat] = useState(false);
  const [chatReplyText, setChatReplyText] = useState('');
  const [sendingChatReply, setSendingChatReply] = useState(false);
  const [clearingLogs, setClearingLogs] = useState(false);
  const chatEndRef = useRef(null);

  async function loadAll() {
    try {
      const [ov, cl, lg, rep] = await Promise.all([
        api('/api/owner/overview'),
        api('/api/owner/clients'),
        api('/api/owner/logs'),
        api('/api/owner/reports')
      ]);
      setOverview(ov);
      setWaState(ov.whatsapp);
      setDailyReportData(rep);
      if (ov.batchProtection) {
        setActiveBatch(Boolean(ov.batchProtection.activeBatch));
        setCooldowns(ov.batchProtection.cooldowns || { pending: 0, expiring: 0, expired: 0, daily: 0 });
      }
      setClients(cl.clients || []);
      setLogs(lg.logs || []);
      if (ov.tenant) {
        setTestMessage((prev) => prev || `Test message from ${ov.tenant.gym_name}.`);
        setMessageLanguage((prev) => prev || ov.tenant.message_language || 'tanglish');
        setReportConfigForm({
          ownerWhatsappNumber: ov.tenant.owner_whatsapp_number || '',
          dailyReportEnabled: ov.tenant.daily_report_enabled !== 0
        });
        setSettingsForm((prev) =>
          prev || {
            gymName: ov.tenant.gym_name,
            ownerPhone: ov.tenant.owner_phone,
            messageLanguage: ov.tenant.message_language || 'tanglish',
            dailyReminderEnabled: Boolean(ov.tenant.daily_reminder_enabled),
            dailyReminderTime: ov.tenant.daily_reminder_time || '06:00',
            reminderDaysBefore: ov.tenant.reminder_days_before ?? 3,
            dailyCheckinTemplate:
              ov.tenant.daily_checkin_template || LANG_TEMPLATES.tanglish.daily_checkin,
            expiryTemplate:
              ov.tenant.expiry_template ||
              ov.tenant.reminder_template ||
              LANG_TEMPLATES.tanglish.expiring,
            paidTemplate: ov.tenant.paid_template || LANG_TEMPLATES.tanglish.paid,
            customNotifyPhone: ov.tenant.custom_notify_phone || ''
          }
        );
      }
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    const hasActive = Object.values(cooldowns).some((s) => s > 0);
    if (!hasActive) return;
    const t = setInterval(() => {
      setCooldowns((prev) => ({
        pending: Math.max(0, prev.pending - 1),
        expiring: Math.max(0, prev.expiring - 1),
        expired: Math.max(0, prev.expired - 1),
        daily: Math.max(0, prev.daily - 1)
      }));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldowns.pending > 0, cooldowns.expiring > 0, cooldowns.expired > 0, cooldowns.daily > 0]);

  useEffect(() => {
    if (waState.status !== 'connecting' && waState.status !== 'qr_ready') return;
    const timer = setInterval(async () => {
      try {
        const s = await api('/api/owner/whatsapp/status');
        setWaState(s);
        if (s.status === 'connected') {
          setNotice(`WhatsApp Web linked (+${s.phone || ''}).`);
          loadAll();
        }
      } catch {
        // ignore transient poll error
      }
    }, 2000);
    return () => clearInterval(timer);
  }, [waState.status]);

  async function handleConnectWa() {
    setError('');
    try {
      const s = await api('/api/owner/whatsapp/connect', { method: 'POST' });
      setWaState(s);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDisconnectWa() {
    if (!window.confirm('Unlink this WhatsApp Web session?')) return;
    setError('');
    try {
      const s = await api('/api/owner/whatsapp/disconnect', { method: 'POST' });
      setWaState(s);
      setNotice('WhatsApp Web unlinked.');
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSendTest(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSendingTest(true);
    try {
      const res = await api('/api/owner/whatsapp/test', {
        method: 'POST',
        body: { phone: testPhone, message: testMessage, includeImage: true }
      });
      setNotice(`Sent test message to ${res.recipientPhone}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingTest(false);
    }
  }

  function openAddClientModal() {
    setEditingClient(null);
    setClientForm({
      name: '',
      phone: '',
      plan: 'Monthly',
      startDate: todayIso(),
      expiryDate: addDaysIso(todayIso(), 30),
      amount: '1500',
      paidStatus: 'Pending',
      optIn: true
    });
    setShowAddClient(true);
  }

  function openEditClientModal(client) {
    setEditingClient(client);
    setClientForm({
      name: client.name,
      phone: client.phone,
      plan: client.plan,
      startDate: client.start_date,
      expiryDate: client.expiry_date,
      amount: String(client.amount ?? 1500),
      paidStatus: client.paid_status,
      optIn: Boolean(client.opt_in)
    });
    setShowAddClient(true);
  }

  async function handleSaveClient(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      if (editingClient) {
        await api(`/api/owner/clients/${editingClient.id}`, {
          method: 'PATCH',
          body: clientForm
        });
        setNotice(
          `Updated ${clientForm.name} (Daily Reminder: ${clientForm.optIn ? 'ON' : 'OFF'}).`
        );
      } else {
        await api('/api/owner/clients', { method: 'POST', body: clientForm });
        setNotice(`Added ${clientForm.name}.`);
      }
      setShowAddClient(false);
      setEditingClient(null);
      setClientForm({
        name: '',
        phone: '',
        plan: 'Monthly',
        startDate: todayIso(),
        expiryDate: addDaysIso(todayIso(), 30),
        amount: '1500',
        paidStatus: 'Pending',
        optIn: true
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  function openPaidModal(client) {
    setPaidReceipt(null);
    setPaidModal(client);
    setPaidForm({
      paidStatus: 'Paid',
      newExpiry: addDaysIso(
        client.expiry_date >= todayIso() ? client.expiry_date : todayIso(),
        client.plan === 'Annual' ? 365 : client.plan === 'Quarterly' ? 90 : 30
      ),
      amount: String(client.amount || 1500),
      sendWhatsApp: true,
      recipientPhone: client.phone,
      language: messageLanguage,
      includeImage: true
    });
  }

  function getPaidPreviewText() {
    if (!paidModal) return '';
    const tpl =
      paidForm.language === (tenant?.message_language || 'tanglish') && tenant?.paid_template
        ? tenant.paid_template
        : LANG_TEMPLATES[paidForm.language].paid;
    return renderPreview(tpl, {
      name: paidModal.name,
      plan: paidModal.plan,
      amount: paidForm.amount || paidModal.amount,
      expiry: paidForm.newExpiry || paidModal.expiry_date,
      gym: tenant?.gym_name || 'Your Gym'
    });
  }

  async function handleMarkPaidSubmit(e) {
    e.preventDefault();
    if (!paidModal) return;
    setError('');
    setNotice('');
    setMarkingPaid(true);
    try {
      const previewMsg = getPaidPreviewText();
      const res = await api(`/api/owner/clients/${paidModal.id}/mark-paid`, {
        method: 'POST',
        body: paidForm
      });
      const primary = (res.deliveries || [])[0];
      setPaidReceipt({
        clientName: paidModal.name,
        status: paidForm.paidStatus,
        target: primary?.target || paidForm.recipientPhone,
        sentOk: Boolean(primary?.ok),
        error: primary && !primary.ok ? primary.error : null,
        messageText: previewMsg
      });
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setMarkingPaid(false);
    }
  }

  async function handleDeleteClient(client) {
    if (!window.confirm(`Delete ${client.name}?`)) return;
    try {
      await api(`/api/owner/clients/${client.id}`, { method: 'DELETE' });
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingSettings(true);
    try {
      await api('/api/owner/settings', { method: 'PATCH', body: settingsForm });
      setNotice(
        settingsForm.dailyReminderEnabled
          ? `Saved. Daily reminder runs at ${settingsForm.dailyReminderTime} IST.`
          : 'Saved. Daily reminders are paused.'
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleSaveReportConfig(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingReportConfig(true);
    try {
      await api('/api/owner/settings', {
        method: 'PATCH',
        body: {
          ownerWhatsappNumber: reportConfigForm.ownerWhatsappNumber,
          dailyReportEnabled: reportConfigForm.dailyReportEnabled
        }
      });
      setNotice(
        reportConfigForm.dailyReportEnabled
          ? 'Daily 10:00 PM IST business report enabled.'
          : 'Daily 10:00 PM IST business report paused.'
      );
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingReportConfig(false);
    }
  }

  async function handleSendOwnerReportNow() {
    setError('');
    setNotice('');
    setSendingOwnerReport(true);
    try {
      const res = await api('/api/owner/reports/send-now', { method: 'POST' });
      if (res.ok) {
        setNotice(`Daily business report sent to ${res.report?.recipient_phone}.`);
      } else {
        setError(res.delivery?.error || res.report?.error || 'Failed to send daily report');
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingOwnerReport(false);
    }
  }

  async function handleUploadImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    const fd = new FormData();
    fd.append('image', file);
    try {
      await api('/api/owner/header-image', { method: 'POST', body: fd });
      setNotice('Header image uploaded.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveImage() {
    try {
      await api('/api/owner/header-image', { method: 'DELETE' });
      setNotice('Header image removed.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleUploadGymLogo(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await api('/api/owner/logo', { method: 'POST', body: fd });
      setNotice('Gym logo updated.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveGymLogo() {
    try {
      await api('/api/owner/logo', { method: 'DELETE' });
      setNotice('Gym logo removed.');
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRunReminderNow() {
    setError('');
    setNotice('');
    setRunningReminder(true);
    try {
      const res = await api('/api/owner/reminders/run-now', { method: 'POST' });
      if (res.cooldownSeconds) {
        setCooldowns((prev) => ({ ...prev, daily: res.cooldownSeconds }));
      }
      if (res.background) {
        setNotice(
          `Sending ${res.matched} attendance reminders in background with 4–8s anti-ban delay (~${res.estimatedSeconds}s). Watch Delivery Logs for updates.`
        );
      } else {
        setNotice(
          `Daily gym attendance reminder: ${res.matched} active members matched, ${res.sent} sent, ${res.failed} failed (4–8s delay applied).`
        );
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
      await loadAll();
    } finally {
      setRunningReminder(false);
    }
  }

  function formatClientTemplate(client, reason, language) {
    const lang = language === 'english' ? 'english' : 'tanglish';
    let tpl = LANG_TEMPLATES[lang][reason] || LANG_TEMPLATES[lang].expiring;
    if (lang === (tenant?.message_language || 'tanglish') && reason === 'expiring') {
      tpl = tenant?.expiry_template || tenant?.reminder_template || tpl;
    }
    return renderPreview(tpl, {
      name: client.name,
      plan: client.plan,
      expiry: client.expiry_date,
      amount: client.amount,
      gym: tenant?.gym_name || 'Your Gym'
    });
  }

  async function handleSendGroupReminder(group) {
    setError('');
    setNotice('');
    setSendingGroup(group);
    try {
      const res = await api('/api/owner/reminders/send-group', {
        method: 'POST',
        body: { group, language: messageLanguage }
      });
      if (res.cooldownSeconds) {
        setCooldowns((prev) => ({ ...prev, [group]: res.cooldownSeconds }));
      }
      const label =
        group === 'pending' ? 'Pending' : group === 'expiring' ? 'Expiring (3d)' : 'Expired';
      if (res.background) {
        setNotice(
          `Sending ${res.matched} ${label} reminders safely in background (4–8s anti-ban delay per message, ~${res.estimatedSeconds}s total).`
        );
      } else if (res.matched === 0) {
        setNotice(`No opted-in ${label} members to message right now.`);
      } else if (res.failed > 0 && res.sent === 0) {
        const firstErr = res.results?.[0]?.error || 'Send failed';
        setError(`${label} reminders failed (${res.failed}/${res.matched}): ${firstErr}`);
      } else {
        setNotice(
          `${label} reminders (${messageLanguage}): ${res.matched} matched, ${res.sent} sent, ${res.failed} failed (4–8s anti-ban pacing).`
        );
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
      await loadAll();
    } finally {
      setSendingGroup('');
    }
  }

  function batchBtnLabel(group, defaultLabel) {
    if (sendingGroup === group || (group === 'daily' && runningReminder)) return 'Sending safely...';
    const sec = cooldowns[group] || 0;
    if (sec > 0) return `Wait ${sec}s`;
    return defaultLabel;
  }

  function isBatchDisabled(group, count) {
    return (
      activeBatch ||
      sendingGroup !== '' ||
      runningReminder ||
      (cooldowns[group] || 0) > 0 ||
      count === 0
    );
  }

  function openRemindModal(client, reasonOverride = null) {
    const isExpired = client.expiry_date < today;
    const reason =
      reasonOverride ||
      (isExpired ? 'expired' : client.paid_status === 'Pending' ? 'pending' : 'expiring');

    setRemindModal(client);
    setRemindForm({
      recipientPhone: client.phone,
      customMessage: formatClientTemplate(client, reason, messageLanguage),
      language: messageLanguage,
      includeImage: true,
      reason
    });
  }

  async function loadClientChat(clientId, silent = false) {
    if (!silent) setLoadingChat(true);
    try {
      const data = await api(`/api/owner/clients/${clientId}/chat`);
      if (data.client) setChatModalClient(data.client);
      setChatMessages(data.messages || []);
    } catch (err) {
      if (!silent) setError(err.message);
    } finally {
      if (!silent) setLoadingChat(false);
    }
  }

  function openChatModal(client) {
    setChatModalClient(client);
    setChatMessages([]);
    setChatReplyText('');
    loadClientChat(client.id);
  }

  async function handleSendChatReply(e) {
    e.preventDefault();
    if (!chatModalClient || !chatReplyText.trim()) return;
    setError('');
    setSendingChatReply(true);
    try {
      await api(`/api/owner/clients/${chatModalClient.id}/chat`, {
        method: 'POST',
        body: { message: chatReplyText.trim() }
      });
      setChatReplyText('');
      await Promise.all([loadClientChat(chatModalClient.id, true), loadAll()]);
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingChatReply(false);
    }
  }

  useEffect(() => {
    if (!chatModalClient?.id) return undefined;
    const timer = setInterval(() => {
      loadClientChat(chatModalClient.id, true);
    }, 5000);
    return () => clearInterval(timer);
  }, [chatModalClient?.id]);

  useEffect(() => {
    if (chatModalClient) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length, chatModalClient?.id]);

  async function handleClearAllLogs() {
    if (!window.confirm('Clear all WhatsApp delivery logs for this gym?')) return;
    setError('');
    setNotice('');
    setClearingLogs(true);
    try {
      const res = await api('/api/owner/logs', { method: 'DELETE' });
      setNotice(`Cleared ${res.cleared ?? 0} delivery log(s).`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setClearingLogs(false);
    }
  }

  async function handleSendOneReminder(e) {
    e.preventDefault();
    if (!remindModal) return;
    setError('');
    setNotice('');
    setSendingOne(true);
    try {
      const res = await api(`/api/owner/clients/${remindModal.id}/remind`, {
        method: 'POST',
        body: remindForm
      });
      if (res.delivery?.ok) {
        setNotice(`Sent reminder to ${res.delivery.recipientPhone}.`);
        setRemindModal(null);
      } else {
        setError(res.delivery?.error || 'Failed to send reminder');
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSendingOne(false);
    }
  }

  const today = overview?.ist?.dateStr || todayIso();
  const target3Days = addDaysIso(today, overview?.tenant?.reminder_days_before ?? 3);

  const pendingCount = clients.filter((c) => c.paid_status === 'Pending').length;
  const paidCount = clients.filter((c) => c.paid_status === 'Paid').length;
  const expiringCount = clients.filter(
    (c) => c.expiry_date >= today && c.expiry_date <= target3Days
  ).length;
  const expiredCount = clients.filter((c) => c.expiry_date < today).length;

  const filteredClients = clients.filter((c) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q || c.name.toLowerCase().includes(q) || c.phone.includes(q) || c.plan.toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (statusFilter === 'pending') return c.paid_status === 'Pending';
    if (statusFilter === 'expiring') return c.expiry_date >= today && c.expiry_date <= target3Days;
    if (statusFilter === 'expired') return c.expiry_date < today;
    return true;
  });

  const tenant = overview?.tenant;
  const headerImageUrl = tenant?.header_image_path
    ? `/${tenant.header_image_path.replace(/\\/g, '/').replace(/^data\//, '')}`
    : null;
  const tenantLogoUrl = tenant?.logo_path
    ? `/${tenant.logo_path.replace(/\\/g, '/').replace(/^data\//, '')}`
    : null;

  const desktopNavItems = [
    { id: 'home', label: 'Dashboard', icon: Home },
    { id: 'clients', label: 'Clients & Billing', icon: Users },
    { id: 'whatsapp', label: 'WhatsApp Web', icon: QrCode },
    { id: 'reminders', label: '6 AM Reminders', icon: Clock },
    { id: 'reports', label: 'Daily Reports', icon: BarChart3 },
    { id: 'logs', label: `Delivery Logs (${logs.length})`, icon: MessageSquare }
  ];

  const totalMembers = clients.length;
  const paidPct = totalMembers > 0 ? Math.round((paidCount / totalMembers) * 100) : 0;
  const upcomingList = clients
    .filter((c) => c.paid_status === 'Pending' || c.expiry_date <= target3Days)
    .slice(0, 4);

  return (
    <div className="min-h-screen flex bg-[#F4F6FB]">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex w-64 bg-black text-neutral-300 flex-col justify-between shrink-0 border-r border-neutral-800">
        <div>
          <div className="h-16 px-4 flex items-center gap-3 border-b border-neutral-800">
            <img
              src="/royaal-logo.jpg"
              alt="Royaal Gym Pro"
              className="w-10 h-10 rounded-lg object-cover border border-neutral-800 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-semibold text-sm text-white leading-tight truncate">
                Royaal Gym Pro
              </div>
              <div className="text-[11px] text-neutral-400 truncate">Automation · Growth</div>
            </div>
          </div>

          <nav className="p-3.5 space-y-1.5">
            {desktopNavItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'text-neutral-400 hover:text-white hover:bg-neutral-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-neutral-800 space-y-3">
          <div className="rounded-xl bg-neutral-900 border border-neutral-800 p-3 flex items-center gap-2.5">
            {tenantLogoUrl ? (
              <img
                src={tenantLogoUrl}
                alt={tenant?.gym_name || 'Gym logo'}
                className="w-8 h-8 rounded-lg object-cover border border-neutral-700 shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white text-xs font-bold flex items-center justify-center shrink-0">
                {initials(tenant?.gym_name)}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">
                {tenant?.gym_name || 'Your Gym'}
              </div>
              <div className="text-[11px] text-neutral-400 flex items-center gap-1.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    waState.status === 'connected' ? 'bg-emerald-400' : 'bg-amber-400'
                  }`}
                />
                {waState.status === 'connected' ? 'WA Connected' : 'WA Unlinked'}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-mono text-neutral-400 truncate">{user.email}</span>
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

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-0">
        {/* Top bar */}
        <header className="h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between sticky top-0 z-10">
          <div className="flex items-center gap-2.5 min-w-0">
            {tenantLogoUrl ? (
              <img
                src={tenantLogoUrl}
                alt={tenant?.gym_name || 'Gym logo'}
                className="md:hidden w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0"
              />
            ) : (
              <div className="md:hidden w-7 h-7 rounded-lg bg-indigo-600 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {initials(tenant?.gym_name)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-semibold text-slate-900 truncate">
                  <span className="md:hidden">{tenant?.gym_name || 'Gym Dashboard'}</span>
                  <span className="hidden md:inline">
                    {tenant?.gym_name || 'Gym'} · {desktopNavItems.find((n) => n.id === tab)?.label}
                  </span>
                </h1>
              </div>
              <p className="md:hidden text-[11px] text-slate-500 leading-tight">
                {desktopNavItems.find((n) => n.id === tab)?.label}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              onClick={() => setTab('whatsapp')}
              className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full border cursor-pointer ${
                waState.status === 'connected'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-700'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  waState.status === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <span className="hidden sm:inline">
                {waState.status === 'connected' ? 'WhatsApp Connected ✓' : 'Link WhatsApp'}
              </span>
              <span className="sm:hidden">
                {waState.status === 'connected' ? 'WA On' : 'Link WA'}
              </span>
            </button>
            <button
              onClick={openAddClientModal}
              className="hidden sm:inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-3.5 py-2 rounded-xl cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Client
            </button>
            <button
              onClick={onLogout}
              title="Sign out"
              className="md:hidden p-1.5 rounded-lg border border-slate-200 text-slate-500"
            >
              <LogOut className="w-4 h-4" />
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

          {/* HOME / DASHBOARD TAB */}
          {tab === 'home' && (
            <>
              {/* Desktop Bento Dashboard (matches reference layout) */}
              <div className="hidden md:block space-y-5">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Dashboard</h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Track your gym members, payments, 6 AM reminders &amp; WhatsApp automation.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Default language quick switch"
                      value={messageLanguage}
                      onChange={(e) => setMessageLanguage(e.target.value)}
                      className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-700 cursor-pointer"
                    >
                      <option value="tanglish">Tanglish</option>
                      <option value="english">English</option>
                    </select>
                    <button
                      onClick={handleRunReminderNow}
                      disabled={isBatchDisabled('daily', overview?.stats?.active ?? 1)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 text-indigo-600" />
                      {batchBtnLabel('daily', 'Run 6 AM Reminder')}
                    </button>
                  </div>
                </div>

                {/* 4 KPI Cards */}
                <div className="grid grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5 shadow-xs">
                    <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 font-medium">Total Clients</div>
                      <div className="text-2xl font-bold tabular-nums text-slate-900">
                        {overview?.stats?.total ?? 0}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5 shadow-xs">
                    <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 font-medium">Paid Members</div>
                      <div className="text-2xl font-bold tabular-nums text-slate-900">
                        {paidCount}
                      </div>
                    </div>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                        <Clock className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 font-medium">Pending Dues</div>
                        <div className="text-2xl font-bold tabular-nums text-slate-900">
                          {pendingCount}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() => handleSendGroupReminder('pending')}
                      disabled={isBatchDisabled('pending', pendingCount)}
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
                    >
                      {batchBtnLabel('pending', 'Send')}
                    </button>
                  </div>

                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center justify-between gap-2 shadow-xs">
                    <div className="flex items-center gap-3.5">
                      <div className="w-11 h-11 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center shrink-0">
                        <Calendar className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-xs text-slate-500 font-medium">Expiring / Expired</div>
                        <div className="text-2xl font-bold tabular-nums text-slate-900">
                          {expiringCount + expiredCount}
                        </div>
                      </div>
                    </div>
                    <button
                      onClick={() =>
                        handleSendGroupReminder(expiredCount > 0 ? 'expired' : 'expiring')
                      }
                      disabled={
                        isBatchDisabled(
                          expiredCount > 0 ? 'expired' : 'expiring',
                          expiringCount + expiredCount
                        )
                      }
                      className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 hover:bg-purple-100 disabled:opacity-40 cursor-pointer"
                    >
                      {batchBtnLabel(expiredCount > 0 ? 'expired' : 'expiring', 'Send')}
                    </button>
                  </div>
                </div>

                {/* Middle 3-Card Bento Row */}
                <div className="grid grid-cols-12 gap-5">
                  {/* Payment Overview Donut */}
                  <div className="col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
                    <h3 className="text-sm font-semibold text-slate-900 mb-4">Payment Overview</h3>
                    <div className="flex items-center gap-5">
                      <div className="relative w-28 h-28 shrink-0">
                        <svg viewBox="0 0 36 36" className="w-full h-full -rotate-90">
                          <circle
                            cx="18"
                            cy="18"
                            r="14"
                            fill="none"
                            stroke="#F1F5F9"
                            strokeWidth="4.2"
                          />
                          {totalMembers > 0 && (
                            <>
                              <circle
                                cx="18"
                                cy="18"
                                r="14"
                                fill="none"
                                stroke="#10B981"
                                strokeWidth="4.2"
                                strokeDasharray={`${(paidCount / totalMembers) * 87.96} 87.96`}
                                strokeLinecap="round"
                              />
                              {pendingCount > 0 && (
                                <circle
                                  cx="18"
                                  cy="18"
                                  r="14"
                                  fill="none"
                                  stroke="#F59E0B"
                                  strokeWidth="4.2"
                                  strokeDasharray={`${(pendingCount / totalMembers) * 87.96} 87.96`}
                                  strokeDashoffset={`-${(paidCount / totalMembers) * 87.96}`}
                                />
                              )}
                            </>
                          )}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                          <span className="text-lg font-bold tabular-nums text-slate-900">
                            {paidPct}%
                          </span>
                          <span className="text-[10px] text-slate-500">Paid</span>
                        </div>
                      </div>

                      <div className="flex-1 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-600">
                            <span className="w-2 h-2 rounded-full bg-emerald-500" /> Paid
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">{paidCount}</span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-600">
                            <span className="w-2 h-2 rounded-full bg-amber-500" /> Pending
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {pendingCount}
                          </span>
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-2 text-slate-600">
                            <span className="w-2 h-2 rounded-full bg-rose-500" /> Expired
                          </span>
                          <span className="font-semibold tabular-nums text-slate-900">
                            {expiredCount}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Upcoming Renewals / Pending Dues */}
                  <div className="col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
                    <div className="flex items-center justify-between mb-3">
                      <h3 className="text-sm font-semibold text-slate-900">
                        Renewals &amp; Pending Dues
                      </h3>
                      <button
                        onClick={() => setTab('clients')}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                      >
                        View All →
                      </button>
                    </div>
                    {upcomingList.length === 0 ? (
                      <p className="text-xs text-slate-500 my-auto">
                        All members are paid and up to date.
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {upcomingList.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-2 text-xs py-1"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-7 h-7 rounded-full bg-indigo-50 text-indigo-700 font-semibold text-[11px] flex items-center justify-center shrink-0">
                                {initials(c.name)}
                              </div>
                              <div className="min-w-0">
                                <div className="font-medium text-slate-900 truncate">{c.name}</div>
                                <div className="text-[11px] font-mono text-slate-400">
                                  {c.expiry_date}
                                </div>
                              </div>
                            </div>
                            <button
                              onClick={() => openPaidModal(c)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-600 hover:text-white text-slate-700 font-semibold tabular-nums transition cursor-pointer shrink-0"
                            >
                              ₹{c.amount}
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* WhatsApp Automation Card */}
                  <div className="col-span-4 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          waState.status === 'connected'
                            ? 'bg-emerald-50 text-emerald-600'
                            : 'bg-amber-50 text-amber-600'
                        }`}
                      >
                        <Wifi className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-semibold text-slate-900">
                          WhatsApp Automation
                        </div>
                        <div className="text-xs text-slate-500">
                          {waState.status === 'connected'
                            ? `Connected (+${waState.phone || 'active'})`
                            : 'QR pairing required'}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 my-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Daily 6 AM Reminders</span>
                        <span
                          className={`font-semibold ${
                            tenant?.daily_reminder_enabled ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {tenant?.daily_reminder_enabled
                            ? `${tenant.daily_reminder_time} IST`
                            : 'Paused'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Message Language</span>
                        <span className="font-semibold capitalize text-slate-900">
                          {messageLanguage}
                        </span>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-slate-600">Header Image</span>
                        <span className="font-medium text-slate-700">
                          {headerImageUrl ? 'Active' : 'None'}
                        </span>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        onClick={() => setTab('whatsapp')}
                        className="flex-1 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        WhatsApp QR
                      </button>
                      <button
                        onClick={() => setTab('reminders')}
                        className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold cursor-pointer"
                      >
                        Manage Settings
                      </button>
                    </div>
                  </div>
                </div>

                {/* Bottom 2-Column Bento Row */}
                <div className="grid grid-cols-12 gap-5">
                  <div className="col-span-7 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
                    <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="text-sm font-semibold text-slate-900">Recent Clients</h3>
                      <button
                        onClick={() => setTab('clients')}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                      >
                        Manage All ({clients.length}) →
                      </button>
                    </div>
                    {clients.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        No clients added yet. Click <strong>+ Add Client</strong> above.
                      </div>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-2.5">Name</th>
                            <th className="px-4 py-2.5">Phone</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">Expiry</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {clients.slice(0, 5).map((c) => (
                            <tr key={c.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-slate-900">{c.name}</div>
                                <div className="text-[10px] text-slate-400">
                                  {c.opt_in ? 'Daily ON' : 'Daily OFF'}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-500">{c.phone}</td>
                              <td className="px-4 py-2.5">
                                <span
                                  className={`px-2 py-0.5 rounded-full font-semibold ${
                                    c.paid_status === 'Paid'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-700'
                                  }`}
                                >
                                  {c.paid_status}
                                </span>
                              </td>
                              <td className="px-4 py-2.5 font-mono text-slate-600">{c.expiry_date}</td>
                              <td className="px-4 py-2.5 text-right space-x-1 whitespace-nowrap">
                                <button
                                  onClick={() => openEditClientModal(c)}
                                  className="px-2 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  Edit
                                </button>
                                <button
                                  onClick={() => openRemindModal(c)}
                                  className="px-2 py-1 rounded border border-slate-200 text-slate-700 hover:bg-slate-100 cursor-pointer"
                                >
                                  Remind
                                </button>
                                <button
                                  onClick={() => openPaidModal(c)}
                                  className="px-2 py-1 rounded bg-indigo-600 text-white hover:bg-indigo-700 cursor-pointer"
                                >
                                  Mark Paid
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <div className="col-span-5 bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="text-sm font-semibold text-slate-900">
                          6 AM Daily Gym Reminder
                        </h3>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                          {tenant?.daily_reminder_time || '06:00'} IST
                        </span>
                      </div>
                      <div className="bg-[#EFEAE2] rounded-xl p-3">
                        <div className="bg-white rounded-lg p-2.5 text-xs text-slate-800 space-y-2">
                          {headerImageUrl && (
                            <img
                              src={headerImageUrl}
                              alt="Header"
                              className="w-full h-24 object-cover rounded"
                            />
                          )}
                          <p className="leading-relaxed">
                            {renderPreview(
                              settingsForm?.dailyCheckinTemplate ||
                                LANG_TEMPLATES[messageLanguage].daily_checkin,
                              {
                                name: clients[0]?.name || 'Member',
                                plan: 'Monthly',
                                expiry: today,
                                amount: '1500',
                                gym: tenant?.gym_name || 'Your Gym'
                              }
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                      <button
                        onClick={handleRunReminderNow}
                        disabled={isBatchDisabled('daily', overview?.stats?.active ?? 1)}
                        className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        {batchBtnLabel('daily', 'Send 6 AM Reminder Now')}
                      </button>
                      <button
                        onClick={() => setTab('reminders')}
                        className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile Home Screen */}
              <div className="md:hidden space-y-4">
              {/* Hero Total Clients Banner */}
              <div className="bg-black text-white rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400 font-medium">Total Clients</div>
                  <div className="text-3xl font-bold tabular-nums mt-1">
                    {overview?.stats?.total ?? 0}
                  </div>
                  <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-emerald-300">
                    {overview?.stats?.active ?? 0} active · {expiredCount} expired
                  </div>
                </div>
                <button
                  onClick={openAddClientModal}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Client
                </button>
              </div>

              {/* 3-Up Status Cards (Paid / Pending / Expiring 3d) */}
              <div className="grid grid-cols-3 gap-2.5">
                <button
                  onClick={() => {
                    setStatusFilter('all');
                    setTab('clients');
                  }}
                  className="bg-emerald-50/80 border border-emerald-200/80 rounded-2xl p-3.5 text-left cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-emerald-800">Paid</div>
                  <div className="text-xl font-bold tabular-nums text-emerald-900 mt-1">
                    {paidCount}
                  </div>
                </button>
                <button
                  onClick={() => {
                    setStatusFilter('pending');
                    setTab('clients');
                  }}
                  className="bg-amber-50/90 border border-amber-200/80 rounded-2xl p-3.5 text-left cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-amber-800">Pending</div>
                  <div className="text-xl font-bold tabular-nums text-amber-900 mt-1">
                    {pendingCount}
                  </div>
                </button>
                <button
                  onClick={() => {
                    setStatusFilter('expiring');
                    setTab('clients');
                  }}
                  className="bg-white border border-neutral-200 rounded-2xl p-3.5 text-left cursor-pointer"
                >
                  <div className="text-[11px] font-medium text-neutral-600">Expiring</div>
                  <div className="text-xl font-bold tabular-nums text-[#111214] mt-1">
                    {expiringCount}
                  </div>
                </button>
              </div>

              {/* WhatsApp Status Card */}
              <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      waState.status === 'connected'
                        ? 'bg-emerald-50 text-emerald-600'
                        : 'bg-amber-50 text-amber-600'
                    }`}
                  >
                    <Wifi className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#111214]">WhatsApp Status</div>
                    <div className="text-xs text-neutral-500 flex items-center gap-1.5 truncate">
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          waState.status === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'
                        }`}
                      />
                      {waState.status === 'connected'
                        ? `Connected (+${waState.phone || 'active'})`
                        : 'Not connected'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setTab('whatsapp')}
                  className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium text-[#111214] hover:bg-neutral-50 shrink-0 cursor-pointer"
                >
                  Manage
                </button>
              </div>

              {/* Next 6 AM Reminder Card */}
              <div className="bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-neutral-100 text-[#111214] flex items-center justify-center shrink-0">
                    <Clock className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#111214]">
                      6 AM Workout Reminder
                    </div>
                    <div className="text-xs text-neutral-500 font-mono">
                      {tenant?.daily_reminder_enabled
                        ? `Daily at ${tenant.daily_reminder_time} IST`
                        : 'Currently paused'}
                    </div>
                  </div>
                </div>
                <button
                  onClick={() => setTab('reminders')}
                  className="px-3 py-1.5 rounded-lg border border-neutral-200 text-xs font-medium text-[#111214] hover:bg-neutral-50 shrink-0 cursor-pointer"
                >
                  Settings
                </button>
              </div>

              {/* Delivery Logs Shortcut */}
              <button
                onClick={() => setTab('logs')}
                className="w-full bg-white rounded-2xl border border-neutral-200 p-4 flex items-center justify-between text-left cursor-pointer"
              >
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-neutral-100 text-[#111214] flex items-center justify-center">
                    <MessageSquare className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#111214]">Message Delivery Logs</div>
                    <div className="text-xs text-neutral-500">{logs.length} messages recorded</div>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-neutral-400" />
              </button>
              </div>
            </>
          )}

          {/* CLIENTS & BILLING TAB */}
          {tab === 'clients' && (
            <>
              {/* Desktop Metric Strip */}
              <div className="hidden md:grid grid-cols-4 bg-white border border-neutral-200 rounded-xl divide-x divide-neutral-200">
                <Metric label="Total Members" value={overview?.stats?.total ?? 0} />
                <Metric label="Active" value={overview?.stats?.active ?? 0} tone="emerald" />
                <Metric
                  label="Expired"
                  value={overview?.stats?.expired ?? 0}
                  tone="red"
                  actionLabel={batchBtnLabel('expired', 'Send Expired')}
                  onAction={() => handleSendGroupReminder('expired')}
                  actionDisabled={isBatchDisabled('expired', expiredCount)}
                />
                <Metric
                  label="Pending Dues"
                  value={overview?.stats?.pending ?? 0}
                  tone="amber"
                  actionLabel={batchBtnLabel('pending', 'Send Pending')}
                  onAction={() => handleSendGroupReminder('pending')}
                  actionDisabled={isBatchDisabled('pending', pendingCount)}
                />
              </div>

              <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 overflow-hidden">
                <div className="p-3.5 sm:p-4 border-b border-neutral-200 space-y-2.5">
                  <div className="flex flex-col lg:flex-row gap-3 lg:items-center lg:justify-between">
                    <input
                      type="text"
                      placeholder="Search clients..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="px-3.5 py-2 rounded-xl sm:rounded-lg border border-neutral-300 text-sm w-full lg:w-64 focus:outline-none focus:border-[#111214]"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-neutral-100 p-1 rounded-xl sm:rounded-lg w-full sm:w-auto">
                        {[
                          { id: 'all', label: `All (${clients.length})` },
                          { id: 'pending', label: `Pending (${pendingCount})` },
                          { id: 'expiring', label: `Expiring (3d) (${expiringCount})` },
                          { id: 'expired', label: `Expired (${expiredCount})` }
                        ].map((f) => (
                          <button
                            key={f.id}
                            onClick={() => setStatusFilter(f.id)}
                            className={`px-2.5 py-1.5 sm:py-1 rounded-lg sm:rounded-md text-xs font-medium text-center whitespace-nowrap cursor-pointer transition ${
                              statusFilter === f.id
                                ? 'bg-[#111214] sm:bg-white text-white sm:text-[#111214] shadow-xs'
                                : 'text-neutral-600 hover:text-[#111214]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <select
                        aria-label="Message language"
                        value={messageLanguage}
                        onChange={(e) => setMessageLanguage(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-[#111214] focus:outline-none focus:border-[#111214] cursor-pointer"
                      >
                        <option value="tanglish">Tanglish</option>
                        <option value="english">English</option>
                      </select>

                      {statusFilter === 'pending' && (
                        <button
                          onClick={() => handleSendGroupReminder('pending')}
                          disabled={isBatchDisabled('pending', pendingCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111214] hover:bg-neutral-800 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel('pending', `Send Pending (${pendingCount})`)}
                        </button>
                      )}

                      {statusFilter === 'expiring' && (
                        <button
                          onClick={() => handleSendGroupReminder('expiring')}
                          disabled={isBatchDisabled('expiring', expiringCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111214] hover:bg-neutral-800 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel('expiring', `Send Expiring (3d) (${expiringCount})`)}
                        </button>
                      )}

                      {statusFilter === 'expired' && (
                        <button
                          onClick={() => handleSendGroupReminder('expired')}
                          disabled={isBatchDisabled('expired', expiredCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel('expired', `Send Expired (${expiredCount})`)}
                        </button>
                      )}

                      {statusFilter === 'all' && (
                        <button
                          onClick={() => handleSendGroupReminder('expiring')}
                          disabled={isBatchDisabled('expiring', expiringCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-40 text-[#111214] text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel('expiring', `Send Expiring (3d) (${expiringCount})`)}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Anti-ban protection: 4–8s random delay between members, 20s pause every 15 messages, 60s button cooldown.
                  </div>
                </div>

                {/* Mobile Client Cards */}
                <div className="md:hidden divide-y divide-neutral-100">
                  {filteredClients.length === 0 ? (
                    <div className="p-8 text-center text-xs text-neutral-500">
                      No clients in this view.
                    </div>
                  ) : (
                    filteredClients.map((c) => {
                      const isExpired = c.expiry_date < today;
                      return (
                        <div key={c.id} className="p-4 space-y-3">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full bg-neutral-100 border border-neutral-200 text-[#111214] font-semibold text-xs flex items-center justify-center shrink-0">
                              {initials(c.name)}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <div className="font-semibold text-sm text-[#111214] truncate">
                                    {c.name}
                                  </div>
                                  {c.has_payment_reply && c.paid_status === 'Pending' && (
                                    <button
                                      type="button"
                                      onClick={() => openChatModal(c)}
                                      className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 shrink-0 cursor-pointer"
                                    >
                                      Paid reply?
                                    </button>
                                  )}
                                  {c.opt_in === 0 && (
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-500 shrink-0">
                                      6 AM Off
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`text-[11px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                                    c.paid_status === 'Paid'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-amber-50 text-amber-700'
                                  }`}
                                >
                                  {c.paid_status}
                                </span>
                              </div>
                              <div className="flex items-center justify-between text-xs text-neutral-500 mt-0.5">
                                <span className="font-mono tabular-nums">{c.phone}</span>
                                <span className={`font-mono ${isExpired ? 'text-red-600 font-medium' : ''}`}>
                                  {isExpired ? `Expired ${c.expiry_date}` : `Exp ${c.expiry_date}`}
                                </span>
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => openEditClientModal(c)}
                              className="p-2 rounded-xl border border-neutral-200 bg-white text-neutral-700"
                              title="Edit client"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => openChatModal(c)}
                              className={`relative p-2 rounded-xl border ${
                                c.has_payment_reply && c.paid_status === 'Pending'
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : 'border-neutral-200 bg-white text-neutral-700'
                              }`}
                              title="View chat & check if paid"
                            >
                              <MessageCircle className="w-4 h-4" />
                              {c.inbound_count > 0 && (
                                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#111214] text-white text-[9px] font-bold flex items-center justify-center">
                                  {c.inbound_count}
                                </span>
                              )}
                            </button>
                            <button
                              onClick={() => openRemindModal(c)}
                              className="flex-1 py-2 rounded-xl border border-neutral-200 bg-neutral-50 text-xs font-medium text-[#111214] flex items-center justify-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" />
                              {c.paid_status === 'Pending'
                                ? 'Send Pending'
                                : isExpired
                                  ? 'Send Expired'
                                  : 'Remind'}
                            </button>
                            <button
                              onClick={() => openPaidModal(c)}
                              className="flex-1 py-2 rounded-xl bg-[#111214] text-white text-xs font-medium flex items-center justify-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Mark Paid
                            </button>
                            <button
                              onClick={() => handleDeleteClient(c)}
                              className="p-2 rounded-xl border border-red-200 text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Desktop Table */}
                <div className="hidden md:block">
                  {filteredClients.length === 0 ? (
                    <div className="p-12 text-center text-xs text-neutral-500">
                      No clients in this view. Click <strong>Add Client</strong> to register a member.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-neutral-50/80 text-[11px] font-medium uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                          <tr>
                            <th className="px-5 py-2.5">Member</th>
                            <th className="px-5 py-2.5">Plan</th>
                            <th className="px-5 py-2.5">Fee</th>
                            <th className="px-5 py-2.5">Expiry</th>
                            <th className="px-5 py-2.5">Status</th>
                            <th className="px-5 py-2.5">Reminded</th>
                            <th className="px-5 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {filteredClients.map((c) => {
                            const isExpired = c.expiry_date < today;
                            return (
                              <tr key={c.id} className="hover:bg-neutral-50/60">
                                <td className="px-5 py-3">
                                  <div className="flex items-center gap-2">
                                    <span className="font-medium text-[#111214]">{c.name}</span>
                                    <span
                                      className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${
                                        c.opt_in
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : 'bg-neutral-100 text-neutral-500'
                                      }`}
                                    >
                                      {c.opt_in ? 'Daily ON' : 'Daily OFF'}
                                    </span>
                                    {c.has_payment_reply && c.paid_status === 'Pending' && (
                                      <button
                                        type="button"
                                        onClick={() => openChatModal(c)}
                                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 hover:bg-emerald-200 cursor-pointer"
                                      >
                                        Paid reply?
                                      </button>
                                    )}
                                  </div>
                                  <div className="text-xs font-mono tabular-nums text-neutral-500">
                                    {c.phone}
                                  </div>
                                </td>
                                <td className="px-5 py-3 text-xs text-neutral-700">{c.plan}</td>
                                <td className="px-5 py-3 text-xs font-mono tabular-nums text-neutral-800">
                                  ₹{c.amount}
                                </td>
                                <td className="px-5 py-3">
                                  <div className="flex items-center gap-2">
                                    <span
                                      className={`text-xs font-mono tabular-nums font-medium ${
                                        isExpired ? 'text-red-600' : 'text-neutral-800'
                                      }`}
                                    >
                                      {c.expiry_date}
                                    </span>
                                    {isExpired && (
                                      <button
                                        onClick={() => openRemindModal(c, 'expired')}
                                        className="text-[11px] font-medium px-2 py-0.5 rounded border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 cursor-pointer"
                                      >
                                        Send Expired
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="px-5 py-3">
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                      c.paid_status === 'Paid' ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        c.paid_status === 'Paid' ? 'bg-emerald-500' : 'bg-amber-500'
                                      }`}
                                    />
                                    {c.paid_status}
                                  </span>
                                </td>
                                <td className="px-5 py-3 text-xs font-mono tabular-nums text-neutral-400">
                                  {c.last_reminded_date || '—'}
                                </td>
                                <td className="px-5 py-3 text-right space-x-1.5 whitespace-nowrap">
                                  <button
                                    onClick={() => openChatModal(c)}
                                    className={`inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border transition cursor-pointer ${
                                      c.has_payment_reply && c.paid_status === 'Pending'
                                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                                        : 'border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-700'
                                    }`}
                                    title="View WhatsApp chat & verify payment"
                                  >
                                    <MessageCircle className="w-3 h-3" />
                                    Chat
                                    {c.inbound_count > 0 && (
                                      <span className="ml-0.5 text-[10px] font-mono px-1 rounded-full bg-[#111214] text-white">
                                        {c.inbound_count}
                                      </span>
                                    )}
                                  </button>
                                  <button
                                    onClick={() => openEditClientModal(c)}
                                    className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-neutral-200 bg-white hover:bg-neutral-100 text-neutral-700 transition cursor-pointer"
                                  >
                                    <Pencil className="w-3 h-3" />
                                    Edit
                                  </button>
                                  <button
                                    onClick={() => openRemindModal(c)}
                                    className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-700 transition cursor-pointer"
                                  >
                                    <Send className="w-3 h-3" />
                                    Remind
                                  </button>
                                  <button
                                    onClick={() => openPaidModal(c)}
                                    className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-neutral-300 bg-white hover:bg-[#111214] hover:text-white hover:border-[#111214] text-[#111214] transition cursor-pointer"
                                  >
                                    <Check className="w-3 h-3" />
                                    Mark Paid
                                  </button>
                                  <button
                                    onClick={() => handleDeleteClient(c)}
                                    className="inline-flex items-center text-xs p-1.5 rounded-md border border-neutral-200 text-neutral-400 hover:text-red-600 hover:border-red-200 cursor-pointer"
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
              </div>

              {/* Mobile Prominent Add Client CTA */}
              <button
                onClick={openAddClientModal}
                className="sm:hidden w-full py-3 rounded-2xl bg-[#111214] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Client
              </button>
            </>
          )}

          {/* WHATSAPP WEB TAB */}
          {tab === 'whatsapp' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 sm:p-6">
                <h2 className="text-base font-semibold text-[#111214]">Link WhatsApp Web</h2>
                <p className="text-xs text-neutral-500 mt-1 mb-5">
                  On your phone: WhatsApp → Linked Devices → Link a Device, then scan below.
                </p>

                <div className="rounded-xl bg-[#F6F6F3] border border-neutral-200 p-6 flex flex-col items-center justify-center min-h-[280px]">
                  {waState.status === 'connected' ? (
                    <div className="text-center space-y-3">
                      <div className="w-3 h-3 rounded-full bg-emerald-500 mx-auto" />
                      <div className="font-semibold text-[#111214]">Session Active</div>
                      {waState.phone && (
                        <div className="text-xs font-mono text-neutral-600">+{waState.phone}</div>
                      )}
                      <button
                        onClick={handleDisconnectWa}
                        className="mt-2 px-4 py-1.5 rounded-lg text-xs font-medium border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                      >
                        Unlink Device
                      </button>
                    </div>
                  ) : waState.qrDataUrl ? (
                    <div className="text-center space-y-3">
                      <img
                        src={waState.qrDataUrl}
                        alt="WhatsApp QR Code"
                        className="w-56 h-56 rounded-lg border border-neutral-200 bg-white p-2 mx-auto"
                      />
                      <p className="text-xs text-neutral-500 flex items-center justify-center gap-1.5">
                        <RefreshCw className="w-3 h-3 animate-spin" />
                        Waiting for scan...
                      </p>
                    </div>
                  ) : waState.status === 'connecting' ? (
                    <div className="text-center space-y-2 text-neutral-600">
                      <RefreshCw className="w-6 h-6 animate-spin mx-auto" />
                      <p className="text-xs font-medium">Generating QR code...</p>
                    </div>
                  ) : (
                    <div className="text-center space-y-3">
                      <QrCode className="w-10 h-10 text-neutral-400 mx-auto" />
                      <p className="text-xs text-neutral-500">No WhatsApp Web session linked</p>
                      {waState.lastError && (
                        <p className="text-xs text-red-600">{waState.lastError}</p>
                      )}
                      <button
                        onClick={handleConnectWa}
                        className="px-4 py-2 rounded-lg bg-[#111214] hover:bg-neutral-800 text-white text-xs font-medium cursor-pointer"
                      >
                        Generate QR Code
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-semibold text-[#111214]">Send Test Message</h2>
                  <p className="text-xs text-neutral-500 mt-1">
                    Send a one-off WhatsApp message (includes your header image if uploaded).
                  </p>
                </div>

                <form onSubmit={handleSendTest} className="space-y-4">
                  <Input
                    label="Recipient Phone (with country code)"
                    type="tel"
                    value={testPhone}
                    onChange={setTestPhone}
                    placeholder="e.g. 919876543210"
                    required
                  />
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Message Text
                    </label>
                    <textarea
                      rows={4}
                      required
                      value={testMessage}
                      onChange={(e) => setTestMessage(e.target.value)}
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="submit"
                      disabled={sendingTest || waState.status !== 'connected'}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#111214] hover:bg-neutral-800 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendingTest ? 'Sending...' : 'Send Message'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('logs')}
                      className="text-xs font-medium text-neutral-600 underline underline-offset-2 cursor-pointer"
                    >
                      View Logs ({logs.length})
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* 6 AM REMINDERS & SETTINGS TAB */}
          {tab === 'reminders' && settingsForm && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleSaveSettings}
                className="lg:col-span-7 bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 sm:p-6 space-y-5"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#111214]">
                      Daily Gym Attendance Reminder
                    </h2>
                    <p className="text-xs text-neutral-500">
                      Asks active members to come to the gym regularly (default 06:00 AM IST).
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={settingsForm.dailyReminderEnabled}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, dailyReminderEnabled: e.target.checked })
                      }
                      className="w-4 h-4 accent-[#111214]"
                    />
                    Enabled
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Default Language
                    </label>
                    <select
                      value={settingsForm.messageLanguage}
                      onChange={(e) => {
                        const lang = e.target.value;
                        setMessageLanguage(lang);
                        setSettingsForm({
                          ...settingsForm,
                          messageLanguage: lang,
                          dailyCheckinTemplate: LANG_TEMPLATES[lang].daily_checkin,
                          expiryTemplate: LANG_TEMPLATES[lang].expiring,
                          paidTemplate: LANG_TEMPLATES[lang].paid
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                    >
                      <option value="tanglish">Tanglish</option>
                      <option value="english">English</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Reminder Time (IST)
                    </label>
                    <input
                      type="time"
                      value={settingsForm.dailyReminderTime}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, dailyReminderTime: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm font-mono focus:outline-none focus:border-[#111214]"
                    />
                    <div className="flex gap-1.5 mt-2">
                      {['06:00', '07:00', '08:00', '09:00'].map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setSettingsForm({ ...settingsForm, dailyReminderTime: t })}
                          className={`text-[11px] font-mono px-2 py-1 rounded border cursor-pointer ${
                            settingsForm.dailyReminderTime === t
                              ? 'bg-[#111214] text-white border-[#111214]'
                              : 'bg-neutral-50 text-neutral-600 border-neutral-200'
                          }`}
                        >
                          {t}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Days Before Expiry
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="30"
                      value={settingsForm.reminderDaysBefore}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, reminderDaysBefore: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm font-mono focus:outline-none focus:border-[#111214]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Represented Gym Name"
                    value={settingsForm.gymName}
                    onChange={(v) => setSettingsForm({ ...settingsForm, gymName: v })}
                    required
                  />
                  <Input
                    label="Custom Payment Alert Phone (Optional CC)"
                    type="tel"
                    value={settingsForm.customNotifyPhone}
                    onChange={(v) => setSettingsForm({ ...settingsForm, customNotifyPhone: v })}
                    placeholder="e.g. 919876543210"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-neutral-700">
                      6 AM Daily Gym Reminder Template (for Active Members)
                    </label>
                    <span className="text-[11px] font-mono text-neutral-400">
                      {settingsForm.dailyCheckinTemplate.length}/500
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    maxLength={500}
                    value={settingsForm.dailyCheckinTemplate}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, dailyCheckinTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                  />
                  <p className="text-[11px] font-mono text-neutral-400 mt-1">
                    {'{{name}} {{plan}} {{expiry}} {{amount}} {{gym}}'}
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Expiring (3d) Renewal Template
                  </label>
                  <textarea
                    rows={3}
                    value={settingsForm.expiryTemplate}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, expiryTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Paid Confirmation Template
                  </label>
                  <textarea
                    rows={3}
                    value={settingsForm.paidTemplate}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, paidTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
                  <button
                    type="button"
                    onClick={handleRunReminderNow}
                    disabled={runningReminder}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 text-neutral-700 hover:bg-neutral-50 text-xs font-medium cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    {runningReminder ? 'Running...' : 'Test Reminder Batch Now'}
                  </button>

                  <button
                    type="submit"
                    disabled={savingSettings}
                    className="px-4 py-2 rounded-xl bg-[#111214] hover:bg-neutral-800 text-white text-xs font-medium cursor-pointer"
                  >
                    {savingSettings ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>

              <div className="lg:col-span-5 space-y-4">
                {/* Represented Gym Logo Upload */}
                <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {tenantLogoUrl ? (
                      <img
                        src={tenantLogoUrl}
                        alt="Gym logo"
                        className="w-12 h-12 rounded-xl object-cover border border-neutral-200 shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-xl bg-indigo-600 text-white font-bold text-sm flex items-center justify-center shrink-0">
                        {initials(tenant?.gym_name)}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#111214]">Gym Logo</h3>
                      <p className="text-[11px] text-neutral-500 truncate">
                        Shown on your gym workspace badge
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <label className="px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 text-xs font-medium text-[#111214] cursor-pointer">
                      {tenantLogoUrl ? 'Change' : 'Upload'}
                      <input type="file" accept="image/*" onChange={handleUploadGymLogo} className="hidden" />
                    </label>
                    {tenantLogoUrl && (
                      <button
                        type="button"
                        onClick={handleRemoveGymLogo}
                        className="px-2.5 py-1.5 rounded-lg border border-red-200 text-red-600 text-xs font-medium cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {/* Header Image Upload */}
                <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#111214]">Header Image</h3>
                    <span className="text-[11px] text-neutral-400">Optional</span>
                  </div>
                  {headerImageUrl ? (
                    <div className="space-y-2.5">
                      <img
                        src={headerImageUrl}
                        alt="Header banner"
                        className="w-full h-36 object-cover rounded-lg border border-neutral-200"
                      />
                      <button
                        type="button"
                        onClick={handleRemoveImage}
                        className="w-full py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 text-xs font-medium cursor-pointer"
                      >
                        Remove Image
                      </button>
                    </div>
                  ) : (
                    <label className="block border border-dashed border-neutral-300 rounded-xl p-5 text-center cursor-pointer hover:border-[#111214] transition">
                      <ImageIcon className="w-6 h-6 text-neutral-400 mx-auto mb-1.5" />
                      <span className="text-xs font-medium text-neutral-700">
                        Upload PNG / JPG / WEBP
                      </span>
                      <input type="file" accept="image/*" onChange={handleUploadImage} className="hidden" />
                    </label>
                  )}
                </div>

                {/* Live WhatsApp Message Preview */}
                <div className="bg-[#EFEAE2] rounded-2xl sm:rounded-xl border border-neutral-200 p-4">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-neutral-500 mb-2">
                    6 AM WhatsApp Preview ({settingsForm.dailyReminderTime} IST)
                  </div>
                  <div className="bg-white rounded-xl p-2.5 max-w-xs border border-black/5 shadow-xs space-y-2">
                    {headerImageUrl && (
                      <img
                        src={headerImageUrl}
                        alt="Preview header"
                        className="w-full h-28 object-cover rounded-lg"
                      />
                    )}
                    <p className="text-xs text-neutral-800 leading-relaxed whitespace-pre-wrap">
                      {renderPreview(settingsForm.dailyCheckinTemplate, {
                        name: 'Riya Sharma',
                        plan: 'Monthly',
                        expiry: addDaysIso(today, settingsForm.reminderDaysBefore),
                        amount: '1500',
                        gym: settingsForm.gymName || tenant?.gym_name || 'Your Gym'
                      })}
                    </p>
                    <div className="text-[10px] text-neutral-400 text-right font-mono">
                      {settingsForm.dailyReminderTime}
                    </div>
                  </div>
                </div>

                {/* Next Reminder Status Card */}
                <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-4 flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 text-[#111214] flex items-center justify-center shrink-0">
                    <Clock className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-semibold text-[#111214]">Next Reminder</div>
                    <div className="text-xs text-emerald-700 font-medium">
                      {settingsForm.dailyReminderEnabled
                        ? `Scheduled at ${settingsForm.dailyReminderTime} IST`
                        : 'Daily reminder paused'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* DELIVERY LOGS TAB */}
          {/* DAILY BUSINESS REPORTS TAB */}
          {tab === 'reports' && (
            <div className="space-y-5">
              {!dailyReportData?.metaConfigured && (
                waState.status === 'connected' ? (
                  <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    <div>
                      <span className="font-semibold">WhatsApp Web Connected (+{waState.phone}):</span>{' '}
                      Daily business reports will be sent automatically via your WhatsApp Web session at 10:00 PM IST.
                    </div>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-amber-900">
                    <div className="flex items-start gap-2.5">
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="font-semibold">WhatsApp Web not linked:</span>{' '}
                        Link your gym&apos;s WhatsApp Web session (or ask Super Admin to add Meta Cloud API credentials) to send daily 10:00 PM IST reports.
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('whatsapp')}
                      className="text-xs font-semibold text-amber-950 underline shrink-0 cursor-pointer text-left"
                    >
                      Link WhatsApp Web
                    </button>
                  </div>
                )
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column: Config + Live Preview */}
                <div className="lg:col-span-5 space-y-5">
                  <form
                    onSubmit={handleSaveReportConfig}
                    className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-4 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-3 border-b border-neutral-100 pb-3">
                      <div>
                        <h2 className="text-base font-semibold text-[#111214]">
                          10:00 PM Daily Report Settings
                        </h2>
                        <p className="text-xs text-neutral-500 mt-0.5">
                          Automated summary for 12:00 AM – 10:00 PM IST sent every night.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-neutral-700 cursor-pointer shrink-0">
                        <input
                          type="checkbox"
                          checked={reportConfigForm.dailyReportEnabled}
                          onChange={(e) =>
                            setReportConfigForm({
                              ...reportConfigForm,
                              dailyReportEnabled: e.target.checked
                            })
                          }
                          className="w-4 h-4 accent-[#111214]"
                        />
                        Enabled
                      </label>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-neutral-700 mb-1">
                        Owner WhatsApp Number (with 91 country code)
                      </label>
                      <input
                        type="tel"
                        required
                        value={reportConfigForm.ownerWhatsappNumber}
                        onChange={(e) =>
                          setReportConfigForm({
                            ...reportConfigForm,
                            ownerWhatsappNumber: e.target.value
                          })
                        }
                        placeholder="e.g. 919876543210"
                        className="w-full px-3.5 py-2.5 rounded-xl border border-neutral-300 text-sm font-mono focus:outline-none focus:border-[#111214]"
                      />
                      <p className="text-[11px] text-neutral-400 mt-1">
                        Delivered exclusively to this number at 10:00 PM IST via WhatsApp Web (or Meta Cloud API if configured).
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={savingReportConfig}
                        className="px-4 py-2 rounded-xl bg-[#111214] hover:bg-neutral-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer"
                      >
                        {savingReportConfig ? 'Saving...' : 'Save Report Settings'}
                      </button>
                      <button
                        type="button"
                        disabled={sendingOwnerReport}
                        onClick={handleSendOwnerReportNow}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-60 text-xs font-medium text-neutral-800 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {sendingOwnerReport ? 'Sending...' : 'Send Report Now'}
                      </button>
                    </div>
                  </form>

                  {dailyReportData?.livePreview && (
                    <div className="bg-white rounded-2xl border border-neutral-200 p-5 space-y-3 shadow-xs">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-semibold text-[#111214]">
                          Today&apos;s Live Summary ({dailyReportData.livePreview.displayDate})
                        </h3>
                        <span className="text-[11px] font-mono text-neutral-500">IST Live</span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                        <div className="rounded-xl bg-slate-50 border border-slate-100 p-2.5">
                          <div className="text-[11px] text-slate-500">Total Members</div>
                          <div className="text-base font-bold tabular-nums text-slate-900">
                            {dailyReportData.livePreview.totalMembers}
                          </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-2.5">
                          <div className="text-[11px] text-emerald-700">Paid Today</div>
                          <div className="text-base font-bold tabular-nums text-emerald-800">
                            {dailyReportData.livePreview.paidToday}
                          </div>
                        </div>
                        <div className="rounded-xl bg-amber-50 border border-amber-100 p-2.5">
                          <div className="text-[11px] text-amber-700">Pending</div>
                          <div className="text-base font-bold tabular-nums text-amber-800">
                            {dailyReportData.livePreview.pendingPayments}
                          </div>
                        </div>
                        <div className="rounded-xl bg-orange-50 border border-orange-100 p-2.5">
                          <div className="text-[11px] text-orange-700">Unpaid</div>
                          <div className="text-base font-bold tabular-nums text-orange-800">
                            {dailyReportData.livePreview.unpaidMembers}
                          </div>
                        </div>
                        <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-2.5">
                          <div className="text-[11px] text-indigo-700">Expiring 7d</div>
                          <div className="text-base font-bold tabular-nums text-indigo-800">
                            {dailyReportData.livePreview.expiringMemberships}
                          </div>
                        </div>
                        <div className="rounded-xl bg-red-50 border border-red-100 p-2.5">
                          <div className="text-[11px] text-red-700">Expired</div>
                          <div className="text-base font-bold tabular-nums text-red-800">
                            {dailyReportData.livePreview.expiredMemberships}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#111214] text-white px-4 py-3 flex items-center justify-between">
                        <span className="text-xs text-neutral-300">Today&apos;s Collection</span>
                        <span className="text-lg font-bold tabular-nums">
                          ₹{Number(dailyReportData.livePreview.todaysCollection || 0).toLocaleString('en-IN')}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Column: Previous Daily Reports History */}
                <div className="lg:col-span-7 bg-white rounded-2xl border border-neutral-200 overflow-hidden shadow-xs">
                  <div className="px-5 py-4 border-b border-neutral-200 flex items-center justify-between">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111214]">
                        Previous Daily Reports ({dailyReportData?.reports?.length || 0})
                      </h2>
                      <p className="text-xs text-neutral-500">
                        History of generated 10:00 PM IST summaries and WhatsApp delivery status.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={loadAll}
                      className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-50 text-neutral-700 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh
                    </button>
                  </div>

                  {!dailyReportData?.reports?.length ? (
                    <div className="p-10 text-center text-xs text-neutral-500 space-y-2">
                      <p>No daily business reports have been generated yet.</p>
                      <p className="text-[11px] text-neutral-400">
                        Your automated report runs every day at 10:00 PM IST, or click &quot;Send Report Now&quot;.
                      </p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-neutral-50 text-[11px] font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                          <tr>
                            <th className="px-4 py-3">Date &amp; Time (IST)</th>
                            <th className="px-4 py-3">Recipient</th>
                            <th className="px-4 py-3">Summary</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3 text-right">Message</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {dailyReportData.reports.map((rep) => (
                            <tr key={rep.id} className="hover:bg-neutral-50/70">
                              <td className="px-4 py-3 whitespace-nowrap">
                                <div className="font-semibold text-xs text-neutral-900">
                                  {formatIstDisplayDate(rep.report_date)}
                                </div>
                                <div className="text-[11px] text-neutral-500">
                                  {formatIstTimestamp(rep.generated_at)}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-neutral-700 whitespace-nowrap">
                                {rep.recipient_phone || 'Not set'}
                              </td>
                              <td className="px-4 py-3 text-xs text-neutral-600 tabular-nums">
                                <div>
                                  Total: <strong className="text-neutral-900">{rep.total_members}</strong> · Paid:{' '}
                                  <strong className="text-emerald-700">{rep.paid_today}</strong> · Pending:{' '}
                                  <strong>{rep.pending_payments}</strong>
                                </div>
                                <div className="text-[11px] text-neutral-500">
                                  ₹{Number(rep.todays_collection || 0).toLocaleString('en-IN')} · Exp 7d:{' '}
                                  {rep.expiring_memberships} · Expired: {rep.expired_memberships}
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <span
                                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                                    rep.status === 'sent'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-red-50 text-red-600'
                                  }`}
                                >
                                  {rep.status === 'sent' ? 'Delivered' : 'Failed'}
                                </span>
                                <div className="text-[10px] text-neutral-500 mt-0.5">
                                  via {rep.provider === 'whatsapp_web' ? 'WhatsApp Web' : 'Meta Cloud API'}
                                </div>
                                {rep.error && (
                                  <div className="text-[11px] text-red-600 mt-0.5 max-w-[180px]">
                                    {rep.error}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => setReportPreviewModal(rep)}
                                  className="inline-flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg border border-neutral-200 hover:bg-neutral-100 text-neutral-700 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" /> View
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'logs' && (
            <div className="bg-white rounded-2xl sm:rounded-xl border border-neutral-200 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-neutral-200 flex items-center justify-between gap-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
                  WhatsApp Delivery History ({logs.length})
                </h2>
                {logs.length > 0 && (
                  <button
                    type="button"
                    disabled={clearingLogs}
                    onClick={handleClearAllLogs}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 hover:bg-red-100 disabled:opacity-60 text-xs font-medium text-red-700 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    {clearingLogs ? 'Clearing...' : 'Clear All Logs'}
                  </button>
                )}
              </div>
              {logs.length === 0 ? (
                <div className="p-10 text-center text-xs text-neutral-500">No messages sent yet.</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-neutral-50/80 text-[11px] font-medium uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                      <tr>
                        <th className="px-5 py-2.5">Timestamp</th>
                        <th className="px-5 py-2.5">Type</th>
                        <th className="px-5 py-2.5">Recipient</th>
                        <th className="px-5 py-2.5">Message</th>
                        <th className="px-5 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100">
                      {logs.map((l) => (
                        <tr key={l.id}>
                          <td className="px-5 py-3 text-xs font-mono text-neutral-500 whitespace-nowrap">
                            {l.created_at}
                          </td>
                          <td className="px-5 py-3 text-xs text-neutral-700">{l.message_type}</td>
                          <td className="px-5 py-3 font-mono text-xs text-neutral-700">
                            {l.recipient_phone}
                          </td>
                          <td className="px-5 py-3 text-xs text-neutral-700 max-w-md">
                            <div>{l.message_body}</div>
                            {l.has_image === 1 && (
                              <span className="inline-block mt-1 text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-600">
                                +image
                              </span>
                            )}
                            {l.error && <div className="text-red-600 mt-1">{l.error}</div>}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                                l.status === 'sent' ? 'text-emerald-700' : 'text-red-600'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full ${
                                  l.status === 'sent' ? 'bg-emerald-500' : 'bg-red-500'
                                }`}
                              />
                              {l.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-neutral-200 grid grid-cols-5 h-16 z-30">
        {[
          { id: 'home', label: 'Home', icon: Home },
          { id: 'clients', label: 'Clients', icon: Users },
          { id: 'reminders', label: '6 AM', icon: Clock },
          { id: 'reports', label: 'Reports', icon: BarChart3 },
          { id: 'whatsapp', label: 'WhatsApp', icon: QrCode }
        ].map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer ${
                active ? 'text-[#111214]' : 'text-neutral-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
            </button>
          );
        })}
      </nav>

      {chatModalClient && (
        <div
          className="fixed inset-0 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50"
          onClick={() => setChatModalClient(null)}
        >
          <div
            className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full overflow-hidden border border-[#D1D7DB] shadow-xl flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* WhatsApp Header */}
            <div className="bg-[#075E54] text-white px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#25D366] text-[#075E54] font-bold text-xs flex items-center justify-center shrink-0">
                  {initials(chatModalClient.name)}
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold leading-tight truncate">
                    {chatModalClient.name}
                  </h3>
                  <p className="text-[11px] text-[#D9FDD3] font-mono truncate">
                    {chatModalClient.phone} · {chatModalClient.plan} (₹{chatModalClient.amount})
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => loadClientChat(chatModalClient.id)}
                  title="Refresh WhatsApp chat"
                  className="p-1.5 rounded-full hover:bg-white/10 text-white cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${loadingChat ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setChatModalClient(null)}
                  title="Close chat"
                  className="p-1.5 rounded-full hover:bg-white/10 text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Payment Verification Sub-bar */}
            <div className="bg-[#F0F2F5] border-b border-[#E9EDEF] px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                      chatModalClient.paid_status === 'Paid'
                        ? 'bg-[#00A884] text-white'
                        : 'bg-amber-500 text-white'
                    }`}
                  >
                    {chatModalClient.paid_status}
                  </span>
                  <span className="text-xs font-medium text-[#111B21] truncate">
                    {chatModalClient.paid_status === 'Paid'
                      ? `Paid · Exp ${chatModalClient.expiry_date}`
                      : chatMessages.some((m) => m.direction === 'inbound' && m.paymentSignal)
                        ? 'Member replied about payment!'
                        : `Exp ${chatModalClient.expiry_date} · No paid reply yet`}
                  </span>
                </div>
              </div>
              {chatModalClient.paid_status === 'Pending' && (
                <button
                  type="button"
                  onClick={() => {
                    const c = chatModalClient;
                    setChatModalClient(null);
                    openPaidModal(c);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#00A884] hover:bg-[#008F6F] text-white text-xs font-semibold shrink-0 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Mark Paid
                </button>
              )}
            </div>

            {/* WhatsApp Chat Wallpaper & Bubbles */}
            <div
              className="bg-[#EFEAE2] p-3.5 h-80 overflow-y-auto space-y-2.5"
              style={{
                backgroundImage: 'radial-gradient(rgba(11, 20, 26, 0.06) 1px, transparent 1px)',
                backgroundSize: '18px 18px'
              }}
            >
              {loadingChat && chatMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-[#667781]">
                  Loading WhatsApp messages...
                </div>
              ) : chatMessages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-1.5">
                  <div className="w-10 h-10 rounded-full bg-[#D9FDD3] text-[#008069] flex items-center justify-center">
                    <MessageCircle className="w-5 h-5" />
                  </div>
                  <p className="text-xs font-medium text-[#111B21]">
                    No WhatsApp chat messages recorded yet with {chatModalClient.name}.
                  </p>
                  <p className="text-[11px] text-[#667781]">
                    Incoming member replies &amp; payment screenshots appear here automatically when WhatsApp Web is connected.
                  </p>
                </div>
              ) : (
                chatMessages.map((m) => {
                  const isOutbound = m.direction === 'outbound';
                  return (
                    <div
                      key={m.id}
                      className={`flex ${isOutbound ? 'justify-end' : 'justify-start'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs shadow-xs space-y-1.5 ${
                          isOutbound
                            ? 'bg-[#D9FDD3] text-[#111B21] rounded-tr-sm border border-[#C6EBBF]'
                            : 'bg-white text-[#111B21] rounded-tl-sm border border-[#E9EDEF]'
                        }`}
                      >
                        {m.paymentSignal && !isOutbound && (
                          <div className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#D9FDD3] text-[#008069]">
                            <CheckCircle2 className="w-3 h-3" />
                            Payment reply / proof detected
                          </div>
                        )}
                        {m.mediaUrl && (
                          <a href={m.mediaUrl} target="_blank" rel="noreferrer" className="block">
                            <img
                              src={m.mediaUrl}
                              alt="Chat attachment"
                              className="max-h-40 rounded-lg border border-black/10 object-cover"
                            />
                          </a>
                        )}
                        {m.text && <div className="whitespace-pre-wrap leading-relaxed">{m.text}</div>}
                        <div className="text-[10px] text-[#667781] flex items-center justify-end gap-1.5">
                          {m.hasImage && !m.mediaUrl && <span>+image ·</span>}
                          <span>{formatIstTimestamp(m.timestamp)}</span>
                          {isOutbound &&
                            (m.status === 'failed' ? (
                              <span className="text-red-600 font-semibold">Failed</span>
                            ) : (
                              <CheckCheck className="w-3.5 h-3.5 text-[#53BDEB]" />
                            ))}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* WhatsApp Compose Footer */}
            <form
              onSubmit={handleSendChatReply}
              className="bg-[#F0F2F5] border-t border-[#E9EDEF] px-3 py-2.5 flex items-center gap-2"
            >
              <input
                type="text"
                value={chatReplyText}
                onChange={(e) => setChatReplyText(e.target.value)}
                placeholder={
                  waState.status === 'connected'
                    ? 'Ask if paid or type a WhatsApp message...'
                    : 'Connect WhatsApp Web first to send replies'
                }
                disabled={sendingChatReply || waState.status !== 'connected'}
                className="flex-1 bg-white px-4 py-2 rounded-full border border-[#D1D7DB] text-xs text-[#111B21] placeholder:text-[#667781] focus:outline-none focus:border-[#00A884] disabled:bg-neutral-100"
              />
              <button
                type="submit"
                disabled={sendingChatReply || !chatReplyText.trim() || waState.status !== 'connected'}
                className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[#00A884] hover:bg-[#008F6F] disabled:opacity-40 text-white shrink-0 cursor-pointer transition"
                title="Send WhatsApp message"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}

      {reportPreviewModal && (
        <Modal
          title={`Daily Report — ${formatIstDisplayDate(reportPreviewModal.report_date)}`}
          subtitle={`Generated: ${formatIstTimestamp(reportPreviewModal.generated_at)} · Sent to: ${reportPreviewModal.recipient_phone || 'Not set'}`}
          onClose={() => setReportPreviewModal(null)}
        >
          <div className="space-y-3">
            <pre className="bg-neutral-50 border border-neutral-200 rounded-xl p-4 text-xs font-mono text-neutral-800 whitespace-pre-wrap leading-relaxed max-h-96 overflow-y-auto">
              {reportPreviewModal.message_body}
            </pre>
            <div className="text-[11px] text-neutral-500">
              Status: <strong>{reportPreviewModal.status}</strong> · Provider:{' '}
              <strong>{reportPreviewModal.provider}</strong>
              {reportPreviewModal.error ? ` · Error: ${reportPreviewModal.error}` : ''}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setReportPreviewModal(null)}
                className="px-4 py-2 rounded-xl bg-[#111214] text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showAddClient && (
        <Modal
          title={editingClient ? `Edit Client — ${editingClient.name}` : 'Add Client'}
          onClose={() => {
            setShowAddClient(false);
            setEditingClient(null);
          }}
        >
          <form onSubmit={handleSaveClient} className="space-y-3">
            <Input label="Name" value={clientForm.name} onChange={(v) => setClientForm({ ...clientForm, name: v })} required />
            <Input label="Phone (with 91)" type="tel" value={clientForm.phone} onChange={(v) => setClientForm({ ...clientForm, phone: v })} placeholder="e.g. 919876543210" required />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">Plan</label>
                <select
                  value={clientForm.plan}
                  onChange={(e) => setClientForm({ ...clientForm, plan: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white"
                >
                  <option>Monthly</option>
                  <option>Quarterly</option>
                  <option>Annual</option>
                </select>
              </div>
              <Input label="Amount (₹)" type="number" value={clientForm.amount} onChange={(v) => setClientForm({ ...clientForm, amount: v })} required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Input label="Start Date" type="date" value={clientForm.startDate} onChange={(v) => setClientForm({ ...clientForm, startDate: v })} required />
              <Input label="Expiry Date" type="date" value={clientForm.expiryDate} onChange={(v) => setClientForm({ ...clientForm, expiryDate: v })} required />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">Payment Status</label>
              <select
                value={clientForm.paidStatus}
                onChange={(e) => setClientForm({ ...clientForm, paidStatus: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white"
              >
                <option value="Pending">Pending</option>
                <option value="Paid">Paid</option>
              </select>
            </div>
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">Daily Reminder (6 AM)</div>
                <div className="text-[11px] text-slate-500">
                  {clientForm.optIn ? 'ON — receives daily & batch WhatsApp reminders' : 'OFF — excluded from daily & batch reminders'}
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={clientForm.optIn}
                onClick={() => setClientForm({ ...clientForm, optIn: !clientForm.optIn })}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer shrink-0 ${
                  clientForm.optIn
                    ? 'bg-emerald-600 text-white'
                    : 'bg-neutral-200 text-neutral-700'
                }`}
              >
                {clientForm.optIn ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => {
                  setShowAddClient(false);
                  setEditingClient(null);
                }}
                className="px-3.5 py-2 text-xs font-medium rounded-xl border border-neutral-200 text-neutral-600 cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 text-xs font-medium rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer">
                {editingClient ? 'Save Changes' : 'Save Client'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {paidModal && (
        <Modal
          title={paidReceipt ? '' : `Update Payment — ${paidModal.name}`}
          subtitle={
            paidReceipt
              ? ''
              : 'Mark Paid and dispatch WhatsApp confirmation to the member or a custom number.'
          }
          onClose={() => {
            setPaidModal(null);
            setPaidReceipt(null);
          }}
        >
          {paidReceipt ? (
            <div className="text-center space-y-4 py-2">
              <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-lg font-semibold text-[#111214]">Payment Updated!</h3>
                <p className="text-xs text-neutral-500 mt-1">
                  {paidReceipt.sentOk
                    ? `WhatsApp confirmation sent to +${paidReceipt.target}`
                    : paidReceipt.error
                      ? `Status saved as ${paidReceipt.status}. WhatsApp failed: ${paidReceipt.error}`
                      : `Saved ${paidReceipt.clientName} as ${paidReceipt.status}.`}
                </p>
              </div>
              {paidForm.sendWhatsApp && paidForm.paidStatus === 'Paid' && (
                <div className="bg-[#EFEAE2] rounded-xl p-3 text-left">
                  <div className="bg-white rounded-lg p-3 text-xs text-neutral-800 leading-relaxed border border-black/5">
                    {paidReceipt.messageText}
                  </div>
                </div>
              )}
              <button
                type="button"
                onClick={() => {
                  setPaidModal(null);
                  setPaidReceipt(null);
                }}
                className="w-full py-2.5 rounded-xl bg-[#111214] text-white text-sm font-medium cursor-pointer"
              >
                Done
              </button>
              <button
                type="button"
                onClick={() => {
                  setPaidModal(null);
                  setPaidReceipt(null);
                  setTab('logs');
                }}
                className="text-xs font-medium text-neutral-600 underline underline-offset-2 cursor-pointer"
              >
                View Message Log
              </button>
            </div>
          ) : (
            <form onSubmit={handleMarkPaidSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">Status</label>
                  <select
                    value={paidForm.paidStatus}
                    onChange={(e) => setPaidForm({ ...paidForm, paidStatus: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white"
                  >
                    <option value="Paid">Paid</option>
                    <option value="Pending">Pending</option>
                  </select>
                </div>
                <Input label="Amount (₹)" type="number" value={paidForm.amount} onChange={(v) => setPaidForm({ ...paidForm, amount: v })} />
              </div>

              <Input label="New Expiry Date" type="date" value={paidForm.newExpiry} onChange={(v) => setPaidForm({ ...paidForm, newExpiry: v })} />

              {paidForm.paidStatus === 'Paid' && (
                <div className="rounded-xl bg-[#F6F6F3] border border-neutral-200 p-3.5 space-y-3">
                  <label className="flex items-center gap-2 text-xs font-semibold text-[#111214] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paidForm.sendWhatsApp}
                      onChange={(e) => setPaidForm({ ...paidForm, sendWhatsApp: e.target.checked })}
                      className="accent-[#111214] w-4 h-4"
                    />
                    Send Paid confirmation via WhatsApp
                  </label>

                  {paidForm.sendWhatsApp && (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-neutral-700 mb-1">
                          Message Language
                        </label>
                        <select
                          value={paidForm.language}
                          onChange={(e) => setPaidForm({ ...paidForm, language: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                        >
                          <option value="tanglish">Tanglish</option>
                          <option value="english">English</option>
                        </select>
                      </div>
                      <Input
                        label="Send To Phone Number (editable custom number)"
                        type="tel"
                        value={paidForm.recipientPhone}
                        onChange={(v) => setPaidForm({ ...paidForm, recipientPhone: v })}
                        placeholder="e.g. 919876543210"
                        required
                      />
                      <p className="text-[11px] text-neutral-600 bg-white rounded-lg border border-neutral-200 p-2 leading-relaxed">
                        {getPaidPreviewText()}
                      </p>
                      {headerImageUrl && (
                        <label className="flex items-center gap-2 text-xs text-neutral-600 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={paidForm.includeImage}
                            onChange={(e) =>
                              setPaidForm({ ...paidForm, includeImage: e.target.checked })
                            }
                            className="accent-[#111214]"
                          />
                          Attach header image
                        </label>
                      )}
                      {tenant?.custom_notify_phone && (
                        <p className="text-[11px] font-mono text-neutral-500">
                          CC alert: {tenant.custom_notify_phone}
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setPaidModal(null);
                    setPaidReceipt(null);
                  }}
                  className="px-3.5 py-2 text-xs font-medium rounded-xl border border-neutral-200 text-neutral-600 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={markingPaid}
                  className="px-4 py-2 text-xs font-medium rounded-xl bg-[#111214] hover:bg-neutral-800 text-white cursor-pointer"
                >
                  {markingPaid ? 'Saving...' : 'Save & Send'}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}

      {remindModal && (
        <Modal
          title={`Send Reminder — ${remindModal.name}`}
          subtitle={`Category: ${remindForm.reason.toUpperCase()} · Edit message or phone number before sending.`}
          onClose={() => setRemindModal(null)}
        >
          <form onSubmit={handleSendOneReminder} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Send In Language
                </label>
                <select
                  value={remindForm.language}
                  onChange={(e) => {
                    const lang = e.target.value;
                    setRemindForm({
                      ...remindForm,
                      language: lang,
                      customMessage: formatClientTemplate(remindModal, remindForm.reason, lang)
                    });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                >
                  <option value="tanglish">Tanglish</option>
                  <option value="english">English</option>
                </select>
              </div>
              <Input
                label="Recipient Phone Number"
                type="tel"
                value={remindForm.recipientPhone}
                onChange={(v) => setRemindForm({ ...remindForm, recipientPhone: v })}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1">
                WhatsApp Message
              </label>
              <textarea
                rows={4}
                required
                value={remindForm.customMessage}
                onChange={(e) => setRemindForm({ ...remindForm, customMessage: e.target.value })}
                className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
              />
            </div>
            {headerImageUrl && (
              <label className="flex items-center gap-2 text-xs text-neutral-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={remindForm.includeImage}
                  onChange={(e) => setRemindForm({ ...remindForm, includeImage: e.target.checked })}
                  className="accent-[#111214]"
                />
                Attach gym header image
              </label>
            )}
            <div className="flex justify-end gap-2 pt-3">
              <button
                type="button"
                onClick={() => setRemindModal(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-xl border border-neutral-200 text-neutral-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingOne}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-xl bg-[#111214] hover:bg-neutral-800 text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingOne ? 'Sending...' : 'Send Reminder'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

function Metric({ label, value, tone, actionLabel, onAction, actionDisabled }) {
  const toneClass =
    tone === 'emerald'
      ? 'text-emerald-700'
      : tone === 'red'
        ? 'text-red-600'
        : tone === 'amber'
          ? 'text-amber-700'
          : 'text-[#111214]';
  return (
    <div className="p-4 sm:px-5 flex items-end justify-between gap-2">
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">{label}</div>
        <div className={`text-2xl font-semibold tabular-nums mt-1 ${toneClass}`}>{value}</div>
      </div>
      {actionLabel && (
        <button
          type="button"
          onClick={onAction}
          disabled={actionDisabled}
          className="text-[11px] font-medium px-2.5 py-1 rounded-md border border-neutral-200 bg-neutral-50 hover:bg-[#111214] hover:text-white hover:border-[#111214] disabled:opacity-40 text-neutral-700 transition cursor-pointer whitespace-nowrap"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

function Modal({ title, subtitle, onClose, children }) {
  return (
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50" onClick={onClose}>
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-6 border border-neutral-200 shadow-lg max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        {title && <h3 className="text-base font-semibold text-[#111214]">{title}</h3>}
        {subtitle && <p className="text-xs text-neutral-500 mt-0.5 mb-4">{subtitle}</p>}
        {children}
      </div>
    </div>
  );
}

function Input({ label, value, onChange, type = 'text', placeholder = '', required = false }) {
  return (
    <div>
      <label className="block text-xs font-medium text-neutral-700 mb-1">{label}</label>
      <input
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="w-full px-3.5 py-2 rounded-xl bg-white border border-neutral-300 text-sm text-[#111214] placeholder:text-neutral-400 focus:outline-none focus:border-[#111214] focus:ring-2 focus:ring-neutral-900/10"
      />
    </div>
  );
}
