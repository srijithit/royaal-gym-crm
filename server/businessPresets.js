export const PRESET_ORDER = ['gym', 'tailoring', 'hotel', 'salon', 'generic'];

export const BUSINESS_PRESETS = {
  gym: {
    key: 'gym',
    label: 'Gym / Fitness',
    badgeTone: 'indigo',
    recordSingular: 'Member',
    recordPlural: 'Members',
    serviceLabel: 'Plan',
    serviceOptions: ['Monthly', 'Quarterly', 'Yearly'],
    startDateLabel: 'Start Date',
    dueDateLabel: 'Expiry Date',
    workflowStatuses: null,
    readyStatus: null,
    extraFields: [],
    ui: {
      navRecordsLabel: 'Members & Billing',
      navRemindersLabel: 'Daily Reminders',
      dailyReminderTitle: '6 AM Daily Gym Reminder',
      dailyReminderSubtitle: 'Sends daily attendance motivation to active members.',
      dueSoonBadge: 'Expiring',
      overdueBadge: 'Expired',
      readyActionLabel: null,
      searchPlaceholder: 'Search members, phone, plan...',
      addButtonLabel: 'Add Member',
      defaultAmount: 1500,
      defaultDurationDays: 30,
      extendsDueDateOnPay: true
    },
    dailyReportLabels: {
      reportTitle: 'ROYAAL GYM PRO – DAILY REPORT',
      shopLabel: 'Gym Name',
      totalRecords: 'Total Members',
      paidToday: 'Paid Today',
      pendingPayments: 'Pending Payments',
      unpaidRecords: 'Unpaid Members',
      dueSoon: 'Membership Expiring (Next 7 Days)',
      overdue: 'Expired Memberships',
      todaysCollection: "Today's Collection",
      footerNote: 'This is your automated daily gym performance report.'
    },
    defaultTemplates: {
      tanglish: {
        daily_checkin:
          'Good morning {{name}}! Daily workout miss pannadhinga—gym-ku regular-aa vaanga. See you at {{gym}} today!',
        ready_alert:
          'Hi {{name}}, unga {{plan}} membership active-aa irukku at {{gym}}. Regular-aa workout pannunga!',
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
        ready_alert:
          'Hi {{name}}, your {{plan}} membership at {{gym}} is active. Have a great workout!',
        expiring:
          'Hi {{name}}, your {{plan}} membership expires on {{expiry}}. Reply to this message to renew. - {{gym}}',
        pending:
          'Hi {{name}}, your {{plan}} membership fee (Rs. {{amount}}) is pending. Please reply to this message to complete payment. - {{gym}}',
        expired:
          'Hi {{name}}, your {{plan}} membership expired on {{expiry}}. Reply to this message to renew your plan. - {{gym}}',
        paid:
          'Hi {{name}}, we received your {{plan}} membership payment (Rs. {{amount}}). New expiry: {{expiry}}. Thank you! - {{gym}}'
      }
    }
  },

  tailoring: {
    key: 'tailoring',
    label: 'Tailoring Shop',
    badgeTone: 'amber',
    recordSingular: 'Order',
    recordPlural: 'Orders',
    serviceLabel: 'Garment / Item',
    serviceOptions: ['Blouse', 'Chudidar', 'Shirt', 'Pant', 'Suit', 'Custom'],
    startDateLabel: 'Order Date',
    dueDateLabel: 'Delivery Date',
    workflowStatuses: ['Pending', 'Cutting', 'Stitching', 'Ready', 'Delivered'],
    readyStatus: 'Ready',
    extraFields: [
      {
        key: 'measurements',
        label: 'Measurements',
        type: 'text',
        placeholder: 'e.g. Chest 38, Waist 32, Sleeve 15'
      },
      {
        key: 'trial_date',
        label: 'Trial Date',
        type: 'date',
        placeholder: ''
      }
    ],
    ui: {
      navRecordsLabel: 'Orders & Billing',
      navRemindersLabel: 'Order Reminders',
      dailyReminderTitle: 'Daily Order Status Reminder',
      dailyReminderSubtitle: 'Sends stitching updates & delivery reminders for active orders.',
      dueSoonBadge: 'Due Soon',
      overdueBadge: 'Overdue',
      readyActionLabel: 'Ready Notify',
      searchPlaceholder: 'Search orders, phone, garment, measurements...',
      addButtonLabel: 'Add Order',
      defaultAmount: 850,
      defaultDurationDays: 7,
      extendsDueDateOnPay: false
    },
    dailyReportLabels: {
      reportTitle: 'TAILORING SHOP – DAILY REPORT',
      shopLabel: 'Shop Name',
      totalRecords: 'Total Orders',
      paidToday: 'Paid Today',
      pendingPayments: 'Pending Balance Orders',
      unpaidRecords: 'Unpaid Orders',
      dueSoon: 'Deliveries Due (Next 7 Days)',
      overdue: 'Overdue Deliveries',
      todaysCollection: "Today's Collection",
      footerNote: 'This is your automated daily tailoring shop performance report.'
    },
    defaultTemplates: {
      tanglish: {
        daily_checkin:
          'Vanakkam {{name}}! Unga {{service}} order stitching process-la irukku. Delivery date: {{due_date}}. Trial date: {{extra.trial_date}}. - {{shop}}',
        ready_alert:
          'Vanakkam {{name}}! Unga {{service}} order ready-aa irukku pickup-ku! Balance due: Rs. {{amount}}. Kadai-ku vandhu collect pannikkonga. - {{shop}}',
        expiring:
          'Hi {{name}}, unga {{service}} order delivery {{due_date}} anniku scheduled-aa irukku. Any alterations irundha reply pannunga. - {{shop}}',
        pending:
          'Hi {{name}}, unga {{service}} order balance (Rs. {{amount}}) pending-la irukku. Pickup / GPay mudikka indha message-ku reply pannunga. - {{shop}}',
        expired:
          'Vanakkam {{name}}, unga {{service}} order ({{due_date}}) delivery-ku ready / overdue-aa irukku. Balance: Rs. {{amount}}. Seekiram vandhu collect pannunga. - {{shop}}',
        paid:
          'Thank you {{name}}! Unga {{service}} tailoring payment (Rs. {{amount}}) received. Delivery date: {{due_date}}. - {{shop}}'
      },
      english: {
        daily_checkin:
          'Hello {{name}}, your {{service}} order is in progress at {{shop}}. Scheduled delivery: {{due_date}}.',
        ready_alert:
          'Hello {{name}}, your {{service}} order is ready for pickup! Balance due: Rs. {{amount}}. Please visit {{shop}} to collect.',
        expiring:
          'Hello {{name}}, reminder that your {{service}} order delivery is scheduled for {{due_date}}. Reply if you need any updates. - {{shop}}',
        pending:
          'Hello {{name}}, your {{service}} order balance of Rs. {{amount}} is pending. Please reply to complete payment. - {{shop}}',
        expired:
          'Hello {{name}}, your {{service}} order scheduled for {{due_date}} is awaiting pickup/settlement (Rs. {{amount}}). - {{shop}}',
        paid:
          'Thank you {{name}}! We received Rs. {{amount}} for your {{service}} order. Delivery date: {{due_date}}. - {{shop}}'
      }
    }
  },

  hotel: {
    key: 'hotel',
    label: 'Hotel / Lodge',
    badgeTone: 'sky',
    recordSingular: 'Booking',
    recordPlural: 'Bookings',
    serviceLabel: 'Room Type',
    serviceOptions: ['Standard', 'Deluxe', 'Suite'],
    startDateLabel: 'Check-In',
    dueDateLabel: 'Check-Out',
    workflowStatuses: ['Booked', 'Checked-In', 'Checked-Out', 'Cancelled'],
    readyStatus: 'Checked-In',
    extraFields: [
      {
        key: 'room_number',
        label: 'Room Number',
        type: 'text',
        placeholder: 'e.g. 204'
      },
      {
        key: 'guests_count',
        label: 'Guests Count',
        type: 'number',
        placeholder: 'e.g. 2'
      }
    ],
    ui: {
      navRecordsLabel: 'Bookings & Rooms',
      navRemindersLabel: 'Stay Reminders',
      dailyReminderTitle: 'Daily Guest Stay & Check-Out Alert',
      dailyReminderSubtitle: 'Sends welcome & stay updates to active checked-in guests.',
      dueSoonBadge: 'Check-Out Soon',
      overdueBadge: 'Overdue Out',
      readyActionLabel: 'Check-In Welcome',
      searchPlaceholder: 'Search guests, phone, room number...',
      addButtonLabel: 'Add Booking',
      defaultAmount: 2500,
      defaultDurationDays: 2,
      extendsDueDateOnPay: false
    },
    dailyReportLabels: {
      reportTitle: 'HOTEL / LODGE – DAILY REPORT',
      shopLabel: 'Property Name',
      totalRecords: 'Total Bookings',
      paidToday: 'Paid Today',
      pendingPayments: 'Pending Room Bills',
      unpaidRecords: 'Unpaid Bookings',
      dueSoon: 'Check-Outs Due (Next 7 Days)',
      overdue: 'Overdue Check-Outs',
      todaysCollection: "Today's Collection",
      footerNote: 'This is your automated daily hotel & lodge performance report.'
    },
    defaultTemplates: {
      tanglish: {
        daily_checkin:
          'Vanakkam {{name}}! Welcome to {{shop}}. Room {{extra.room_number}} ({{service}}, Guests: {{extra.guests_count}}) check-out {{due_date}}. Help venumna reply pannunga!',
        ready_alert:
          'Welcome {{name}}! Ungaloda {{service}} Room {{extra.room_number}} check-in ready-aa irukku at {{shop}}. Have a comfortable stay!',
        expiring:
          'Hi {{name}}, Room {{extra.room_number}} ({{service}}) check-out date {{due_date}} varudhu. Extend panna or checkout help-ku reply pannunga. - {{shop}}',
        pending:
          'Hi {{name}}, Room {{extra.room_number}} ({{service}}) bill Rs. {{amount}} pending-la irukku. Payment mudikka indha message-ku reply pannunga. - {{shop}}',
        expired:
          'Hi {{name}}, Room {{extra.room_number}} check-out time ({{due_date}}) thaandiyachu. Reception-la settlement pannunga (Rs. {{amount}}). - {{shop}}',
        paid:
          'Thank you {{name}}! Room {{extra.room_number}} ({{service}}) payment Rs. {{amount}} received. Check-out: {{due_date}}. - {{shop}}'
      },
      english: {
        daily_checkin:
          'Welcome to {{shop}}, {{name}}! Your stay in Room {{extra.room_number}} ({{service}}, Guests: {{extra.guests_count}}) runs until {{due_date}}. Reply if you need anything.',
        ready_alert:
          'Welcome {{name}}! Your {{service}} Room {{extra.room_number}} is ready for check-in at {{shop}}. Have a pleasant stay!',
        expiring:
          'Hello {{name}}, your check-out for Room {{extra.room_number}} ({{service}}) is on {{due_date}}. Reply here if you wish to extend. - {{shop}}',
        pending:
          'Hello {{name}}, your booking bill for Room {{extra.room_number}} (Rs. {{amount}}) is pending. Reply to settle payment. - {{shop}}',
        expired:
          'Hello {{name}}, check-out for Room {{extra.room_number}} was due on {{due_date}} (Balance: Rs. {{amount}}). Please contact reception. - {{shop}}',
        paid:
          'Thank you {{name}}! Payment of Rs. {{amount}} received for Room {{extra.room_number}} ({{service}}). Check-out: {{due_date}}. - {{shop}}'
      }
    }
  },

  salon: {
    key: 'salon',
    label: 'Salon & Spa',
    badgeTone: 'rose',
    recordSingular: 'Appointment',
    recordPlural: 'Appointments',
    serviceLabel: 'Service',
    serviceOptions: ['Haircut', 'Facial', 'Hair Spa', 'Bridal', 'Manicure / Pedicure', 'Custom'],
    startDateLabel: 'Booking Date',
    dueDateLabel: 'Appointment Date',
    workflowStatuses: ['Booked', 'Confirmed', 'Completed', 'Cancelled'],
    readyStatus: 'Confirmed',
    extraFields: [
      {
        key: 'stylist_name',
        label: 'Stylist Name',
        type: 'text',
        placeholder: 'e.g. Priya'
      },
      {
        key: 'appointment_time',
        label: 'Appointment Time',
        type: 'time',
        placeholder: ''
      }
    ],
    ui: {
      navRecordsLabel: 'Appointments & Billing',
      navRemindersLabel: 'Slot Reminders',
      dailyReminderTitle: 'Daily Salon Appointment Reminder',
      dailyReminderSubtitle: 'Reminds upcoming clients about their stylist & slot timing.',
      dueSoonBadge: 'Upcoming',
      overdueBadge: 'Past Slot',
      readyActionLabel: 'Confirm Slot',
      searchPlaceholder: 'Search clients, phone, service, stylist...',
      addButtonLabel: 'Add Appointment',
      defaultAmount: 1000,
      defaultDurationDays: 1,
      extendsDueDateOnPay: false
    },
    dailyReportLabels: {
      reportTitle: 'SALON & SPA – DAILY REPORT',
      shopLabel: 'Salon Name',
      totalRecords: 'Total Appointments',
      paidToday: 'Paid Today',
      pendingPayments: 'Pending Bills',
      unpaidRecords: 'Unpaid Appointments',
      dueSoon: 'Upcoming Slots (Next 7 Days)',
      overdue: 'Past-Due Appointments',
      todaysCollection: "Today's Collection",
      footerNote: 'This is your automated daily salon & spa performance report.'
    },
    defaultTemplates: {
      tanglish: {
        daily_checkin:
          'Vanakkam {{name}}! Unga {{service}} appointment {{due_date}} ({{extra.appointment_time}}) with {{extra.stylist_name}} confirm-aa irukku at {{shop}}!',
        ready_alert:
          'Hi {{name}}! Unga {{service}} slot ({{extra.appointment_time}}) ready with {{extra.stylist_name}} at {{shop}}. Ungalukkaaga wait panrom!',
        expiring:
          'Hi {{name}}, unga {{service}} appointment {{due_date}} ({{extra.appointment_time}}) with {{extra.stylist_name}} irukku. Reschedule panna reply pannunga. - {{shop}}',
        pending:
          'Hi {{name}}, unga {{service}} service bill (Rs. {{amount}}) pending-la irukku. Payment mudikka reply pannunga. - {{shop}}',
        expired:
          'Hi {{name}}, unga {{service}} slot ({{due_date}}) miss aayiduchu pola! Pudhu slot book panna indha message-ku reply pannunga. - {{shop}}',
        paid:
          'Thank you {{name}}! Unga {{service}} payment (Rs. {{amount}}) received at {{shop}}. See you again soon!'
      },
      english: {
        daily_checkin:
          'Hello {{name}}! Reminder for your {{service}} appointment on {{due_date}} at {{extra.appointment_time}} with {{extra.stylist_name}} at {{shop}}.',
        ready_alert:
          'Hello {{name}}, your {{service}} slot at {{extra.appointment_time}} with {{extra.stylist_name}} is confirmed & ready at {{shop}}!',
        expiring:
          'Hello {{name}}, your {{service}} appointment is coming up on {{due_date}} at {{extra.appointment_time}} with {{extra.stylist_name}}. Reply to reschedule. - {{shop}}',
        pending:
          'Hello {{name}}, your {{service}} bill of Rs. {{amount}} is pending. Please reply to complete payment. - {{shop}}',
        expired:
          'Hello {{name}}, we missed you for your {{service}} slot on {{due_date}}. Reply to book a new appointment at {{shop}}!',
        paid:
          'Thank you {{name}}! Payment of Rs. {{amount}} received for {{service}} at {{shop}}. We look forward to seeing you again!'
      }
    }
  },

  generic: {
    key: 'generic',
    label: 'General Shop / Service',
    badgeTone: 'slate',
    recordSingular: 'Client',
    recordPlural: 'Clients',
    serviceLabel: 'Service / Plan',
    serviceOptions: ['Basic', 'Standard', 'Premium', 'Custom'],
    startDateLabel: 'Start Date',
    dueDateLabel: 'Due Date',
    workflowStatuses: ['Pending', 'In Progress', 'Ready', 'Completed'],
    readyStatus: 'Ready',
    extraFields: [
      {
        key: 'reference_note',
        label: 'Reference / Details',
        type: 'text',
        placeholder: 'Optional item or service note'
      }
    ],
    ui: {
      navRecordsLabel: 'Clients & Billing',
      navRemindersLabel: 'Daily Reminders',
      dailyReminderTitle: 'Daily Service Reminder',
      dailyReminderSubtitle: 'Sends status & follow-up updates to active clients.',
      dueSoonBadge: 'Due Soon',
      overdueBadge: 'Overdue',
      readyActionLabel: 'Ready Notify',
      searchPlaceholder: 'Search clients, phone, service...',
      addButtonLabel: 'Add Client',
      defaultAmount: 1000,
      defaultDurationDays: 7,
      extendsDueDateOnPay: false
    },
    dailyReportLabels: {
      reportTitle: 'DAILY BUSINESS REPORT',
      shopLabel: 'Business Name',
      totalRecords: 'Total Records',
      paidToday: 'Paid Today',
      pendingPayments: 'Pending Payments',
      unpaidRecords: 'Unpaid Records',
      dueSoon: 'Due Soon (Next 7 Days)',
      overdue: 'Overdue Records',
      todaysCollection: "Today's Collection",
      footerNote: 'This is your automated daily business performance report.'
    },
    defaultTemplates: {
      tanglish: {
        daily_checkin:
          'Vanakkam {{name}}! Unga {{service}} update: due date {{due_date}}. Questions irundha indha message-ku reply pannunga. - {{shop}}',
        ready_alert:
          'Vanakkam {{name}}! Unga {{service}} ready-aa irukku at {{shop}}. Balance: Rs. {{amount}}.',
        expiring:
          'Hi {{name}}, unga {{service}} due date {{due_date}} varudhu. Details-ku indha message-ku reply pannunga. - {{shop}}',
        pending:
          'Hi {{name}}, unga {{service}} payment (Rs. {{amount}}) pending-la irukku. Mudikka indha message-ku reply pannunga. - {{shop}}',
        expired:
          'Hi {{name}}, unga {{service}} due date ({{due_date}}) thaandiyachu. Reply panni settle pannunga (Rs. {{amount}}). - {{shop}}',
        paid:
          'Thank you {{name}}! Unga {{service}} payment (Rs. {{amount}}) received! Due date: {{due_date}}. - {{shop}}'
      },
      english: {
        daily_checkin:
          'Hello {{name}}, quick update on your {{service}} (due {{due_date}}). Reply here if you need assistance. - {{shop}}',
        ready_alert:
          'Hello {{name}}, your {{service}} is ready at {{shop}}! Balance due: Rs. {{amount}}.',
        expiring:
          'Hello {{name}}, your {{service}} is due on {{due_date}}. Reply to this message for updates. - {{shop}}',
        pending:
          'Hello {{name}}, your {{service}} payment of Rs. {{amount}} is pending. Please reply to complete payment. - {{shop}}',
        expired:
          'Hello {{name}}, your {{service}} was due on {{due_date}} (Rs. {{amount}}). Please reply to settle or renew. - {{shop}}',
        paid:
          'Thank you {{name}}! We received Rs. {{amount}} for {{service}}. Due date: {{due_date}}. - {{shop}}'
      }
    }
  }
};

export const BUSINESS_PRESET_LIST = PRESET_ORDER.map((k) => BUSINESS_PRESETS[k]);

export function isValidBusinessType(key) {
  return Boolean(key && Object.prototype.hasOwnProperty.call(BUSINESS_PRESETS, key));
}

export function getBusinessPreset(key) {
  if (isValidBusinessType(key)) {
    return BUSINESS_PRESETS[key];
  }
  return BUSINESS_PRESETS.gym;
}

export function resolveTemplateKey(key) {
  const map = {
    checkin: 'daily_checkin',
    daily_checkin: 'daily_checkin',
    ready: 'ready_alert',
    ready_alert: 'ready_alert',
    due_soon: 'expiring',
    expiring: 'expiring',
    pending: 'pending',
    overdue: 'expired',
    expired: 'expired',
    paid: 'paid'
  };
  return map[key] || 'expiring';
}

export function getPresetTemplate(businessType, key, language = 'tanglish') {
  const preset = getBusinessPreset(businessType);
  const lang = language === 'english' ? 'english' : 'tanglish';
  const resolvedKey = resolveTemplateKey(key);
  return (
    preset.defaultTemplates?.[lang]?.[resolvedKey] ||
    preset.defaultTemplates?.tanglish?.[resolvedKey] ||
    ''
  );
}

export function parseExtraData(raw) {
  if (!raw) return {};
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return { ...raw };
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export function sanitizeExtraData(businessType, raw) {
  const preset = getBusinessPreset(businessType);
  const parsed = parseExtraData(raw);
  const fieldTypes = new Map((preset.extraFields || []).map((f) => [f.key, f.type]));
  const clean = {};

  for (const [k, v] of Object.entries(parsed)) {
    const cleanKey = String(k || '').trim();
    if (!cleanKey || v === undefined || v === null) continue;
    if (fieldTypes.get(cleanKey) === 'number') {
      if (v === '') continue;
      const num = Number(v);
      if (!Number.isNaN(num)) clean[cleanKey] = num;
      continue;
    }
    const str = String(v).trim();
    if (str !== '') {
      clean[cleanKey] = str;
    }
  }

  const keys = Object.keys(clean);
  return {
    object: clean,
    jsonString: keys.length > 0 ? JSON.stringify(clean) : null
  };
}

export function buildTemplateVars(tenant, client = {}, overrides = {}) {
  const extra = parseExtraData(client?.extraData ?? client?.extra_data);
  const shopName = tenant?.gym_name || tenant?.gymName || 'Your Shop';
  const serviceVal = client?.plan || '';
  const dueVal = client?.expiry_date || client?.expiryDate || '';
  const startVal = client?.start_date || client?.startDate || '';

  return {
    name: client?.name || '',
    phone: client?.phone || '',
    plan: serviceVal,
    service: serviceVal,
    start_date: startVal,
    expiry: dueVal,
    due_date: dueVal,
    amount: client?.amount ?? '',
    status: client?.workflow_status || client?.paid_status || '',
    workflow_status: client?.workflow_status || '',
    gym: shopName,
    shop: shopName,
    extra,
    ...overrides
  };
}

export function renderPresetTemplate(template, vars = {}) {
  return String(template || '').replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, pathKey) => {
    if (Object.prototype.hasOwnProperty.call(vars, pathKey)) {
      const direct = vars[pathKey];
      return direct !== undefined && direct !== null ? String(direct) : '';
    }
    const parts = pathKey.split('.');
    let cur = vars;
    for (const part of parts) {
      if (cur && typeof cur === 'object' && Object.prototype.hasOwnProperty.call(cur, part)) {
        cur = cur[part];
      } else {
        cur = undefined;
        break;
      }
    }
    return cur !== undefined && cur !== null ? String(cur) : '';
  });
}

/**
 * Formats the internal WhatsApp reminder sent to Staff and/or Owner
 * (both for scheduled pre-delivery alerts like 3 days prior and immediate alerts).
 */
export function formatInternalTeamReminderMessage({
  tenant,
  client = {},
  role = 'staff',
  reasonLabel = null,
  daysLeft = null
}) {
  const preset = getBusinessPreset(tenant?.business_type);
  const lang = tenant?.message_language === 'english' ? 'english' : 'tanglish';
  const shopName = tenant?.gym_name || tenant?.gymName || 'Your Shop';
  const extra = parseExtraData(client?.extraData ?? client?.extra_data);

  const clientName = client?.name || 'Customer';
  const clientPhone = client?.phone || '';
  const dueDate = client?.expiry_date || client?.expiryDate || '';
  const serviceName = client?.plan || preset.serviceOptions?.[0] || 'Order';
  const stage = client?.workflow_status || client?.workflowStatus || '';
  const amount = client?.amount ?? 0;
  const paidStatus = client?.paid_status || client?.paidStatus || 'Pending';
  const daysBefore = Math.max(
    0,
    Number(client?.internal_reminder_days ?? client?.internalReminderDays ?? 3)
  );

  const roleHeader =
    role === 'owner_staff'
      ? 'OWNER & STAFF REMINDER'
      : role === 'owner'
        ? 'OWNER REMINDER'
        : 'STAFF REMINDER';

  const effectiveDays = daysLeft !== null && daysLeft !== undefined ? Number(daysLeft) : daysBefore;
  let headingSuffix = reasonLabel;
  if (!headingSuffix) {
    if (effectiveDays === 0) headingSuffix = `${preset.dueDateLabel} Today`;
    else if (effectiveDays === 1) headingSuffix = `1 Day Before ${preset.dueDateLabel}`;
    else if (effectiveDays > 1) headingSuffix = `${effectiveDays} Days Before ${preset.dueDateLabel}`;
    else headingSuffix = `${preset.dueDateLabel} Overdue`;
  }

  let timingTanglish = `innum ${effectiveDays} naal-la (${dueDate})`;
  let timingEnglish = `in ${effectiveDays} days (${dueDate})`;
  if (effectiveDays === 0) {
    timingTanglish = `inniku (${dueDate})`;
    timingEnglish = `today (${dueDate})`;
  } else if (effectiveDays === 1) {
    timingTanglish = `naalaikku (${dueDate})`;
    timingEnglish = `tomorrow (${dueDate})`;
  } else if (effectiveDays < 0) {
    timingTanglish = `${Math.abs(effectiveDays)} naal overdue (${dueDate})`;
    timingEnglish = `overdue by ${Math.abs(effectiveDays)} day(s) (${dueDate})`;
  }

  let actionLine = '';
  if (preset.key === 'tailoring') {
    actionLine =
      lang === 'english'
        ? `You added this client — ${preset.dueDateLabel} is ${timingEnglish}. Please start stitching their ${serviceName} now!`
        : `Indha client-a neenga add pannirukkeenga — ${preset.dueDateLabel} ${timingTanglish}. Avangalukku thuni thaikka start pannunga! (Please start stitching now!)`;
  } else if (preset.key === 'hotel') {
    actionLine =
      lang === 'english'
        ? `You added this guest booking — ${preset.dueDateLabel} is ${timingEnglish}. Please prepare room & check-out details!`
        : `Indha booking-a neenga add pannirukkeenga — ${preset.dueDateLabel} ${timingTanglish}. Room / check-out prep start pannunga!`;
  } else if (preset.key === 'salon') {
    actionLine =
      lang === 'english'
        ? `You added this appointment — ${preset.dueDateLabel} is ${timingEnglish}. Please prepare stylist & slot now!`
        : `Indha appointment-a neenga add pannirukkeenga — ${preset.dueDateLabel} ${timingTanglish}. Slot preparation start pannunga!`;
  } else {
    actionLine =
      lang === 'english'
        ? `You added this ${preset.recordSingular.toLowerCase()} — ${preset.dueDateLabel} is ${timingEnglish}. Please start work / follow-up now!`
        : `Indha ${preset.recordSingular.toLowerCase()}-a neenga add pannirukkeenga — ${preset.dueDateLabel} ${timingTanglish}. Work / follow-up start pannunga!`;
  }

  const lines = [
    `[${shopName}] ${roleHeader} – ${headingSuffix}`,
    actionLine,
    '',
    `Client Name: ${clientName}`,
    `Client Phone: ${clientPhone || 'N/A'}`,
    `${preset.serviceLabel}: ${serviceName}${stage ? ` · Stage: ${stage}` : ''}`,
    `${preset.dueDateLabel}: ${dueDate} · Amount: ₹${amount} (${paidStatus})`
  ];

  const extraParts = [];
  for (const field of preset.extraFields || []) {
    const val = extra[field.key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      extraParts.push(`${field.label}: ${val}`);
    }
  }
  if (extraParts.length > 0) {
    lines.push(extraParts.join(' · '));
  }
  return lines.join('\n');
}

function shiftIsoDate(dateStr, days) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr))) return '';
  const [y, m, d] = String(dateStr).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + Number(days || 0));
  return dt.toISOString().slice(0, 10);
}

/**
 * Formats an owner-triggered WhatsApp message asking a client whether delivery/service
 * is strictly required on the scheduled date or can be pushed out by N days due to urgent workload.
 */
export function formatClientDelayCheckMessage({
  tenant,
  client = {},
  delayDays = 2,
  language = null
}) {
  const preset = getBusinessPreset(tenant?.business_type);
  const lang =
    language === 'english'
      ? 'english'
      : language === 'tanglish'
        ? 'tanglish'
        : tenant?.message_language === 'english'
          ? 'english'
          : 'tanglish';
  const cleanDays = Math.max(1, Math.min(14, Math.round(Number(delayDays || 2))));
  const dueDate = client?.expiry_date || client?.expiryDate || '';
  const extendedDate = shiftIsoDate(dueDate, cleanDays);
  const vars = buildTemplateVars(tenant, client, {
    delay_days: String(cleanDays),
    extended_date: extendedDate || dueDate
  });

  const daysLabel = cleanDays === 1 ? '1 day' : `${cleanDays} days`;
  const tpl =
    preset.key === 'tailoring'
      ? lang === 'english'
        ? `Hello {{name}}, your {{service}} order delivery is scheduled for {{due_date}}. We currently have urgent workload — do you strictly need it on {{due_date}}, or would extending delivery by ${daysLabel}{{extended_suffix}} be okay for you? Please reply to confirm. - {{shop}}`
        : `Vanakkam {{name}}! Unga {{service}} order delivery {{due_date}} anniku scheduled-aa irukku. Engalukku ippo urgent work irukku — ungalukku compulsory indha date-la venuma, illa ${daysLabel} thalli{{extended_suffix}} kuduthaalum okay-va? Please reply pannunga. - {{shop}}`
      : lang === 'english'
        ? `Hello {{name}}, your {{service}} (${preset.dueDateLabel}: {{due_date}}) is coming up. We currently have an urgent schedule — do you strictly need {{due_date}}, or would shifting by ${daysLabel}{{extended_suffix}} be okay? Please reply to confirm. - {{shop}}`
        : `Vanakkam {{name}}! Unga {{service}} (${preset.dueDateLabel}: {{due_date}}) varudhu. Engalukku ippo urgent work irukku — compulsory indha date-la venuma, illa ${daysLabel} thalli{{extended_suffix}} kuduthaalum okay-va? Please reply pannunga. - {{shop}}`;

  return renderPresetTemplate(tpl, {
    ...vars,
    extended_suffix: extendedDate ? ` (${extendedDate})` : ''
  });
}
