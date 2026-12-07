import React, { useState } from 'react';
import { ShieldCheck, BookOpenCheck, FolderSync, BrainCircuit, Check } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ClaudiaRingMark } from './Formatters';
import { mybukApi, type Organization, type SubscriptionPlan } from '../services/mybukApi';
import { getIndustryIds, getIndustryProfiles, type IndustryId } from '../lib/industryProfiles';
import type { WorkspaceProvider } from '../lib/firebase';
import { IndustrySelectorList } from './IndustrySelectorList';

export function SignInScreen({
  onSignIn,
  busyProvider,
  error,
}: {
  onSignIn: (provider: WorkspaceProvider) => void;
  busyProvider?: WorkspaceProvider | null;
  error: string;
}) {
  const busy = Boolean(busyProvider);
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
            Papua New Guinea SMEs · Business Management &amp; Accounting
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12 grid lg:grid-cols-12 gap-10 items-center flex-1">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#f5a623]">
            Complete Business Manager &amp; Accounting Platform
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
            Run operations, compliance, files, and full financials from one command center.
          </h1>
          <p className="text-gray-300 text-base leading-relaxed max-w-2xl">
            Manage daily tasks, operational alerts, PNG compliance deadlines, payroll, inventory, invoicing, and verified double-entry ledgers — with a live File Manager mapped automatically to your Google Drive or Microsoft OneDrive.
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
                Signing up with Gmail or Outlook automatically maps your Google Drive or OneDrive MyBUK folders directly into File Manager.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BrainCircuit className="w-4 h-4 text-[#f5a623]" />
                Jasper AI Business Manager
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Draft tasks, client emails, and balanced journal adjustments from live business and cloud drive records with explicit user approval.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <ShieldCheck className="w-4 h-4 text-[#f5a623]" />
                PNG IRC, IPA &amp; Multi-Entity
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Pre-configured PGK Chart of Accounts, 10% GST, PAYE payroll, Superannuation, statutory deadlines, and team RBAC.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-2xl p-7 shadow-2xl space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold text-white">Sign in to MyBUK</h2>
              <p className="text-sm text-gray-400">
                Sign up or log in with Gmail (Google) or Outlook (Microsoft) to access your businesses and automatically map your drive for File Management.
              </p>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
                {error}
              </div>
            )}

            <div className="pt-1 space-y-2.5">
              <GoogleSignInButton
                onClick={() => onSignIn('google')}
                disabled={busy}
                label={busyProvider === 'google' ? 'Signing in with Google...' : 'Continue with Google (Gmail)'}
                className="!w-full"
              />
              <button
                type="button"
                onClick={() => onSignIn('microsoft')}
                disabled={busy}
                className="w-full h-10 px-3 rounded border border-gray-600 bg-[#1c1f24] hover:bg-[#23272e] hover:border-gray-500 text-sm font-medium text-gray-100 inline-flex items-center justify-center gap-2.5 transition disabled:opacity-50"
              >
                <svg viewBox="0 0 21 21" className="w-4 h-4 shrink-0" aria-hidden="true">
                  <rect x="1" y="1" width="9" height="9" fill="#f25022" />
                  <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
                  <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
                  <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
                </svg>
                <span>
                  {busyProvider === 'microsoft'
                    ? 'Signing in with Outlook...'
                    : 'Continue with Outlook (Microsoft)'}
                </span>
              </button>
            </div>

            <div className="border-t border-gray-700 pt-4 text-xs text-gray-400 space-y-1">
              <div>Your Google Drive or Microsoft OneDrive MyBUK workspace is mapped automatically for File Management on sign-in.</div>
            </div>
          </div>
        </div>
      </main>

      <footer className="border-t border-gray-800 bg-[#2b2f36] py-4 px-6 text-xs text-gray-400 text-center">
        MyBUK Accounting SaaS · Double-Entry General Ledger · Cloud Firestore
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
  const [country, setCountry] = useState('Papua New Guinea');
  const [currency, setCurrency] = useState('PGK');
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>('accrual');
  const [gstRegistered, setGstRegistered] = useState(true);
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(1);
  const [subscriptionPlan, setSubscriptionPlan] = useState('business');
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
        gstRegistered,
        country,
        currency,
        industry: selectedIndustryIds[0],
        industries: selectedIndustryIds,
        accountingBasis,
        fiscalYearStartMonth,
        subscriptionPlan,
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
                    <h5 className="font-semibold text-gray-300 mb-1.5">Google Drive folders</h5>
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
