/**
 * Normalize a locally stored phone contact string into digits with Indian CC (91) default.
 * Handles formats like "+91 98765-43210", "09876543210", "0091 9876543210", and "(987) 654-3210".
 */
export function normalizePickedPhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  if (digits.length === 10) {
    return `91${digits}`;
  }
  return digits;
}

export function isContactPickerSupported() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (window.isSecureContext === false) return false;
  return (
    'contacts' in navigator &&
    'ContactsManager' in window &&
    typeof navigator.contacts?.select === 'function'
  );
}

/**
 * Prompts the device's native Contact Picker (Android Chrome / supported mobile browsers over HTTPS)
 * for a single contact's name and phone number(s).
 */
export async function pickDeviceContact() {
  if (!isContactPickerSupported()) {
    throw new Error('UNSUPPORTED');
  }
  let picked;
  try {
    picked = await navigator.contacts.select(['name', 'tel'], { multiple: false });
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { cancelled: true };
    }
    throw err;
  }

  if (!Array.isArray(picked) || picked.length === 0) {
    return { cancelled: true };
  }

  const first = picked[0] || {};
  const rawNames = Array.isArray(first.name) ? first.name : first.name ? [first.name] : [];
  const rawTels = Array.isArray(first.tel) ? first.tel : first.tel ? [first.tel] : [];

  const name = String(rawNames.find((n) => String(n || '').trim()) || '').trim();
  const phones = [];
  const seen = new Set();
  for (const rawTel of rawTels) {
    const clean = normalizePickedPhone(rawTel);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      phones.push(clean);
    }
  }

  return {
    cancelled: false,
    name,
    phone: phones[0] || '',
    phones
  };
}

function decodeQuotedPrintableUtf8(str) {
  const softUnwrapped = String(str || '').replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < softUnwrapped.length; i++) {
    const ch = softUnwrapped[i];
    if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(softUnwrapped.slice(i + 1, i + 3))) {
      bytes.push(parseInt(softUnwrapped.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = softUnwrapped.charCodeAt(i);
      if (code < 128) bytes.push(code);
      else {
        for (const b of new TextEncoder().encode(ch)) bytes.push(b);
      }
    }
  }
  try {
    return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
  } catch {
    return softUnwrapped;
  }
}

/**
 * Parses vCard (.vcf) contact files exported from Android / iOS / Google Contacts.
 */
export function parseVCardContacts(vcfText) {
  const unfolded = String(vcfText || '').replace(/\r?\n[ \t]/g, '');
  const blocks = unfolded.split(/END:VCARD/i);
  const contacts = [];

  for (const block of blocks) {
    if (!/BEGIN:VCARD/i.test(block)) continue;
    const lines = block.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    let fnName = '';
    let nFallback = '';
    const phones = [];
    const seenPhones = new Set();

    for (const line of lines) {
      const colonIdx = line.indexOf(':');
      if (colonIdx === -1) continue;
      const meta = line.slice(0, colonIdx).toUpperCase();
      let val = line.slice(colonIdx + 1).trim();
      if (/ENCODING=QUOTED-PRINTABLE/.test(meta)) {
        val = decodeQuotedPrintableUtf8(val);
      }

      const baseProp = meta.replace(/^ITEM\d+\./, '').split(';')[0];
      if (baseProp === 'FN' && val) {
        fnName = val;
      } else if (baseProp === 'N' && !nFallback && val) {
        const parts = val
          .split(';')
          .map((p) => p.trim())
          .filter(Boolean);
        // vCard N: Family;Given;Middle;Prefix;Suffix
        nFallback = parts.length >= 2 ? `${parts[1]} ${parts[0]}`.trim() : parts[0] || '';
      } else if (baseProp === 'TEL' && val) {
        const norm = normalizePickedPhone(val);
        if (norm && !seenPhones.has(norm)) {
          seenPhones.add(norm);
          phones.push(norm);
        }
      }
    }

    const name = fnName || nFallback;
    if (!name && phones.length === 0) continue;
    contacts.push({
      name: name || phones[0],
      phone: phones[0] || '',
      phones
    });
  }

  return contacts;
}
