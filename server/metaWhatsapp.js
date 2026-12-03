import { db } from './db.js';
import { normalizePhone } from './utils.js';

const TRANSIENT_HTTP_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);
const TRANSIENT_META_CODES = new Set([1, 2, 4, 17, 130429, 131016]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function readDbSettings() {
  return db.prepare("SELECT * FROM platform_settings WHERE id = 'default'").get() || null;
}

/**
 * Resolve Meta WhatsApp Cloud API configuration from DB settings with env fallback.
 */
export function getMetaCloudConfig(override = null) {
  const row = readDbSettings();
  const baseUrl = String(
    override?.baseUrl || process.env.META_WA_BASE_URL || 'https://graph.facebook.com'
  ).replace(/\/+$/, '');
  const apiVersion =
    override?.apiVersion || row?.meta_api_version || process.env.META_WA_API_VERSION || 'v21.0';
  const phoneNumberId =
    override?.phoneNumberId ??
    (row?.meta_phone_number_id || process.env.META_WA_PHONE_NUMBER_ID || '');
  const accessToken =
    override?.accessToken ?? (row?.meta_access_token || process.env.META_WA_ACCESS_TOKEN || '');
  const templateName =
    override?.templateName ?? (row?.meta_template_name || process.env.META_WA_TEMPLATE_NAME || '');
  const templateLang =
    override?.templateLang || row?.meta_template_lang || process.env.META_WA_TEMPLATE_LANG || 'en_US';
  const useTemplate =
    override?.useTemplate !== undefined
      ? Boolean(override.useTemplate)
      : row
        ? Boolean(row.meta_use_template)
        : process.env.META_WA_USE_TEMPLATE === 'true' || process.env.META_WA_USE_TEMPLATE === '1';
  const allowWaWebFallback =
    override?.allowWaWebFallback !== undefined
      ? Boolean(override.allowWaWebFallback)
      : row
        ? Boolean(row.allow_wa_web_fallback)
        : true;

  return {
    baseUrl,
    apiVersion: String(apiVersion || 'v21.0').trim(),
    phoneNumberId: String(phoneNumberId || '').trim(),
    accessToken: String(accessToken || '').trim(),
    templateName: String(templateName || '').trim(),
    templateLang: String(templateLang || 'en_US').trim(),
    useTemplate,
    allowWaWebFallback
  };
}

/**
 * Return non-secret Meta Cloud API configuration for admin dashboard display.
 */
export function getPublicMetaCloudConfig() {
  const cfg = getMetaCloudConfig();
  const tok = cfg.accessToken;
  const maskedAccessToken = !tok
    ? ''
    : tok.length >= 10
      ? `${tok.slice(0, 4)}••••${tok.slice(-4)}`
      : '••••••';

  return {
    configured: Boolean(cfg.accessToken && cfg.phoneNumberId),
    phoneNumberId: cfg.phoneNumberId,
    apiVersion: cfg.apiVersion,
    templateName: cfg.templateName,
    templateLang: cfg.templateLang,
    useTemplate: cfg.useTemplate,
    allowWaWebFallback: cfg.allowWaWebFallback,
    hasAccessToken: Boolean(tok),
    maskedAccessToken
  };
}

/**
 * Persist Meta WhatsApp Cloud API settings into platform_settings.
 */
export function saveMetaCloudConfig(updates = {}) {
  const current = readDbSettings();
  const nextToken = updates.clearAccessToken
    ? null
    : updates.accessToken && String(updates.accessToken).trim()
      ? String(updates.accessToken).trim()
      : current?.meta_access_token || null;

  const nextPhoneId =
    updates.phoneNumberId !== undefined
      ? String(updates.phoneNumberId || '').trim() || null
      : current?.meta_phone_number_id || null;

  const nextVersion =
    updates.apiVersion !== undefined
      ? String(updates.apiVersion || 'v21.0').trim() || 'v21.0'
      : current?.meta_api_version || 'v21.0';

  const nextTemplateName =
    updates.templateName !== undefined
      ? String(updates.templateName || '').trim() || null
      : current?.meta_template_name || null;

  const nextTemplateLang =
    updates.templateLang !== undefined
      ? String(updates.templateLang || 'en_US').trim() || 'en_US'
      : current?.meta_template_lang || 'en_US';

  const nextUseTemplate =
    updates.useTemplate !== undefined
      ? updates.useTemplate
        ? 1
        : 0
      : current?.meta_use_template ?? 0;

  const nextFallback =
    updates.allowWaWebFallback !== undefined
      ? updates.allowWaWebFallback
        ? 1
        : 0
      : current?.allow_wa_web_fallback ?? 1;

  db.prepare(
    `INSERT INTO platform_settings (
       id, meta_access_token, meta_phone_number_id, meta_api_version,
       meta_template_name, meta_template_lang, meta_use_template, allow_wa_web_fallback, updated_at
     ) VALUES ('default', ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       meta_access_token = excluded.meta_access_token,
       meta_phone_number_id = excluded.meta_phone_number_id,
       meta_api_version = excluded.meta_api_version,
       meta_template_name = excluded.meta_template_name,
       meta_template_lang = excluded.meta_template_lang,
       meta_use_template = excluded.meta_use_template,
       allow_wa_web_fallback = excluded.allow_wa_web_fallback,
       updated_at = datetime('now')`
  ).run(
    nextToken,
    nextPhoneId,
    nextVersion,
    nextTemplateName,
    nextTemplateLang,
    nextUseTemplate,
    nextFallback
  );

  return getPublicMetaCloudConfig();
}

export function buildDailyReportTemplatePayload({ toPhone, templateName, templateLang, metrics }) {
  const collectionFormatted = `₹${Number(metrics.todaysCollection || 0).toLocaleString('en-IN')}`;
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: toPhone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: templateLang || 'en_US' },
      components: [
        {
          type: 'body',
          parameters: [
            { type: 'text', text: String(metrics.gymName) },
            { type: 'text', text: String(metrics.displayDate) },
            { type: 'text', text: String(metrics.totalMembers) },
            { type: 'text', text: String(metrics.paidToday) },
            { type: 'text', text: String(metrics.pendingPayments) },
            { type: 'text', text: String(metrics.unpaidMembers) },
            { type: 'text', text: String(metrics.expiringMemberships) },
            { type: 'text', text: String(metrics.expiredMemberships) },
            { type: 'text', text: collectionFormatted }
          ]
        }
      ]
    }
  };
}

/**
 * Send a daily business report via the official Meta WhatsApp Cloud API with retries on transient failures.
 */
export async function sendMetaCloudReport({
  toPhone,
  messageText,
  metrics,
  configOverride = null,
  maxAttempts = 3,
  retryBaseDelayMs = process.env.NODE_ENV === 'test' ? 10 : 1500
}) {
  const cleanPhone = normalizePhone(toPhone);
  if (!cleanPhone) {
    return {
      ok: false,
      provider: 'meta_cloud_api',
      attempts: 1,
      error: 'Invalid owner WhatsApp phone number'
    };
  }

  const cfg = getMetaCloudConfig(configOverride);
  if (!cfg.accessToken || !cfg.phoneNumberId) {
    return {
      ok: false,
      notConfigured: true,
      provider: 'meta_cloud_api',
      attempts: 0,
      error:
        'Meta WhatsApp Cloud API credentials are not configured (set Phone Number ID & Access Token in Daily Reports Management)'
    };
  }

  const useTemplate = Boolean(cfg.useTemplate && cfg.templateName);
  const payload = useTemplate
    ? buildDailyReportTemplatePayload({
        toPhone: cleanPhone,
        templateName: cfg.templateName,
        templateLang: cfg.templateLang,
        metrics
      })
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanPhone,
        type: 'text',
        text: {
          preview_url: false,
          body: messageText
        }
      };

  const url = `${cfg.baseUrl}/${cfg.apiVersion}/${cfg.phoneNumberId}/messages`;
  let lastError = 'Unknown Meta WhatsApp Cloud API error';
  let lastHttpStatus = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });

      lastHttpStatus = res.status;
      let data = null;
      try {
        data = await res.json();
      } catch {
        data = null;
      }

      if (res.ok && data?.messages?.[0]?.id) {
        return {
          ok: true,
          provider: 'meta_cloud_api',
          recipientPhone: cleanPhone,
          metaMessageId: data.messages[0].id,
          templateName: useTemplate ? cfg.templateName : null,
          attempts: attempt,
          httpStatus: res.status
        };
      }

      const metaCode = data?.error?.code;
      lastError =
        data?.error?.error_user_msg ||
        data?.error?.message ||
        `Meta Cloud API HTTP ${res.status}`;

      const isTransient =
        TRANSIENT_HTTP_STATUS.has(res.status) || TRANSIENT_META_CODES.has(metaCode);
      if (!isTransient || attempt === maxAttempts) {
        return {
          ok: false,
          provider: 'meta_cloud_api',
          recipientPhone: cleanPhone,
          templateName: useTemplate ? cfg.templateName : null,
          attempts: attempt,
          httpStatus: lastHttpStatus,
          error: lastError
        };
      }
    } catch (err) {
      lastError = err?.message || 'Network failure calling Meta WhatsApp Cloud API';
      if (attempt === maxAttempts) {
        return {
          ok: false,
          provider: 'meta_cloud_api',
          recipientPhone: cleanPhone,
          templateName: useTemplate ? cfg.templateName : null,
          attempts: attempt,
          httpStatus: lastHttpStatus,
          error: lastError
        };
      }
    }

    await sleep(retryBaseDelayMs * Math.pow(2, attempt - 1));
  }

  return {
    ok: false,
    provider: 'meta_cloud_api',
    recipientPhone: cleanPhone,
    templateName: useTemplate ? cfg.templateName : null,
    attempts: maxAttempts,
    httpStatus: lastHttpStatus,
    error: lastError
  };
}
