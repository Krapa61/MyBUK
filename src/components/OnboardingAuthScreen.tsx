import React, { useState } from 'react';
import { ShieldCheck, BookOpenCheck, FolderSync, BrainCircuit, Check, Lock } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { MicrosoftSignInButton } from './MicrosoftSignInButton';
import { ClaudiaRingMark } from './Formatters';
import { mybukApi, type Organization, type SubscriptionPlan } from '../services/mybukApi';
import { getIndustryIds, getIndustryProfiles, type IndustryId } from '../lib/industryProfiles';
import {
  getPendingAccountLink,
  getWorkspaceDriveLabel,
  type WorkspaceProvider,
  signInWithEmailPassword,
  requestPasswordResetPin,
  verifyPasswordResetPin,
  resetPasswordWithPin,
} from '../lib/firebase';
import { IndustrySelectorList } from './IndustrySelectorList';
import firebaseConfig from '../../firebase-applet-config.json';

export function SignInScreen({
  onSignIn,
  busyProvider,
  error,
}: {
  onSignIn: (
    provider: WorkspaceProvider,
    options?: { basicProfileOnly?: boolean; linkPending?: boolean; forceConsent?: boolean }
  ) => void;
  busyProvider?: WorkspaceProvider | null;
  error: string;
}) {
  const busy = Boolean(busyProvider);
  const pendingLink = getPendingAccountLink();
  const [emailMode, setEmailMode] = useState<'signin' | 'register' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pinResetStep, setPinResetStep] = useState<'email' | 'pin'>('email');
  const [resetPin, setResetPin] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState('');

  const formatEmailAuthError = (err: any) => {
    const code = String(err?.code || '');
    if (emailMode === 'reset' && code.includes('user-not-found')) {
      return 'No MyBUK account was found for this email address.';
    }
    if (emailMode === 'reset' && code.includes('invalid-email')) {
      return 'Enter a valid email address for the password reset.';
    }
    if (emailMode === 'reset' && code.includes('unauthorized-domain')) {
      return 'Password reset links are blocked for this domain. The app administrator must authorize this site in Firebase Authentication.';
    }
    if (emailMode === 'reset' && code.includes('too-many-requests')) {
      return 'Too many reset requests. Wait before requesting another email.';
    }
    if (code.includes('unauthorized-domain')) {
      return `This website domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it under Firebase Console → Authentication → Settings → Authorized domains.`;
    }
    if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) {
      return 'Email or password is incorrect.';
    }
    if (code.includes('email-already-in-use')) return 'An account already exists with this email.';
    if (code.includes('weak-password')) return 'Use a stronger password with at least 6 characters.';
    if (code.includes('invalid-email')) return 'Enter a valid email address.';
    if (code.includes('too-many-requests')) return 'Too many attempts. Please wait and try again.';
    return err?.message || 'Email sign-in could not be completed.';
  };

  const handleEmailSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setEmailBusy(true);
    setEmailStatus('');
    try {
      if (emailMode === 'reset') {
        if (pinResetStep === 'email') {
          const result = await requestPasswordResetPin(email);
          setPinResetStep('pin');
          setEmailStatus(result.message);
        } else if (!resetToken) {
          if (!/^\d{6}$/.test(resetPin)) throw new Error('Enter the 6-digit PIN sent to your email.');
          const result = await verifyPasswordResetPin(email, resetPin);
          setResetToken(result.resetToken);
          setEmailStatus('PIN verified. Create your new password.');
        } else {
        if (newPassword.length < 6) {
          throw new Error('New password must be at least 6 characters.');
        }
        if (newPassword !== confirmNewPassword) {
          throw new Error('New password and confirmation do not match.');
        }
          const result = await resetPasswordWithPin(email, resetToken, newPassword);
        setEmailStatus(result.message);
          setResetPin('');
          setResetToken('');
          setPinResetStep('email');
        setNewPassword('');
        setConfirmNewPassword('');
        }
      } else {
        await signInWithEmailPassword(email, password);
      }
    } catch (err: any) {
      setEmailStatus(formatEmailAuthError(err));
    } finally {
      setEmailBusy(false);
    }
  };
  return (
    <div className="min-h-screen bg-[#22252a] text-gray-100 flex flex-col justify-between">
      <header className="border-b border-gray-800 bg-[#2b2f36]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ClaudiaRingMark size={36} />
            <div>
              <div className="font-display font-bold text-white text-base leading-none">MyBUK</div>
              <div className="text-xs text-gray-400 mt-0.5">Your Business Manager.</div>
            </div>
          </div>
          <div className="text-xs text-gray-400 hidden sm:block">
            Business management for Papua New Guinea SMEs
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto w-full px-4 sm:px-6 py-6 sm:py-10 lg:py-12 grid lg:grid-cols-12 gap-6 sm:gap-8 lg:gap-10 items-center flex-1">
        <div className="lg:col-span-7 space-y-5 sm:space-y-6">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#f5a623]">
            Business Management Platform
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-white leading-tight">
            Run your whole business from one command center.
          </h1>
          <p className="text-gray-300 text-sm sm:text-base leading-relaxed max-w-2xl">
            Operations, PNG compliance, payroll, inventory, invoicing, cloud files, and verified financial reports.
          </p>

          <div className="grid grid-cols-2 gap-2.5 sm:gap-4 pt-1 sm:pt-2">
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3 sm:p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BookOpenCheck className="w-4 h-4 text-[#f5a623]" />
                Operations &amp; Financial Control
              </div>
              <p className="hidden sm:block text-xs text-gray-400 leading-relaxed">
                Track operations and verified Profit &amp; Loss, Balance Sheet, and Cash Flow.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3 sm:p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <FolderSync className="w-4 h-4 text-[#f5a623]" />
                Auto-Mapped File Manager
              </div>
              <p className="hidden sm:block text-xs text-gray-400 leading-relaxed">
                Google Drive or OneDrive folders are mapped automatically on sign-in.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3 sm:p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BrainCircuit className="w-4 h-4 text-[#f5a623]" />
                Jasper AI Business Manager
              </div>
              <p className="hidden sm:block text-xs text-gray-400 leading-relaxed">
                Draft replies, quotes, invoices, tasks, and journals with approval.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3 sm:p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <ShieldCheck className="w-4 h-4 text-[#f5a623]" />
                PNG IRC, IPA &amp; Multi-Entity
              </div>
              <p className="hidden sm:block text-xs text-gray-400 leading-relaxed">
                PGK accounts, GST, PAYE, statutory deadlines, and team controls.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 w-full">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-2xl p-4 sm:p-6 lg:p-7 shadow-2xl space-y-4 sm:space-y-5">
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#f5a623]">
                Workspace Sign-In
              </div>
              <h2 className="font-display text-xl font-bold text-white">Sign in to MyBUK</h2>
              <p className="text-sm text-gray-400 leading-relaxed">
                Continue with the account used for your business.
              </p>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3.5 space-y-2">
                <div>{error}</div>
                {(error.includes('403') || error.includes('unauthorized-domain') || error.includes('access_denied')) && (
                  <div className="border-t border-red-800/60 pt-2 text-[11px] text-red-100/90 space-y-1.5">
                    <div>
                      <strong>Google 403 / Access Error:</strong> This preview domain needs to be authorized in your Firebase project.
                    </div>
                    <div>
                      Add <code className="bg-[#1c1f24] px-1 py-0.5 rounded text-gray-200">{window.location.hostname}</code> under{' '}
                      <a
                        href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/settings`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline font-semibold text-[#f5a623]"
                      >
                        Firebase Console → Authentication → Settings → Authorized domains
                      </a>.
                    </div>
                    <div className="pt-1 font-semibold text-[#ffd18a]">
                      💡 Alternative: You can sign in or register instantly using Email &amp; Password below without any OAuth configuration!
                    </div>
                  </div>
                )}
                {error.includes('Microsoft provider') && (
                  <div className="border-t border-red-800/60 pt-2 text-[11px] text-red-100/90 space-y-1">
                    <div>
                      1. Open{' '}
                      <a
                        href={`https://console.firebase.google.com/project/${firebaseConfig.projectId}/authentication/providers`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline font-semibold text-[#f5a623]"
                      >
                        Firebase Console → Authentication → Sign-in method
                      </a>
                      {' '}and click <strong>Add new provider → Microsoft</strong>.
                    </div>
                    <div>
                      2. Paste your Microsoft Entra App ID &amp; Secret, and add this Redirect URI in Azure:
                      <div className="mt-1 rounded bg-[#1c1f24] px-2 py-1 font-ledger text-[11px] text-gray-200 break-all select-all">
                        https://{firebaseConfig.authDomain}/__/auth/handler
                      </div>
                    </div>
                  </div>
                )}
                {pendingLink && (
                  <div className="border-t border-red-800/60 pt-2 space-y-1.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onSignIn(pendingLink.existingProvider, { linkPending: true })}
                      className="w-full px-3 py-2 rounded-lg bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold text-xs transition disabled:opacity-50"
                    >
                      {pendingLink.existingProvider === 'google'
                        ? `Sign in with Google${pendingLink.email ? ` (${pendingLink.email})` : ''} & Link Microsoft`
                        : `Sign in with Microsoft${pendingLink.email ? ` (${pendingLink.email})` : ''} & Link Google`}
                    </button>
                    <div className="text-[11px] text-red-100/80">
                      Only links providers with the exact same email
                      {pendingLink.email ? ` (${pendingLink.email})` : ''}. To use a different email, click one of the standard sign-in buttons below.
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="border-t border-gray-700/80 pt-4 space-y-3">
              <div className="text-xs font-medium text-gray-400">
                {emailMode === 'register'
                  ? 'Choose a workspace to register'
                  : 'Select a workspace provider'}
              </div>
              <div className="space-y-2.5">
                <GoogleSignInButton
                  onClick={() => onSignIn('google', { forceConsent: emailMode === 'register' })}
                  disabled={busy}
                  label={busyProvider === 'google'
                    ? 'Signing in with Google...'
                    : emailMode === 'register'
                      ? 'Register with Google'
                      : 'Continue with Google'}
                  sublabel={busyProvider === 'google'
                    ? undefined
                    : emailMode === 'register'
                      ? 'Gmail · Drive'
                      : 'Gmail · Drive'}
                />
                <MicrosoftSignInButton
                  onClick={() => onSignIn('microsoft', { forceConsent: emailMode === 'register' })}
                  disabled={busy}
                  label={busyProvider === 'microsoft'
                    ? 'Signing in with Microsoft...'
                    : emailMode === 'register'
                      ? 'Register with Microsoft'
                      : 'Continue with Microsoft'}
                  sublabel={busyProvider === 'microsoft'
                    ? undefined
                    : emailMode === 'register'
                      ? 'Outlook · OneDrive'
                      : 'Outlook · OneDrive'}
                />
                {emailMode === 'register' && (
                  <button
                    type="button"
                    onClick={() => setEmailMode('signin')}
                    className="w-full text-xs text-gray-400 hover:text-[#f5a623] transition"
                  >
                    Already registered? Sign in with email
                  </button>
                )}
              </div>
            </div>

            {emailMode !== 'register' && (
            <div className="border-t border-gray-700/80 pt-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs font-medium text-gray-400">Email and password</div>
                <div className="flex rounded-lg border border-gray-700 bg-[#1c1f24] p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setEmailStatus('');
                      setResetPin('');
                      setResetToken('');
                      setPinResetStep('email');
                      setNewPassword('');
                      setConfirmNewPassword('');
                    }}
                    className={`px-2 py-1 text-[11px] rounded-md ${emailMode === 'signin' ? 'bg-[#f5a623] text-gray-950 font-bold' : 'text-gray-400'}`}
                  >
                    Sign in
                  </button>
                  <button
                    type="button"
                    onClick={() => setEmailMode('register')}
                    className="px-2 py-1 text-[11px] rounded-md text-gray-400"
                  >
                    Register
                  </button>
                </div>
              </div>

              <form onSubmit={handleEmailSubmit} className="space-y-2.5">
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  autoComplete="email"
                  className="w-full px-3 py-2.5 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                />
                {emailMode === 'reset' ? (
                  <>
                    {pinResetStep === 'email' && (
                      <div className="text-[11px] text-gray-400">
                        We will send a 6-digit PIN to this email if it belongs to an email/password MyBUK account.
                      </div>
                    )}
                    {pinResetStep === 'pin' && !resetToken && (
                      <input
                        type="text"
                        required
                        inputMode="numeric"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={resetPin}
                        onChange={(e) => setResetPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="6-digit PIN"
                        autoComplete="one-time-code"
                        className="w-full px-3 py-2.5 text-sm text-center tracking-[0.35em] bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                      />
                    )}
                    {resetToken && (
                      <>
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="New password"
                          autoComplete="new-password"
                          className="w-full px-3 py-2.5 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                        />
                        <input
                          type="password"
                          required
                          minLength={6}
                          value={confirmNewPassword}
                          onChange={(e) => setConfirmNewPassword(e.target.value)}
                          placeholder="Confirm new password"
                          autoComplete="new-password"
                          className="w-full px-3 py-2.5 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                        />
                      </>
                    )}
                  </>
                ) : (
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete="current-password"
                    className="w-full px-3 py-2.5 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                  />
                )}
                {emailStatus && (
                  <div className="rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-[11px] text-gray-300">
                    {emailStatus}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={
                    emailBusy ||
                    busy ||
                    !email.trim() ||
                    (emailMode === 'reset'
                      ? pinResetStep === 'pin' && !resetToken
                        ? !resetPin
                        : resetToken
                          ? !newPassword || !confirmNewPassword
                          : false
                      : !password)
                  }
                  className="w-full px-3 py-2.5 rounded-xl bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 text-sm font-bold transition disabled:opacity-50"
                >
                  {emailBusy
                    ? 'Please wait...'
                    : emailMode === 'reset'
                      ? pinResetStep === 'email'
                        ? 'Send reset PIN'
                        : resetToken
                          ? 'Set new password'
                          : 'Verify PIN'
                      : 'Sign in with email'}
                </button>
                {emailMode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('reset');
                      setPassword('');
                      setNewPassword('');
                      setConfirmNewPassword('');
                      setResetPin('');
                      setResetToken('');
                      setPinResetStep('email');
                      setEmailStatus('');
                    }}
                    className="w-full text-xs text-gray-400 hover:text-[#f5a623] transition"
                  >
                    Forgot password?
                  </button>
                )}
              </form>
            </div>
            )}

            <div className="border-t border-gray-700/80 pt-4 flex items-start gap-2.5 text-[11px] sm:text-xs text-gray-400 leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-[#f5a623] shrink-0 mt-0.5" />
              <span>
                Google Drive or OneDrive and your inbox are mapped to this workspace automatically.
              </span>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-gray-800 bg-[#2b2f36] py-3 px-4 text-[11px] sm:text-xs text-gray-400">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-3 text-center sm:text-left">
          <span>MyBUK · Business Management · PNG</span>
          <span>Secure workspace sign-in · Gmail, Outlook, Drive &amp; OneDrive</span>
        </div>
      </footer>
    </div>
  );
}

export function BusinessOnboardingForm({
  plans,
  onCreated,
  onCancel,
  isAdditional = false,
}: {
  plans: Record<string, SubscriptionPlan>;
  onCreated: (org: Organization) => void;
  onCancel?: () => void;
  isAdditional?: boolean;
}) {
  const [name, setName] = useState('');
  const [legalName, setLegalName] = useState('');
  const [industrySelections, setIndustrySelections] = useState<IndustryId[]>([]);
  const [tinNumber, setTinNumber] = useState('');
  const [entityType, setEntityType] = useState<'business' | 'company'>('business');
  const [country, setCountry] = useState('Papua New Guinea');
  const [currency, setCurrency] = useState('PGK');
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>('accrual');
  const [gstRegistered, setGstRegistered] = useState(true);
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(1);
  const [subscriptionPlan, setSubscriptionPlan] = useState('business');
  const [incorporationDate, setIncorporationDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedIndustryIds = getIndustryIds(industrySelections);
  const industryProfiles = getIndustryProfiles(selectedIndustryIds);
  const industryAccountCount = new Set(
    industryProfiles.flatMap((profile) => profile.accounts.map((account) => account.code))
  ).size;

  const computeRenewalDate = (incDate: string): string => {
    if (!incDate || !/^\d{4}-\d{2}-\d{2}$/.test(incDate)) {
      const now = new Date();
      const nextYear = now.getUTCFullYear() + 1;
      return `${nextYear}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;
    }
    const [y, m, d] = incDate.split('-').map(Number);
    return `${y + 1}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your business trading name.');
      return;
    }
    if (!selectedIndustryIds.length) {
      setError('Please select your business industry.');
      return;
    }
    if (!incorporationDate) {
      setError('Please enter your incorporation date.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const computedRenewal = computeRenewalDate(incorporationDate);
      const res = await mybukApi.createOrg({
        name: name.trim(),
        legalName: legalName.trim() || name.trim(),
        tinNumber: tinNumber.trim(),
        entityType,
        gstRegistered,
        country,
        currency,
        industry: selectedIndustryIds[0],
        industries: selectedIndustryIds,
        accountingBasis,
        fiscalYearStartMonth,
        subscriptionPlan,
        incorporationDate,
        renewalDate: computedRenewal,
      });
      onCreated(res.organization);
    } catch (err: any) {
      setError(err?.message || 'Failed to initialize business workspace.');
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#f5a623]/30 focus:border-[#f5a623]';

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {!isAdditional && (
        <div className="space-y-1">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#f5a623]">
            Workspace Setup
          </div>
          <h2 className="font-display text-2xl font-bold text-white">
            Set up your business accounting ledger
          </h2>
          <p className="text-sm text-gray-400">
            MyBUK automatically provisions your Chart of Accounts, IRC tax rules, and 12 monthly accounting periods.
          </p>
        </div>
      )}

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Registration Type *
          </label>
          <select
            required
            value={entityType}
            onChange={(e) => setEntityType(e.target.value as 'business' | 'company')}
            className={inputCls}
          >
            <option value="business">Business / Sole Trader — IRC Form I</option>
            <option value="company">Company — IRC Form C</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Business Trading Name *
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Pacific Highlands Logistics Ltd"
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Registered Legal Name
          </label>
          <input
            type="text"
            value={legalName}
            onChange={(e) => setLegalName(e.target.value)}
            placeholder="Optional if same as trading name"
            className={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Company / Business Incorporation Date *
          </label>
          <input
            type="date"
            required
            value={incorporationDate}
            onChange={(e) => setIncorporationDate(e.target.value)}
            className={inputCls}
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Industries *
          </label>
          <IndustrySelectorList
            industries={industrySelections}
            onChange={setIndustrySelections}
            selectClassName={inputCls}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">
            Tax Identification Number (IRC TIN)
          </label>
          <input
            type="text"
            value={tinNumber}
            onChange={(e) => setTinNumber(e.target.value)}
            placeholder="e.g. 500123456"
            className={inputCls}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Country</label>
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className={inputCls}
            >
              <option value="Papua New Guinea">Papua New Guinea</option>
              <option value="Fiji">Fiji</option>
              <option value="Solomon Islands">Solomon Islands</option>
              <option value="Vanuatu">Vanuatu</option>
              <option value="Australia">Australia</option>
              <option value="New Zealand">New Zealand</option>
              <option value="International">International</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className={inputCls}
            >
              <option value="PGK">PGK (Kina)</option>
              <option value="AUD">AUD</option>
              <option value="USD">USD</option>
              <option value="FJD">FJD</option>
              <option value="NZD">NZD</option>
              <option value="SGD">SGD</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">Accounting Basis</label>
          <select
            value={accountingBasis}
            onChange={(e) => setAccountingBasis(e.target.value as 'accrual' | 'cash')}
            className={inputCls}
          >
            <option value="accrual">Accrual Accounting (Recommended)</option>
            <option value="cash">Cash Basis Accounting</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">Fiscal Year Start</label>
          <select
            value={fiscalYearStartMonth}
            onChange={(e) => setFiscalYearStartMonth(Number(e.target.value))}
            className={inputCls}
          >
            <option value={1}>January (Standard PNG Fiscal Year)</option>
            <option value={7}>July</option>
            <option value={4}>April</option>
            <option value={10}>October</option>
          </select>
        </div>
      </div>

      {industryProfiles.length > 0 && (
        <section className="rounded-xl border border-gray-700 bg-[#1c1f24] p-4 space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-white">Selected industry setup</h3>
            <p className="text-xs text-gray-400 mt-1">
              {industryAccountCount
                ? `Up to ${industryAccountCount} unique suggested accounts will be added to the standard chart of accounts.`
                : 'The standard chart of accounts will be used.'}
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-4 text-xs">
            {industryProfiles.map((profile) => (
              <div key={profile.id} className="rounded-lg border border-gray-800 p-3 space-y-3">
                <h4 className="font-semibold text-gray-200">{profile.label}</h4>
                <div>
                  <h5 className="font-semibold text-gray-300 mb-1.5">Starter workflows</h5>
                  <ul className="space-y-1 text-gray-400">
                    {profile.workflows.map((item) => <li key={item}>• {item}</li>)}
                  </ul>
                </div>
                <div>
                  <h5 className="font-semibold text-gray-300 mb-1.5">Recommended reports</h5>
                  <ul className="space-y-1 text-gray-400">
                    {profile.reports.map((item) => <li key={item}>• {item}</li>)}
                  </ul>
                </div>
                {profile.driveFolders.length > 0 && (
                  <div>
                    <h5 className="font-semibold text-gray-300 mb-1.5">{getWorkspaceDriveLabel()} folders</h5>
                    <p className="text-gray-400">{profile.driveFolders.join(' · ')}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
          <p className="text-[11px] leading-relaxed text-gray-500">
            These are MyBUK setup categories, not an IPA company registry lookup or a verified official IPA classification list. Review suggested accounts with your accountant.
          </p>
        </section>
      )}

      <label className="flex items-center gap-2.5 text-sm text-gray-300 cursor-pointer">
        <input
          type="checkbox"
          checked={gstRegistered}
          onChange={(e) => setGstRegistered(e.target.checked)}
          className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623] focus:ring-[#f5a623]"
        />
        <span>Business is GST Registered (enables 10% Input/Output GST tracking)</span>
      </label>

      {Object.keys(plans).length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-medium text-gray-300">Subscription Plan</div>
          <div className="grid sm:grid-cols-3 gap-2.5">
            {Object.entries(plans).map(([key, plan]) => {
              const selected = subscriptionPlan === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSubscriptionPlan(key)}
                  className={`text-left p-3 rounded-xl border transition ${
                    selected
                      ? 'border-[#f5a623] bg-[#f5a623]/10'
                      : 'border-gray-700 bg-[#1c1f24] hover:border-gray-600'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{plan.label}</span>
                    {selected && <Check className="w-3.5 h-3.5 text-[#f5a623]" />}
                  </div>
                  <div className="font-ledger text-sm font-semibold text-white mt-1">
                    PGK {plan.pricePgkMonthly}/mo
                  </div>
                  <div className="text-[11px] text-gray-400 mt-0.5">
                    {plan.maxBusinesses} biz · {plan.maxUsers} users
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center justify-end gap-3 pt-3 border-t border-gray-700">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-sm font-medium text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={busy}
          className="px-5 py-2 text-sm font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition disabled:opacity-50"
        >
          {busy ? 'Creating Ledger...' : 'Initialize Business Ledger'}
        </button>
      </div>
    </form>
  );
}
