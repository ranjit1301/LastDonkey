import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Phone,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { SkeuoPanel } from './SkeuoUI';
import {
  completeAccountRecoveryFlow,
  confirmEmailVerificationCode,
  confirmMobileOtpCode,
  deleteMyAccount,
  fetchVerificationProviders,
  registerPlayerAccount,
  requestAccountRecoveryCode,
  sendEmailVerificationCode,
  sendMobileOtpCode,
  signInPlayerAccount,
  signOutPlayerAccount,
  startGoogleSignInPopup,
  type PendingAccountLinkChallenge,
  type ProfileWithAccount,
} from '../lib/profileClient';
import type { AuthenticatedAccountDetails } from '../server/authService';
import type { VerificationProviderStatus } from '../server/verificationProviders';

export type AccountPanelMode = 'overview' | 'register' | 'signin' | 'verify' | 'recovery';

const GoogleGIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4 shrink-0' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={className}>
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.88-3c-1.07.72-2.45 1.15-4.05 1.15-3.12 0-5.76-2.11-6.7-4.94H1.29v3.1A12 12 0 0 0 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.3 14.3a7.21 7.21 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4.01-3.1Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4.01 3.1c.94-2.83 3.58-4.95 6.7-4.95Z"
    />
  </svg>
);

interface AccountAuthPanelProps {
  account: AuthenticatedAccountDetails | null;
  currentNickname: string;
  currentAvatarId?: string;
  initialMode?: AccountPanelMode;
  onAccountUpdated: (data: ProfileWithAccount) => void;
  onAccountLinkRequired?: (challenge: PendingAccountLinkChallenge) => void;
  onSignedOutOrDeleted: () => Promise<void>;
  onContinueAsGuest: () => void;
}

const COUNTRY_CODES = [
  { code: '+91', label: 'India (+91)' },
  { code: '+1', label: 'US / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+61', label: 'Australia (+61)' },
  { code: '+65', label: 'Singapore (+65)' },
  { code: '+49', label: 'Germany (+49)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+81', label: 'Japan (+81)' },
  { code: '+92', label: 'Pakistan (+92)' },
  { code: '+880', label: 'Bangladesh (+880)' },
  { code: '+94', label: 'Sri Lanka (+94)' },
] as const;

export const AccountAuthPanel: React.FC<AccountAuthPanelProps> = ({
  account,
  currentNickname,
  currentAvatarId,
  initialMode = 'overview',
  onAccountUpdated,
  onAccountLinkRequired,
  onSignedOutOrDeleted,
  onContinueAsGuest,
}) => {
  const [mode, setMode] = useState<AccountPanelMode>(() =>
    account?.accountStatus === 'pending_verification' ? 'verify' : initialMode
  );
  const [providers, setProviders] = useState<VerificationProviderStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showTermsModal, setShowTermsModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);

  const normalizeEditableName = (raw: string): string =>
    raw.trim().toLowerCase() === 'guest player' ? '' : raw;

  // Registration state
  const regNameTouchedRef = useRef(false);
  const [regName, setRegName] = useState(() => normalizeEditableName(currentNickname || ''));
  const [regEmail, setRegEmail] = useState('');
  const [regCountryCode, setRegCountryCode] = useState('+91');
  const [regMobile, setRegMobile] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirm18, setRegConfirm18] = useState(false);
  const [regAcceptTerms, setRegAcceptTerms] = useState(false);

  // Verification code inputs & resend cooldown (seconds)
  const [emailCode, setEmailCode] = useState('');
  const [phoneCode, setPhoneCode] = useState('');
  const [emailResendCooldownSec, setEmailResendCooldownSec] = useState(0);

  // Sign-in state
  const [signInIdentifier, setSignInIdentifier] = useState('');
  const [signInPassword, setSignInPassword] = useState('');

  // Account recovery state
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryCodeSent, setRecoveryCodeSent] = useState(false);

  useEffect(() => {
    void fetchVerificationProviders().then((status) => setProviders(status));
  }, []);

  useEffect(() => {
    if (emailResendCooldownSec <= 0) return;
    const id = window.setTimeout(() => {
      setEmailResendCooldownSec((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(id);
  }, [emailResendCooldownSec]);

  useEffect(() => {
    if (providers?.emailAuthEnabled && account?.accountStatus === 'pending_verification' && mode === 'overview') {
      setMode('verify');
    } else if (
      !providers?.emailAuthEnabled &&
      (mode === 'register' || mode === 'signin' || mode === 'recovery')
    ) {
      setMode('overview');
    } else if (account?.isVerifiedRegistered && (mode === 'register' || mode === 'signin' || mode === 'verify')) {
      setMode('overview');
    }
  }, [account?.accountStatus, account?.isVerifiedRegistered, mode, providers?.emailAuthEnabled]);

  useEffect(() => {
    if (!regNameTouchedRef.current && !regName) {
      const candidate = normalizeEditableName(currentNickname || '');
      if (candidate) setRegName(candidate);
    }
  }, [currentNickname, regName]);

  const clearAlerts = () => {
    setError(null);
    setNotice(null);
  };

  const handleGoogleSignIn = async () => {
    clearAlerts();
    setGoogleBusy(true);
    try {
      const res = await startGoogleSignInPopup();
      if (!res.ok) {
        if ('linkRequired' in res && res.linkRequired) {
          onAccountLinkRequired?.(res.challenge);
          setNotice(
            'Existing account found. Please verify ownership to link your Google account.'
          );
          return;
        }
        if ('cancelled' in res && res.cancelled) {
          if (res.error && res.error.toLowerCase().includes('redirect')) {
            setNotice(res.error);
          } else {
            setError(
              res.error ||
                'Google sign-in was cancelled. Please try again or continue as Guest.'
            );
          }
        } else {
          setError(res.error || 'Google sign-in could not be completed. Please try again.');
        }
        return;
      }

      onAccountUpdated(res.data);
      setMode('overview');
      setNotice(
        `Signed in with Google as ${res.account.nickname}! Your profile is verified for ranked games and leaderboards.`
      );
    } catch {
      setError('Google sign-in could not be completed. Please try again.');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const trimmedMobile = regMobile.trim();
    const res = await registerPlayerAccount({
      displayName: regName,
      email: regEmail,
      ...(trimmedMobile ? { countryCode: regCountryCode, mobileNumber: trimmedMobile } : {}),
      password: regPassword,
      avatarId: currentAvatarId,
      ageConfirmed18Plus: regConfirm18,
      acceptedTermsAndPrivacy: regAcceptTerms,
    });
    setBusy(false);

    if (!res.ok) {
      setError(res.error);
      return;
    }

    onAccountUpdated(res.data);
    setMode('verify');

    const warnings: string[] = [];
    if (res.emailDelivery && !res.emailDelivery.sent && res.emailDelivery.message) {
      warnings.push(`Email: ${res.emailDelivery.message}`);
    }
    if (
      providers?.mobileOtpEnabled &&
      res.smsDelivery &&
      !res.smsDelivery.sent &&
      res.smsDelivery.message
    ) {
      warnings.push(`Mobile OTP: ${res.smsDelivery.message}`);
    }
    if (warnings.length > 0) {
      setError(warnings.join(' '));
    } else if (providers?.mobileOtpEnabled && trimmedMobile) {
      setEmailResendCooldownSec(30);
      setNotice('Account created! Enter the 6-digit verification codes sent to your email and mobile number.');
    } else {
      setEmailResendCooldownSec(30);
      setNotice('Account created! Enter the 6-digit verification code sent to your email address.');
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const res = await confirmEmailVerificationCode(emailCode);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setEmailCode('');
    setNotice(res.message);
    await onSignedOutOrDeleted(); // triggers fresh fetchMyProfile in parent
  };

  const handleVerifyPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const res = await confirmMobileOtpCode(phoneCode);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPhoneCode('');
    setNotice(res.message);
    await onSignedOutOrDeleted();
  };

  const handleResendEmail = async () => {
    clearAlerts();
    setBusy(true);
    const res = await sendEmailVerificationCode();
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      if (res.code === 'VERIFICATION_COOLDOWN') {
        setEmailResendCooldownSec(30);
      }
    } else {
      setEmailResendCooldownSec(30);
      setNotice(res.message);
    }
  };

  const handleResendPhone = async () => {
    clearAlerts();
    setBusy(true);
    const res = await sendMobileOtpCode();
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
    } else {
      setNotice(res.message);
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const res = await signInPlayerAccount({
      identifier: signInIdentifier,
      password: signInPassword,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setSignInPassword('');
    onAccountUpdated(res.data);
    setMode(res.account.accountStatus === 'pending_verification' ? 'verify' : 'overview');
    setNotice(`Welcome back, ${res.account.nickname}! Your profile and stats are synced.`);
  };

  const handleRequestRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const res = await requestAccountRecoveryCode(recoveryIdentifier);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecoveryCodeSent(true);
    setNotice(res.message);
  };

  const handleCompleteRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    const res = await completeAccountRecoveryFlow({
      identifier: recoveryIdentifier,
      code: recoveryCode,
      newPassword: recoveryNewPassword,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecoveryCode('');
    setRecoveryNewPassword('');
    setRecoveryCodeSent(false);
    onAccountUpdated(res.data);
    setMode('overview');
    setNotice('Password updated and account recovered! You are now signed in.');
  };

  const handleSignOut = async () => {
    clearAlerts();
    setBusy(true);
    await signOutPlayerAccount();
    await onSignedOutOrDeleted();
    setBusy(false);
    setMode('overview');
    setNotice('Signed out cleanly. You are now playing as a Guest.');
  };

  const handleConfirmDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    if (!account?.hasPassword && deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Type DELETE to confirm permanent account deletion.');
      return;
    }
    setBusy(true);
    const res = await deleteMyAccount(account?.hasPassword ? deletePassword : undefined);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setDeletePassword('');
    setDeleteConfirmText('');
    setShowDeleteModal(false);
    await onSignedOutOrDeleted();
    setMode('overview');
    setNotice('Your account and private contact information have been permanently deleted.');
  };

  const isGuest = !account || account.accountStatus === 'guest';
  const isPending = account?.accountStatus === 'pending_verification';
  const isVerified = Boolean(account?.isVerifiedRegistered);
  const emailAuthEnabled = Boolean(providers?.emailAuthEnabled);
  const mobileOtpEnabled = Boolean(providers?.mobileOtpEnabled);
  const showMobileVerificationCard = Boolean(mobileOtpEnabled && account?.phoneMasked);
  const effectiveMode: AccountPanelMode =
    !emailAuthEnabled && (mode === 'register' || mode === 'signin' || mode === 'recovery')
      ? 'overview'
      : mode;

  return (
    <SkeuoPanel
      screws
      data-testid="account-auth-panel"
      className="p-4 sm:p-5 space-y-4"
    >
      {/* Header Status Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-9 h-9 rounded-full border flex items-center justify-center shrink-0 ${
              isVerified
                ? 'bg-[#E6F3EA] border-[#8EC8A3] text-[#166534] dark:bg-[#133322] dark:border-[#2A7C4F] dark:text-[#4ADE80]'
                : isPending
                  ? 'bg-[#FFF4DC] border-[#DFC075] text-[#8A4F00] dark:bg-[#342812] dark:border-[#9A6F26] dark:text-[#FBBF24]'
                  : 'bg-[#F5ECD9] border-[#D8C6A2] text-[#6D532B] dark:bg-[#1E2635] dark:border-[#344056] dark:text-[#CBD5E1]'
            }`}
          >
            {isVerified ? (
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            ) : isPending ? (
              <KeyRound className="w-4 h-4" aria-hidden="true" />
            ) : (
              <UserCheck className="w-4 h-4" aria-hidden="true" />
            )}
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-base sm:text-lg font-bold text-[#231D17] dark:text-[#F4F7FC] leading-tight">
              {isVerified
                ? 'Verified Registered Account'
                : isPending
                  ? emailAuthEnabled
                    ? 'Complete Account Verification'
                    : 'Existing Email Account Preserved'
                  : 'Player Account & Competitive Access'}
            </h2>
            <p className="text-xs text-[#645748] dark:text-[#9AA7BD]">
              {isVerified
                ? 'Synced across devices · Eligible for Ranked Public Leaderboards'
                : isPending
                  ? emailAuthEnabled
                    ? showMobileVerificationCard
                      ? 'Verify your email and mobile number to unlock Ranked Leaderboards.'
                      : 'Verify your email address to unlock Ranked Leaderboards.'
                    : 'Email verification is temporarily unavailable. Your account and history remain safe.'
                  : emailAuthEnabled
                    ? 'Sign in with Google or verify an email profile for Ranked Leaderboards & cross-device sync, or play as Guest.'
                    : 'Sign in with Google for Ranked Leaderboards & cross-device sync, or continue playing as Guest.'}
            </p>
          </div>
        </div>

        {effectiveMode !== 'overview' && (
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setMode('overview');
            }}
            className="skeuo-btn-ivory min-h-[34px] px-3 py-1 rounded-xl text-xs font-bold text-[#3A2E25] dark:text-[#DCE5F4] cursor-pointer"
          >
            Back
          </button>
        )}
      </div>

      {/* Alerts */}
      {error && (
        <div
          role="alert"
          data-testid="auth-error-banner"
          className="rounded-xl bg-[#FCEBE8] border border-[#E39F93] text-[#8F2811] dark:bg-[#2F1414] dark:border-[#F87171]/40 dark:text-[#FCA5A5] px-3.5 py-2.5 text-xs font-medium leading-relaxed"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          data-testid="auth-notice-banner"
          className="rounded-xl bg-[#E6F3EA] border border-[#9DC8AA] text-[#1A4E30] dark:bg-[#112A1E] dark:border-[#34D399]/35 dark:text-[#6EE7B7] px-3.5 py-2.5 text-xs font-medium leading-relaxed"
        >
          {notice}
        </div>
      )}

      {/* GUEST OVERVIEW: Google Sign-In & Continue as Guest (Email options shown only when ENABLE_EMAIL_AUTH is active) */}
      {isGuest && effectiveMode === 'overview' && (
        <div data-testid="guest-auth-choices" className="space-y-2.5">
          {emailAuthEnabled ? (
            <>
              <button
                type="button"
                disabled={busy || googleBusy}
                data-testid="auth-google-signin-button"
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-ivory text-sm font-display font-bold text-[#231D17] dark:text-[#F4F7FC] inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <GoogleGIcon />
                {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
              </button>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  disabled={busy || googleBusy}
                  data-testid="auth-create-profile-button"
                  onClick={() => {
                    clearAlerts();
                    setMode('register');
                  }}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-display font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <UserPlus className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Create Profile
                </button>

                <button
                  type="button"
                  disabled={busy || googleBusy}
                  data-testid="auth-signin-button"
                  onClick={() => {
                    clearAlerts();
                    setMode('signin');
                  }}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-ivory text-sm font-display font-bold text-[#231D17] dark:text-[#EDF2F9] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <LogIn className="w-4 h-4 shrink-0 text-[#1B4930] dark:text-[#4ADE80]" aria-hidden="true" />
                  Sign In
                </button>

                <button
                  type="button"
                  disabled={busy || googleBusy}
                  data-testid="auth-continue-guest-button"
                  onClick={onContinueAsGuest}
                  className="min-h-[46px] px-4 py-2.5 rounded-xl skeuo-recessed text-sm font-semibold text-[#5A4D3F] dark:text-[#BCC7DA] hover:text-[#231D17] dark:hover:text-[#F4F7FC] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
                >
                  Continue as Guest
                </button>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busy || googleBusy}
                data-testid="auth-google-signin-button"
                onClick={() => void handleGoogleSignIn()}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-display font-bold inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
              >
                <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                  <GoogleGIcon className="w-3.5 h-3.5" />
                </span>
                {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
              </button>

              <button
                type="button"
                disabled={busy || googleBusy}
                data-testid="auth-continue-guest-button"
                onClick={onContinueAsGuest}
                className="min-h-[46px] px-4 py-2.5 rounded-xl skeuo-btn-ivory text-sm font-semibold text-[#3A2E25] dark:text-[#DCE5F4] hover:text-[#231D17] dark:hover:text-[#F4F7FC] inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                Continue as Guest
              </button>
            </div>
          )}
        </div>
      )}

      {/* REGISTRATION FORM (retained for future reactivation via ENABLE_EMAIL_AUTH) */}
      {emailAuthEnabled && effectiveMode === 'register' && (
        <form
          onSubmit={handleRegisterSubmit}
          data-testid="auth-register-form"
          className="space-y-3"
        >
          <button
            type="button"
            disabled={busy || googleBusy}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-sm font-display font-bold text-[#231D17] dark:text-[#F4F7FC] inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <GoogleGIcon />
            {googleBusy ? 'Connecting to Google...' : 'Sign up instantly with Google'}
          </button>

          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#7A6C5B] dark:text-[#8492AA]">
            <span className="flex-1 h-px bg-[#DFD2BA] dark:bg-[#2A3448]" />
            <span>or register with email</span>
            <span className="flex-1 h-px bg-[#DFD2BA] dark:bg-[#2A3448]" />
          </div>

          {providers &&
            (!providers.emailConfigured ||
              providers.emailUsingSandboxSender ||
              (providers.mobileOtpEnabled && !providers.smsConfigured)) && (
              <div
                data-testid="provider-config-notice"
                className="rounded-xl bg-[#FFF6DF] border border-[#DEC077] text-[#6B4308] dark:bg-[#2E220F] dark:border-[#9A6F26] dark:text-[#FCD34D] px-3.5 py-2.5 text-xs leading-relaxed flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <strong>Email verification setup required:</strong>{' '}
                  {!providers.emailConfigured
                    ? 'Email delivery credentials (Resend, SendGrid, or Postmark) are not configured on this server yet. You can still save your profile, or use Google Sign-In once configured.'
                    : providers.emailUsingSandboxSender
                      ? 'The email sender is still using Resend’s testing domain, which can only send to the account owner. Verify your domain in Resend and update EMAIL_FROM on the server, or sign up with Google.'
                      : 'Mobile SMS OTP credentials are not configured on this server yet.'}
                </div>
              </div>
            )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="reg-display-name"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Player Display Name
              </label>
              <input
                id="reg-display-name"
                type="text"
                required
                minLength={2}
                maxLength={20}
                value={regName}
                onChange={(e) => {
                  regNameTouchedRef.current = true;
                  setRegName(e.target.value);
                }}
                placeholder="Guest Player"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="reg-email"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Email Address
              </label>
              <input
                id="reg-email"
                type="email"
                required
                autoComplete="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="reg-mobile"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Mobile Number <span className="normal-case font-medium opacity-80">(Optional)</span>
              </label>
              <div className="flex gap-1.5">
                <select
                  aria-label="Country code"
                  value={regCountryCode}
                  onChange={(e) => setRegCountryCode(e.target.value)}
                  className="min-h-[44px] px-2.5 rounded-xl skeuo-input text-xs font-bold text-[#231D17] dark:text-[#F4F7FC] shrink-0"
                >
                  {COUNTRY_CODES.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <input
                  id="reg-mobile"
                  type="tel"
                  inputMode="numeric"
                  value={regMobile}
                  onChange={(e) => setRegMobile(e.target.value)}
                  placeholder="Optional"
                  className="flex-1 min-w-0 min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="reg-password"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Password (min 8 characters)
              </label>
              <input
                id="reg-password"
                type="password"
                required
                minLength={8}
                autoComplete="new-password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Create a secure password"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
              />
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-start gap-2.5 text-xs text-[#3A2E25] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                data-testid="reg-age-18-checkbox"
                checked={regConfirm18}
                onChange={(e) => setRegConfirm18(e.target.checked)}
                required
                className="mt-0.5 w-4 h-4 rounded accent-[#1B683E] dark:accent-[#F97316]"
              />
              <span>I confirm that I am <strong>18 years of age or older</strong>.</span>
            </label>

            <label className="flex items-start gap-2.5 text-xs text-[#3A2E25] dark:text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                data-testid="reg-terms-checkbox"
                checked={regAcceptTerms}
                onChange={(e) => setRegAcceptTerms(e.target.checked)}
                required
                className="mt-0.5 w-4 h-4 rounded accent-[#1B683E] dark:accent-[#F97316]"
              />
              <span>
                I accept the{' '}
                <button
                  type="button"
                  onClick={() => setShowTermsModal(true)}
                  className="underline font-bold text-[#1B4930] dark:text-[#FBBF24] cursor-pointer"
                >
                  Terms of Service and Privacy Policy
                </button>
                . Email &amp; mobile number are kept strictly private and never displayed publicly.
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                clearAlerts();
                setMode('signin');
              }}
              className="text-xs font-bold text-[#1B4930] dark:text-[#6EE7B7] underline cursor-pointer"
            >
              Already have an account? Sign In
            </button>
            <button
              type="submit"
              disabled={busy || !regConfirm18 || !regAcceptTerms}
              data-testid="reg-submit-button"
              className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Creating Account...' : 'Create Account & Verify'}
            </button>
          </div>
        </form>
      )}

      {/* VERIFICATION STEP (Email Verification retained behind ENABLE_EMAIL_AUTH; safe preservation notice shown when disabled) */}
      {account && (effectiveMode === 'verify' || isPending) && !isVerified && (
        <div data-testid="auth-verification-panel" className="space-y-3">
          {!emailAuthEnabled ? (
            <div
              data-testid="email-auth-paused-notice"
              className="rounded-2xl skeuo-card-inset p-3.5 space-y-2 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed"
            >
              <p className="font-semibold text-[#231D17] dark:text-[#F4F7FC]">
                Email sign-in and verification are temporarily disabled.
              </p>
              <p>
                Your existing profile{account.emailMasked ? ` (${account.emailMasked})` : ''}, ID,
                match history, and rankings are preserved safely. You can continue playing unranked
                games right now, sign out to use Google Sign-In with a different account, or contact{' '}
                <a
                  href="mailto:lastdonkeygame@gmail.com"
                  className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
                >
                  lastdonkeygame@gmail.com
                </a>{' '}
                for account help.
              </p>
            </div>
          ) : (
          <div className={`grid grid-cols-1 ${showMobileVerificationCard ? 'sm:grid-cols-2' : ''} gap-3`}>
            {/* Email Verification Box */}
            <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#231D17] dark:text-[#F4F7FC] inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#FBBF24]" />
                  Email Verification
                </span>
                {account.emailVerified ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#166534] dark:text-[#4ADE80]">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                  </span>
                ) : (
                  <span className="text-[11px] font-bold text-[#B45309] dark:text-[#FBBF24]">
                    Pending
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[#645748] dark:text-[#9AA7BD] font-mono truncate">
                {account.emailMasked ?? 'No email'}
              </p>
              {!account.emailVerified && (
                <form onSubmit={handleVerifyEmail} className="space-y-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={emailCode}
                    onChange={(e) => setEmailCode(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder="6-digit email code"
                    className="w-full min-h-[40px] px-3 rounded-xl skeuo-input font-mono text-sm tracking-widest text-[#231D17] dark:text-[#F4F7FC]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={busy || emailCode.length !== 6}
                      className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-emerald midnight-action-orange text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      Verify Email
                    </button>
                    <button
                      type="button"
                      disabled={busy || emailResendCooldownSec > 0}
                      data-testid="auth-resend-email-button"
                      onClick={() => void handleResendEmail()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#EDF2F9] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                    >
                      {emailResendCooldownSec > 0
                        ? `Resend (${emailResendCooldownSec}s)`
                        : 'Send Code'}
                    </button>
                  </div>
                </form>
              )}
            </div>

            {/* Mobile OTP Verification Box (hidden unless ENABLE_MOBILE_OTP feature flag is active) */}
            {showMobileVerificationCard && (
              <div className="rounded-2xl skeuo-card-inset p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#231D17] dark:text-[#F4F7FC] inline-flex items-center gap-1.5">
                    <Phone className="w-3.5 h-3.5 text-[#1B4930] dark:text-[#FBBF24]" />
                    Mobile OTP Verification
                  </span>
                  {account.phoneVerified ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#166534] dark:text-[#4ADE80]">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Verified
                    </span>
                  ) : (
                    <span className="text-[11px] font-bold text-[#B45309] dark:text-[#FBBF24]">
                      Pending
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#645748] dark:text-[#9AA7BD] font-mono truncate">
                  {account.phoneMasked}
                </p>
                {!account.phoneVerified && (
                  <form onSubmit={handleVerifyPhone} className="space-y-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={phoneCode}
                      onChange={(e) => setPhoneCode(e.target.value.replace(/[^\d]/g, ''))}
                      placeholder="6-digit SMS OTP"
                      className="w-full min-h-[40px] px-3 rounded-xl skeuo-input font-mono text-sm tracking-widest text-[#231D17] dark:text-[#F4F7FC]"
                    />
                    <div className="flex gap-2">
                      <button
                        type="submit"
                        disabled={busy || phoneCode.length !== 6}
                        className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-emerald midnight-action-orange text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        Verify OTP
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleResendPhone()}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#EDF2F9] cursor-pointer disabled:opacity-50"
                      >
                        Send OTP
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onContinueAsGuest}
              className="text-xs font-semibold text-[#5A4D3F] dark:text-[#9AA7BD] underline cursor-pointer"
            >
              Play Unranked Games Meanwhile
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSignOut()}
              className="min-h-[36px] px-3 py-1.5 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#9A2511] dark:text-[#FCA5A5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      )}

      {/* SIGN IN FORM (retained for future reactivation via ENABLE_EMAIL_AUTH) */}
      {emailAuthEnabled && effectiveMode === 'signin' && (
        <form onSubmit={handleSignInSubmit} data-testid="auth-signin-form" className="space-y-3">
          <button
            type="button"
            disabled={busy || googleBusy}
            onClick={() => void handleGoogleSignIn()}
            className="w-full min-h-[44px] px-4 py-2 rounded-xl skeuo-btn-ivory text-sm font-display font-bold text-[#231D17] dark:text-[#F4F7FC] inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <GoogleGIcon />
            {googleBusy ? 'Connecting to Google...' : 'Continue with Google'}
          </button>

          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-[#7A6C5B] dark:text-[#8492AA]">
            <span className="flex-1 h-px bg-[#DFD2BA] dark:bg-[#2A3448]" />
            <span>or sign in with email</span>
            <span className="flex-1 h-px bg-[#DFD2BA] dark:bg-[#2A3448]" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label
                htmlFor="signin-identifier"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Email Address
              </label>
              <input
                id="signin-identifier"
                type={mobileOtpEnabled ? 'text' : 'email'}
                inputMode={mobileOtpEnabled ? 'text' : 'email'}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={signInIdentifier}
                onChange={(e) => setSignInIdentifier(e.target.value)}
                placeholder="you@example.com"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="signin-password"
                className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
              >
                Password
              </label>
              <input
                id="signin-password"
                type="password"
                required
                autoComplete="current-password"
                value={signInPassword}
                onChange={(e) => setSignInPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                clearAlerts();
                setMode('recovery');
              }}
              className="text-xs font-bold text-[#1B4930] dark:text-[#FBBF24] underline cursor-pointer"
            >
              Forgot Password / Recover Profile
            </button>
            <button
              type="submit"
              disabled={busy}
              data-testid="signin-submit-button"
              className="min-h-[44px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Signing In...' : 'Sign In'}
            </button>
          </div>
        </form>
      )}

      {/* ACCOUNT RECOVERY FORM (retained for future reactivation via ENABLE_EMAIL_AUTH) */}
      {emailAuthEnabled && effectiveMode === 'recovery' && (
        <div data-testid="auth-recovery-form" className="space-y-3">
          {!recoveryCodeSent ? (
            <form onSubmit={handleRequestRecovery} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="recovery-identifier"
                  className="block text-xs font-bold uppercase tracking-wider text-[#645748] dark:text-[#9AA7BD]"
                >
                  {mobileOtpEnabled ? 'Verified Email or Mobile (+CountryCode)' : 'Verified Email Address'}
                </label>
                <input
                  id="recovery-identifier"
                  type="text"
                  required
                  value={recoveryIdentifier}
                  onChange={(e) => setRecoveryIdentifier(e.target.value)}
                  placeholder={mobileOtpEnabled ? 'you@example.com or +919876543210' : 'you@example.com'}
                  className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Sending...' : 'Send Recovery Code'}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleCompleteRecovery} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={recoveryCode}
                  onChange={(e) => setRecoveryCode(e.target.value.replace(/[^\d]/g, ''))}
                  placeholder="6-digit recovery code"
                  className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input font-mono text-sm tracking-widest text-[#231D17] dark:text-[#F4F7FC]"
                />
                <input
                  type="password"
                  minLength={8}
                  required
                  value={recoveryNewPassword}
                  onChange={(e) => setRecoveryNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm font-semibold text-[#231D17] dark:text-[#F4F7FC]"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[42px] px-5 py-2 rounded-xl skeuo-btn-emerald midnight-action-orange text-sm font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Resetting...' : 'Reset Password & Sign In'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* VERIFIED REGISTERED ACCOUNT SUMMARY + SIGN OUT / DELETE */}
      {isVerified && account && effectiveMode === 'overview' && (
        <div data-testid="verified-account-summary" className="space-y-3">
          <div className={`grid grid-cols-1 ${account.phoneMasked ? 'sm:grid-cols-2' : ''} gap-2.5 text-xs`}>
            <div className="rounded-xl skeuo-card-inset px-3.5 py-2.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[#645748] dark:text-[#9AA7BD] font-semibold min-w-0 truncate">
                {account.authProvider === 'google' ? (
                  <GoogleGIcon className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <Mail className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">{account.emailMasked}</span>
              </span>
              <span className="text-[11px] font-bold text-[#166534] dark:text-[#4ADE80] shrink-0">
                {account.authProvider === 'google' ? 'Google Verified' : 'Verified'}
              </span>
            </div>
            {account.phoneMasked && (
              <div className="rounded-xl skeuo-card-inset px-3.5 py-2.5 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[#645748] dark:text-[#9AA7BD] font-semibold min-w-0 truncate">
                  <Phone className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{account.phoneMasked}</span>
                </span>
                <span className="text-[11px] font-bold text-[#166534] dark:text-[#4ADE80] shrink-0">
                  {account.phoneVerified ? 'Verified' : 'Saved'}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              data-testid="auth-signout-button"
              onClick={() => void handleSignOut()}
              className="min-h-[40px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold text-[#231D17] dark:text-[#EDF2F9] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>

            <button
              type="button"
              disabled={busy}
              data-testid="auth-delete-account-button"
              onClick={() => {
                clearAlerts();
                setShowDeleteModal(true);
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#FCEBE8] dark:bg-[#2F1414] border border-[#E39F93] dark:border-[#F87171]/40 text-xs font-bold text-[#9A2511] dark:text-[#FCA5A5] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete Account
            </button>
          </div>
        </div>
      )}

      {/* Terms & Privacy Summary Modal */}
      {showTermsModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="terms-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center safe-modal-backdrop bg-[#1E1914]/55 dark:bg-[#05070B]/80 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowTermsModal(false);
          }}
        >
          <SkeuoPanel className="w-full max-w-lg max-h-[82dvh] overflow-y-auto p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 id="terms-modal-title" className="font-display text-lg font-bold text-[#1B4930] dark:text-[#F4F7FC]">
                Terms of Service &amp; Privacy Policy
              </h3>
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                aria-label="Close terms"
                className="skeuo-btn-silver w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              <p>
                <strong>18+ Eligibility &amp; Friendly Play:</strong> Registered competitive profiles
                are restricted to players aged 18 or older. Last Donkey is strictly a free,
                skill-based casual card game with zero real-money wagering, zero stakes, and zero
                monetary value attached to ranking points.
              </p>
              <p>
                <strong>Privacy &amp; Data Protection:</strong> Your email address and mobile number
                are collected exclusively for account authentication, duplicate-account prevention,
                and account recovery. They are never shown publicly on leaderboards, game tables, or
                shared with other players.
              </p>
              <p>
                <strong>Online Room Chat Conduct &amp; Safety:</strong> Real-time room chat is
                provided for friendly communication in online public and private tables. Harassment,
                hate speech, spam, sharing personal contact details, or colluding in ranked matches
                are strictly prohibited. You may mute, block, or report other players at any time;
                reported messages are retained for up to 30 days for moderation review.
              </p>
              <p>
                <strong>Fair Play &amp; Account Deletion:</strong> Automated collusion guards protect
                competitive rankings. You may permanently delete your account and erase your private
                contact data at any time from your Profile screen or via our public{' '}
                <a
                  href="/delete-account"
                  className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
                >
                  Account Deletion page
                </a>
                .
              </p>
              <p>
                Read the full{' '}
                <a
                  href="/privacy"
                  className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
                >
                  Privacy Policy
                </a>{' '}
                or contact{' '}
                <a
                  href="mailto:lastdonkeygame@gmail.com"
                  className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
                >
                  lastdonkeygame@gmail.com
                </a>
                .
              </p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowTermsModal(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-xl skeuo-btn-emerald text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </SkeuoPanel>
        </div>
      )}

      {/* Permanent Account Deletion Confirmation Modal */}
      {showDeleteModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-account-title"
          className="fixed inset-0 z-50 flex items-center justify-center safe-modal-backdrop bg-[#1E1914]/55 dark:bg-[#05070B]/80 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowDeleteModal(false);
          }}
        >
          <SkeuoPanel className="w-full max-w-md p-5 space-y-3">
            <h3 id="delete-account-title" className="font-display text-lg font-bold text-[#9A2511] dark:text-[#FCA5A5]">
              Permanently Delete Account?
            </h3>
            <p className="text-xs text-[#4F4336] dark:text-[#BCC7DA] leading-relaxed">
              This permanently erases your email, mobile number, login credentials, and removes your
              account from active competitive leaderboards. This action cannot be undone.
            </p>
            <form onSubmit={handleConfirmDeleteAccount} className="space-y-3">
              {account?.hasPassword ? (
                <input
                  type="password"
                  required
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  placeholder="Confirm your current password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm text-[#231D17] dark:text-[#F4F7FC]"
                />
              ) : (
                <input
                  type="text"
                  required
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder='Type "DELETE" to confirm'
                  className="w-full min-h-[44px] px-3.5 rounded-xl skeuo-input text-sm text-[#231D17] dark:text-[#F4F7FC]"
                />
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteModal(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl skeuo-btn-ivory text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#B91C1C] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {busy ? 'Deleting...' : 'Delete Permanently'}
                </button>
              </div>
            </form>
          </SkeuoPanel>
        </div>
      )}
    </SkeuoPanel>
  );
};
