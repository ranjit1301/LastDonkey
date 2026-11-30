export const ANDROID_APP_PACKAGE_NAME = 'com.lastdonkey.game';

/**
 * Verified SHA-256 certificate fingerprint of the workspace debug keystore / APK.
 * Additional release or Play App Signing fingerprints can be supplied via
 * ANDROID_APP_LINK_SHA256_CERTS (comma-separated colon-hex strings).
 */
export const DEFAULT_ANDROID_DEBUG_SHA256 =
  '9C:A0:4C:78:25:BA:C6:82:58:2B:C1:66:44:2C:48:1C:A7:D1:C9:A8:B1:35:55:78:B3:E0:DA:06:72:59:D2:99';

const SHA256_COLON_HEX_RE = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

export interface DigitalAssetLinkStatement {
  relation: string[];
  target: {
    namespace: 'android_app';
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}

export function normalizeSha256Fingerprint(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  if (SHA256_COLON_HEX_RE.test(cleaned)) {
    return cleaned;
  }
  const compact = cleaned.replace(/:/g, '');
  if (/^[0-9A-F]{64}$/.test(compact)) {
    return compact.match(/.{2}/g)!.join(':');
  }
  return null;
}

export function resolveAndroidAppLinkFingerprints(
  extraEnvValue: string | undefined = process.env.ANDROID_APP_LINK_SHA256_CERTS
): string[] {
  const unique = new Set<string>([DEFAULT_ANDROID_DEBUG_SHA256]);
  if (extraEnvValue && extraEnvValue.trim().length > 0) {
    for (const part of extraEnvValue.split(',')) {
      const normalized = normalizeSha256Fingerprint(part);
      if (normalized) {
        unique.add(normalized);
      }
    }
  }
  return Array.from(unique);
}

export function buildAndroidAssetLinks(
  extraEnvValue?: string
): DigitalAssetLinkStatement[] {
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_APP_PACKAGE_NAME,
        sha256_cert_fingerprints: resolveAndroidAppLinkFingerprints(extraEnvValue),
      },
    },
  ];
}
