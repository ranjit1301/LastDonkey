import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  Mail,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  requestAccountLinkRecovery,
  submitAccountLinkPassword,
  submitAccountLinkRecoveryCode,
  type AuthenticatedAccountWithAdmin,
  type PendingAccountLinkChallenge,
  type ProfileWithAccount,
} from '../lib/profileClient';

interface AccountLinkModalProps {
  challenge: PendingAccountLinkChallenge;
  onLinked: (result: {
    account: AuthenticatedAccountWithAdmin;
    data: ProfileWithAccount;
  }) => void;
  onCancel: () => void;
  onContinueAsGuest: () => void;
}

type LinkStep = 'password' | 'recovery';

const DEFAULT_LINK_MESSAGE =
  'We found your existing Last Donkey account. Link your Google account to continue playing with your existing profile, statistics and match history.';

function formatRemainingTime(expiresAt: number, now: number): string {
  const remainingSec = Math.max(0, Math.floor((expiresAt - now) / 1000));
  const mins = Math.floor(remainingSec / 60);
  const secs = remainingSec % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export const AccountLinkModal: React.FC<AccountLinkModalProps> = ({
  challenge,
  onLinked,
  onCancel,
  onContinueAsGuest,
}) => {
  const [step, setStep] = useState<LinkStep>(challenge.hasPassword ? 'password' : 'recovery');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoverySent, setRecoverySent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const expired = now >= challenge.expiresAt;
  const remainingLabel = formatRemainingTime(challenge.expiresAt, now);

  const clearFeedback = () => {
    setError(null);
    setNotice(null);
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expired || busy) return;
    clearFeedback();
    if (!password) {
      setError('Please enter your existing Last Donkey account password.');
      return;
    }
    setBusy(true);
    const res = await submitAccountLinkPassword(challenge.linkChallenge, password);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setPassword('');
    onLinked({ account: res.account, data: res.data });
  };

  const handleRequestRecovery = async () => {
    if (expired || busy) return;
    clearFeedback();
    setBusy(true);
    const res = await requestAccountLinkRecovery(challenge.linkChallenge);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecoverySent(true);
    setNotice(res.message);
  };

  const handleRecoveryConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (expired || busy) return;
    clearFeedback();
    const cleaned = recoveryCode.replace(/\D/g, '').slice(0, 6);
    if (cleaned.length !== 6) {
      setError('Please enter the 6-digit recovery code sent to your email.');
      return;
    }
    setBusy(true);
    const res = await submitAccountLinkRecoveryCode(challenge.linkChallenge, cleaned);
    setBusy(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setRecoveryCode('');
    onLinked({ account: res.account, data: res.data });
  };

  return (
    <div
      className="fixed inset-0 z-[120] safe-modal-backdrop flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-link-modal-title"
      data-testid="account-link-modal"
    >
      <div className="skeuo-panel rounded-2xl w-full max-w-md max-h-[92dvh] overflow-y-auto p-4 sm:p-5 space-y-4 text-[#282119] dark:text-[#F4F6FA]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl skeuo-recessed flex items-center justify-center shrink-0 text-[#1E5B3A] dark:text-[#6EE7B7]">
              <Link2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="account-link-modal-title"
                className="font-display text-lg font-bold leading-tight text-[#282119] dark:text-[#F4F6FA]"
              >
                Link Existing Account
              </h2>
              <p className="text-[11px] font-medium text-[#635648] dark:text-[#9AA5B8] mt-0.5 tabular-nums">
                {expired ? 'Verification session expired' : `Session expires in ${remainingLabel}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel account linking"
            className="p-1.5 rounded-lg skeuo-btn-ivory text-[#5E5244] dark:text-[#CBD5E1] shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm leading-relaxed text-[#4E4337] dark:text-[#CBD5E1]">
          {challenge.message || DEFAULT_LINK_MESSAGE}
        </p>

        <div className="rounded-xl skeuo-recessed px-3 py-2.5 flex items-center gap-2.5 text-xs">
          <Mail className="w-4 h-4 shrink-0 text-[#1E5B3A] dark:text-[#6EE7B7]" />
          <div className="min-w-0">
            <div className="text-[10px] uppercase tracking-wider font-semibold text-[#635648] dark:text-[#9AA5B8]">
              Existing account email
            </div>
            <div className="font-mono font-semibold text-[#282119] dark:text-[#F4F6FA] truncate">
              {challenge.emailMasked}
            </div>
          </div>
        </div>

        {expired && (
          <div
            role="alert"
            className="rounded-xl border border-[#D9822B]/50 bg-[#FFF3E0] dark:bg-[#332211] px-3 py-2.5 text-xs text-[#7C3F08] dark:text-[#FCD34D] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              This verification session has expired. Please cancel and tap Sign in with Google
              again.
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            data-testid="account-link-error"
            className="rounded-xl border border-[#C96B6B]/60 bg-[#FDECEC] dark:bg-[#361B1F] px-3 py-2.5 text-xs text-[#7A1E24] dark:text-[#FCA5A5] flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            data-testid="account-link-notice"
            className="rounded-xl border border-[#72B087]/60 bg-[#E6F3EA] dark:bg-[#112A1E] px-3 py-2.5 text-xs text-[#1A4E30] dark:text-[#6EE7B7] flex items-start gap-2"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {step === 'password' ? (
          <form onSubmit={handlePasswordSubmit} className="space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-[#4E4337] dark:text-[#CBD5E1] flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" />
                Existing Account Password
              </span>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  disabled={busy || expired}
                  placeholder="Enter your password"
                  data-testid="account-link-password-input"
                  className="w-full rounded-xl skeuo-recessed px-3 py-2.5 pr-10 text-sm text-[#282119] dark:text-[#F4F6FA] placeholder:text-[#8A7D6D] dark:placeholder:text-[#7A879C] focus:outline-none focus:ring-2 focus:ring-[#1E5B3A]/60 dark:focus:ring-[#34D399]/60"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#635648] dark:text-[#9AA5B8] p-1"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={busy || expired}
              data-testid="account-link-submit-button"
              className="w-full skeuo-btn-emerald rounded-xl py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <ShieldCheck className="w-4 h-4" />
              {busy ? 'Verifying…' : 'Link Existing Account'}
            </button>

            <button
              type="button"
              disabled={busy || expired}
              onClick={() => {
                clearFeedback();
                setStep('recovery');
              }}
              data-testid="account-link-forgot-button"
              className="w-full skeuo-btn-ivory rounded-xl py-2 px-3 text-xs font-semibold text-[#282119] dark:text-[#E2E8F0] disabled:opacity-50"
            >
              Forgot Password
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-[#5E5244] dark:text-[#9AA5B8] leading-relaxed">
              We can send a one-time 6-digit recovery code to{' '}
              <span className="font-mono font-semibold text-[#282119] dark:text-[#F4F6FA]">
                {challenge.emailMasked}
              </span>{' '}
              to verify ownership and link your Google account.
            </p>

            {!recoverySent ? (
              <button
                type="button"
                disabled={busy || expired}
                onClick={() => void handleRequestRecovery()}
                data-testid="account-link-send-recovery-button"
                className="w-full skeuo-btn-emerald rounded-xl py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Mail className="w-4 h-4" />
                {busy ? 'Sending code…' : 'Send Recovery Code'}
              </button>
            ) : (
              <form onSubmit={handleRecoveryConfirm} className="space-y-3">
                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#4E4337] dark:text-[#CBD5E1]">
                    6-digit Recovery Code
                  </span>
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={recoveryCode}
                    onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    disabled={busy || expired}
                    placeholder="000000"
                    data-testid="account-link-recovery-code-input"
                    className="w-full rounded-xl skeuo-recessed px-3 py-2.5 text-center font-mono text-lg tracking-[0.35em] text-[#282119] dark:text-[#F4F6FA] focus:outline-none focus:ring-2 focus:ring-[#1E5B3A]/60 dark:focus:ring-[#34D399]/60"
                  />
                </label>

                <button
                  type="submit"
                  disabled={busy || expired}
                  data-testid="account-link-verify-recovery-button"
                  className="w-full skeuo-btn-emerald rounded-xl py-2.5 px-4 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  <ShieldCheck className="w-4 h-4" />
                  {busy ? 'Verifying…' : 'Link Existing Account'}
                </button>

                <button
                  type="button"
                  disabled={busy || expired}
                  onClick={() => void handleRequestRecovery()}
                  className="w-full skeuo-btn-ivory rounded-xl py-2 px-3 text-xs font-semibold disabled:opacity-50"
                >
                  Resend Recovery Code
                </button>
              </form>
            )}

            {challenge.hasPassword && (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  clearFeedback();
                  setStep('password');
                }}
                className="w-full skeuo-btn-ivory rounded-xl py-2 px-3 text-xs font-semibold disabled:opacity-50"
              >
                Use Password Instead
              </button>
            )}

            <p className="text-[11px] text-[#635648] dark:text-[#9AA5B8] text-center leading-snug">
              Need help recovering an older account? Email{' '}
              <span className="font-semibold">lastdonkeygame@gmail.com</span>.
            </p>
          </div>
        )}

        <div className="pt-2 border-t border-[#282119]/10 dark:border-white/10 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            data-testid="account-link-cancel-button"
            className="skeuo-btn-ivory rounded-xl py-2 px-3 text-xs font-semibold disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onContinueAsGuest}
            data-testid="account-link-guest-button"
            className="skeuo-btn-ivory rounded-xl py-2 px-3 text-xs font-semibold disabled:opacity-50"
          >
            Continue as Guest
          </button>
        </div>

        <p className="text-[11px] text-center text-[#635648] dark:text-[#9AA5B8] leading-snug">
          Accounts are never linked by email alone. Both Google sign-in and ownership verification
          are required.
        </p>
      </div>
    </div>
  );
};
