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
  emailConfigured: boolean;
  emailProviderName: string | null;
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

export interface DeliveryFailure {
  ok: false;
  code:
    | 'EMAIL_PROVIDER_NOT_CONFIGURED'
    | 'SMS_PROVIDER_NOT_CONFIGURED'
    | 'MOBILE_OTP_DISABLED'
    | 'EMAIL_DELIVERY_FAILED'
    | 'SMS_DELIVERY_FAILED';
  message: string;
}

export type VerificationDeliveryOutcome = DeliveryResult | DeliveryFailure;

export interface VerificationTransport {
  getStatus(): VerificationProviderStatus;
  sendEmailCode(payload: EmailDeliveryPayload): Promise<VerificationDeliveryOutcome>;
  sendSmsCode(payload: SmsDeliveryPayload): Promise<VerificationDeliveryOutcome>;
  /** Optional provider-side check (used when Twilio Verify manages code verification directly) */
  verifyExternalSmsCode?(toPhoneE164: string, code: string): Promise<boolean>;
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
        emailConfigured: Boolean(emailProviderName),
        emailProviderName,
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
            return {
              ok: false,
              code: 'EMAIL_DELIVERY_FAILED',
              message: `Email delivery failed (${res.status}). Please check email provider configuration.`,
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
            return {
              ok: false,
              code: 'EMAIL_DELIVERY_FAILED',
              message: `Email delivery failed (${res.status}). Please check SendGrid configuration.`,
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
          return {
            ok: false,
            code: 'EMAIL_DELIVERY_FAILED',
            message: `Email delivery failed (${res.status}). Please check Postmark configuration.`,
          };
        }
        return { ok: true, provider: 'Postmark' };
      } catch {
        return {
          ok: false,
          code: 'EMAIL_DELIVERY_FAILED',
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
