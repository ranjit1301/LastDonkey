/**
 * Real External Email & Mobile SMS OTP Verification Providers
 *
 * Strictly fail-closed:
 * - Never simulates OTP delivery or auto-verifies accounts when provider credentials are missing.
 * - Never logs or returns raw OTP codes to HTTP callers.
 * - Supports production HTTP APIs via server-side `fetch`:
 *   - Email: Resend (`RESEND_API_KEY` + `EMAIL_FROM`), SendGrid (`SENDGRID_API_KEY` + `EMAIL_FROM`),
 *     or Postmark (`POSTMARK_SERVER_TOKEN` + `EMAIL_FROM`).
 *   - SMS OTP: Twilio Messaging (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_FROM_NUMBER`),
 *     Twilio Verify (`TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` + `TWILIO_VERIFY_SERVICE_SID`),
 *     or MSG91 (`MSG91_AUTH_KEY` + `MSG91_TEMPLATE_ID`).
 */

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
        name?: unknown;
        errors?: Array<{ message?: unknown }>;
        Message?: unknown;
      };
      const parts: string[] = [];
      if (typeof parsed.name === 'string') parts.push(parsed.name);
      if (typeof parsed.message === 'string') parts.push(parsed.message);
      if (typeof parsed.Message === 'string') parts.push(parsed.Message);
      if (typeof parsed.error === 'string') parts.push(parsed.error);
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
  provider: 'Resend' | 'SendGrid' | 'Postmark';
  status: number;
  errorHint: string;
  isSandboxSender: boolean;
}): { reason: EmailFailureReason; message: string } {
  const { provider, status, errorHint, isSandboxSender } = params;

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

function buildEmailSubject(purpose: EmailDeliveryPayload['purpose']): string {
  return purpose === 'account_recovery'
    ? 'Last Donkey — Account Recovery Code'
    : 'Last Donkey — Verify Your Email Address';
}

function buildEmailText(payload: EmailDeliveryPayload): string {
  const action =
    payload.purpose === 'account_recovery'
      ? 'recover your Last Donkey account'
      : 'verify your email address for Last Donkey';
  return [
    `Hi ${payload.displayName},`,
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

export function createEnvVerificationTransport(
  env: Record<string, string | undefined> = process.env
): VerificationTransport {
  const googleConfigured = Boolean(
    env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
  );
  const emailAuthEnabled = env.ENABLE_EMAIL_AUTH?.trim().toLowerCase() === 'true';
  const mobileOtpEnabled = env.ENABLE_MOBILE_OTP?.trim().toLowerCase() === 'true';

  const resendApiKey = env.RESEND_API_KEY?.trim() || '';
  const sendgridApiKey = env.SENDGRID_API_KEY?.trim() || '';
  const postmarkToken = env.POSTMARK_SERVER_TOKEN?.trim() || '';
  const emailFrom = env.EMAIL_FROM?.trim() || '';

  const twilioSid = env.TWILIO_ACCOUNT_SID?.trim() || '';
  const twilioAuth = env.TWILIO_AUTH_TOKEN?.trim() || '';
  const twilioVerifySid = env.TWILIO_VERIFY_SERVICE_SID?.trim() || '';
  const twilioFrom = env.TWILIO_FROM_NUMBER?.trim() || '';
  const msg91Key = env.MSG91_AUTH_KEY?.trim() || '';
  const msg91TemplateId = env.MSG91_TEMPLATE_ID?.trim() || '';

  const emailProviderName =
    emailFrom && resendApiKey
      ? 'Resend'
      : emailFrom && sendgridApiKey
        ? 'SendGrid'
        : emailFrom && postmarkToken
          ? 'Postmark'
          : null;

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
      if (!emailProviderName || !emailFrom) {
        return {
          ok: false,
          code: 'EMAIL_PROVIDER_NOT_CONFIGURED',
          message:
            'Email verification provider is not configured on this server. Configure RESEND_API_KEY, SENDGRID_API_KEY, or POSTMARK_SERVER_TOKEN along with EMAIL_FROM.',
        };
      }

      const subject = buildEmailSubject(payload.purpose);
      const text = buildEmailText(payload);

      try {
        if (resendApiKey) {
          const res = await fetch('https://api.resend.com/emails', {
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

        if (sendgridApiKey) {
          const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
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

        const res = await fetch('https://api.postmarkapp.com/email', {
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
          const res = await fetch(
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
          const res = await fetch(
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
        const res = await fetch('https://control.msg91.com/api/v5/otp', {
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
        const res = await fetch(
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
