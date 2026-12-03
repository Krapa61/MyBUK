import React, { useMemo, useState } from 'react';
import { ShieldCheck, BookOpenCheck, FolderSync, BrainCircuit, Check, Briefcase } from 'lucide-react';
import { GoogleSignInButton } from './GoogleSignInButton';
import { ClaudiaRingMark } from './Formatters';
import { mybukApi, type Organization, type SubscriptionPlan } from '../services/mybukApi';
import {
  BUSINESS_INDUSTRY_TEMPLATES,
  buildIndustryPreparationBundle,
} from '../lib/industryTemplates';

export function SignInScreen({
  onSignIn,
  busy,
  error,
}: {
  onSignIn: () => void;
  busy: boolean;
  error: string;
}) {
  return (
    <div className="min-h-screen bg-[#22252a] text-gray-100 flex flex-col justify-between">
      <header className="border-b border-gray-800 bg-[#2b2f36]">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ClaudiaRingMark size={36} />
            <div>
              <div className="font-display font-bold text-white text-base leading-none">MyBUK</div>
              <div className="text-xs text-gray-400 mt-0.5">Your Business. Your Accountant.</div>
            </div>
          </div>
          <div className="text-xs text-gray-400 hidden sm:block">
            Papua New Guinea SMEs · Pacific & Global Accounting
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12 grid lg:grid-cols-12 gap-10 items-center flex-1">
        <div className="lg:col-span-7 space-y-6">
          <div className="text-xs font-semibold uppercase tracking-wider text-[#f5a623]">
            Independent Double-Entry Accounting Platform
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight">
            Full financial control for growing businesses, built around a verified Trial Balance.
          </h1>
          <p className="text-gray-300 text-base leading-relaxed max-w-2xl">
            Manage General Ledger, invoicing, expenses, PNG-compliant payroll, GST & PAYE taxation, fixed assets, loans, and financial statements in one independent workspace — while automatically mapping your MyBUK and MyBUK AI folders inside your own Google Drive.
          </p>

          <div className="grid sm:grid-cols-2 gap-4 pt-2">
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BookOpenCheck className="w-4 h-4 text-[#f5a623]" />
                Trial Balance Central Control
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Every journal enforces Total Debits = Total Credits before powering Profit & Loss, Balance Sheet, and Cash Flow.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <FolderSync className="w-4 h-4 text-[#f5a623]" />
                Auto-Mapped Google Drive & MyBUK AI
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Signing in with your email maps your MyBUK and MyBUK AI Drive folders and prepares industry-specific folders automatically.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <BrainCircuit className="w-4 h-4 text-[#f5a623]" />
                Jasper · MyBUK AI (Drive + Cloud)
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Your Business Admin reads files in MyBUK AI together with Cloud Firestore records to answer questions and prepare reports.
              </p>
            </div>
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1.5">
              <div className="flex items-center gap-2 text-white font-medium text-sm">
                <ShieldCheck className="w-4 h-4 text-[#f5a623]" />
                PNG IRC & Multi-Business Ready
              </div>
              <p className="text-xs text-gray-400 leading-relaxed">
                Pre-configured PGK Chart of Accounts, 10% GST, Salary & Wages Tax (PAYE), Nasfund, and multi-entity RBAC.
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-2xl p-7 shadow-2xl space-y-5">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-semibold text-white">Sign in to MyBUK</h2>
              <p className="text-sm text-gray-400">
                Sign in with your Google email to access your books and automatically map your MyBUK & MyBUK AI Google Drive workspace.
              </p>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
                {error}
              </div>
            )}

            <div className="pt-1">
              <GoogleSignInButton
                onClick={onSignIn}
                disabled={busy}
                label={busy ? 'Signing in...' : 'Sign in with Google'}
                className="!w-full"
              />
            </div>

            <div className="border-t border-gray-700 pt-4 text-xs text-gray-400 space-y-1">
              <div>Google Drive integration: MyBUK automatically maps your MyBUK workspace, reads your MyBUK AI folder for reports, and sends invoices only when you approve.</div>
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
  const [tinNumber, setTinNumber] = useState('');
  const [country, setCountry] = useState('Papua New Guinea');
  const [currency, setCurrency] = useState('PGK');
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>('accrual');
  const [gstRegistered, setGstRegistered] = useState(true);
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(1);
  const [subscriptionPlan, setSubscriptionPlan] = useState('business');
  const [selectedBusinessTypes, setSelectedBusinessTypes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const industryPreview = useMemo(
    () => buildIndustryPreparationBundle(selectedBusinessTypes),
    [selectedBusinessTypes]
  );

  const toggleBusinessType = (id: string) => {
    setSelectedBusinessTypes((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Please enter your business trading name.');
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
        accountingBasis,
        fiscalYearStartMonth,
        subscriptionPlan,
        businessTypes: selectedBusinessTypes,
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

      <label className="flex items-center gap-2.5 text-sm text-gray-300 cursor-pointer">
        <input
          type="checkbox"
          checked={gstRegistered}
          onChange={(e) => setGstRegistered(e.target.checked)}
          className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623] focus:ring-[#f5a623]"
        />
        <span>Business is GST Registered (enables 10% Input/Output GST tracking)</span>
      </label>

      <div className="space-y-2.5 pt-1">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-gray-200">
            <Briefcase className="w-3.5 h-3.5 text-[#f5a623]" />
            <span>Type of Business / Industry (select all that apply)</span>
          </div>
          <span className="text-[11px] text-gray-400">
            {selectedBusinessTypes.length === 0
              ? 'Optional — tailors ledger & Drive'
              : `${selectedBusinessTypes.length} selected`}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 gap-2 max-h-60 overflow-y-auto pr-1">
          {BUSINESS_INDUSTRY_TEMPLATES.map((tpl) => {
            const checked = selectedBusinessTypes.includes(tpl.id);
            return (
              <label
                key={tpl.id}
                className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition ${
                  checked
                    ? 'border-[#f5a623] bg-[#f5a623]/10'
                    : 'border-gray-700 bg-[#1c1f24] hover:border-gray-600'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleBusinessType(tpl.id)}
                  className="mt-0.5 rounded border-gray-600 bg-[#1c1f24] text-[#f5a623] accent-[#f5a623] focus:ring-[#f5a623]"
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-white leading-snug">{tpl.label}</div>
                  <div className="text-[11px] text-gray-400 leading-snug mt-0.5">{tpl.description}</div>
                </div>
              </label>
            );
          })}
        </div>

        {selectedBusinessTypes.length > 0 && (
          <div className="bg-[#1c1f24] border border-[#f5a623]/40 rounded-xl p-3.5 space-y-2 text-xs">
            <div className="font-semibold text-[#f5a623]">
              Industry Workspace Preview · {industryPreview.industrySummary}
            </div>
            <div className="grid sm:grid-cols-2 gap-2 text-[11px] text-gray-300">
              <div>
                <span className="text-gray-400 font-medium">Chart of Accounts additions:</span>{' '}
                {industryPreview.coaAdditions.map((a) => `${a.code} ${a.name}`).join(', ')}
              </div>
              <div>
                <span className="text-gray-400 font-medium">Google Drive subfolders:</span>{' '}
                MyBUK AI + {industryPreview.driveSubfolders.join(', ')}
              </div>
              {industryPreview.starterInventory.length > 0 && (
                <div>
                  <span className="text-gray-400 font-medium">Starter Inventory SKUs (0 bal):</span>{' '}
                  {industryPreview.starterInventory.map((i) => i.name).join(', ')}
                </div>
              )}
              <div>
                <span className="text-gray-400 font-medium">Tax & AI readiness:</span>{' '}
                {industryPreview.taxNotes[0]}
              </div>
            </div>
          </div>
        )}
      </div>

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
