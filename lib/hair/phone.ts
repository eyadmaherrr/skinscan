import { getCountryCallingCode, parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

/**
 * COPY of the website's lib/phone.ts normalizePhone() (dr-maher-production-v6),
 * so a phone typed here is stored exactly as "Patient".phone stores it:
 * digits with the country code, no '+', e.g. 201001234567. Change both copies
 * together (vault: 07 - Shared Systems/Shared Dependencies).
 */

export function toAsciiDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code - (code >= 0x06f0 ? 0x06f0 : 0x0660));
  });
}

export function digitsOnly(value: string): string {
  return toAsciiDigits(value).replace(/\D/g, '');
}

export function normalizePhone(countryCode: string, phone: string): string | null {
  const country = String(countryCode || '').trim().toUpperCase();
  let candidate = digitsOnly(String(phone || ''));
  if (!candidate) return null;
  if (candidate.startsWith('00')) candidate = candidate.slice(2);

  switch (country) {
    case 'EG':
      if (/^1[0125]\d{8}$/.test(candidate)) return `20${candidate}`;
      if (/^01[0125]\d{8}$/.test(candidate)) return `20${candidate.slice(1)}`;
      if (/^201[0125]\d{8}$/.test(candidate)) return candidate;
      if (/^2001[0125]\d{8}$/.test(candidate)) return `20${candidate.slice(3)}`;
      return null;
    case 'SA':
      if (/^05\d{8}$/.test(candidate)) return `966${candidate.slice(1)}`;
      if (/^5\d{8}$/.test(candidate)) return `966${candidate}`;
      if (/^9665\d{8}$/.test(candidate)) return candidate;
      return null;
    case 'AE':
      if (/^05\d{8}$/.test(candidate)) return `971${candidate.slice(1)}`;
      if (/^5\d{8}$/.test(candidate)) return `971${candidate}`;
      if (/^9715\d{8}$/.test(candidate)) return candidate;
      return null;
    case 'PK':
      if (/^03\d{9}$/.test(candidate)) return `92${candidate.slice(1)}`;
      if (/^3\d{9}$/.test(candidate)) return `92${candidate}`;
      if (/^923\d{9}$/.test(candidate)) return candidate;
      return null;
    default:
      if (country === 'OTHER') return libraryNormalize(`+${candidate}`);
      return libraryNormalize(candidate, country) ?? libraryNormalize(`+${candidate}`, country);
  }
}

function libraryNormalize(input: string, countryCode?: string): string | null {
  try {
    const parsed = parsePhoneNumberFromString(input, countryCode as CountryCode | undefined);
    if (!parsed || !parsed.isValid()) return null;
    if (
      countryCode &&
      parsed.country &&
      parsed.country !== countryCode &&
      (parsed.countryCallingCode === '1' || parsed.countryCallingCode !== callingCode(countryCode))
    ) {
      return null;
    }
    return parsed.number.slice(1);
  } catch {
    return null;
  }
}

function callingCode(countryCode: string): string | null {
  try {
    return getCountryCallingCode(countryCode as CountryCode);
  } catch {
    return null;
  }
}

/** The website's /api/auth/me shows Egyptian numbers as 01xxxxxxxxx; back to stored form. */
export function accountPhoneToStored(phone: string, countryCode: string): string | null {
  return normalizePhone(countryCode || 'EG', phone) ?? normalizePhone('OTHER', phone);
}

/** Last digits only, for screens that must not show the whole number. */
export function maskPhone(stored: string | null | undefined): string {
  if (!stored) return '';
  return `••• ${stored.slice(-3)}`;
}
