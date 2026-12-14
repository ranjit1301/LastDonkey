import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type { AuthenticatedAccountDetails } from '../server/authService';
import type { VerificationProviderStatus } from '../server/verificationProviders';
import {
  deleteAccountWithSessionToken,
  fetchVerificationProviders,
  revokeVerificationSessionToken,
  submitPublicAccountDeletion,
  verifyGoogleAccountForDeletion,
} from '../lib/profileClient';
import {
  PUBLIC_PRIVACY_POLICY_PATH,
  PUBLIC_SUPPORT_EMAIL,
} from '../lib/publicRoutes';

type DeletionTab = 'password' | 'google' | 'recovery_code';

interface DeleteAccountScreenProps {
  onNavigateHome: () => void;
  onNavigatePrivacy: () => void;
}

export const DeleteAccountScreen: React.FC<DeleteAccountScreenProps> = ({
  onNavigateHome,
  onNavigatePrivacy,
}) => {
  const [activeTab, setActiveTab] = useState<DeletionTab>('password');
  const [providers, setProviders] = useState<VerificationProviderStatus | null>(null);

  // Email & Password verification state
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordConfirmText, setPasswordConfirmText] = useState('');

  // Guest Recovery Code verification state
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryConfirmText, setRecoveryConfirmText] = useState('');

  // Google Sign-In ownership verification state (kept in memory only)
  const [googleVerified, setGoogleVerified] = useState<{
    account: AuthenticatedAccountDetails;
    sessionToken: string;
  } | null>(null);
  const [googlePassword, setGooglePassword] = useState('');
  const [googleConfirmText, setGoogleConfirmText] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletedResult, setDeletedResult] = useState<{
    deletedAt: number;
    methodLabel: string;
  } | null>(null);

  useEffect(() => {
    document.title = 'Delete Account — Last Donkey';
    let mounted = true;
    void fetchVerificationProviders().then((status) => {
      if (mounted) setProviders(status);
    });
    return () => {
      mounted = false;
    };
  }, []);

  const handleTabSwitch = (next: DeletionTab) => {
    setActiveTab(next);
    setError(null);
  };

  const handlePasswordDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Please enter your registered email address and password.');
      return;
    }
    if (passwordConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE in the confirmation box to proceed.');
      return;
    }
    setBusy(true);
    const res = await submitPublicAccountDeletion({
      method: 'password',
      identifier: identifier.trim(),
      password,
      confirmText: passwordConfirmText.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPassword('');
    setPasswordConfirmText('');
    setDeletedResult({
      deletedAt: res.deletedAt ?? Date.now(),
      methodLabel: 'Email & Password verification',
    });
  };

  const handleRecoveryCodeDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!recoveryCode.trim()) {
      setError('Please enter your guest profile recovery code (LD-XXXX-XXXX-XXXX).');
      return;
    }
    if (recoveryConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE in the confirmation box to proceed.');
      return;
    }
    setBusy(true);
    const res = await submitPublicAccountDeletion({
      method: 'recovery_code',
      recoveryCode: recoveryCode.trim(),
      confirmText: recoveryConfirmText.trim(),
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecoveryCode('');
    setRecoveryConfirmText('');
    setDeletedResult({
      deletedAt: res.deletedAt ?? Date.now(),
      methodLabel: 'Guest Recovery Code verification',
    });
  };

  const handleStartGoogleVerification = async () => {
    setError(null);
    setBusy(true);
    const res = await verifyGoogleAccountForDeletion();
    setBusy(false);
    if (!res.ok) {
      if (!res.cancelled) {
        setError(res.error);
      }
      return;
    }
    setGoogleVerified({
      account: res.account,
      sessionToken: res.sessionToken,
    });
    setGooglePassword('');
    setGoogleConfirmText('');
  };

  const handleCancelGoogleVerification = async () => {
    const token = googleVerified?.sessionToken;
    setGoogleVerified(null);
    setGooglePassword('');
    setGoogleConfirmText('');
    setError(null);
    if (token) {
      await revokeVerificationSessionToken(token);
    }
  };

  const handleConfirmGoogleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!googleVerified) return;
    setError(null);
    if (googleConfirmText.trim().toUpperCase() !== 'DELETE') {
      setError('Please type DELETE in the confirmation box to proceed.');
      return;
    }
    if (googleVerified.account.hasPassword && !googlePassword) {
      setError('Please enter your account password to confirm permanent deletion.');
      return;
    }
    setBusy(true);
    const res = await deleteAccountWithSessionToken({
      sessionToken: googleVerified.sessionToken,
      playerId: googleVerified.account.playerId,
      password: googleVerified.account.hasPassword ? googlePassword : undefined,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setGoogleVerified(null);
    setGooglePassword('');
    setGoogleConfirmText('');
    setDeletedResult({
      deletedAt: res.deletedAt ?? Date.now(),
      methodLabel: 'Google Account verification',
    });
  };

  const supportMailto = `mailto:${PUBLIC_SUPPORT_EMAIL}?subject=${encodeURIComponent(
    'Account Deletion Request — Last Donkey'
  )}&body=${encodeURIComponent(
    'Hello Last Donkey Support,\n\nPlease permanently delete my Last Donkey account associated with this email address.\n\nRegistered Email or Nickname:\nApproximate Last Login Date:\n'
  )}`;

  return (
    <div
      className="min-h-dvh cream-surface text-[#231D17] dark:text-[#F2F5FA] px-4 py-6 sm:py-10"
      data-testid="public-delete-account-page"
    >
      <div className="max-w-3xl mx-auto space-y-6">
        {/* Top brand bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#D8CBB4] dark:border-white/10">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Last Donkey official logo"
              className="w-12 h-12 rounded-xl object-contain bg-[#0C3724] p-1 shadow-sm border border-[#C6A254]/40"
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#1B663D] dark:text-[#4AD28A]">
                Last Donkey — Rang Vapas
              </p>
              <h1 className="font-display text-xl sm:text-2xl font-bold leading-tight">
                Delete Account &amp; Personal Data
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={PUBLIC_PRIVACY_POLICY_PATH}
              onClick={(e) => {
                e.preventDefault();
                onNavigatePrivacy();
              }}
              className="px-3 py-2 rounded-lg text-xs font-semibold border border-[#C9BC9F] dark:border-white/15 bg-white/80 dark:bg-white/5 hover:bg-white dark:hover:bg-white/10 transition-colors"
            >
              Privacy Policy
            </a>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#1B663D] text-white hover:bg-[#155231] transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Open Game
            </a>
          </div>
        </header>

        {/* Intro notice */}
        <section className="rounded-2xl bg-white/90 dark:bg-[#1A1F2B] border border-[#DDD0B8] dark:border-white/10 p-5 shadow-sm space-y-2">
          <p className="text-sm leading-relaxed text-[#3E352B] dark:text-[#CBD5E1]">
            This page allows <strong>Last Donkey</strong> players to permanently delete their
            account and personal data—either directly inside the app or from the web without
            reinstalling the app. No sign-in is required to view this page or submit a verified
            deletion request.
          </p>
          <p className="text-xs text-[#6B5D4D] dark:text-[#94A3B8]">
            Support contact:{' '}
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
            >
              {PUBLIC_SUPPORT_EMAIL}
            </a>
          </p>
        </section>

        {/* Option 1: In-app deletion steps */}
        <section className="rounded-2xl bg-white/90 dark:bg-[#1A1F2B] border border-[#DDD0B8] dark:border-white/10 p-5 shadow-sm space-y-3">
          <div className="flex items-center gap-2.5">
            <Smartphone
              className="w-5 h-5 text-[#1B663D] dark:text-[#4AD28A] shrink-0"
              aria-hidden="true"
            />
            <h2 className="font-display text-lg font-bold">
              Option 1: Delete Your Account Inside the Last Donkey App
            </h2>
          </div>
          <p className="text-sm text-[#4A3F34] dark:text-[#CBD5E1]">
            If you still have Last Donkey installed on your device (or are signed in on the web):
          </p>
          <ol className="list-decimal list-inside space-y-1.5 text-sm text-[#3E352B] dark:text-[#E2E8F0]">
            <li>
              Open <strong>Last Donkey</strong> and sign in to the account you want to remove.
            </li>
            <li>
              Open the navigation menu or tap <strong>Profile</strong> on the home screen.
            </li>
            <li>
              In the Account section, select <strong>Delete Account</strong>.
            </li>
            <li>
              Enter your current password (for Email &amp; Password accounts) and confirm{' '}
              <strong>Permanently Delete</strong>.
            </li>
          </ol>
          <p className="text-xs text-[#6B5D4D] dark:text-[#94A3B8]">
            In-app deletion takes effect immediately and clears your local session from the device.
          </p>
        </section>

        {/* Option 2: External self-service deletion (for uninstalled app) */}
        <section
          className="rounded-2xl bg-white/95 dark:bg-[#1A1F2B] border-2 border-[#C84B31]/30 dark:border-[#F87171]/30 p-5 sm:p-6 shadow-sm space-y-5"
          aria-labelledby="external-deletion-heading"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-xl bg-[#FDF2F2] dark:bg-[#3A1616] text-[#B4281B] dark:text-[#FCA5A5] shrink-0">
              <Trash2 className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="space-y-1">
              <h2 id="external-deletion-heading" className="font-display text-lg font-bold">
                Option 2: Request Immediate Deletion Online (App Uninstalled)
              </h2>
              <p className="text-sm text-[#4A3F34] dark:text-[#CBD5E1]">
                Verify ownership of your Last Donkey account using one of the secure methods below.
                Once confirmed, your account is permanently deleted immediately and all active
                sessions are revoked.
              </p>
            </div>
          </div>

          {deletedResult ? (
            <div
              role="status"
              data-testid="deletion-success-banner"
              className="rounded-xl bg-[#ECFDF5] dark:bg-[#0F2E22] border border-[#1B663D]/35 dark:border-[#34D399]/35 p-4 space-y-2"
            >
              <div className="flex items-center gap-2 text-[#14532D] dark:text-[#6EE7B7] font-bold">
                <CheckCircle2 className="w-5 h-5 shrink-0" aria-hidden="true" />
                <span>Your Last Donkey account has been permanently deleted.</span>
              </div>
              <p className="text-sm text-[#1F4B35] dark:text-[#D1FAE5]">
                Verified via <strong>{deletedResult.methodLabel}</strong> on{' '}
                <strong>{new Date(deletedResult.deletedAt).toLocaleString()}</strong>.
              </p>
              <p className="text-xs text-[#2C5E44] dark:text-[#A7F3D0] leading-relaxed">
                Your personal profile fields, email/phone identifiers, credentials, active sessions,
                verification challenges, leaderboard entries, and ranking ledger have been erased or
                revoked, and historical match seats have been anonymized to &ldquo;Deleted
                Player&rdquo;.
              </p>
            </div>
          ) : (
            <>
              {/* Verification method tabs */}
              <div
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
                role="tablist"
                aria-label="Account ownership verification method"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'password'}
                  data-testid="tab-delete-password"
                  onClick={() => handleTabSwitch('password')}
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition-all cursor-pointer inline-flex items-center justify-start sm:justify-center gap-1.5 ${
                    activeTab === 'password'
                      ? 'skeuo-option-selected'
                      : 'bg-[#F8F3E8] dark:bg-white/5 text-[#3E352B] dark:text-[#CBD5E1] border-[#D8CBB4] dark:border-white/10 hover:bg-[#EFE7D8] dark:hover:bg-white/10'
                  }`}
                >
                  {activeTab === 'password' && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} aria-hidden="true" />}
                  <span>Email &amp; Password</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'google'}
                  data-testid="tab-delete-google"
                  onClick={() => handleTabSwitch('google')}
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition-all cursor-pointer inline-flex items-center justify-start sm:justify-center gap-1.5 ${
                    activeTab === 'google'
                      ? 'skeuo-option-selected'
                      : 'bg-[#F8F3E8] dark:bg-white/5 text-[#3E352B] dark:text-[#CBD5E1] border-[#D8CBB4] dark:border-white/10 hover:bg-[#EFE7D8] dark:hover:bg-white/10'
                  }`}
                >
                  {activeTab === 'google' && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} aria-hidden="true" />}
                  <span>Google Account</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'recovery_code'}
                  data-testid="tab-delete-recovery"
                  onClick={() => handleTabSwitch('recovery_code')}
                  className={`px-3.5 py-2.5 rounded-xl text-sm font-semibold border transition-all cursor-pointer inline-flex items-center justify-start sm:justify-center gap-1.5 ${
                    activeTab === 'recovery_code'
                      ? 'skeuo-option-selected'
                      : 'bg-[#F8F3E8] dark:bg-white/5 text-[#3E352B] dark:text-[#CBD5E1] border-[#D8CBB4] dark:border-white/10 hover:bg-[#EFE7D8] dark:hover:bg-white/10'
                  }`}
                >
                  {activeTab === 'recovery_code' && <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={3} aria-hidden="true" />}
                  <span>Guest Recovery Code</span>
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  data-testid="deletion-error-banner"
                  className="rounded-xl bg-[#FEF2F2] dark:bg-[#3A1616] border border-[#DC2626]/30 px-4 py-3 text-sm text-[#991B1B] dark:text-[#FCA5A5] flex items-start gap-2.5"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              {/* Tab 1: Email & Password */}
              {activeTab === 'password' && (
                <form onSubmit={handlePasswordDelete} className="space-y-4">
                  <p className="text-xs text-[#6B5D4D] dark:text-[#94A3B8]">
                    For accounts registered with an email address and password. Does not require
                    receiving a verification email.
                  </p>
                  <div className="space-y-1.5">
                    <label htmlFor="delete-identifier" className="block text-sm font-semibold">
                      Registered Email Address
                    </label>
                    <input
                      id="delete-identifier"
                      type="email"
                      autoComplete="email"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="player@example.com"
                      className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B663D]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="delete-password" className="block text-sm font-semibold">
                      Account Password
                    </label>
                    <div className="relative">
                      <input
                        id="delete-password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 pr-11 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B663D]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#6B5D4D] dark:text-[#94A3B8] hover:text-[#231D17] dark:hover:text-white cursor-pointer"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="delete-confirm-password" className="block text-sm font-semibold">
                      Type <span className="font-mono text-[#B4281B] dark:text-[#FCA5A5]">DELETE</span> to confirm permanent removal
                    </label>
                    <input
                      id="delete-confirm-password"
                      type="text"
                      required
                      value={passwordConfirmText}
                      onChange={(e) => setPasswordConfirmText(e.target.value)}
                      placeholder="DELETE"
                      className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#B4281B]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="submit-password-delete"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#B4281B] hover:bg-[#991B1B] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    Permanently Delete Account
                  </button>
                </form>
              )}

              {/* Tab 2: Google Account */}
              {activeTab === 'google' && (
                <div className="space-y-4">
                  <p className="text-xs text-[#6B5D4D] dark:text-[#94A3B8]">
                    For accounts created with <strong>Continue with Google</strong>. Verify
                    ownership directly through Google OAuth 2.0—no verification email is needed.
                  </p>

                  {!googleVerified ? (
                    <div className="space-y-3">
                      <button
                        type="button"
                        disabled={busy || providers?.googleConfigured === false}
                        onClick={handleStartGoogleVerification}
                        data-testid="verify-google-delete-button"
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#1B663D] hover:bg-[#155231] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
                      >
                        {busy ? (
                          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                        ) : (
                          <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        )}
                        Verify Account with Google
                      </button>
                      {providers?.googleConfigured === false && (
                        <p className="text-xs text-[#9A2511] dark:text-[#FCA5A5]">
                          Google Sign-In is not configured on this server environment. Use Email
                          &amp; Password or contact {PUBLIC_SUPPORT_EMAIL}.
                        </p>
                      )}
                    </div>
                  ) : (
                    <form onSubmit={handleConfirmGoogleDelete} className="space-y-4">
                      <div className="rounded-xl bg-[#F4FBF6] dark:bg-[#112A1F] border border-[#1B663D]/30 p-3.5 text-sm space-y-1">
                        <p className="font-bold text-[#14532D] dark:text-[#6EE7B7]">
                          Ownership verified via Google
                        </p>
                        <p className="text-xs text-[#2C5E44] dark:text-[#D1FAE5]">
                          Account: <strong>{googleVerified.account.nickname}</strong>
                          {googleVerified.account.emailMasked
                            ? ` (${googleVerified.account.emailMasked})`
                            : ''}
                        </p>
                      </div>

                      {googleVerified.account.hasPassword && (
                        <div className="space-y-1.5">
                          <label htmlFor="google-account-password" className="block text-sm font-semibold">
                            Account Password (required because this account also has a password)
                          </label>
                          <input
                            id="google-account-password"
                            type="password"
                            required
                            value={googlePassword}
                            onChange={(e) => setGooglePassword(e.target.value)}
                            placeholder="Enter your password"
                            className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B663D]"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label htmlFor="delete-confirm-google" className="block text-sm font-semibold">
                          Type <span className="font-mono text-[#B4281B] dark:text-[#FCA5A5]">DELETE</span> to permanently delete this account
                        </label>
                        <input
                          id="delete-confirm-google"
                          type="text"
                          required
                          value={googleConfirmText}
                          onChange={(e) => setGoogleConfirmText(e.target.value)}
                          placeholder="DELETE"
                          className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#B4281B]"
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="submit"
                          disabled={busy}
                          data-testid="confirm-google-delete-button"
                          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#B4281B] hover:bg-[#991B1B] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
                        >
                          {busy ? (
                            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          )}
                          Permanently Delete Account
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={handleCancelGoogleVerification}
                          className="px-4 py-2.5 rounded-xl border border-[#C9BC9F] dark:border-white/15 text-sm font-semibold hover:bg-[#F3EBDC] dark:hover:bg-white/10 transition-colors cursor-pointer"
                        >
                          Cancel &amp; Revoke Session
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              {/* Tab 3: Guest Recovery Code */}
              {activeTab === 'recovery_code' && (
                <form onSubmit={handleRecoveryCodeDelete} className="space-y-4">
                  <p className="text-xs text-[#6B5D4D] dark:text-[#94A3B8]">
                    For unregistered guest profiles where you saved your{' '}
                    <span className="font-mono">LD-XXXX-XXXX-XXXX</span> Profile Recovery Code.
                    Registered email or Google accounts cannot be deleted with a guest recovery
                    code.
                  </p>
                  <div className="space-y-1.5">
                    <label htmlFor="delete-recovery-code" className="block text-sm font-semibold">
                      Guest Profile Recovery Code
                    </label>
                    <div className="relative">
                      <KeyRound
                        className="w-4 h-4 text-[#6B5D4D] dark:text-[#94A3B8] absolute left-3.5 top-1/2 -translate-y-1/2"
                        aria-hidden="true"
                      />
                      <input
                        id="delete-recovery-code"
                        type="text"
                        required
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value)}
                        placeholder="LD-XXXX-XXXX-XXXX"
                        className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] pl-10 pr-3.5 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#1B663D]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="delete-confirm-recovery" className="block text-sm font-semibold">
                      Type <span className="font-mono text-[#B4281B] dark:text-[#FCA5A5]">DELETE</span> to confirm permanent removal
                    </label>
                    <input
                      id="delete-confirm-recovery"
                      type="text"
                      required
                      value={recoveryConfirmText}
                      onChange={(e) => setRecoveryConfirmText(e.target.value)}
                      placeholder="DELETE"
                      className="w-full rounded-xl border border-[#C9BC9F] dark:border-white/15 bg-white dark:bg-[#11141B] px-3.5 py-2.5 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-[#B4281B]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={busy}
                    data-testid="submit-recovery-delete"
                    className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#B4281B] hover:bg-[#991B1B] disabled:opacity-60 text-white text-sm font-bold transition-colors cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    )}
                    Permanently Delete Guest Profile
                  </button>
                </form>
              )}
            </>
          )}

          {/* Support fallback for lost credentials */}
          <div className="pt-4 border-t border-[#E6DAC5] dark:border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#574B3E] dark:text-[#94A3B8] space-y-1">
              <p className="font-semibold text-[#231D17] dark:text-[#F2F5FA]">
                Lost your password or recovery code?
              </p>
              <p>
                Email{' '}
                <a
                  href={supportMailto}
                  className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
                >
                  {PUBLIC_SUPPORT_EMAIL}
                </a>{' '}
                from your registered email address with the subject &ldquo;Account Deletion Request
                — Last Donkey&rdquo;. Manual ownership verification requests are processed within 30
                days.
              </p>
            </div>
            <a
              href={supportMailto}
              className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#C9BC9F] dark:border-white/15 text-xs font-semibold hover:bg-[#F3EBDC] dark:hover:bg-white/10 transition-colors"
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              Email Support
            </a>
          </div>
        </section>

        {/* Data Deletion & Retention Disclosure */}
        <section className="rounded-2xl bg-white/90 dark:bg-[#1A1F2B] border border-[#DDD0B8] dark:border-white/10 p-5 sm:p-6 shadow-sm space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldAlert
              className="w-5 h-5 text-[#B48A2D] dark:text-[#F3C969] shrink-0"
              aria-hidden="true"
            />
            <h2 className="font-display text-lg font-bold">
              What Data Is Deleted, Anonymized, or Retained
            </h2>
          </div>

          <div className="space-y-4 text-sm">
            <div className="rounded-xl bg-[#F8F3E8] dark:bg-white/5 p-4 space-y-1.5">
              <h3 className="font-bold text-[#1B663D] dark:text-[#4AD28A]">
                1. Permanently Deleted Immediately (0-Day Retention After Verified Deletion)
              </h3>
              <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-[#3E352B] dark:text-[#CBD5E1]">
                <li>
                  <strong>Personal contact &amp; identity details:</strong> Registered email address
                  (normalized and masked), optional mobile phone number (normalized and masked),
                  display nickname, avatar preference, and consent timestamps.
                </li>
                <li>
                  <strong>Authentication credentials &amp; links:</strong> Password hash, Google
                  OAuth account identifier link, guest profile secret hash, and recovery code hash
                  (overwritten with non-recoverable random hashes).
                </li>
                <li>
                  <strong>Sessions &amp; verification records:</strong> All active and historical
                  authentication sessions are immediately revoked with browser user-agent metadata
                  cleared, and pending verification challenges are permanently deleted.
                </li>
                <li>
                  <strong>Competitive leaderboard records:</strong> Your entries in{' '}
                  <span className="font-mono text-xs">leaderboard_stats</span> and your ranking
                  point history in{' '}
                  <span className="font-mono text-xs">ranking_point_transactions</span> are
                  permanently deleted immediately.
                </li>
              </ul>
            </div>

            <div className="rounded-xl bg-[#F8F3E8] dark:bg-white/5 p-4 space-y-1.5">
              <h3 className="font-bold text-[#8A5A10] dark:text-[#F3C969]">
                2. Anonymized Immediately (Retained Without Personal Identifiers)
              </h3>
              <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-[#3E352B] dark:text-[#CBD5E1]">
                <li>
                  <strong>Shared multiplayer &amp; historical match records:</strong> Your account
                  link (<span className="font-mono text-xs">profile_player_id</span>) is removed
                  from <span className="font-mono text-xs">match_participants</span>, and your
                  display name and avatar are replaced with &ldquo;Deleted Player&rdquo; across both
                  participant rows and shared match standings snapshots so other players&apos;
                  completed match history remains accurate without identifying you.
                </li>
                <li>
                  <strong>De-identified account tombstone:</strong> A non-personal record marked{' '}
                  <span className="font-mono text-xs">account_status = &apos;deleted&apos;</span>{' '}
                  with a deletion timestamp and zero personal fields remains so previously issued
                  tokens can never be replayed.
                </li>
              </ul>
            </div>

            <div className="rounded-xl bg-[#F8F3E8] dark:bg-white/5 p-4 space-y-1.5">
              <h3 className="font-bold text-[#3E352B] dark:text-[#E2E8F0]">
                3. Operational Retention Periods
              </h3>
              <ul className="list-disc list-inside space-y-1 text-xs sm:text-sm text-[#3E352B] dark:text-[#CBD5E1]">
                <li>
                  <strong>Self-service deletion (in-app or above):</strong> Processed immediately
                  upon verified confirmation (0 days).
                </li>
                <li>
                  <strong>Manual email requests ({PUBLIC_SUPPORT_EMAIL}):</strong> Processed within{' '}
                  <strong>30 days</strong> of verifying account ownership. Support emails may be
                  retained in the support mailbox only as required to complete your request or meet
                  legal obligations.
                </li>
                <li>
                  <strong>Infrastructure &amp; security logs:</strong> Transient server runtime and
                  rate-limiting telemetry on our web host (Render) do not store passwords or session
                  tokens and automatically expire under hosting log retention (up to 30 days).
                </li>
                <li>
                  <strong>On-device storage:</strong> Local preferences (theme, audio settings) and
                  any cached session on your phone or browser are cleared automatically when
                  deleting in-app, or when you uninstall the app or clear browser site data.
                </li>
              </ul>
            </div>
          </div>
        </section>

        <footer className="text-center text-xs text-[#6B5D4D] dark:text-[#94A3B8] pb-4 space-y-1">
          <p>
            Last Donkey — Rang Vapas &middot; Intended for adults 18+ &middot; No real-money
            wagering
          </p>
          <p className="space-x-3">
            <a
              href={PUBLIC_PRIVACY_POLICY_PATH}
              onClick={(e) => {
                e.preventDefault();
                onNavigatePrivacy();
              }}
              className="underline hover:text-[#1B663D] dark:hover:text-[#4AD28A]"
            >
              Privacy Policy
            </a>
            <span>&middot;</span>
            <a
              href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
              className="underline hover:text-[#1B663D] dark:hover:text-[#4AD28A]"
            >
              {PUBLIC_SUPPORT_EMAIL}
            </a>
          </p>
        </footer>
      </div>
    </div>
  );
};
