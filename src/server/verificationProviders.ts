/**
 * Real External Email & Mobile SMS OTP Verification Providers
 *
 * Strictly fail-closed:
 * - Never simulates OTP delivery or auto-verifies accounts when provider credentials are missing.
 * - Never logs or returns raw OTP codes to HTTP callers.
 * - Supports production HTTP APIs via server-side `fetch`:
 *   - Email: Gmail API (`EMAIL_PROVIDER=gmail` + `GMAIL_CLIENT_ID` + `GMAIL_CLIENT_SECRET`
 *     + `GMAIL_REFRESH_TOKEN` + `GMAIL_SENDER_EMAIL`), Resend (`RESEND_API_KEY` + `EMAIL_FROM`),
 *     SendGrid (`SENDGRID_API_KEY` + `EMAIL_FROM`), or Postmark (`POSTMARK_SERVER_TOKEN` + `EMAIL_FROM`).
 *   - SMS OTP: Twilio Messaging (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_FROM_NUMBER`),
 *     Twilio Verify (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_VERIFY_SERVICE_SID`),
 *     or MSG91 (`MSG91_AUTH_KEY` + `MSG91_TEMPLATE_ID`).
 */

export type ConfiguredEmailProvider = 'Gmail' | 'Resend' | 'SendGrid' | 'Postmark';

export interface VerificationProviderStatus {
  googleConfigured: boolean;
  /** Server-side feature flag controlling email registration, sign-in, verification, and recovery */
  emailAuthEnabled?: boolean;
  emailConfigured: boolean;
  emailProviderName: string | null;
  /** True when EMAIL_FROM uses Resend's testing domain (@resend.dev), which only sends to the account owner */
  emailUsingSandboxSender?: boolean;
  mobileOtpEnabled: boolean;
  smsConfigured: boolean;
  smsProviderName: string | null;
}

export interface EmailDeliveryPayload {
  toEmail: string;
  code: string;
  purpose: 'email_verification' | 'account_recovery';
  displayName: string;
}

export interface SmsDeliveryPayload {
  toPhoneE164: string;
  code: string;
  purpose: 'phone_verification' | 'account_recovery';
}

export interface DeliveryResult {
  ok: true;
  provider: string;
  externalManagedCheck?: boolean;
}

export type EmailFailureReason =
  | 'sandbox_recipient_restricted'
  | 'sender_not_verified'
  | 'api_key_forbidden'
  | 'api_key_invalid'
  | 'oauth_credentials_invalid'
  | 'invalid_request'
  | 'rate_limited'
  | 'provider_error'
  | 'network_error';

export interface DeliveryFailure {
  ok: false;
  code:
    | 'EMAIL_PROVIDER_NOT_CONFIGURED'
    | 'SMS_PROVIDER_NOT_CONFIGURED'
    | 'MOBILE_OTP_DISABLED'
    | 'EMAIL_DELIVERY_FAILED'
    | 'SMS_DELIVERY_FAILED';
  message: string;
  reason?: EmailFailureReason;
}

export type VerificationDeliveryOutcome = DeliveryResult | DeliveryFailure;

export interface VerificationTransport {
  getStatus(): VerificationProviderStatus;
  sendEmailCode(payload: EmailDeliveryPayload): Promise<VerificationDeliveryOutcome>;
  sendSmsCode(payload: SmsDeliveryPayload): Promise<VerificationDeliveryOutcome>;
  /** Optional provider-side check (used when Twilio Verify manages code verification directly) */
  verifyExternalSmsCode?(toPhoneE164: string, code: string): Promise<boolean>;
}

export interface VerificationTransportOptions {
  /** Optional fetch implementation override for deterministic server unit tests */
  fetchImpl?: typeof fetch;
  /** Optional clock override for deterministic OAuth token cache expiry tests */
  now?: () => number;
  /** Optional logger sink for sanitized operational events (never logs secrets, emails, or OTP codes) */
  logError?: (message: string) => void;
}

const GMAIL_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_SEND_MESSAGE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send';
const GMAIL_TOKEN_SAFETY_BUFFER_MS = 60_000;
const GMAIL_HTTP_TIMEOUT_MS = 10_000;
const SAFE_SINGLE_EMAIL_REGEX = /^[^\s<>@,;"'\r\n\\]+@[^\s<>@,;"'\r\n\\]+\.[^\s<>@,;"'\r\n\\]+$/;

export const PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE =
  'Too many recovery code requests right now. Please wait a minute and try again.';

export const PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE =
  "We couldn't send a recovery code right now. Please try your password, try again later, or contact lastdonkeygame@gmail.com for help.";

export function getPlayerFriendlyEmailFailureMessage(
  reason?: EmailFailureReason
): string {
  if (reason === 'rate_limited') {
    return PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE;
  }
  return PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE;
}

/**
 * Extracts only a short, sanitized lowercase hint from an email provider error response.
 * Never returns raw API keys, headers, recipient addresses, or arbitrary HTML/stack traces.
 */
async function readProviderErrorHint(res: Response): Promise<string> {
  try {
    const text = (await res.text()).slice(0, 1200);
    if (!text) return '';
    try {
      const parsed = JSON.parse(text) as {
        message?: unknown;
        error?: unknown;
        error_description?: unknown;
        name?: unknown;
        errors?: Array<{ message?: unknown }>;
        Message?: unknown;
      };
      const parts: string[] = [];
      if (typeof parsed.name === 'string') parts.push(parsed.name);
      if (typeof parsed.message === 'string') parts.push(parsed.message);
      if (typeof parsed.Message === 'string') parts.push(parsed.Message);
      if (typeof parsed.error === 'string') {
        parts.push(parsed.error);
      } else if (parsed.error && typeof parsed.error === 'object') {
        const nested = parsed.error as { message?: unknown; status?: unknown };
        if (typeof nested.status === 'string') parts.push(nested.status);
        if (typeof nested.message === 'string') parts.push(nested.message);
      }
      if (typeof parsed.error_description === 'string') parts.push(parsed.error_description);
      if (Array.isArray(parsed.errors)) {
        for (const item of parsed.errors.slice(0, 3)) {
          if (typeof item?.message === 'string') parts.push(item.message);
        }
      }
      return parts.join(' ').toLowerCase();
    } catch {
      return text.toLowerCase();
    }
  } catch {
    return '';
  }
}

export function classifyEmailProviderHttpFailure(params: {
  provider: ConfiguredEmailProvider;
  status: number;
  errorHint: string;
  isSandboxSender: boolean;
}): { reason: EmailFailureReason; message: string } {
  const { provider, status, errorHint, isSandboxSender } = params;

  if (provider === 'Gmail') {
    if (
      status === 401 ||
      errorHint.includes('invalid_grant') ||
      errorHint.includes('invalid_client') ||
      errorHint.includes('unauthorized_client') ||
      errorHint.includes('invalid_token') ||
      errorHint.includes('revoked')
    ) {
      return {
        reason: 'oauth_credentials_invalid',
        message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
      };
    }

    if (status === 429) {
      return {
        reason: 'rate_limited',
        message: PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE,
      };
    }

    if (status === 403) {
      if (
        errorHint.includes('quota') ||
        errorHint.includes('rate limit') ||
        errorHint.includes('userratelimitexceeded')
      ) {
        return {
          reason: 'rate_limited',
          message: PLAYER_FRIENDLY_RECOVERY_RATE_LIMIT_MESSAGE,
        };
      }
      if (
        errorHint.includes('insufficient') ||
        errorHint.includes('scope') ||
        errorHint.includes('permission') ||
        errorHint.includes('accessnotconfigured') ||
        errorHint.includes('forbidden')
      ) {
        return {
          reason: 'oauth_credentials_invalid',
          message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
        };
      }
      return {
        reason: 'api_key_forbidden',
        message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
      };
    }

    if (status === 400 || status === 422) {
      return {
        reason: 'invalid_request',
        message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
      };
    }

    return {
      reason: 'provider_error',
      message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
    };
  }

  if (status === 401) {
    return {
      reason: 'api_key_invalid',
      message: `Email delivery failed (401): The ${provider} API key is invalid or expired. Please check server credentials, or continue with Google Sign-In.`,
    };
  }

  if (status === 429) {
    return {
      reason: 'rate_limited',
      message: 'Email delivery rate limit reached (429). Please wait a minute and try again.',
    };
  }

  if (status === 403) {
    if (
      provider === 'Resend' &&
      (errorHint.includes('only send testing emails') ||
        errorHint.includes('verify a domain') ||
        errorHint.includes('own email address') ||
        (isSandboxSender && !errorHint.includes('api key')))
    ) {
      return {
        reason: 'sandbox_recipient_restricted',
        message:
          'Email delivery blocked (403): The server sender is still in testing mode and can only send to the Resend account owner. Verify your domain in Resend and update EMAIL_FROM on the server, or continue with Google Sign-In.',
      };
    }

    if (
      errorHint.includes('not verified') ||
      errorHint.includes('unverified') ||
      errorHint.includes('sender identity') ||
      errorHint.includes('domain') ||
      errorHint.includes('from address') ||
      errorHint.includes('inactive sender')
    ) {
      return {
        reason: 'sender_not_verified',
        message: `Email delivery blocked (403): The sender address/domain configured on the server is not verified with ${provider}. Verify EMAIL_FROM and its DNS records in ${provider}, then try again.`,
      };
    }

    if (
      errorHint.includes('restricted') ||
      errorHint.includes('permission') ||
      errorHint.includes('sending_access') ||
      errorHint.includes('access denied') ||
      errorHint.includes('forbidden') ||
      errorHint.includes('api key') ||
      errorHint.includes('scope')
    ) {
      return {
        reason: 'api_key_forbidden',
        message: `Email delivery blocked (403): The ${provider} API key does not have permission to send emails for this sender. Check API key permissions in ${provider}, or continue with Google Sign-In.`,
      };
    }

    return {
      reason: 'api_key_forbidden',
      message: `Email delivery rejected (403) by ${provider}. Verify that EMAIL_FROM is a verified sender domain and the API key has send permission, or continue with Google Sign-In.`,
    };
  }

  if (status === 422 || status === 400) {
    return {
      reason: 'invalid_request',
      message: `Email delivery failed (${status}): Please check that your email address is valid and that EMAIL_FROM is configured correctly on the server.`,
    };
  }

  return {
    reason: 'provider_error',
    message: `Email delivery failed (${status}). ${provider} could not accept the message right now. Please try again shortly.`,
  };
}

function isResendSandboxSender(emailFrom: string): boolean {
  const normalized = emailFrom.trim().toLowerCase();
  const angleMatch = normalized.match(/<([^>]+)>/);
  const address = (angleMatch ? angleMatch[1] : normalized).trim();
  return address.endsWith('@resend.dev');
}

function extractCleanEmailAddress(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /[\r\n\0]/.test(trimmed)) return null;
  const angleMatch = trimmed.match(/<([^>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : trimmed).trim();
  if (!SAFE_SINGLE_EMAIL_REGEX.test(candidate)) return null;
  return candidate;
}

function stripHeaderControlChars(value: string): string {
  return value.replace(/[\r\n\t\0-\x1f\x7f]+/g, ' ').trim();
}

function encodeMimeHeaderValue(value: string): string {
  const clean = stripHeaderControlChars(value);
  // Pure printable ASCII needs no RFC 2047 encoding.
  if (/^[\x20-\x7e]*$/.test(clean)) {
    return clean;
  }
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function toBase64Url(input: string): string {
  return Buffer.from(input, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

/**
 * Builds a strictly sanitized, RFC 2822 UTF-8 text message encoded as base64url
 * for Gmail API `users.messages.send`. Rejects malformed or header-injected addresses.
 */
export function buildGmailRawMessage(params: {
  fromEmail: string;
  toEmail: string;
  subject: string;
  text: string;
}): string | null {
  const fromAddress = extractCleanEmailAddress(params.fromEmail);
  const toAddress = extractCleanEmailAddress(params.toEmail);
  if (!fromAddress || !toAddress) return null;

  const encodedSubject = encodeMimeHeaderValue(params.subject);
  const bodyBase64 = Buffer.from(params.text, 'utf8').toString('base64');

  const lines = [
    `From: Last Donkey <${fromAddress}>`,
    `To: ${toAddress}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    bodyBase64,
  ];

  return toBase64Url(lines.join('\r\n'));
}

function buildEmailSubject(purpose: EmailDeliveryPayload['purpose']): string {
  return purpose === 'account_recovery'
    ? 'Last Donkey - Account Recovery Code'
    : 'Last Donkey - Verify Your Email Address';
}

function buildEmailText(payload: EmailDeliveryPayload): string {
  const safeName = stripHeaderControlChars(payload.displayName || 'Player').slice(0, 64) || 'Player';
  const action =
    payload.purpose === 'account_recovery'
      ? 'link or recover your Last Donkey account'
      : 'verify your email address for Last Donkey';
  return [
    `Hi ${safeName},`,
    '',
    `Use this 6-digit verification code to ${action}: ${payload.code}`,
    '',
    'This code expires in 10 minutes. If you did not request this, you can safely ignore this email.',
  ].join('\n');
}

function buildSmsText(payload: SmsDeliveryPayload): string {
  const action =
    payload.purpose === 'account_recovery' ? 'account recovery' : 'mobile verification';
  return `Last Donkey ${action} code: ${payload.code}. Expires in 10 minutes.`;
}

function createFetchSignal(): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(GMAIL_HTTP_TIMEOUT_MS);
  }
  return undefined;
}

export function createEnvVerificationTransport(
  env: Record<string, string | undefined> = process.env,
  options: VerificationTransportOptions = {}
): VerificationTransport {
  const fetchFn = options.fetchImpl ?? fetch;
  const nowFn = options.now ?? (() => Date.now());
  const logError = options.logError ?? ((msg: string) => console.warn(msg));

  const googleConfigured = Boolean(
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
  );
  const emailAuthEnabled = env.ENABLE_EMAIL_AUTH?.trim().toLowerCase() === 'true';
  const mobileOtpEnabled = env.ENABLE_MOBILE_OTP?.trim().toLowerCase() === 'true';

  const explicitProvider = env.EMAIL_PROVIDER?.trim().toLowerCase() || '';

  const gmailClientId = env.GMAIL_CLIENT_ID?.trim() || '';
  const gmailClientSecret = env.GMAIL_CLIENT_SECRET?.trim() || '';
  const gmailRefreshToken = env.GMAIL_REFRESH_TOKEN?.trim() || '';
  const gmailSenderEmail = extractCleanEmailAddress(env.GMAIL_SENDER_EMAIL ?? '') || '';
  const gmailReady = Boolean(
    gmailClientId && gmailClientSecret && gmailRefreshToken && gmailSenderEmail
  );

  const resendApiKey = env.RESEND_API_KEY?.trim() || '';
  const sendgridApiKey = env.SENDGRID_API_KEY?.trim() || '';
  const postmarkToken = env.POSTMARK_SERVER_TOKEN?.trim() || '';
  const emailFrom = env.EMAIL_FROM?.trim() || '';

  const resendReady = Boolean(emailFrom && resendApiKey);
  const sendgridReady = Boolean(emailFrom && sendgridApiKey);
  const postmarkReady = Boolean(emailFrom && postmarkToken);

  const twilioSid = env.TWILIO_ACCOUNT_SID?.trim() || '';
  const twilioAuth = env.TWILIO_AUTH_TOKEN?.trim() || '';
  const twilioVerifySid = env.TWILIO_VERIFY_SERVICE_SID?.trim() || '';
  const twilioFrom = env.TWILIO_FROM_NUMBER?.trim() || '';
  const msg91Key = env.MSG91_AUTH_KEY?.trim() || '';
  const msg91TemplateId = env.MSG91_TEMPLATE_ID?.trim() || '';

  const resolveEmailProvider = (): ConfiguredEmailProvider | null => {
    if (explicitProvider === 'gmail') return gmailReady ? 'Gmail' : null;
    if (explicitProvider === 'resend') return resendReady ? 'Resend' : null;
    if (explicitProvider === 'sendgrid') return sendgridReady ? 'SendGrid' : null;
    if (explicitProvider === 'postmark') return postmarkReady ? 'Postmark' : null;
    if (explicitProvider) return null;

    if (resendReady) return 'Resend';
    if (sendgridReady) return 'SendGrid';
    if (postmarkReady) return 'Postmark';
    if (gmailReady) return 'Gmail';
    return null;
  };

  const emailProviderName = resolveEmailProvider();
  const emailUsingSandboxSender =
    emailProviderName === 'Resend' && isResendSandboxSender(emailFrom);

  const smsProviderName =
    twilioSid && twilioAuth && twilioVerifySid
      ? 'Twilio Verify'
      : twilioSid && twilioAuth && twilioFrom
        ? 'Twilio SMS'
        : msg91Key && msg91TemplateId
          ? 'MSG91'
          : null;

  // In-memory cache strictly for short-lived Gmail OAuth access tokens (never logged or persisted).
  let cachedGmailAccessToken: { token: string; expiresAt: number } | null = null;

  const getGmailAccessToken = async (
    forceRefresh: boolean
  ): Promise<
    | { ok: true; accessToken: string }
    | { ok: false; reason: EmailFailureReason }
  > => {
    const now = nowFn();
    if (
      !forceRefresh &&
      cachedGmailAccessToken &&
      cachedGmailAccessToken.expiresAt - GMAIL_TOKEN_SAFETY_BUFFER_MS > now
    ) {
      return { ok: true, accessToken: cachedGmailAccessToken.token };
    }

    const body = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: gmailClientId,
      client_secret: gmailClientSecret,
      refresh_token: gmailRefreshToken,
    });

    try {
      const res = await fetchFn(GMAIL_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: createFetchSignal(),
      });

      if (!res.ok) {
        cachedGmailAccessToken = null;
        const hint = await readProviderErrorHint(res);
        const classified = classifyEmailProviderHttpFailure({
          provider: 'Gmail',
          status: res.status,
          errorHint: hint,
          isSandboxSender: false,
        });
        // Classify 400 token responses (e.g. invalid_grant/invalid_client) as invalid OAuth credentials.
        const reason =
          res.status === 400 ||
          res.status === 401 ||
          hint.includes('invalid_grant') ||
          hint.includes('invalid_client') ||
          hint.includes('unauthorized_client')
            ? 'oauth_credentials_invalid'
            : classified.reason;
        logError(`[email] Gmail token exchange failed (status=${res.status}, reason=${reason})`);
        return { ok: false, reason };
      }

      const json = (await res.json()) as {
        access_token?: unknown;
        expires_in?: unknown;
      };
      const token = typeof json.access_token === 'string' ? json.access_token.trim() : '';
      if (!token) {
        cachedGmailAccessToken = null;
        logError('[email] Gmail token exchange returned empty access token');
        return { ok: false, reason: 'oauth_credentials_invalid' };
      }

      const expiresInSec =
        typeof json.expires_in === 'number' && Number.isFinite(json.expires_in) && json.expires_in > 0
          ? json.expires_in
          : 3500;
      cachedGmailAccessToken = {
        token,
        expiresAt: nowFn() + expiresInSec * 1000,
      };
      return { ok: true, accessToken: token };
    } catch {
      cachedGmailAccessToken = null;
      logError('[email] Gmail token exchange network error');
      return { ok: false, reason: 'network_error' };
    }
  };

  const sendViaGmail = async (
    payload: EmailDeliveryPayload
  ): Promise<VerificationDeliveryOutcome> => {
    const raw = buildGmailRawMessage({
      fromEmail: gmailSenderEmail,
      toEmail: payload.toEmail,
      subject: buildEmailSubject(payload.purpose),
      text: buildEmailText(payload),
    });
    if (!raw) {
      return {
        ok: false,
        code: 'EMAIL_DELIVERY_FAILED',
        reason: 'invalid_request',
        message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
      };
    }

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const tokenResult = await getGmailAccessToken(attempt === 1);
      if (!tokenResult.ok) {
        return {
          ok: false,
          code: 'EMAIL_DELIVERY_FAILED',
          reason: tokenResult.reason,
          message: getPlayerFriendlyEmailFailureMessage(tokenResult.reason),
        };
      }

      try {
        const res = await fetchFn(GMAIL_SEND_MESSAGE_URL, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${tokenResult.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ raw }),
          signal: createFetchSignal(),
        });

        if (res.status === 401 && attempt === 0) {
          // Cached access token may have expired early or been invalidated; refresh once.
          cachedGmailAccessToken = null;
          continue;
        }

        if (!res.ok) {
          const errorHint = await readProviderErrorHint(res);
          const classified = classifyEmailProviderHttpFailure({
            provider: 'Gmail',
            status: res.status,
            errorHint,
            isSandboxSender: false,
          });
          if (res.status === 401 || classified.reason === 'oauth_credentials_invalid') {
            cachedGmailAccessToken = null;
          }
          logError(
            `[email] Gmail send failed (status=${res.status}, reason=${classified.reason})`
          );
          return {
            ok: false,
            code: 'EMAIL_DELIVERY_FAILED',
            reason: classified.reason,
            message: classified.message,
          };
        }

        return { ok: true, provider: 'Gmail' };
      } catch {
        logError('[email] Gmail send network error');
        return {
          ok: false,
          code: 'EMAIL_DELIVERY_FAILED',
          reason: 'network_error',
          message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
        };
      }
    }

    return {
      ok: false,
      code: 'EMAIL_DELIVERY_FAILED',
      reason: 'oauth_credentials_invalid',
      message: PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE,
    };
  };

  return {
    getStatus(): VerificationProviderStatus {
      return {
        googleConfigured,
        emailAuthEnabled,
        emailConfigured: emailAuthEnabled && Boolean(emailProviderName),
        emailProviderName: emailAuthEnabled ? emailProviderName : null,
        emailUsingSandboxSender: emailAuthEnabled ? emailUsingSandboxSender : false,
        mobileOtpEnabled,
        smsConfigured: mobileOtpEnabled && Boolean(smsProviderName),
        smsProviderName: mobileOtpEnabled ? smsProviderName : null,
      };
    },

    async sendEmailCode(payload: EmailDeliveryPayload): Promise<VerificationDeliveryOutcome> {
      if (!emailProviderName) {
        return {
          ok: false,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message:
            explicitProvider === 'gmail'
              ? PLAYER_FRIENDLY_RECOVERY_UNAVAILABLE_MESSAGE
              : 'Email verification provider is not configured on this server. Configure Gmail API (EMAIL_PROVIDER=gmail) or Resend, SendGrid, or Postmark along with sender settings.',
        };
      }

      if (emailProviderName === 'Gmail') {
        return sendViaGmail(payload);
      }

      if (!emailFrom) {
        return {
          ok: false,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message:
            'Email verification provider is not configured on this server. Configure EMAIL_FROM along with your email provider credentials.',
        };
      }

      const subject = buildEmailSubject(payload.purpose);
      const text = buildEmailText(payload);

      try {
        if (emailProviderName === 'Resend') {
          const res = await fetchFn('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: emailFrom,
              to: [payload.toEmail],
              subject,
              text,
            }),
            signal: createFetchSignal(),
          });
          if (!res.ok) {
            const errorHint = await readProviderErrorHint(res);
            const classified = classifyEmailProviderHttpFailure({
              provider: 'Resend',
              status: res.status,
              errorHint,
              isSandboxSender: emailUsingSandboxSender,
            });
            return {
              ok: false,
              code: 'EMAIL_DELIVERY_FAILED',
              reason: classified.reason,
              message: classified.message,
            };
          }
          return { ok: true, provider: 'Resend' };
        }

        if (emailProviderName === 'SendGrid') {
          const res = await fetchFn('https://api.sendgrid.com/v3/mail/send', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${sendgridApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              personalizations: [{ to: [{ email: payload.toEmail }] }],
              from: { email: emailFrom },
              subject,
              content: [{ type: 'text/plain', value: text }],
            }),
            signal: createFetchSignal(),
          });
          if (!res.ok) {
            const errorHint = await readProviderErrorHint(res);
            const classified = classifyEmailProviderHttpFailure({
              provider: 'SendGrid',
              status: res.status,
              errorHint,
              isSandboxSender: false,
            });
            return {
              ok: false,
              code: 'EMAIL_DELIVERY_FAILED',
              reason: classified.reason,
              message: classified.message,
            };
          }
          return { ok: true, provider: 'SendGrid' };
        }

        const res = await fetchFn('https://api.postmarkapp.com/email', {
          method: 'POST',
          headers: {
            'X-Postmark-Server-Token': postmarkToken,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            From: emailFrom,
            To: payload.toEmail,
            Subject: subject,
            TextBody: text,
          }),
          signal: createFetchSignal(),
        });
        if (!res.ok) {
          const errorHint = await readProviderErrorHint(res);
          const classified = classifyEmailProviderHttpFailure({
            provider: 'Postmark',
            status: res.status,
            errorHint,
            isSandboxSender: false,
          });
          return {
            ok: false,
            code: 'EMAIL_DELIVERY_FAILED',
            reason: classified.reason,
            message: classified.message,
          };
        }
        return { ok: true, provider: 'Postmark' };
      } catch {
        return {
          ok: false,
          code: 'EMAIL_DELIVERY_FAILED',
          reason: 'network_error',
          message: 'Unable to reach the configured email delivery service. Please try again shortly.',
        };
      }
    },

    async sendSmsCode(payload: SmsDeliveryPayload): Promise<VerificationDeliveryOutcome> {
      if (!mobileOtpEnabled) {
        return {
          ok: false,
          code: 'MOBILE_OTP_DISABLED',
          message: 'Mobile OTP verification is currently disabled.',
        };
      }
      if (!smsProviderName) {
        return {
          ok: false,
          code: 'SMS_PROVIDER_NOT_CONFIGURED',
          message:
            'Mobile OTP provider is not configured on this server. Configure optional Twilio or MSG91 credentials to send SMS OTP codes.',
        };
      }

      try {
        if (twilioSid && twilioAuth && twilioVerifySid) {
          const basic = Buffer.from(`${twilioSid}:${twilioAuth}`).toString('base64');
          const form = new URLSearchParams({
            To: payload.toPhoneE164,
            Channel: 'sms',
          });
          const res = await fetchFn(
            `https://verify.twilio.com/v2/Services/${encodeURIComponent(twilioVerifySid)}/Verifications`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: form.toString(),
            }
          );
          if (!res.ok) {
            return {
              ok: false,
              code: 'SMS_DELIVERY_FAILED',
              message: `Mobile OTP delivery failed (${res.status}). Please check Twilio Verify configuration.`,
            };
          }
          return { ok: true, provider: 'Twilio Verify', externalManagedCheck: true };
        }

        if (twilioSid && twilioAuth && twilioFrom) {
          const basic = Buffer.from(`${twilioSid}:${twilioAuth}`).toString('base64');
          const form = new URLSearchParams({
            To: payload.toPhoneE164,
            From: twilioFrom,
            Body: buildSmsText(payload),
          });
          const res = await fetchFn(
            `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
            {
              method: 'POST',
              headers: {
                Authorization: `Basic ${basic}`,
                'Content-Type': 'application/x-www-form-urlencoded',
              },
              body: form.toString(),
            }
          );
          if (!res.ok) {
            return {
              ok: false,
              code: 'SMS_DELIVERY_FAILED',
              message: `Mobile OTP delivery failed (${res.status}). Please check Twilio SMS configuration.`,
            };
          }
          return { ok: true, provider: 'Twilio SMS' };
        }

        const phoneDigits = payload.toPhoneE164.replace(/^\+/, '');
        const res = await fetchFn('https://control.msg91.com/api/v5/otp', {
          method: 'POST',
          headers: {
            authkey: msg91Key,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            template_id: msg91TemplateId,
            mobile: phoneDigits,
            otp: payload.code,
          }),
        });
        if (!res.ok) {
          return {
            ok: false,
            code: 'SMS_DELIVERY_FAILED',
            message: `Mobile OTP delivery failed (${res.status}). Please check MSG91 configuration.`,
          };
        }
        return { ok: true, provider: 'MSG91' };
      } catch {
        return {
          ok: false,
          code: 'SMS_DELIVERY_FAILED',
          message: 'Unable to reach the configured SMS OTP service. Please try again shortly.',
        };
      }
    },

    async verifyExternalSmsCode(toPhoneE164: string, code: string): Promise<boolean> {
      if (!(twilioSid && twilioAuth && twilioVerifySid)) return false;
      try {
        const basic = Buffer.from(`${twilioSid}:${twilioAuth}`).toString('base64');
        const form = new URLSearchParams({
          To: toPhoneE164,
          Code: code,
        });
        const res = await fetchFn(
          `https://verify.twilio.com/v2/Services/${encodeURIComponent(twilioVerifySid)}/VerificationCheck`,
          {
            method: 'POST',
            headers: {
              Authorization: `Basic ${basic}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: form.toString(),
          }
        );
        if (!res.ok) return false;
        const data = (await res.json()) as { status?: string };
        return data.status === 'approved';
      } catch {
        return false;
      }
    },
  };
}
