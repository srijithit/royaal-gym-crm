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
  MessageCircle,
  BookUser,
  Upload
} from 'lucide-react';
import { api } from '../api.js';
import {
  isContactPickerSupported,
  parseVCardContacts,
  pickDeviceContact
} from '../contactPicker.js';
import {
  buildTemplateVars,
  formatClientDelayCheckMessage,
  formatInternalTeamReminderMessage,
  getBusinessPreset,
  getPresetTemplate,
  parseExtraData,
  renderPresetTemplate
} from '../../../server/businessPresets.js';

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
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return '';
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromDateStr, toDateStr) {
  if (!fromDateStr || !toDateStr) return null;
  const [fy, fm, fd] = String(fromDateStr).split('-').map(Number);
  const [ty, tm, td] = String(toDateStr).split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return null;
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function renderPreview(tpl, vars) {
  return renderPresetTemplate(tpl, vars);
}

function initials(name) {
  return String(name || 'M')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
}

function makeEmptyClientForm(preset, defaultStaffPhone = '') {
  const p = preset || getBusinessPreset('gym');
  const start = todayIso();
  const days = p.ui?.defaultDurationDays ?? 30;
  const extraDefaults = {};
  for (const f of p.extraFields || []) {
    extraDefaults[f.key] = '';
  }
  return {
    name: '',
    phone: '',
    plan: p.serviceOptions?.[0] || 'Monthly',
    startDate: start,
    expiryDate: addDaysIso(start, days),
    amount: String(p.ui?.defaultAmount ?? 1500),
    paidStatus: 'Pending',
    workflowStatus: Array.isArray(p.workflowStatuses) ? p.workflowStatuses[0] : '',
    extraData: extraDefaults,
    optIn: true,
    notifyOwner: false,
    notifyStaff: false,
    staffPhone: defaultStaffPhone || '',
    internalReminderDays: 3,
    sendInternalNow: false
  };
}

function summarizeInternalDeliveries(deliveries = []) {
  if (!Array.isArray(deliveries) || deliveries.length === 0) {
    return { okText: '', failText: '' };
  }
  const sent = deliveries.filter((d) => d.ok);
  const failed = deliveries.filter((d) => !d.ok);
  const formatRole = (r) =>
    r === 'owner_staff' ? 'Owner & Staff' : r === 'owner' ? 'Owner' : 'Staff';
  const okText =
    sent.length > 0
      ? `WhatsApp alert sent to ${sent.map((d) => formatRole(d.role)).join(' & ')}.`
      : '';
  const failText =
    failed.length > 0
      ? `Staff/Owner WhatsApp alert failed: ${failed[0].error || 'Check WhatsApp Web connection'}`
      : '';
  return { okText, failText };
}

function buildSettingsTemplatesForPreset(tenant, preset, language) {
  const bType = preset?.key || tenant?.business_type || 'gym';
  const lang = language === 'english' ? 'english' : 'tanglish';
  const sameAsSaved = lang === (tenant?.message_language || 'tanglish');
  return {
    dailyCheckinTemplate:
      (sameAsSaved && tenant?.daily_checkin_template) ||
      getPresetTemplate(bType, 'daily_checkin', lang),
    readyTemplate:
      (sameAsSaved && tenant?.ready_template) || getPresetTemplate(bType, 'ready_alert', lang),
    expiryTemplate:
      (sameAsSaved && (tenant?.expiry_template || tenant?.reminder_template)) ||
      getPresetTemplate(bType, 'expiring', lang),
    pendingTemplate:
      (sameAsSaved && tenant?.pending_template) || getPresetTemplate(bType, 'pending', lang),
    expiredTemplate:
      (sameAsSaved && tenant?.expired_template) || getPresetTemplate(bType, 'expired', lang),
    paidTemplate: (sameAsSaved && tenant?.paid_template) || getPresetTemplate(bType, 'paid', lang)
  };
}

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
  const [stageFilter, setStageFilter] = useState('all');
  const [showAddClient, setShowAddClient] = useState(false);
  const [editingClient, setEditingClient] = useState(null);
  const [savingClient, setSavingClient] = useState(false);
  const [clientForm, setClientForm] = useState(() => makeEmptyClientForm(getBusinessPreset('gym')));
  const [contactStatus, setContactStatus] = useState('');
  const [pickedAltPhones, setPickedAltPhones] = useState([]);
  const [vcfContacts, setVcfContacts] = useState([]);
  const [vcfSearch, setVcfSearch] = useState('');
  const [pickingTarget, setPickingTarget] = useState('client');
  const vcfInputRef = useRef(null);
  const contactPickerReady = isContactPickerSupported();

  const [stageModal, setStageModal] = useState(null);
  const [stageForm, setStageForm] = useState({
    workflowStatus: '',
    sendWhatsApp: true,
    recipientPhone: '',
    customMessage: '',
    language: 'tanglish',
    includeImage: true
  });
  const [savingStage, setSavingStage] = useState(false);

  const [paidModal, setPaidModal] = useState(null);
  const [paidReceipt, setPaidReceipt] = useState(null);
  const [paidForm, setPaidForm] = useState({
    paidStatus: 'Paid',
    newExpiry: '',
    amount: '',
    workflowStatus: '',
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
  const [runningInternal, setRunningInternal] = useState(false);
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
    reason: 'expiring',
    delayDays: 2,
    notifyOwner: false,
    notifyStaff: false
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
        const preset = ov.preset || getBusinessPreset(ov.tenant.business_type);
        const lang = ov.tenant.message_language || 'tanglish';
        setTestMessage((prev) => prev || `Test message from ${ov.tenant.gym_name}.`);
        setMessageLanguage((prev) => prev || lang);
        setReportConfigForm({
          ownerWhatsappNumber: ov.tenant.owner_whatsapp_number || '',
          dailyReportEnabled: ov.tenant.daily_report_enabled !== 0
        });
        setSettingsForm((prev) =>
          prev
            ? {
                ...prev,
                staffWhatsappNumber:
                  prev.staffWhatsappNumber || ov.tenant.staff_whatsapp_number || ''
              }
            : {
                gymName: ov.tenant.gym_name,
                ownerPhone: ov.tenant.owner_phone,
                messageLanguage: lang,
                dailyReminderEnabled: Boolean(ov.tenant.daily_reminder_enabled),
                dailyReminderTime: ov.tenant.daily_reminder_time || '06:00',
                reminderDaysBefore: ov.tenant.reminder_days_before ?? 3,
                staffWhatsappNumber: ov.tenant.staff_whatsapp_number || '',
                customNotifyPhone: ov.tenant.custom_notify_phone || '',
                ...buildSettingsTemplatesForPreset(ov.tenant, preset, lang)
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

  const tenant = overview?.tenant;
  const activePreset = overview?.preset || getBusinessPreset(tenant?.business_type);
  const recordSingular = activePreset.recordSingular || 'Client';
  const recordPlural = activePreset.recordPlural || 'Clients';
  const serviceLabel = activePreset.serviceLabel || 'Plan';
  const serviceOptions = activePreset.serviceOptions || ['Standard'];
  const startDateLabel = activePreset.startDateLabel || 'Start Date';
  const dueDateLabel = activePreset.dueDateLabel || 'Due Date';
  const workflowStatuses = Array.isArray(activePreset.workflowStatuses)
    ? activePreset.workflowStatuses
    : null;
  const extraFields = Array.isArray(activePreset.extraFields) ? activePreset.extraFields : [];
  const uiCfg = activePreset.ui || {};
  const reportLabels = activePreset.dailyReportLabels || {};

  function resetContactPickerState() {
    setContactStatus('');
    setPickedAltPhones([]);
    setVcfContacts([]);
    setVcfSearch('');
  }

  function applyPickedContact(contact, target = 'client') {
    if (!contact) return;
    if (target === 'staff') {
      setClientForm((prev) => ({
        ...prev,
        staffPhone: contact.phone || prev.staffPhone
      }));
      setContactStatus(
        contact.phone
          ? `Picked staff contact: ${contact.name || contact.phone}`
          : 'Selected contact had no phone number.'
      );
      return;
    }
    setClientForm((prev) => ({
      ...prev,
      name: contact.name || prev.name,
      phone: contact.phone || prev.phone
    }));
    setPickedAltPhones(contact.phones || []);
    setContactStatus(
      contact.phone
        ? `Filled from contacts: ${contact.name || ''} (${contact.phone})`
        : 'Selected contact had no phone number.'
    );
  }

  async function handlePickPhoneContact(target = 'client') {
    setContactStatus('');
    setPickingTarget(target);
    if (!contactPickerReady) {
      setContactStatus(
        'Direct Phone Contact Picker works in Android Chrome (HTTPS). Tap "Import .vcf" to select a contact file exported/shared from your phone.'
      );
      return;
    }
    try {
      const res = await pickDeviceContact();
      if (res?.cancelled) return;
      applyPickedContact(res, target);
    } catch (err) {
      setContactStatus(
        `Could not read phone contacts (${err?.message || 'error'}). You can use "Import .vcf" instead.`
      );
    }
  }

  async function handleVcfFileSelected(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseVCardContacts(text);
      if (parsed.length === 0) {
        setContactStatus('No valid contacts found in that .vcf file.');
        return;
      }
      if (parsed.length === 1) {
        applyPickedContact(parsed[0], pickingTarget);
        setVcfContacts([]);
        return;
      }
      setVcfContacts(parsed);
      setVcfSearch('');
      setContactStatus(`Loaded ${parsed.length} contacts from ${file.name}. Tap one to fill.`);
    } catch (err) {
      setContactStatus(`Failed to read contact file: ${err?.message || 'invalid file'}`);
    }
  }

  function openAddClientModal() {
    setEditingClient(null);
    resetContactPickerState();
    setClientForm(makeEmptyClientForm(activePreset, tenant?.staff_whatsapp_number || ''));
    setShowAddClient(true);
  }

  function openEditClientModal(client) {
    setEditingClient(client);
    resetContactPickerState();
    const parsedExtra = parseExtraData(client.extraData ?? client.extra_data);
    const extraObj = {};
    for (const f of extraFields) {
      extraObj[f.key] = parsedExtra[f.key] !== undefined && parsedExtra[f.key] !== null ? String(parsedExtra[f.key]) : '';
    }
    setClientForm({
      name: client.name,
      phone: client.phone,
      plan: client.plan,
      startDate: client.start_date,
      expiryDate: client.expiry_date,
      amount: String(client.amount ?? uiCfg.defaultAmount ?? 1500),
      paidStatus: client.paid_status,
      workflowStatus: client.workflow_status || (workflowStatuses ? workflowStatuses[0] : ''),
      extraData: { ...parsedExtra, ...extraObj },
      optIn: Boolean(client.opt_in),
      notifyOwner: Boolean(client.notify_owner),
      notifyStaff: Boolean(client.notify_staff),
      staffPhone: client.staff_phone || tenant?.staff_whatsapp_number || '',
      internalReminderDays: Number(client.internal_reminder_days ?? 3),
      sendInternalNow: false
    });
    setShowAddClient(true);
  }

  async function handleSaveClient(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    setSavingClient(true);
    try {
      const payload = {
        ...clientForm,
        internalReminderDays: Math.max(
          0,
          Math.min(30, Number(clientForm.internalReminderDays ?? 3))
        ),
        workflowStatus: workflowStatuses ? clientForm.workflowStatus || workflowStatuses[0] : null,
        extraData: clientForm.extraData || {},
        sendInternalReminderNow:
          Boolean(clientForm.sendInternalNow) &&
          (Boolean(clientForm.notifyOwner) || Boolean(clientForm.notifyStaff))
      };
      let res;
      let baseNotice = '';
      if (editingClient) {
        res = await api(`/api/owner/clients/${editingClient.id}`, {
          method: 'PATCH',
          body: payload
        });
        baseNotice = `Updated ${clientForm.name} (Daily Reminder: ${clientForm.optIn ? 'ON' : 'OFF'}).`;
      } else {
        res = await api('/api/owner/clients', { method: 'POST', body: payload });
        baseNotice = `Added ${recordSingular.toLowerCase()} ${clientForm.name}.`;
      }
      const { okText, failText } = summarizeInternalDeliveries(res?.internalDeliveries);
      setNotice([baseNotice, okText].filter(Boolean).join(' '));
      if (failText) setError(failText);
      setShowAddClient(false);
      setEditingClient(null);
      setClientForm(makeEmptyClientForm(activePreset, tenant?.staff_whatsapp_number || ''));
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingClient(false);
    }
  }

  function openPaidModal(client) {
    setPaidReceipt(null);
    setPaidModal(client);
    const extendsDue = Boolean(uiCfg.extendsDueDateOnPay);
    const nextDue = extendsDue
      ? addDaysIso(
          client.expiry_date >= todayIso() ? client.expiry_date : todayIso(),
          client.plan === 'Annual' || client.plan === 'Yearly'
            ? 365
            : client.plan === 'Quarterly'
              ? 90
              : 30
        )
      : client.expiry_date || todayIso();

    setPaidForm({
      paidStatus: 'Paid',
      newExpiry: nextDue,
      amount: String(client.amount || uiCfg.defaultAmount || 1500),
      workflowStatus: client.workflow_status || (workflowStatuses ? workflowStatuses[0] : ''),
      sendWhatsApp: true,
      recipientPhone: client.phone,
      language: messageLanguage,
      includeImage: true
    });
  }

  function getPaidPreviewText() {
    if (!paidModal) return '';
    const lang = paidForm.language === 'english' ? 'english' : 'tanglish';
    const tpl =
      lang === (tenant?.message_language || 'tanglish') && tenant?.paid_template
        ? tenant.paid_template
        : getPresetTemplate(activePreset.key, 'paid', lang);
    return renderPreview(
      tpl,
      buildTemplateVars(tenant, {
        ...paidModal,
        amount: paidForm.amount || paidModal.amount,
        expiry_date: paidForm.newExpiry || paidModal.expiry_date
      })
    );
  }

  function openStageModal(client, stageOverride = null) {
    const targetStage =
      stageOverride ||
      activePreset.readyStatus ||
      client.workflow_status ||
      (workflowStatuses ? workflowStatuses[0] : '');
    setStageModal(client);
    setStageForm({
      workflowStatus: targetStage,
      sendWhatsApp: true,
      recipientPhone: client.phone,
      customMessage: formatClientTemplate(client, 'ready_alert', messageLanguage),
      language: messageLanguage,
      includeImage: true
    });
  }

  async function handleQuickStageChange(client, nextStage) {
    if (activePreset.readyStatus && nextStage === activePreset.readyStatus) {
      openStageModal(client, nextStage);
      return;
    }
    setError('');
    setNotice('');
    try {
      await api(`/api/owner/clients/${client.id}/workflow`, {
        method: 'POST',
        body: { workflowStatus: nextStage, sendWhatsApp: false }
      });
      setNotice(`Updated ${client.name} stage to ${nextStage}.`);
      await loadAll();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleSaveStageSubmit(e) {
    e.preventDefault();
    if (!stageModal) return;
    setError('');
    setNotice('');
    setSavingStage(true);
    try {
      const res = await api(`/api/owner/clients/${stageModal.id}/workflow`, {
        method: 'POST',
        body: stageForm
      });
      if (stageForm.sendWhatsApp) {
        const { okText, failText } = summarizeInternalDeliveries(res.internalDeliveries);
        if (res.delivery?.ok) {
          setNotice(
            [
              `Stage updated to ${stageForm.workflowStatus} and WhatsApp alert sent to ${res.delivery.recipientPhone}.`,
              okText
            ]
              .filter(Boolean)
              .join(' ')
          );
          if (failText) setError(failText);
          setStageModal(null);
        } else {
          setError(res.delivery?.error || failText || 'Stage updated, but WhatsApp delivery failed');
        }
      } else {
        setNotice(`Updated ${stageModal.name} stage to ${stageForm.workflowStatus}.`);
        setStageModal(null);
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingStage(false);
    }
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

  async function handleRunInternalNow() {
    setError('');
    setNotice('');
    setRunningInternal(true);
    try {
      const res = await api('/api/owner/reminders/run-internal-now', { method: 'POST' });
      if (res.matched === 0) {
        setNotice(`No due Staff / Owner pre-${dueDateLabel.toLowerCase()} reminders pending right now.`);
      } else if (res.failed > 0 && res.sent === 0) {
        const firstErr = res.results?.[0]?.deliveries?.[0]?.error || 'Delivery failed';
        setError(`Team reminders failed (${res.failed}/${res.matched}): ${firstErr}`);
      } else {
        setNotice(
          `Sent pre-${dueDateLabel.toLowerCase()} Staff & Owner reminders: ${res.sent}/${res.matched} completed.`
        );
      }
      await loadAll();
    } catch (err) {
      setError(err.message);
    } finally {
      setRunningInternal(false);
    }
  }

  function formatClientTemplate(client, reason, language, delayDays = 2) {
    const lang = language === 'english' ? 'english' : 'tanglish';
    if (reason === 'delay_check') {
      return formatClientDelayCheckMessage({
        tenant,
        client,
        delayDays,
        language: lang
      });
    }
    const tenantLang = tenant?.message_language === 'english' ? 'english' : 'tanglish';
    let tpl = getPresetTemplate(activePreset.key, reason, lang);
    if (lang === tenantLang) {
      if (reason === 'daily_checkin' && tenant?.daily_checkin_template) {
        tpl = tenant.daily_checkin_template;
      } else if (reason === 'ready_alert' && tenant?.ready_template) {
        tpl = tenant.ready_template;
      } else if (reason === 'expiring' && (tenant?.expiry_template || tenant?.reminder_template)) {
        tpl = tenant.expiry_template || tenant.reminder_template;
      } else if (reason === 'pending' && tenant?.pending_template) {
        tpl = tenant.pending_template;
      } else if (reason === 'expired' && tenant?.expired_template) {
        tpl = tenant.expired_template;
      } else if (reason === 'paid' && tenant?.paid_template) {
        tpl = tenant.paid_template;
      }
    }
    return renderPreview(tpl, buildTemplateVars(tenant, client));
  }

  function getExtraEntries(client) {
    const parsed = parseExtraData(client?.extraData ?? client?.extra_data);
    const items = [];
    for (const f of extraFields) {
      const val = parsed[f.key];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        items.push({ key: f.key, label: f.label, value: String(val) });
      }
    }
    return items;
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
        group === 'pending'
          ? 'Pending'
          : group === 'expiring'
            ? `${uiCfg.dueSoonBadge || 'Due Soon'} (${tenant?.reminder_days_before ?? 3}d)`
            : uiCfg.overdueBadge || 'Overdue';
      if (res.background) {
        setNotice(
          `Sending ${res.matched} ${label} reminders safely in background (4–8s anti-ban delay per message, ~${res.estimatedSeconds}s total).`
        );
      } else if (res.matched === 0) {
        setNotice(`No opted-in ${label} ${recordPlural.toLowerCase()} to message right now.`);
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

  function openRemindModal(client, reasonOverride = null, delayDaysOverride = 2) {
    const isExpired = client.expiry_date < today;
    const reason =
      reasonOverride ||
      (isExpired ? 'expired' : client.paid_status === 'Pending' ? 'pending' : 'expiring');
    const delayDays = delayDaysOverride || 2;

    setRemindModal(client);
    setRemindForm({
      recipientPhone: client.phone,
      customMessage: formatClientTemplate(client, reason, messageLanguage, delayDays),
      language: messageLanguage,
      includeImage: reason !== 'delay_check',
      reason,
      delayDays,
      notifyOwner: Boolean(client.notify_owner),
      notifyStaff: Boolean(client.notify_staff)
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
    if (!window.confirm('Clear all WhatsApp delivery logs for this shop?')) return;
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
      const { okText, failText } = summarizeInternalDeliveries(res.internalDeliveries);
      if (res.delivery?.ok) {
        setNotice(
          [`Sent reminder to ${res.delivery.recipientPhone}.`, okText].filter(Boolean).join(' ')
        );
        if (failText) setError(failText);
        setRemindModal(null);
      } else {
        setError(res.delivery?.error || failText || 'Failed to send reminder');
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
    const extraValues = Object.values(parseExtraData(c.extraData ?? c.extra_data))
      .map((v) => String(v).toLowerCase())
      .join(' ');
    const matchesSearch =
      !q ||
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.plan.toLowerCase().includes(q) ||
      (c.workflow_status && c.workflow_status.toLowerCase().includes(q)) ||
      extraValues.includes(q);
    if (!matchesSearch) return false;
    if (workflowStatuses && stageFilter !== 'all') {
      const stageVal = c.workflow_status || workflowStatuses[0];
      if (stageVal !== stageFilter) return false;
    }
    if (statusFilter === 'pending') return c.paid_status === 'Pending';
    if (statusFilter === 'expiring') return c.expiry_date >= today && c.expiry_date <= target3Days;
    if (statusFilter === 'expired') return c.expiry_date < today;
    return true;
  });

  const headerImageUrl = tenant?.header_image_path
    ? `/${tenant.header_image_path.replace(/\\/g, '/').replace(/^data\//, '')}`
    : null;
  const tenantLogoUrl = tenant?.logo_path
    ? `/${tenant.logo_path.replace(/\\/g, '/').replace(/^data\//, '')}`
    : null;

  const desktopNavItems = [
    { id: 'home', label: 'Dashboard', icon: Home },
    { id: 'clients', label: uiCfg.navRecordsLabel || `${recordPlural} & Billing`, icon: Users },
    { id: 'whatsapp', label: 'WhatsApp Web', icon: QrCode },
    { id: 'reminders', label: uiCfg.navRemindersLabel || 'Daily Reminders', icon: Clock },
    { id: 'reports', label: 'Daily Reports', icon: BarChart3 },
    { id: 'logs', label: `Delivery Logs (${logs.length})`, icon: MessageSquare }
  ];

  const sampleRecord = clients[0] || {
    name: `Sample ${recordSingular}`,
    plan: serviceOptions[0] || 'Standard',
    start_date: today,
    expiry_date: addDaysIso(today, uiCfg.defaultDurationDays ?? 7),
    amount: uiCfg.defaultAmount ?? 1000,
    workflow_status: workflowStatuses?.[0] || '',
    extraData: Object.fromEntries(
      extraFields.map((f) => [
        f.key,
        f.type === 'number'
          ? 2
          : f.type === 'date'
            ? addDaysIso(today, 3)
            : f.type === 'time'
              ? '14:30'
              : f.key === 'room_number'
                ? '204'
                : f.key === 'stylist_name'
                  ? 'Priya'
                  : 'Chest 38, Waist 32'
      ])
    )
  };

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
              alt="Royaal Tech"
              className="w-10 h-10 rounded-lg object-cover border border-neutral-800 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-semibold text-sm text-white leading-tight truncate">
                {activePreset.label}
              </div>
              <div className="text-[11px] text-neutral-400 truncate">Royaal Tech SaaS</div>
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
                {tenant?.gym_name || 'Your Shop'}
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
                  <span className="md:hidden">{tenant?.gym_name || 'Shop Dashboard'}</span>
                  <span className="hidden md:inline">
                    {tenant?.gym_name || 'Shop'} · {desktopNavItems.find((n) => n.id === tab)?.label}
                  </span>
                </h1>
              </div>
              <p className="md:hidden text-[11px] text-slate-500 leading-tight">
                {activePreset.label} · {desktopNavItems.find((n) => n.id === tab)?.label}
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
              {uiCfg.addButtonLabel || `Add ${recordSingular}`}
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
                    <div className="flex items-center gap-2">
                      <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Dashboard</h2>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {activePreset.label}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Track your {recordPlural.toLowerCase()}, payments, daily reminders &amp; WhatsApp Web automation.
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
                    {activePreset.key === 'gym' && (
                      <button
                        onClick={handleRunReminderNow}
                        disabled={isBatchDisabled('daily', overview?.stats?.active ?? 1)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5 text-indigo-600" />
                        {batchBtnLabel('daily', `Run ${tenant?.daily_reminder_time || '06:00'} Reminder`)}
                      </button>
                    )}
                  </div>
                </div>

                {/* 4 KPI Cards */}
                <div className="grid grid-cols-4 gap-4">
                  <div className="bg-white rounded-2xl border border-slate-200 p-4 flex items-center gap-3.5 shadow-xs">
                    <div className="w-11 h-11 rounded-xl bg-sky-50 text-sky-600 flex items-center justify-center shrink-0">
                      <Users className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs text-slate-500 font-medium">Total {recordPlural}</div>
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
                      <div className="text-xs text-slate-500 font-medium">Paid {recordPlural}</div>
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
                        <div className="text-xs text-slate-500 font-medium">
                          {uiCfg.dueSoonBadge || 'Due Soon'} / {uiCfg.overdueBadge || 'Overdue'}
                        </div>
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
                            <span className="w-2 h-2 rounded-full bg-rose-500" /> {uiCfg.overdueBadge || 'Overdue'}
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
                        {dueDateLabel}s &amp; Pending Dues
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
                        All {recordPlural.toLowerCase()} are paid and up to date.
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
                        <span className="text-slate-600">Daily Auto Reminders</span>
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
                      <h3 className="text-sm font-semibold text-slate-900">Recent {recordPlural}</h3>
                      <button
                        onClick={() => setTab('clients')}
                        className="text-xs font-medium text-indigo-600 hover:text-indigo-700 cursor-pointer"
                      >
                        Manage All ({clients.length}) →
                      </button>
                    </div>
                    {clients.length === 0 ? (
                      <div className="p-8 text-center text-xs text-slate-500">
                        No {recordPlural.toLowerCase()} added yet. Click{' '}
                        <strong>+ {uiCfg.addButtonLabel || `Add ${recordSingular}`}</strong> above.
                      </div>
                    ) : (
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-50 text-[11px] uppercase text-slate-500 border-b border-slate-200">
                          <tr>
                            <th className="px-4 py-2.5">Name</th>
                            <th className="px-4 py-2.5">{serviceLabel}</th>
                            <th className="px-4 py-2.5">Status</th>
                            <th className="px-4 py-2.5">{dueDateLabel}</th>
                            <th className="px-4 py-2.5 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {clients.slice(0, 5).map((c) => (
                            <tr key={c.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-2.5">
                                <div className="font-medium text-slate-900">{c.name}</div>
                                <div className="text-[10px] font-mono text-slate-400">
                                  {c.phone} · {c.opt_in ? 'Daily ON' : 'Daily OFF'}
                                </div>
                              </td>
                              <td className="px-4 py-2.5 text-slate-700">
                                <div>{c.plan}</div>
                                {workflowStatuses && (
                                  <span className="inline-block mt-0.5 text-[10px] font-semibold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">
                                    {c.workflow_status || workflowStatuses[0]}
                                  </span>
                                )}
                              </td>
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
                                {workflowStatuses && (
                                  <button
                                    onClick={() => openStageModal(c)}
                                    className="px-2 py-1 rounded border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer"
                                  >
                                    {uiCfg.readyActionLabel || 'Ready Notify'}
                                  </button>
                                )}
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
                          {uiCfg.dailyReminderTitle || 'Daily Reminder'}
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
                                getPresetTemplate(activePreset.key, 'daily_checkin', messageLanguage),
                              buildTemplateVars(tenant, sampleRecord)
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                      {activePreset.key === 'gym' && (
                        <button
                          onClick={handleRunReminderNow}
                          disabled={isBatchDisabled('daily', overview?.stats?.active ?? 1)}
                          className="flex-1 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                        >
                          {batchBtnLabel('daily', 'Send Daily Reminder Now')}
                        </button>
                      )}
                      <button
                        onClick={() => setTab('reminders')}
                        className={`${activePreset.key === 'gym' ? 'px-3.5' : 'w-full'} py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer`}
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* Mobile Home Screen */}
              <div className="md:hidden space-y-4">
              {/* Hero Total Records Banner */}
              <div className="bg-black text-white rounded-2xl p-5 flex items-center justify-between">
                <div>
                  <div className="text-xs text-slate-400 font-medium">
                    Total {recordPlural} · {activePreset.label}
                  </div>
                  <div className="text-3xl font-bold tabular-nums mt-1">
                    {overview?.stats?.total ?? 0}
                  </div>
                  <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-mono px-2 py-0.5 rounded-full bg-white/10 text-emerald-300">
                    {overview?.stats?.active ?? 0} active · {expiredCount}{' '}
                    {(uiCfg.overdueBadge || 'Overdue').toLowerCase()}
                  </div>
                </div>
                <button
                  onClick={openAddClientModal}
                  className="px-3.5 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {uiCfg.addButtonLabel || `Add ${recordSingular}`}
                </button>
              </div>

              {/* 3-Up Status Cards (Paid / Pending / Due Soon) */}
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
                  <div className="text-[11px] font-medium text-neutral-600">
                    {uiCfg.dueSoonBadge || 'Due Soon'}
                  </div>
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
                      {uiCfg.dailyReminderTitle || 'Daily Reminder'}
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
                <Metric label={`Total ${recordPlural}`} value={overview?.stats?.total ?? 0} />
                <Metric label="Active" value={overview?.stats?.active ?? 0} tone="emerald" />
                <Metric
                  label={uiCfg.overdueBadge || 'Overdue'}
                  value={overview?.stats?.expired ?? 0}
                  tone="red"
                  actionLabel={batchBtnLabel('expired', `Send ${uiCfg.overdueBadge || 'Overdue'}`)}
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
                      placeholder={uiCfg.searchPlaceholder || `Search ${recordPlural.toLowerCase()}...`}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="px-3.5 py-2 rounded-xl sm:rounded-lg border border-neutral-300 text-sm w-full lg:w-64 focus:outline-none focus:border-[#111214]"
                    />

                    <div className="flex flex-wrap items-center gap-2">
                      <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-neutral-100 p-1 rounded-xl sm:rounded-lg w-full sm:w-auto">
                        {[
                          { id: 'all', label: `All (${clients.length})` },
                          { id: 'pending', label: `Pending (${pendingCount})` },
                          {
                            id: 'expiring',
                            label: `${uiCfg.dueSoonBadge || 'Due Soon'} (${tenant?.reminder_days_before ?? 3}d) (${expiringCount})`
                          },
                          { id: 'expired', label: `${uiCfg.overdueBadge || 'Overdue'} (${expiredCount})` }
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

                      {workflowStatuses && (
                        <select
                          aria-label="Filter by workflow stage"
                          value={stageFilter}
                          onChange={(e) => setStageFilter(e.target.value)}
                          className="px-2.5 py-1.5 rounded-lg border border-neutral-300 bg-white text-xs font-medium text-[#111214] focus:outline-none focus:border-[#111214] cursor-pointer"
                        >
                          <option value="all">All Stages</option>
                          {workflowStatuses.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>
                      )}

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
                          {batchBtnLabel(
                            'expiring',
                            `Send ${uiCfg.dueSoonBadge || 'Due Soon'} (${expiringCount})`
                          )}
                        </button>
                      )}

                      {statusFilter === 'expired' && (
                        <button
                          onClick={() => handleSendGroupReminder('expired')}
                          disabled={isBatchDisabled('expired', expiredCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel(
                            'expired',
                            `Send ${uiCfg.overdueBadge || 'Overdue'} (${expiredCount})`
                          )}
                        </button>
                      )}

                      {statusFilter === 'all' && (
                        <button
                          onClick={() => handleSendGroupReminder('expiring')}
                          disabled={isBatchDisabled('expiring', expiringCount)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-neutral-300 bg-white hover:bg-neutral-50 disabled:opacity-40 text-[#111214] text-xs font-medium cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {batchBtnLabel(
                            'expiring',
                            `Send ${uiCfg.dueSoonBadge || 'Due Soon'} (${expiringCount})`
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    Anti-ban protection: 4–8s random delay between sends, 20s pause every 15 messages, 60s button cooldown.
                  </div>
                </div>

                {/* Mobile Record Cards */}
                <div className="md:hidden divide-y divide-neutral-100">
                  {filteredClients.length === 0 ? (
                    <div className="p-8 text-center text-xs text-neutral-500">
                      No {recordPlural.toLowerCase()} in this view.
                    </div>
                  ) : (
                    filteredClients.map((c) => {
                      const isExpired = c.expiry_date < today;
                      const daysLeft = diffDaysIso(today, c.expiry_date);
                      const isPreDue = daysLeft !== null && daysLeft >= 0 && daysLeft <= 3;
                      const extraEntries = getExtraEntries(c);
                      return (
                        <div key={c.id} className="p-4 space-y-3">
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() =>
                                openRemindModal(c, isPreDue || !isExpired ? 'delay_check' : null, 2)
                              }
                              title="Tap to send WhatsApp message / ask 2 days delay"
                              className="w-10 h-10 rounded-full bg-neutral-100 border border-neutral-200 text-[#111214] font-semibold text-xs flex items-center justify-center shrink-0 cursor-pointer hover:bg-amber-50 hover:border-amber-300"
                            >
                              {initials(c.name)}
                            </button>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      openRemindModal(
                                        c,
                                        isPreDue || !isExpired ? 'delay_check' : null,
                                        2
                                      )
                                    }
                                    className="font-semibold text-sm text-[#111214] truncate text-left underline decoration-neutral-300 underline-offset-2 cursor-pointer"
                                  >
                                    {c.name}
                                  </button>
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
                                      Daily Off
                                    </span>
                                  )}
                                  {isPreDue && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                                      {daysLeft === 0
                                        ? 'Due Today'
                                        : daysLeft === 1
                                          ? '1d left'
                                          : `${daysLeft}d left`}
                                    </span>
                                  )}
                                  {Boolean(c.notify_staff) && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 shrink-0">
                                      Staff ({c.internal_reminder_days ?? 3}d)
                                    </span>
                                  )}
                                  {Boolean(c.notify_owner) && (
                                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 shrink-0">
                                      Owner ({c.internal_reminder_days ?? 3}d)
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
                              <button
                                type="button"
                                onClick={() =>
                                  openRemindModal(
                                    c,
                                    isPreDue || !isExpired ? 'delay_check' : null,
                                    2
                                  )
                                }
                                className="w-full flex items-center justify-between text-xs text-neutral-500 mt-0.5 text-left cursor-pointer"
                              >
                                <span className="font-mono tabular-nums">
                                  {c.phone} · {c.plan} (₹{c.amount})
                                </span>
                                <span className={`font-mono ${isExpired ? 'text-red-600 font-medium' : ''}`}>
                                  {dueDateLabel}: {c.expiry_date}
                                </span>
                              </button>
                              {(workflowStatuses || extraEntries.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                  {workflowStatuses && (
                                    <select
                                      aria-label={`Stage for ${c.name}`}
                                      value={c.workflow_status || workflowStatuses[0]}
                                      onChange={(e) => handleQuickStageChange(c, e.target.value)}
                                      className="text-[11px] font-semibold px-2 py-0.5 rounded-md border border-indigo-200 bg-indigo-50 text-indigo-700"
                                    >
                                      {workflowStatuses.map((st) => (
                                        <option key={st} value={st}>
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  {extraEntries.map((item) => (
                                    <span
                                      key={item.key}
                                      className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700"
                                    >
                                      {item.label}: {item.value}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => openEditClientModal(c)}
                              className="p-2 rounded-xl border border-neutral-200 bg-white text-neutral-700"
                              title={`Edit ${recordSingular}`}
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
                            {workflowStatuses && (
                              <button
                                onClick={() => openStageModal(c)}
                                className="flex-1 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-medium text-indigo-700 flex items-center justify-center gap-1"
                              >
                                <Send className="w-3.5 h-3.5" />
                                {uiCfg.readyActionLabel || 'Ready Notify'}
                              </button>
                            )}
                            <button
                              onClick={() => openRemindModal(c, 'delay_check', 2)}
                              className="flex-1 py-2 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-800 flex items-center justify-center gap-1"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Ask +2d
                            </button>
                            <button
                              onClick={() => openRemindModal(c)}
                              className="flex-1 py-2 rounded-xl border border-neutral-200 bg-neutral-50 text-xs font-medium text-[#111214] flex items-center justify-center gap-1.5"
                            >
                              <Send className="w-3.5 h-3.5" />
                              {c.paid_status === 'Pending'
                                ? 'Send Pending'
                                : isExpired
                                  ? `Send ${uiCfg.overdueBadge || 'Overdue'}`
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
                      No {recordPlural.toLowerCase()} in this view. Click{' '}
                      <strong>{uiCfg.addButtonLabel || `Add ${recordSingular}`}</strong> to add one.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="bg-neutral-50/80 text-[11px] font-medium uppercase tracking-wider text-neutral-500 border-b border-neutral-200">
                          <tr>
                            <th className="px-5 py-2.5">{recordSingular}</th>
                            <th className="px-5 py-2.5">{serviceLabel}</th>
                            {workflowStatuses && <th className="px-5 py-2.5">Stage</th>}
                            <th className="px-5 py-2.5">Amount</th>
                            <th className="px-5 py-2.5">{dueDateLabel}</th>
                            <th className="px-5 py-2.5">Payment</th>
                            <th className="px-5 py-2.5">Reminded</th>
                            <th className="px-5 py-2.5 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-neutral-100">
                          {filteredClients.map((c) => {
                            const isExpired = c.expiry_date < today;
                            const extraEntries = getExtraEntries(c);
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
                                    {Boolean(c.notify_staff) && (
                                      <span
                                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700"
                                        title={`Staff alert (${c.internal_reminder_days ?? 3}d before ${dueDateLabel}): ${c.staff_phone || tenant?.staff_whatsapp_number || 'Configured'}`}
                                      >
                                        Staff ({c.internal_reminder_days ?? 3}d)
                                      </span>
                                    )}
                                    {Boolean(c.notify_owner) && (
                                      <span
                                        className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-violet-50 text-violet-700"
                                        title={`Owner alert (${c.internal_reminder_days ?? 3}d before ${dueDateLabel}): ${tenant?.owner_whatsapp_number || tenant?.owner_phone || 'Owner'}`}
                                      >
                                        Owner ({c.internal_reminder_days ?? 3}d)
                                      </span>
                                    )}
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
                                <td className="px-5 py-3 text-xs text-neutral-700">
                                  <div className="font-medium text-neutral-800">{c.plan}</div>
                                  {extraEntries.length > 0 && (
                                    <div className="flex flex-wrap gap-1 mt-1">
                                      {extraEntries.map((item) => (
                                        <span
                                          key={item.key}
                                          className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600"
                                        >
                                          {item.label}: {item.value}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                {workflowStatuses && (
                                  <td className="px-5 py-3 text-xs">
                                    <select
                                      aria-label={`Stage for ${c.name}`}
                                      value={c.workflow_status || workflowStatuses[0]}
                                      onChange={(e) => handleQuickStageChange(c, e.target.value)}
                                      className="px-2 py-1 rounded-lg border border-indigo-200 bg-indigo-50/70 text-xs font-semibold text-indigo-800 cursor-pointer"
                                    >
                                      {workflowStatuses.map((st) => (
                                        <option key={st} value={st}>
                                          {st}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                )}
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
                                        Send {uiCfg.overdueBadge || 'Overdue'}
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
                                  <div>{c.last_reminded_date || '—'}</div>
                                  {(Boolean(c.notify_owner) || Boolean(c.notify_staff)) && (
                                    <div className="text-[10px] mt-0.5">
                                      {c.internal_reminded_date ? (
                                        <span className="text-emerald-600">
                                          Team: {c.internal_reminded_date}
                                        </span>
                                      ) : (
                                        <span className="text-indigo-600">
                                          Team: {addDaysIso(c.expiry_date, -Number(c.internal_reminder_days ?? 3))}
                                        </span>
                                      )}
                                    </div>
                                  )}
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
                                  {workflowStatuses && (
                                    <button
                                      onClick={() => openStageModal(c)}
                                      className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 transition cursor-pointer"
                                    >
                                      <Send className="w-3 h-3" />
                                      {uiCfg.readyActionLabel || 'Ready Notify'}
                                    </button>
                                  )}
                                  <button
                                    onClick={() => openRemindModal(c, 'delay_check', 2)}
                                    title={`Ask ${c.name} if +2 days delivery extension is okay`}
                                    className="inline-flex items-center gap-1 text-xs font-medium px-2.5 py-1 rounded-md border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 transition cursor-pointer"
                                  >
                                    <Clock className="w-3 h-3" />
                                    Ask +2d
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

              {/* Mobile Prominent Add Record CTA */}
              <button
                onClick={openAddClientModal}
                className="sm:hidden w-full py-3 rounded-2xl bg-[#111214] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {uiCfg.addButtonLabel || `Add ${recordSingular}`}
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

          {/* REMINDERS & TEMPLATE EDITOR TAB */}
          {tab === 'reminders' && settingsForm && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleSaveSettings}
                className="lg:col-span-7 bg-white rounded-2xl sm:rounded-xl border border-neutral-200 p-5 sm:p-6 space-y-5"
              >
                <div className="flex items-center justify-between border-b border-neutral-100 pb-4">
                  <div>
                    <h2 className="text-base font-semibold text-[#111214]">
                      {uiCfg.dailyReminderTitle || 'Daily Reminder'}
                    </h2>
                    <p className="text-xs text-neutral-500">
                      {uiCfg.dailyReminderSubtitle || 'Automated daily WhatsApp messages (IST).'}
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
                        setSettingsForm((prev) => ({
                          ...prev,
                          messageLanguage: lang,
                          dailyCheckinTemplate: getPresetTemplate(activePreset.key, 'daily_checkin', lang),
                          readyTemplate: getPresetTemplate(activePreset.key, 'ready_alert', lang),
                          expiryTemplate: getPresetTemplate(activePreset.key, 'expiring', lang),
                          pendingTemplate: getPresetTemplate(activePreset.key, 'pending', lang),
                          expiredTemplate: getPresetTemplate(activePreset.key, 'expired', lang),
                          paidTemplate: getPresetTemplate(activePreset.key, 'paid', lang)
                        }));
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
                      {['06:00', '08:00', '10:00', '18:00'].map((t) => (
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
                      Days Before {dueDateLabel}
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

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <Input
                    label="Business / Shop Name"
                    value={settingsForm.gymName}
                    onChange={(v) => setSettingsForm({ ...settingsForm, gymName: v })}
                    required
                  />
                  <Input
                    label="Default Staff WhatsApp (with 91)"
                    type="tel"
                    value={settingsForm.staffWhatsappNumber || ''}
                    onChange={(v) => setSettingsForm({ ...settingsForm, staffWhatsappNumber: v })}
                    placeholder="e.g. 919876543210"
                  />
                  <Input
                    label="Custom Payment Alert Phone (Optional CC)"
                    type="tel"
                    value={settingsForm.customNotifyPhone}
                    onChange={(v) => setSettingsForm({ ...settingsForm, customNotifyPhone: v })}
                    placeholder="e.g. 919876543210"
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <div className="text-[11px] font-mono text-neutral-500 flex flex-wrap gap-1.5">
                    <span>Placeholders:</span>
                    {[
                      '{{name}}',
                      '{{plan}}',
                      '{{service}}',
                      '{{expiry}}',
                      '{{due_date}}',
                      '{{amount}}',
                      '{{shop}}',
                      ...extraFields.map((f) => `{{extra.${f.key}}}`)
                    ].map((ph) => (
                      <span
                        key={ph}
                        className="px-1.5 py-0.5 rounded bg-neutral-100 text-neutral-700"
                      >
                        {ph}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const lang = settingsForm.messageLanguage;
                      setSettingsForm((prev) => ({
                        ...prev,
                        dailyCheckinTemplate: getPresetTemplate(activePreset.key, 'daily_checkin', lang),
                        readyTemplate: getPresetTemplate(activePreset.key, 'ready_alert', lang),
                        expiryTemplate: getPresetTemplate(activePreset.key, 'expiring', lang),
                        pendingTemplate: getPresetTemplate(activePreset.key, 'pending', lang),
                        expiredTemplate: getPresetTemplate(activePreset.key, 'expired', lang),
                        paidTemplate: getPresetTemplate(activePreset.key, 'paid', lang)
                      }));
                    }}
                    className="text-[11px] font-semibold text-indigo-600 hover:underline shrink-0 ml-2 cursor-pointer"
                  >
                    Reset to Preset Defaults
                  </button>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-neutral-700">
                      Daily Check-In / Status Reminder Template
                    </label>
                    <span className="text-[11px] font-mono text-neutral-400">
                      {(settingsForm.dailyCheckinTemplate || '').length}/500
                    </span>
                  </div>
                  <textarea
                    rows={2}
                    maxLength={500}
                    value={settingsForm.dailyCheckinTemplate}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, dailyCheckinTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Stage / Ready Alert Template ({uiCfg.readyActionLabel || 'Ready Notify'})
                  </label>
                  <textarea
                    rows={2}
                    value={settingsForm.readyTemplate}
                    onChange={(e) =>
                      setSettingsForm({ ...settingsForm, readyTemplate: e.target.value })
                    }
                    className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      {uiCfg.dueSoonBadge || 'Due Soon'} ({settingsForm.reminderDaysBefore}d) Template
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
                      Pending Payment / Balance Template
                    </label>
                    <textarea
                      rows={3}
                      value={settingsForm.pendingTemplate}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, pendingTemplate: e.target.value })
                      }
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      {uiCfg.overdueBadge || 'Overdue'} Reminder Template
                    </label>
                    <textarea
                      rows={3}
                      value={settingsForm.expiredTemplate}
                      onChange={(e) =>
                        setSettingsForm({ ...settingsForm, expiredTemplate: e.target.value })
                      }
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 text-sm focus:outline-none focus:border-[#111214]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Paid Receipt Confirmation Template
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
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-neutral-100">
                  <div className="flex flex-wrap items-center gap-2">
                    {activePreset.key === 'gym' && (
                      <button
                        type="button"
                        onClick={handleRunReminderNow}
                        disabled={runningReminder}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-neutral-300 text-neutral-700 hover:bg-neutral-50 text-xs font-medium cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {runningReminder ? 'Running...' : 'Test Reminder Batch Now'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRunInternalNow}
                      disabled={runningInternal}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 text-indigo-700 hover:bg-indigo-100 text-xs font-medium cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {runningInternal
                        ? 'Sending Team Alerts...'
                        : `Send Due Staff/Owner Alerts${
                            overview?.stats?.preDueTeamAlerts
                              ? ` (${overview.stats.preDueTeamAlerts})`
                              : ''
                          }`}
                    </button>
                  </div>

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
                      <h3 className="text-sm font-semibold text-[#111214]">Shop Logo</h3>
                      <p className="text-[11px] text-neutral-500 truncate">
                        Shown on your shop workspace badge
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
                    Daily WhatsApp Preview ({settingsForm.dailyReminderTime} IST)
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
                      {renderPreview(
                        settingsForm.dailyCheckinTemplate,
                        buildTemplateVars(
                          { ...tenant, gym_name: settingsForm.gymName || tenant?.gym_name },
                          sampleRecord
                        )
                      )}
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

          {/* DAILY BUSINESS REPORTS TAB */}
          {tab === 'reports' && (
            <div className="space-y-5">
              {waState.status === 'connected' ? (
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
                      Link your shop&apos;s WhatsApp Web session via QR code to send automated 10:00 PM IST daily business reports.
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
                        Delivered exclusively to this number at 10:00 PM IST via your connected WhatsApp Web session.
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
                          <div className="text-[11px] text-slate-500">
                            {reportLabels.totalRecords || `Total ${recordPlural}`}
                          </div>
                          <div className="text-base font-bold tabular-nums text-slate-900">
                            {dailyReportData.livePreview.totalMembers}
                          </div>
                        </div>
                        <div className="rounded-xl bg-emerald-50 border border-emerald-100 p-2.5">
                          <div className="text-[11px] text-emerald-700">
                            {reportLabels.paidToday || 'Paid Today'}
                          </div>
                          <div className="text-base font-bold tabular-nums text-emerald-800">
                            {dailyReportData.livePreview.paidToday}
                          </div>
                        </div>
                        <div className="rounded-xl bg-amber-50 border border-amber-100 p-2.5">
                          <div className="text-[11px] text-amber-700">
                            {reportLabels.pendingPayments || 'Pending'}
                          </div>
                          <div className="text-base font-bold tabular-nums text-amber-800">
                            {dailyReportData.livePreview.pendingPayments}
                          </div>
                        </div>
                        <div className="rounded-xl bg-orange-50 border border-orange-100 p-2.5">
                          <div className="text-[11px] text-orange-700">
                            {reportLabels.unpaidRecords || 'Unpaid'}
                          </div>
                          <div className="text-base font-bold tabular-nums text-orange-800">
                            {dailyReportData.livePreview.unpaidMembers}
                          </div>
                        </div>
                        <div className="rounded-xl bg-indigo-50 border border-indigo-100 p-2.5">
                          <div className="text-[11px] text-indigo-700">
                            {uiCfg.dueSoonBadge || 'Due Soon'} 7d
                          </div>
                          <div className="text-base font-bold tabular-nums text-indigo-800">
                            {dailyReportData.livePreview.expiringMemberships}
                          </div>
                        </div>
                        <div className="rounded-xl bg-red-50 border border-red-100 p-2.5">
                          <div className="text-[11px] text-red-700">
                            {uiCfg.overdueBadge || 'Overdue'}
                          </div>
                          <div className="text-base font-bold tabular-nums text-red-800">
                            {dailyReportData.livePreview.expiredMemberships}
                          </div>
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#111214] text-white px-4 py-3 flex items-center justify-between">
                        <span className="text-xs text-neutral-300">
                          {reportLabels.todaysCollection || "Today's Collection"}
                        </span>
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
                                  via WhatsApp Web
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
          { id: 'clients', label: recordPlural, icon: Users },
          { id: 'reminders', label: 'Templates', icon: Clock },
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
                      ? `Paid · ${dueDateLabel}: ${chatModalClient.expiry_date}`
                      : chatMessages.some((m) => m.direction === 'inbound' && m.paymentSignal)
                        ? 'Payment reply detected!'
                        : `${dueDateLabel}: ${chatModalClient.expiry_date} · No paid reply yet`}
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
                    Incoming replies &amp; payment screenshots appear here automatically when WhatsApp Web is connected.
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

            {/* Quick delay-check & compose footer */}
            {waState.status === 'connected' && chatModalClient && (
              <div className="bg-[#F0F2F5] border-t border-[#E9EDEF] px-3 pt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setChatReplyText(
                      formatClientDelayCheckMessage({
                        tenant,
                        client: chatModalClient,
                        delayDays: 2,
                        language: messageLanguage
                      })
                    )
                  }
                  className="text-[11px] font-medium px-2.5 py-1 rounded-full border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer transition"
                >
                  Ask: Urgent work — 2 days thalli okay-va?
                </button>
              </div>
            )}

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
              Status: <strong>{reportPreviewModal.status}</strong> · Delivery:{' '}
              <strong>WhatsApp Web</strong>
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
          title={
            editingClient
              ? `Edit ${recordSingular} — ${editingClient.name}`
              : uiCfg.addButtonLabel || `Add ${recordSingular}`
          }
          onClose={() => {
            setShowAddClient(false);
            setEditingClient(null);
          }}
        >
          <form onSubmit={handleSaveClient} className="space-y-3">
            <input
              ref={vcfInputRef}
              type="file"
              accept=".vcf,text/vcard"
              onChange={handleVcfFileSelected}
              className="hidden"
            />
            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-emerald-950">
                    Add from Phone Contacts
                  </div>
                  <div className="text-[11px] text-emerald-800/80">
                    {contactPickerReady
                      ? 'Pick name & number directly from your mobile contacts.'
                      : 'Pick via Android Chrome or import a .vcf contact file from your phone.'}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePickPhoneContact('client')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer transition"
                  >
                    <BookUser className="w-3.5 h-3.5" />
                    Pick Contact
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPickingTarget('client');
                      vcfInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-emerald-900 text-xs font-medium cursor-pointer transition"
                  >
                    <Upload className="w-3 h-3" />
                    .vcf
                  </button>
                </div>
              </div>

              {contactStatus && (
                <div className="text-[11px] text-emerald-900 bg-white/80 border border-emerald-200 rounded-lg px-2.5 py-1.5">
                  {contactStatus}
                </div>
              )}

              {vcfContacts.length > 0 && (
                <div className="bg-white border border-emerald-200 rounded-lg p-2 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="text"
                      value={vcfSearch}
                      onChange={(e) => setVcfSearch(e.target.value)}
                      placeholder="Search loaded contacts..."
                      className="flex-1 px-2.5 py-1 rounded-md border border-neutral-300 text-xs focus:outline-none focus:border-emerald-600"
                    />
                    <button
                      type="button"
                      onClick={() => setVcfContacts([])}
                      className="text-[11px] text-neutral-500 hover:text-neutral-800 px-1.5 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-neutral-100">
                    {vcfContacts
                      .filter((ct) => {
                        const q = vcfSearch.trim().toLowerCase();
                        if (!q) return true;
                        return (
                          ct.name.toLowerCase().includes(q) ||
                          (ct.phone && ct.phone.includes(q))
                        );
                      })
                      .slice(0, 40)
                      .map((ct, idx) => (
                        <button
                          key={`${ct.phone}-${idx}`}
                          type="button"
                          onClick={() => {
                            applyPickedContact(ct, pickingTarget);
                            setVcfContacts([]);
                          }}
                          className="w-full text-left px-2 py-1.5 hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                        >
                          <span className="font-medium text-neutral-900 truncate">{ct.name}</span>
                          <span className="font-mono text-[11px] text-neutral-500 shrink-0">
                            {ct.phone || 'No number'}
                          </span>
                        </button>
                      ))}
                  </div>
                </div>
              )}
            </div>

            <Input
              label={`${recordSingular} / Customer Name`}
              value={clientForm.name}
              onChange={(v) => setClientForm({ ...clientForm, name: v })}
              required
            />
            <Input
              label="Phone (with 91)"
              type="tel"
              value={clientForm.phone}
              onChange={(v) => setClientForm({ ...clientForm, phone: v })}
              placeholder="e.g. 919876543210"
              required
            />
            {pickedAltPhones.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 -mt-1.5">
                <span className="text-[10px] text-neutral-500">Contact numbers:</span>
                {pickedAltPhones.map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    onClick={() => setClientForm({ ...clientForm, phone: ph })}
                    className={`text-[11px] font-mono px-2 py-0.5 rounded-full border cursor-pointer ${
                      clientForm.phone === ph
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50'
                    }`}
                  >
                    {ph}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  {serviceLabel}
                </label>
                <input
                  type="text"
                  list="service-options-list"
                  required
                  value={clientForm.plan}
                  onChange={(e) => setClientForm({ ...clientForm, plan: e.target.value })}
                  placeholder={`Type or pick ${serviceLabel.toLowerCase()}`}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                />
                <datalist id="service-options-list">
                  {serviceOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>
              <Input
                label="Amount (₹)"
                type="number"
                value={clientForm.amount}
                onChange={(v) => setClientForm({ ...clientForm, amount: v })}
                required
              />
            </div>
            {serviceOptions.length > 0 && (
              <div className="flex flex-wrap gap-1.5 -mt-1">
                {serviceOptions
                  .filter((opt) => opt.toLowerCase() !== 'custom')
                  .map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setClientForm({ ...clientForm, plan: opt })}
                      className={`text-[11px] px-2.5 py-0.5 rounded-full border transition cursor-pointer ${
                        clientForm.plan === opt
                          ? 'bg-[#111214] text-white border-[#111214]'
                          : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Input
                label={startDateLabel}
                type="date"
                value={clientForm.startDate}
                onChange={(v) => setClientForm({ ...clientForm, startDate: v })}
                required
              />
              <Input
                label={dueDateLabel}
                type="date"
                value={clientForm.expiryDate}
                onChange={(v) => setClientForm({ ...clientForm, expiryDate: v })}
                required
              />
            </div>
            <div className={`grid ${workflowStatuses ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
              {workflowStatuses && (
                <div>
                  <label className="block text-xs font-medium text-neutral-700 mb-1">
                    Workflow Stage
                  </label>
                  <select
                    value={clientForm.workflowStatus || workflowStatuses[0]}
                    onChange={(e) => setClientForm({ ...clientForm, workflowStatus: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white"
                  >
                    {workflowStatuses.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Payment Status
                </label>
                <select
                  value={clientForm.paidStatus}
                  onChange={(e) => setClientForm({ ...clientForm, paidStatus: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white"
                >
                  <option value="Pending">Pending</option>
                  <option value="Paid">Paid</option>
                </select>
              </div>
            </div>

            {extraFields.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  {activePreset.label} Details
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {extraFields.map((field) => (
                    <Input
                      key={field.key}
                      label={field.label}
                      type={field.type || 'text'}
                      placeholder={field.placeholder || ''}
                      value={clientForm.extraData?.[field.key] ?? ''}
                      onChange={(val) =>
                        setClientForm((prev) => ({
                          ...prev,
                          extraData: { ...(prev.extraData || {}), [field.key]: val }
                        }))
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-900">
                  Daily Automated Reminder ({tenant?.daily_reminder_time || '06:00'} IST)
                </div>
                <div className="text-[11px] text-slate-500">
                  {clientForm.optIn
                    ? 'ON — receives daily & batch WhatsApp reminders'
                    : 'OFF — excluded from daily & batch reminders'}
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

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2.5">
              {(() => {
                const daysBefore = Math.max(
                  0,
                  Math.min(30, Number(clientForm.internalReminderDays ?? 3))
                );
                const scheduledDate = addDaysIso(clientForm.expiryDate, -daysBefore);
                const teamPreview = formatInternalTeamReminderMessage({
                  tenant: tenant || {
                    gym_name: 'Your Shop',
                    business_type: activePreset.key,
                    message_language: messageLanguage
                  },
                  client: {
                    name: clientForm.name || 'Client Name',
                    phone: clientForm.phone || '91XXXXXXXXXX',
                    plan: clientForm.plan,
                    workflow_status: clientForm.workflowStatus,
                    expiry_date: clientForm.expiryDate,
                    amount: clientForm.amount,
                    paid_status: clientForm.paidStatus,
                    extra_data: clientForm.extraData,
                    internal_reminder_days: daysBefore
                  },
                  role:
                    clientForm.notifyOwner && clientForm.notifyStaff
                      ? 'owner_staff'
                      : clientForm.notifyOwner
                        ? 'owner'
                        : 'staff',
                  daysLeft: daysBefore
                });

                return (
                  <>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">
                          Remind Staff &amp; Owner (Internal WhatsApp Alert)
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Auto-reminds your team{' '}
                          <span className="font-semibold text-slate-700">
                            {daysBefore} day(s) before {dueDateLabel}
                          </span>
                          {scheduledDate ? (
                            <>
                              {' '}
                              (on{' '}
                              <span className="font-mono font-semibold text-indigo-700">
                                {formatIstDisplayDate(scheduledDate)}
                              </span>
                              )
                            </>
                          ) : null}
                          {activePreset.key === 'tailoring' ? ' to start stitching.' : '.'}
                        </div>
                      </div>
                      {(clientForm.notifyStaff || clientForm.notifyOwner) && scheduledDate && (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 shrink-0">
                          Alert: {formatIstDisplayDate(scheduledDate)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <label className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2 cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800">Remind Staff</div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {clientForm.staffPhone ||
                              tenant?.staff_whatsapp_number ||
                              'Enter staff number'}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(clientForm.notifyStaff)}
                          onChange={(e) => {
                            const next = e.target.checked;
                            setClientForm({
                              ...clientForm,
                              notifyStaff: next,
                              staffPhone:
                                clientForm.staffPhone || tenant?.staff_whatsapp_number || ''
                            });
                          }}
                          className="accent-indigo-600 w-4 h-4 shrink-0"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2 cursor-pointer">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-800">Remind Owner</div>
                          <div className="text-[10px] font-mono text-slate-500 truncate">
                            {tenant?.owner_whatsapp_number || tenant?.owner_phone || 'Owner WA'}
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          checked={Boolean(clientForm.notifyOwner)}
                          onChange={(e) =>
                            setClientForm({ ...clientForm, notifyOwner: e.target.checked })
                          }
                          className="accent-indigo-600 w-4 h-4 shrink-0"
                        />
                      </label>
                    </div>

                    {clientForm.notifyStaff && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label className="block text-xs font-medium text-neutral-700">
                            Staff WhatsApp Number (with 91)
                          </label>
                          <button
                            type="button"
                            onClick={() => handlePickPhoneContact('staff')}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-700 hover:underline cursor-pointer"
                          >
                            <BookUser className="w-3 h-3" />
                            From Contacts
                          </button>
                        </div>
                        <input
                          type="tel"
                          value={clientForm.staffPhone}
                          onChange={(e) =>
                            setClientForm({ ...clientForm, staffPhone: e.target.value })
                          }
                          placeholder="e.g. 919876543210"
                          required
                          className="w-full px-3.5 py-2 rounded-xl bg-white border border-neutral-300 text-sm text-[#111214] placeholder:text-neutral-400 focus:outline-none focus:border-[#111214] focus:ring-2 focus:ring-neutral-900/10"
                        />
                      </div>
                    )}

                    {(clientForm.notifyStaff || clientForm.notifyOwner) && (
                      <>
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white border border-slate-200 px-3 py-2">
                          <span className="text-xs font-medium text-slate-700">
                            Remind Before {dueDateLabel}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {[1, 2, 3, 5, 7].map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() =>
                                  setClientForm({ ...clientForm, internalReminderDays: d })
                                }
                                className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border cursor-pointer transition ${
                                  daysBefore === d
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {d}d
                              </button>
                            ))}
                            <input
                              type="number"
                              min="0"
                              max="30"
                              aria-label={`Days before ${dueDateLabel}`}
                              value={clientForm.internalReminderDays ?? 3}
                              onChange={(e) =>
                                setClientForm({
                                  ...clientForm,
                                  internalReminderDays:
                                    e.target.value === '' ? 0 : Number(e.target.value)
                                })
                              }
                              className="w-12 px-1.5 py-0.5 rounded-md border border-slate-300 text-xs font-mono text-center"
                            />
                          </div>
                        </div>

                        <div className="rounded-lg bg-white border border-slate-200 p-2.5 space-y-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                            WhatsApp Alert Preview (sent {daysBefore}d before {dueDateLabel})
                          </div>
                          <div className="text-[11px] text-slate-700 whitespace-pre-wrap leading-relaxed">
                            {teamPreview}
                          </div>
                        </div>

                        <label className="flex items-center gap-2 text-xs text-slate-700 pt-0.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(clientForm.sendInternalNow)}
                            onChange={(e) =>
                              setClientForm({ ...clientForm, sendInternalNow: e.target.checked })
                            }
                            className="accent-indigo-600 w-3.5 h-3.5"
                          />
                          Also send WhatsApp alert right now on save (scheduled alert runs{' '}
                          {daysBefore}d before {dueDateLabel})
                        </label>
                      </>
                    )}
                  </>
                );
              })()}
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
              <button
                type="submit"
                disabled={savingClient}
                className="px-4 py-2 text-xs font-medium rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
              >
                {savingClient
                  ? 'Saving...'
                  : editingClient
                    ? 'Save Changes'
                    : `Save ${recordSingular}`}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {stageModal && workflowStatuses && (
        <Modal
          title={`${uiCfg.readyActionLabel || 'Stage Update'} — ${stageModal.name}`}
          subtitle={`Update ${recordSingular.toLowerCase()} stage and optionally send WhatsApp notification via WhatsApp Web.`}
          onClose={() => setStageModal(null)}
        >
          <form onSubmit={handleSaveStageSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Target Stage
                </label>
                <select
                  value={stageForm.workflowStatus}
                  onChange={(e) => setStageForm({ ...stageForm, workflowStatus: e.target.value })}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                >
                  {workflowStatuses.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-neutral-700 mb-1">
                  Language
                </label>
                <select
                  value={stageForm.language}
                  onChange={(e) => {
                    const lang = e.target.value;
                    setStageForm({
                      ...stageForm,
                      language: lang,
                      customMessage: formatClientTemplate(stageModal, 'ready_alert', lang)
                    });
                  }}
                  className="w-full px-3 py-2.5 rounded-xl border border-neutral-300 text-sm bg-white focus:outline-none focus:border-[#111214]"
                >
                  <option value="tanglish">Tanglish</option>
                  <option value="english">English</option>
                </select>
              </div>
            </div>

            <div className="rounded-xl bg-[#F6F6F3] border border-neutral-200 p-3.5 space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-[#111214] cursor-pointer">
                <input
                  type="checkbox"
                  checked={stageForm.sendWhatsApp}
                  onChange={(e) => setStageForm({ ...stageForm, sendWhatsApp: e.target.checked })}
                  className="accent-[#111214] w-4 h-4"
                />
                Send WhatsApp stage / ready notification (Balance: ₹{stageModal.amount})
              </label>

              {stageForm.sendWhatsApp && (
                <>
                  <Input
                    label="Recipient Phone"
                    type="tel"
                    value={stageForm.recipientPhone}
                    onChange={(v) => setStageForm({ ...stageForm, recipientPhone: v })}
                    required
                  />
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      WhatsApp Message
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={stageForm.customMessage}
                      onChange={(e) => setStageForm({ ...stageForm, customMessage: e.target.value })}
                      className="w-full px-3.5 py-2 rounded-xl border border-neutral-300 bg-white text-sm focus:outline-none focus:border-[#111214]"
                    />
                  </div>
                  {headerImageUrl && (
                    <label className="flex items-center gap-2 text-xs text-neutral-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stageForm.includeImage}
                        onChange={(e) =>
                          setStageForm({ ...stageForm, includeImage: e.target.checked })
                        }
                        className="accent-[#111214]"
                      />
                      Attach shop header image
                    </label>
                  )}
                </>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setStageModal(null)}
                className="px-3.5 py-2 text-xs font-medium rounded-xl border border-neutral-200 text-neutral-600 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingStage}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {savingStage
                  ? 'Saving...'
                  : stageForm.sendWhatsApp
                    ? 'Save Stage & Send'
                    : 'Save Stage'}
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
              : `Mark Paid and dispatch WhatsApp receipt to the ${recordSingular.toLowerCase()} or a custom number.`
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

              <div className={`grid ${workflowStatuses ? 'grid-cols-2' : 'grid-cols-1'} gap-3`}>
                <Input
                  label={`New ${dueDateLabel}`}
                  type="date"
                  value={paidForm.newExpiry}
                  onChange={(v) => setPaidForm({ ...paidForm, newExpiry: v })}
                />
                {workflowStatuses && (
                  <div>
                    <label className="block text-xs font-medium text-neutral-700 mb-1">
                      Workflow Stage
                    </label>
                    <select
                      value={paidForm.workflowStatus}
                      onChange={(e) => setPaidForm({ ...paidForm, workflowStatus: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-neutral-300 text-sm bg-white"
                    >
                      {workflowStatuses.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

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
          title={`Send Message — ${remindModal.name}`}
          subtitle={`${dueDateLabel}: ${remindModal.expiry_date} · Choose a quick option or edit message before sending.`}
          onClose={() => setRemindModal(null)}
        >
          <form onSubmit={handleSendOneReminder} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-neutral-700 mb-1.5">
                Quick Message Option
              </label>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { id: 'delay_check', label: 'Urgent Work (+2d Delay?)', highlight: true },
                  { id: 'expiring', label: uiCfg.dueSoonBadge || 'Due Soon' },
                  { id: 'pending', label: 'Pending Fee' },
                  { id: 'expired', label: uiCfg.overdueBadge || 'Overdue' },
                  ...(workflowStatuses
                    ? [{ id: 'ready_alert', label: uiCfg.readyActionLabel || 'Ready Alert' }]
                    : [])
                ].map((opt) => {
                  const active = remindForm.reason === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        setRemindForm({
                          ...remindForm,
                          reason: opt.id,
                          includeImage: opt.id === 'delay_check' ? false : remindForm.includeImage,
                          customMessage: formatClientTemplate(
                            remindModal,
                            opt.id,
                            remindForm.language,
                            remindForm.delayDays || 2
                          )
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer transition ${
                        active
                          ? opt.highlight
                            ? 'bg-amber-600 text-white border-amber-600'
                            : 'bg-[#111214] text-white border-[#111214]'
                          : opt.highlight
                            ? 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                            : 'bg-white text-neutral-600 border-neutral-200 hover:bg-neutral-50'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {remindForm.reason === 'delay_check' && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-medium text-amber-900">
                  Extend by:
                  {remindModal.expiry_date && (
                    <span className="ml-1.5 font-mono text-[11px] text-amber-700">
                      ({formatIstDisplayDate(remindModal.expiry_date)} →{' '}
                      {formatIstDisplayDate(
                        addDaysIso(remindModal.expiry_date, remindForm.delayDays || 2)
                      )}
                      )
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setRemindForm({
                          ...remindForm,
                          delayDays: d,
                          customMessage: formatClientTemplate(
                            remindModal,
                            'delay_check',
                            remindForm.language,
                            d
                          )
                        })
                      }
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border cursor-pointer ${
                        (remindForm.delayDays || 2) === d
                          ? 'bg-amber-700 text-white border-amber-700'
                          : 'bg-white text-amber-800 border-amber-200 hover:bg-amber-100'
                      }`}
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
              </div>
            )}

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
                      customMessage: formatClientTemplate(
                        remindModal,
                        remindForm.reason,
                        lang,
                        remindForm.delayDays || 2
                      )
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
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(remindForm.notifyStaff)}
                  onChange={(e) =>
                    setRemindForm({ ...remindForm, notifyStaff: e.target.checked })
                  }
                  disabled={!remindModal.staff_phone && !tenant?.staff_whatsapp_number}
                  className="accent-indigo-600"
                />
                <span>
                  Also notify Staff
                  {(remindModal.staff_phone || tenant?.staff_whatsapp_number) && (
                    <span className="text-[10px] font-mono text-slate-500 ml-1">
                      ({remindModal.staff_phone || tenant.staff_whatsapp_number})
                    </span>
                  )}
                </span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(remindForm.notifyOwner)}
                  onChange={(e) =>
                    setRemindForm({ ...remindForm, notifyOwner: e.target.checked })
                  }
                  disabled={!tenant?.owner_whatsapp_number && !tenant?.owner_phone}
                  className="accent-indigo-600"
                />
                <span>
                  Also notify Owner
                  {(tenant?.owner_whatsapp_number || tenant?.owner_phone) && (
                    <span className="text-[10px] font-mono text-slate-500 ml-1">
                      ({tenant.owner_whatsapp_number || tenant.owner_phone})
                    </span>
                  )}
                </span>
              </label>
            </div>
            {headerImageUrl && (
              <label className="flex items-center gap-2 text-xs text-neutral-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={remindForm.includeImage}
                  onChange={(e) => setRemindForm({ ...remindForm, includeImage: e.target.checked })}
                  className="accent-[#111214]"
                />
                Attach shop header image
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
    <div className="fixed inset-0 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4 z-50">
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-6 border border-neutral-200 shadow-lg max-h-[90vh] overflow-y-auto">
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
