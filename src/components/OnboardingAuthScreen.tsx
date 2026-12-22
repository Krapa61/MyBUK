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
  resetEmailPassword,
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
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailStatus, setEmailStatus] = useState('');

  const formatEmailAuthError = (err: any) => {
    const code = String(err?.code || '');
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
        await resetEmailPassword(email);
        setEmailStatus('Password reset instructions were sent to your email.');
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

      <main className="max-w-6xl mx-auto px-6 py-12 grid lg:grid-cols-12 gap-10 items-center flex-1">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#f5a623]">
            Business Management Platform
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
            Run operations, compliance, files, and full financials from one command center.
          </h1>
          <p className="text-gray-300 text-base leading-relaxed max-w-2xl">
            Manage daily tasks, operational alerts, PNG compliance deadlines, payroll, inventory, invoicing, and double-entry accounting, with a File Manager connected to your Google Drive or Microsoft OneDrive.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BookOpenCheck className="w-4 h-4 text-[#f5a623]" />
                Operations &amp; Financial Control
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Track tasks, overdue collections, and compliance alongside a verified Trial Balance powering Profit &amp; Loss, Balance Sheet, and Cash Flow.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <FolderSync className="w-4 h-4 text-[#f5a623]" />
                Auto-Mapped File Manager
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Automatically maps your MyBUK folders in Google Drive or OneDrive directly inside File Manager on sign-in.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BrainCircuit className="w-4 h-4 text-[#f5a623]" />
                Jasper AI Business Manager
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Read incoming emails (filtering out subscriptions and automated alerts) and draft quotes, invoices, vacancy replies, tasks, and journals with explicit approval.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <ShieldCheck className="w-4 h-4 text-[#f5a623]" />
                PNG IRC, IPA &amp; Multi-Entity
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Pre-configured PGK Chart of Accounts, 10% GST, PAYE payroll, statutory deadlines, and team RBAC.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-2xl p-7 shadow-2xl space-y-5">
            <div className="border-b border-gray-700/80 pb-3">
              <h2 className="font-display text-xl font-bold text-white">
                {emailMode === 'register' ? 'Create Your Account' : emailMode === 'reset' ? 'Reset Password' : 'Log In to MyBUK'}
              </h2>
              <p className="text-xs text-gray-400 mt-0.5">
                {emailMode === 'register'
                  ? 'Enter your details to register your workspace'
                  : emailMode === 'reset'
                    ? 'Enter your email to receive password reset instructions'
                    : 'Enter your email and password to access your ledger'}
              </p>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3.5 space-y-2">
                <div>{error}</div>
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

            {/* Facebook-style primary email/password login & registration form */}
            <form onSubmit={handleEmailSubmit} className="space-y-3.5">
              <div>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address or username"
                  autoComplete="email"
                  className="w-full px-3.5 py-3 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                />
              </div>
              {emailMode !== 'reset' && (
                <div>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    autoComplete={emailMode === 'register' ? 'new-password' : 'current-password'}
                    className="w-full px-3.5 py-3 text-sm bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder-gray-500 focus:outline-none focus:border-[#f5a623]"
                  />
                </div>
              )}
              {emailStatus && (
                <div className="rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-xs text-gray-300">
                  {emailStatus}
                </div>
              )}
              <button
                type="submit"
                disabled={emailBusy || busy || !email.trim() || (emailMode !== 'reset' && !password)}
                className="w-full py-3 rounded-xl bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold text-sm tracking-wide transition shadow-lg shadow-black/20 disabled:opacity-50"
              >
                {emailBusy
                  ? 'Please wait...'
                  : emailMode === 'register'
                    ? 'Sign Up'
                    : emailMode === 'reset'
                      ? 'Send Password Reset Email'
                      : 'Log In'}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                {emailMode === 'signin' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('reset');
                      setPassword('');
                      setEmailStatus('');
                    }}
                    className="text-gray-400 hover:text-[#f5a623] transition"
                  >
                    Forgot password?
                  </button>
                ) : (
                  <span className="text-gray-500">By signing up, you agree to secure workspace storage.</span>
                )}
                {emailMode === 'reset' && (
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setEmailStatus('');
                    }}
                    className="text-[#f5a623] hover:underline"
                  >
                    Back to Log In
                  </button>
                )}
              </div>
            </form>

            {/* Small sign up / log in prompt below */}
            <div className="pt-1 text-center text-xs text-gray-400">
              {emailMode === 'signin' ? (
                <span>
                  Don't have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('register');
                      setEmailStatus('');
                    }}
                    className="font-semibold text-[#f5a623] hover:underline"
                  >
                    Sign Up
                  </button>
                </span>
              ) : emailMode === 'register' ? (
                <span>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setEmailMode('signin');
                      setEmailStatus('');
                    }}
                    className="font-semibold text-[#f5a623] hover:underline"
                  >
                    Log In
                  </button>
                </span>
              ) : null}
            </div>

            <div className="relative flex py-1 items-center">
              <div className="flex-grow border-t border-gray-700"></div>
              <span className="flex-shrink mx-4 text-xs font-medium text-gray-400">
                {emailMode === 'register' ? 'or sign up with workspace' : 'or connect with workspace'}
              </span>
              <div className="flex-grow border-t border-gray-700"></div>
            </div>

            {/* Google and Microsoft logo buttons below with background shade fitting */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => onSignIn('google', { forceConsent: emailMode === 'register' })}
                className="flex items-center justify-center gap-2.5 py-2.5 px-3 rounded-xl border border-gray-600/80 bg-[#1c1f24] hover:border-[#f5a623] hover:bg-[#242830] transition text-xs font-semibold text-white disabled:opacity-60 shadow-xs"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1c1f24] p-0.5 border border-gray-700">
                  <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" className="h-3.5 w-3.5 block" aria-hidden="true">
                    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
                    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
                    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
                    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
                  </svg>
                </span>
                <span>Google</span>
              </button>

              <button
                type="button"
                disabled={busy}
                onClick={() => onSignIn('microsoft', { forceConsent: emailMode === 'register' })}
                className="flex items-center justify-center gap-2.5 py-2.5 px-3 rounded-xl border border-gray-600/80 bg-[#1c1f24] hover:border-[#f5a623] hover:bg-[#242830] transition text-xs font-semibold text-white disabled:opacity-60 shadow-xs"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-[#1c1f24] p-0.5 border border-gray-700">
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" className="h-3.5 w-3.5 block" aria-hidden="true">
                    <rect x="1" y="1" width="9" height="9" fill="#F25022" />
                    <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
                    <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
                    <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
                  </svg>
                </span>
                <span>Microsoft</span>
              </button>
            </div>

            <div className="border-t border-gray-700/80 pt-4 flex items-start gap-2.5 text-xs text-gray-400 leading-relaxed">
              <Lock className="w-3.5 h-3.5 text-[#f5a623] shrink-0 mt-0.5" />
              <span>
                Your Drive (Google Drive or OneDrive) and inbox (Gmail or Outlook) map automatically on sign-in. Each email uses its own isolated workspace.
              </span>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-gray-800 bg-[#2b2f36] py-4 px-6 text-xs text-gray-400 text-center">
        MyBUK · Business Management · Operations · Finance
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
  const [renewalDate, setRenewalDate] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const selectedIndustryIds = getIndustryIds(industrySelections);
  const industryProfiles = getIndustryProfiles(selectedIndustryIds);
  const industryAccountCount = new Set(
    industryProfiles.flatMap((profile) => profile.accounts.map((account) => account.code))
  ).size;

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
    setBusy(true);
    setError('');
    try {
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
        renewalDate,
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
            Next Registration / Renewal Date *
          </label>
          <input
            type="date"
            required
            value={renewalDate}
            onChange={(e) => setRenewalDate(e.target.value)}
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
