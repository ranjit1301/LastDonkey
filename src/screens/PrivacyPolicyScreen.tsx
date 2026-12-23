import React, { useEffect } from 'react';
import { ArrowLeft, Mail, ShieldCheck, Trash2 } from 'lucide-react';
import {
  PUBLIC_APP_ORIGIN,
  PUBLIC_DELETE_ACCOUNT_PATH,
  PUBLIC_SUPPORT_EMAIL,
} from '../lib/publicRoutes';

interface PrivacyPolicyScreenProps {
  onNavigateHome: () => void;
  onNavigateDeleteAccount: () => void;
}

export const PrivacyPolicyScreen: React.FC<PrivacyPolicyScreenProps> = ({
  onNavigateHome,
  onNavigateDeleteAccount,
}) => {
  useEffect(() => {
    document.title = 'Privacy Policy — Last Donkey';
  }, []);

  return (
    <div
      className="relative min-h-dvh skeuo-canvas text-[#2B2118] dark:text-[#FFFFFF] px-4 py-6 sm:py-10"
      data-testid="public-privacy-policy-page"
    >
      <div className="relative z-10 max-w-3xl mx-auto space-y-6">
        <header className="skeuo-topbar skeuo-topbar-active midnight-specular-rim rounded-[16px] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/logo.png"
              alt="Last Donkey official logo"
              className="w-12 h-12 rounded-xl object-contain bg-[#0C3724] p-1 shadow-sm border border-[#C9A45C]/50"
            />
            <div>
              <p className="text-xs font-bold uppercase tracking-wider skeuo-topbar-subtitle">
                Last Donkey — Rang Vapas
              </p>
              <h1 className="skeuo-topbar-title font-display text-xl sm:text-2xl font-bold leading-tight">
                Privacy Policy
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={PUBLIC_DELETE_ACCOUNT_PATH}
              onClick={(e) => {
                e.preventDefault();
                onNavigateDeleteAccount();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border border-[#C84B31]/40 text-[#9A2511] dark:text-[#FCA5A5] bg-[#FDF2F2] dark:bg-[#3A1616] hover:bg-[#FEE2E2] dark:hover:bg-[#4B1D1D] transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              Delete Account
            </a>
            <a
              href="/"
              onClick={(e) => {
                e.preventDefault();
                onNavigateHome();
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold skeuo-btn-emerald"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Open Game
            </a>
          </div>
        </header>

        <article className="rounded-[24px] skeuo-panel p-5 sm:p-6 space-y-5 text-sm leading-relaxed text-[#3E352B] dark:text-[#CBD5E1]">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#17613D] dark:text-[#4ADE80]">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Last Donkey (Rang Vapas) &middot; Adults 18+ &middot; No Real-Money Wagering</span>
          </div>

          <section className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-[#231D17] dark:text-[#F2F5FA]">
              1. Information We Collect
            </h2>
            <ul className="list-disc list-inside space-y-1">
              <li>
                <strong>Profile &amp; Account Information:</strong> Display nickname, selected
                avatar, unique player ID, and hashed authentication/recovery credentials. If you
                register an account, we store your email address (or Google account subject and
                email via Google Sign-In), optional mobile phone number if provided, password hash
                (scrypt), and 18+ / policy consent timestamps.
              </li>
              <li>
                <strong>Gameplay &amp; Leaderboard Data:</strong> Match participation, game mode,
                difficulty, trick counts, finish ranks, and—for eligible verified accounts in public
                ranked rooms—competitive leaderboard statistics and ranking point records.
              </li>
              <li>
                <strong>Technical &amp; Abuse-Prevention Data:</strong> Authentication session
                tokens (stored hashed), browser user-agent metadata for active sessions, and
                temporary in-memory IP-based rate limiting to prevent abuse.
              </li>
              <li>
                <strong>Optional Private-Room Voice Chat:</strong> Available only in private rooms
                when you explicitly join voice chat and grant microphone permission. Audio streams
                directly between room participants via WebRTC (using configured ICE/STUN relays) and
                is not recorded or stored by Last Donkey.
              </li>
              <li>
                <strong>Notifications, Diagnostics &amp; App Performance (Android):</strong> If you
                opt in to phone notifications, we store a Firebase Cloud Messaging (FCM) device
                token solely to deliver announcements and updates you requested. On Android, we use
                Firebase Analytics, Crashlytics, Performance Monitoring, and Remote Config to
                measure anonymous usage (modes, player counts, difficulty), detect crashes, monitor
                performance, and manage safe feature flags. You can disable Phone Notifications,
                Usage Analytics, and Crash Reports at any time in <strong>Settings</strong>.
              </li>
              <li>
                <strong>Optional Custom Profile Photos:</strong> If you choose to upload a profile
                photo using the system file picker (no broad storage permission is requested), the
                image is validated, cropped to a compact square WebP, and stripped of embedded
                metadata (such as EXIF/location data) on our server before being stored in our
                database. You may remove your photo or switch back to a built-in avatar at any time
                in <strong>Profile</strong>. Other players may report inappropriate photos for
                moderation review; administrators may remove violating photos.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-[#231D17] dark:text-[#F2F5FA]">
              2. How We Use Information
            </h2>
            <p>
              We use your information solely to operate Last Donkey multiplayer and practice
              matches, preserve your profile and game history, verify account ownership, maintain
              fair ranked leaderboards, deliver requested notifications, diagnose crashes and
              performance issues, and protect the service against abuse. We do not sell your
              personal data.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-[#231D17] dark:text-[#F2F5FA]">
              3. Infrastructure, Online Room Chat &amp; Data Sharing
            </h2>
            <p>
              Last Donkey runs on Render web hosting and stores persistent account, match,
              notification, and leaderboard data in Turso (libSQL). If you choose Google Sign-In,
              authentication is performed with Google OAuth 2.0 and (on Android) Firebase
              Authentication. On Android, Google Firebase services (Cloud Messaging, Analytics,
              Crashlytics, Performance Monitoring, and Remote Config) process push tokens and
              diagnostic telemetry according to Google&apos;s privacy terms. Other players in rooms
              and public leaderboards can see your chosen display name, avatar, in-game emoji
              reactions, live room chat messages, and public ranked statistics—never your email
              address, mobile number, push token, or password.
            </p>
            <p>
              <strong>Online Room Text Chat &amp; Safety Moderation:</strong> Real-time text chat
              is isolated to active online multiplayer rooms and cleared from server memory when a
              room closes. Messages are filtered for profanity, rate-limited, and never available in
              offline Practice or Pass &amp; Play modes. Players can mute or block any sender or
              report abusive messages directly in the chat panel. Reported messages (including
              sender name, room code, message text, reason, and timestamp) are stored in our
              moderation log for up to <strong>30 days</strong> solely for safety review and abuse
              prevention.
            </p>
          </section>

          <section className="space-y-2 rounded-xl bg-[#FDF2F2] dark:bg-[#2A1416] border border-[#C84B31]/30 p-4">
            <h2 className="font-display text-base font-bold text-[#9A2511] dark:text-[#FCA5A5]">
              4. Account Deletion &amp; Data Retention
            </h2>
            <p>
              You can permanently delete your Last Donkey account and personal data at any time
              inside the app (<strong>Profile &rarr; Delete Account</strong>) or online—even if you
              have uninstalled the app—using our dedicated public Account Deletion page:
            </p>
            <p>
              <a
                href={PUBLIC_DELETE_ACCOUNT_PATH}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigateDeleteAccount();
                }}
                data-testid="privacy-delete-account-link"
                className="font-semibold underline text-[#9A2511] dark:text-[#FCA5A5] break-all"
              >
                {PUBLIC_APP_ORIGIN}
                {PUBLIC_DELETE_ACCOUNT_PATH}
              </a>
            </p>
            <p className="text-xs text-[#6E2C22] dark:text-[#FECACA]">
              Verified self-service deletions immediately erase personal contact details,
              credentials, active sessions, leaderboard entries, and ranking history, and anonymize
              historical match seats to &ldquo;Deleted Player&rdquo;. Manual email deletion requests
              are processed within 30 days.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-[#231D17] dark:text-[#F2F5FA]">
              5. Adults 18+ Audience
            </h2>
            <p>
              Last Donkey is intended for adults aged 18 and above and contains no real-money
              gambling or wagering. If you believe an underage user has registered an account,
              please contact us for removal.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-base font-bold text-[#231D17] dark:text-[#F2F5FA]">
              6. Contact Us
            </h2>
            <p className="flex flex-wrap items-center gap-1.5">
              <Mail className="w-4 h-4 text-[#1B663D] dark:text-[#4AD28A]" aria-hidden="true" />
              <span>For privacy or account deletion questions, contact:</span>
              <a
                href={`mailto:${PUBLIC_SUPPORT_EMAIL}`}
                className="font-semibold underline text-[#1B663D] dark:text-[#4AD28A]"
              >
                {PUBLIC_SUPPORT_EMAIL}
              </a>
            </p>
          </section>
        </article>
      </div>
    </div>
  );
};
