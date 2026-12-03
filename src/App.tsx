import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard,
  BrainCircuit,
  Scale,
  BookOpen,
  ListTree,
  Landmark,
  Receipt,
  FileText,
  Users,
  Wallet,
  HardDrive,
  CreditCard,
  Package,
  Percent,
  BarChart3,
  TrendingUp,
  FolderSync,
  Settings,
  LogOut,
  Menu,
  X,
  RefreshCw,
  ArrowLeft,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  initFirebaseAuth,
  signInWithGoogle,
  signOutMyBuk,
} from './lib/firebase';
import {
  autoMapClientDriveWorkspace,
  clearDriveFolderCache,
  syncDriveFolderInteraction,
} from './lib/workspaceClient';
import {
  mybukApi,
  type Account,
  type AgeingReport,
  type FinancialStatementsReport,
  type MyBukUser,
  type Organization,
  type SubscriptionPlan,
} from './services/mybukApi';
import { ClaudiaRingMark } from './components/Formatters';
import { SignInScreen, BusinessOnboardingForm } from './components/OnboardingAuthScreen';
import { DashboardView, AiAccountantView, type NavSection } from './components/DashboardAndAiView';
import {
  AccountDrillDownModal,
  TrialBalanceView,
  JournalsAndLedgerView,
  ChartOfAccountsView,
} from './components/AccountingCoreViews';
import {
  InvoicesAndExpensesView,
  ContactsView,
  BankingView,
} from './components/OperationsViews';
import {
  PayrollView,
  FixedAssetsView,
  LiabilitiesView,
  InventoryView,
  TaxationView,
} from './components/ManagementViews';
import {
  FinancialReportsView,
  BudgetsView,
  DocumentsDriveView,
  SettingsAndAuditView,
} from './components/ReportsAndDriveViews';

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    heading: 'Overview & AI',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'ai', label: 'Jasper · MyBUK AI', icon: BrainCircuit },
    ],
  },
  {
    heading: 'Core Accounting',
    items: [
      { id: 'trial_balance', label: 'Trial Balance Control', icon: Scale },
      { id: 'journals', label: 'General Ledger & Journals', icon: BookOpen },
      { id: 'coa', label: 'Chart of Accounts', icon: ListTree },
      { id: 'banking', label: 'Banking & Reconcile', icon: Landmark },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { id: 'sales', label: 'Sales & Invoicing', icon: FileText },
      { id: 'purchases', label: 'Purchases & Expenses', icon: Receipt },
      { id: 'contacts', label: 'Customers & Suppliers', icon: Users },
      { id: 'payroll', label: 'Payroll (PNG)', icon: Wallet },
    ],
  },
  {
    heading: 'Assets, Inventory & Tax',
    items: [
      { id: 'assets', label: 'Fixed Assets', icon: HardDrive },
      { id: 'liabilities', label: 'Liabilities & Loans', icon: CreditCard },
      { id: 'inventory', label: 'Inventory', icon: Package },
      { id: 'taxation', label: 'Taxation (IRC)', icon: Percent },
    ],
  },
  {
    heading: 'Reporting & Vault',
    items: [
      { id: 'reports', label: 'Financial Statements', icon: BarChart3 },
      { id: 'budgets', label: 'Budgets & Forecast', icon: TrendingUp },
      { id: 'documents', label: 'Google Drive Vault', icon: FolderSync },
      { id: 'settings', label: 'Settings & Audit', icon: Settings },
    ],
  },
];

const VALID_NAVS = new Set<NavSection>(NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)));

function getInitialNav(): NavSection {
  if (typeof window === 'undefined') return 'dashboard';
  const raw = window.location.hash.replace(/^#/, '') as NavSection;
  return VALID_NAVS.has(raw) ? raw : 'dashboard';
}

export default function App() {
  const currentYear = new Date().getUTCFullYear();
  const [authReady, setAuthReady] = useState(false);
  const [signedInUid, setSignedInUid] = useState<string | null>(null);
  const [driveConnected, setDriveConnected] = useState(false);
  const [autoDriveRootId, setAutoDriveRootId] = useState('');
  const [autoDriveAiId, setAutoDriveAiId] = useState('');
  const [autoDriveEmail, setAutoDriveEmail] = useState('');
  const [signInBusy, setSignInBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [dbUser, setDbUser] = useState<MyBukUser | null>(null);
  const [plans, setPlans] = useState<Record<string, SubscriptionPlan>>({});
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<number | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>(getInitialNav);
  const [navHistory, setNavHistory] = useState<NavSection[]>([]);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [startDate, setStartDate] = useState(`${currentYear}-01-01`);
  const [endDate, setEndDate] = useState(`${currentYear}-12-31`);
  const [drillDownAccountId, setDrillDownAccountId] = useState<number | null>(null);

  const [loadingOrgData, setLoadingOrgData] = useState(false);
  const [workspaceError, setWorkspaceError] = useState('');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [statements, setStatements] = useState<FinancialStatementsReport | null>(null);
  const [arAgeing, setArAgeing] = useState<AgeingReport | null>(null);
  const [apAgeing, setApAgeing] = useState<AgeingReport | null>(null);
  const [periods, setPeriods] = useState<any[]>([]);
  const [journals, setJournals] = useState<any[]>([]);
  const [contacts, setContacts] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [bankAccounts, setBankAccounts] = useState<any[]>([]);
  const [bankTransactions, setBankTransactions] = useState<any[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<any[]>([]);
  const [assets, setAssets] = useState<any[]>([]);
  const [liabilities, setLiabilities] = useState<any[]>([]);
  const [inventoryItems, setInventoryItems] = useState<any[]>([]);
  const [inventoryMovements, setInventoryMovements] = useState<any[]>([]);
  const [taxConfigs, setTaxConfigs] = useState<any[]>([]);
  const [taxFilings, setTaxFilings] = useState<any[]>([]);
  const [taxLive, setTaxLive] = useState<any | null>(null);
  const [documents, setDocuments] = useState<any[]>([]);

  const orgList = Array.isArray(organizations) ? organizations : [];
  const activeOrg = orgList.find((o) => o.id === activeOrgId) || orgList[0] || null;

  const handleOrgUpdated = (upd: Organization) => {
    setOrganizations((prev) => prev.map((o) => (o.id === upd.id ? upd : o)));
  };

  useEffect(() => {
    mybukApi
      .getPlans()
      .then((res) => setPlans(res?.plans && typeof res.plans === 'object' ? res.plans : {}))
      .catch(() => {});

    const unsub = initFirebaseAuth(async (user, idToken, wsToken) => {
      setDriveConnected(Boolean(wsToken || getWorkspaceAccessToken()));
      if (!user || !idToken) {
        setSignedInUid(null);
        setDbUser(null);
        setOrganizations([]);
        setActiveOrgId(null);
        setAuthReady(true);
        return;
      }
      setSignedInUid(user.uid);
      try {
        const me = await mybukApi.getMe();
        const nextOrgs = Array.isArray(me?.organizations) ? me.organizations : [];
        setDbUser(me?.user || null);
        setOrganizations(nextOrgs);
        if (nextOrgs.length > 0) {
          setActiveOrgId((prev) =>
            prev && nextOrgs.some((o) => o.id === prev) ? prev : nextOrgs[0].id
          );
        }
      } catch (err: any) {
        setAuthError(err?.message || 'Failed to load user workspace.');
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      if (drillDownAccountId !== null) {
        setDrillDownAccountId(null);
        return;
      }
      const stateNav = event.state?.nav as NavSection | undefined;
      const hashNav = window.location.hash.replace(/^#/, '') as NavSection;
      const nextNav = VALID_NAVS.has(stateNav as NavSection)
        ? (stateNav as NavSection)
        : VALID_NAVS.has(hashNav)
          ? hashNav
          : 'dashboard';
      setActiveNav(nextNav);
      setNavHistory((prev) => prev.slice(0, -1));
      setMobileMenuOpen(false);
      mainScrollRef.current?.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [drillDownAccountId]);

  const loadOrganizationWorkspace = async (orgId: number, sDate = startDate, eDate = endDate) => {
    setLoadingOrgData(true);
    setWorkspaceError('');
    try {
      const [
        coaRes,
        stmtRes,
        perRes,
        jnlRes,
        cntRes,
        invRes,
        bnkRes,
        payRes,
        astRes,
        liaRes,
        invenRes,
        taxRes,
        docRes,
      ] = await Promise.all([
        mybukApi.getAccounts(orgId),
        mybukApi.getStatements(orgId, sDate, eDate),
        mybukApi.getPeriods(orgId),
        mybukApi.getJournals(orgId),
        mybukApi.getContacts(orgId),
        mybukApi.getInvoices(orgId),
        mybukApi.getBanking(orgId),
        mybukApi.getPayroll(orgId),
        mybukApi.getAssets(orgId),
        mybukApi.getLiabilities(orgId),
        mybukApi.getInventory(orgId),
        mybukApi.getTaxation(orgId),
        mybukApi.getDocuments(orgId),
      ]);

      setAccounts(Array.isArray(coaRes?.accounts) ? coaRes.accounts : []);
      setStatements(stmtRes?.statements || null);
      setArAgeing(stmtRes?.arAgeing || null);
      setApAgeing(stmtRes?.apAgeing || null);
      setPeriods(Array.isArray(perRes?.periods) ? perRes.periods : []);
      setJournals(Array.isArray(jnlRes?.journals) ? jnlRes.journals : []);
      setContacts(Array.isArray(cntRes?.contacts) ? cntRes.contacts : []);
      setInvoices(Array.isArray(invRes?.invoices) ? invRes.invoices : []);
      setBankAccounts(Array.isArray(bnkRes?.bankAccounts) ? bnkRes.bankAccounts : []);
      setBankTransactions(Array.isArray(bnkRes?.transactions) ? bnkRes.transactions : []);
      setEmployees(Array.isArray(payRes?.employees) ? payRes.employees : []);
      setPayrollRuns(Array.isArray(payRes?.runs) ? payRes.runs : []);
      setAssets(Array.isArray(astRes?.assets) ? astRes.assets : []);
      setLiabilities(Array.isArray(liaRes?.liabilities) ? liaRes.liabilities : []);
      setInventoryItems(Array.isArray(invenRes?.items) ? invenRes.items : []);
      setInventoryMovements(Array.isArray(invenRes?.movements) ? invenRes.movements : []);
      setTaxConfigs(Array.isArray(taxRes?.configs) ? taxRes.configs : []);
      setTaxFilings(Array.isArray(taxRes?.filings) ? taxRes.filings : []);
      setTaxLive(taxRes?.liveEstimates || null);
      setDocuments(Array.isArray(docRes?.documents) ? docRes.documents : []);
    } catch (err: any) {
      setWorkspaceError(err?.message || 'Failed to load financial workspace.');
    } finally {
      setLoadingOrgData(false);
    }
  };

  useEffect(() => {
    if (activeOrg?.id) {
      void loadOrganizationWorkspace(activeOrg.id, startDate, endDate);
    }
  }, [activeOrg?.id, startDate, endDate]);

  useEffect(() => {
    if (!activeOrg?.id) return;
    const token = getWorkspaceAccessToken();
    const targetEmail = dbUser?.email || autoDriveEmail || activeOrg.driveConnectedEmail || '';

    if (token) {
      void autoMapClientDriveWorkspace({
        accessToken: token,
        userEmail: targetEmail,
        org: activeOrg,
        existingRootId: autoDriveRootId || undefined,
        existingAiFolderId: autoDriveAiId || undefined,
      })
        .then((mapped) => {
          setAutoDriveRootId(mapped.rootFolderId);
          setAutoDriveAiId(mapped.aiFolderId);

          const needsRootUpdate = Boolean(mapped.rootFolderId && activeOrg.driveRootFolderId !== mapped.rootFolderId);
          const needsAiUpdate = Boolean(mapped.aiFolderId && activeOrg.driveAiFolderId !== mapped.aiFolderId);
          const needsEmailUpdate = Boolean(targetEmail && activeOrg.driveConnectedEmail !== targetEmail);

          if (needsRootUpdate || needsAiUpdate || needsEmailUpdate) {
            void mybukApi
              .updateOrgSettings(activeOrg.id, {
                ...(needsRootUpdate ? { driveRootFolderId: mapped.rootFolderId } : {}),
                ...(needsAiUpdate ? { driveAiFolderId: mapped.aiFolderId } : {}),
                ...(needsEmailUpdate ? { driveConnectedEmail: targetEmail } : {}),
              })
              .then((r) => handleOrgUpdated({ ...activeOrg, ...r.organization }))
              .catch(() => {});
          }
        })
        .catch(() => {
          // Non-blocking auto-map
        });
    } else if ((!activeOrg.driveRootFolderId && autoDriveRootId) || (!activeOrg.driveAiFolderId && autoDriveAiId)) {
      void mybukApi
        .updateOrgSettings(activeOrg.id, {
          ...(autoDriveRootId && !activeOrg.driveRootFolderId ? { driveRootFolderId: autoDriveRootId } : {}),
          ...(autoDriveAiId && !activeOrg.driveAiFolderId ? { driveAiFolderId: autoDriveAiId } : {}),
          ...(targetEmail ? { driveConnectedEmail: targetEmail } : {}),
        })
        .then((r) => handleOrgUpdated({ ...activeOrg, ...r.organization }))
        .catch(() => {});
    }
  }, [
    activeOrg?.id,
    activeOrg?.driveRootFolderId,
    activeOrg?.driveAiFolderId,
    activeOrg?.businessTypes?.length,
    driveConnected,
    autoDriveRootId,
    autoDriveAiId,
  ]);

  const loadCurrentUser = async () => {
    setAuthError('');
    try {
      const me = await mybukApi.getMe();
      const nextOrgs = Array.isArray(me?.organizations) ? me.organizations : [];
      setDbUser(me?.user || null);
      setOrganizations(nextOrgs);
      if (nextOrgs.length > 0) {
        setActiveOrgId((prev) =>
          prev && nextOrgs.some((o) => o.id === prev) ? prev : nextOrgs[0].id
        );
      }
    } catch (err: any) {
      setAuthError(err?.message || 'Failed to load user workspace.');
    }
  };

  const handleGoogleSignIn = async (forceConsent = false) => {
    setSignInBusy(true);
    setAuthError('');
    try {
      const res = await signInWithGoogle(forceConsent);
      setDriveConnected(Boolean(res.workspaceAccessToken));
      if (res.workspaceAccessToken) {
        try {
          const mapped = await autoMapClientDriveWorkspace({
            accessToken: res.workspaceAccessToken,
            userEmail: res.user.email || '',
            org: activeOrg,
            existingRootId: activeOrg?.driveRootFolderId || autoDriveRootId || undefined,
            existingAiFolderId: activeOrg?.driveAiFolderId || autoDriveAiId || undefined,
          });
          setAutoDriveRootId(mapped.rootFolderId);
          setAutoDriveAiId(mapped.aiFolderId);
          setAutoDriveEmail(res.user.email || '');
          if (activeOrg?.id && (mapped.rootFolderId || mapped.aiFolderId)) {
            mybukApi
              .updateOrgSettings(activeOrg.id, {
                ...(mapped.rootFolderId ? { driveRootFolderId: mapped.rootFolderId } : {}),
                ...(mapped.aiFolderId ? { driveAiFolderId: mapped.aiFolderId } : {}),
                ...(res.user.email ? { driveConnectedEmail: res.user.email } : {}),
              })
              .then((r) => handleOrgUpdated({ ...activeOrg, ...r.organization }))
              .catch(() => {});
          }
        } catch {
          // Non-blocking: Drive authorization can also be re-synced inside the vault
        }
      }
      await loadCurrentUser();
    } catch (err: any) {
      setAuthError(err?.message || 'Google authentication was cancelled or failed.');
    } finally {
      setSignInBusy(false);
    }
  };

  const handleSignOut = async () => {
    await signOutMyBuk();
    clearDriveFolderCache();
    setSignedInUid(null);
    setDriveConnected(false);
    setAutoDriveRootId('');
    setAutoDriveAiId('');
    setAutoDriveEmail('');
    setAuthError('');
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#22252a] flex flex-col items-center justify-center gap-3 text-sm text-gray-300">
        <ClaudiaRingMark size={40} />
        <span>Initializing MyBUK Accounting Workspace...</span>
      </div>
    );
  }

  if (!signedInUid) {
    return (
      <SignInScreen
        onSignIn={() => handleGoogleSignIn(false)}
        busy={signInBusy}
        error={authError}
      />
    );
  }

  if (!activeOrg) {
    return (
      <div className="min-h-screen bg-[#22252a] text-gray-100 flex flex-col">
        <header className="bg-[#2b2f36] border-b border-gray-800 px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <ClaudiaRingMark size={32} />
            <span className="font-display font-bold text-white tracking-tight">MyBUK</span>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="text-xs font-medium text-gray-300 hover:text-white flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out ({dbUser?.email || 'Account'})
          </button>
        </header>
        <main className="max-w-2xl mx-auto w-full p-6 my-8 bg-[#2b2f36] border border-gray-700 rounded-2xl shadow-xl space-y-5">
          {authError && (
            <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <span>{authError}</span>
              <button
                type="button"
                onClick={() => void loadCurrentUser()}
                className="px-3 py-1.5 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-lg whitespace-nowrap"
              >
                Retry Connection
              </button>
            </div>
          )}
          <BusinessOnboardingForm
            plans={plans}
            onCreated={(created) => {
              setAuthError('');
              setOrganizations([created]);
              setActiveOrgId(created.id);
              const token = getWorkspaceAccessToken();
              if (token) {
                void autoMapClientDriveWorkspace({
                  accessToken: token,
                  userEmail: dbUser?.email || autoDriveEmail,
                  org: created,
                  existingRootId: autoDriveRootId || undefined,
                  existingAiFolderId: autoDriveAiId || undefined,
                })
                  .then((mapped) => {
                    setAutoDriveRootId(mapped.rootFolderId);
                    setAutoDriveAiId(mapped.aiFolderId);
                    void mybukApi
                      .updateOrgSettings(created.id, {
                        driveRootFolderId: mapped.rootFolderId,
                        driveAiFolderId: mapped.aiFolderId,
                        ...(dbUser?.email ? { driveConnectedEmail: dbUser.email } : {}),
                      })
                      .then((r) => handleOrgUpdated({ ...created, ...r.organization }))
                      .catch(() => {});
                  })
                  .catch(() => {});
              } else {
                void syncDriveFolderInteraction({
                  org: created,
                  folderPath: ['Business Documents', created.name],
                  existingRootId: autoDriveRootId || undefined,
                  onRootSynced: (rootId, upd) => {
                    setAutoDriveRootId(rootId);
                    if (upd) handleOrgUpdated(upd);
                  },
                });
              }
            }}
          />
        </main>
      </div>
    );
  }

  const refreshAll = () => void loadOrganizationWorkspace(activeOrg.id, startDate, endDate);

  const navigateTo = (tab: NavSection) => {
    if (tab !== activeNav) {
      setNavHistory((prev) => [...prev.slice(-19), activeNav]);
      setActiveNav(tab);
      try {
        window.history.pushState({ nav: tab }, '', `#${tab}`);
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
    setMobileMenuOpen(false);
    mainScrollRef.current?.scrollTo({ top: 0 });
  };

  const canGoBack = drillDownAccountId !== null || navHistory.length > 0 || activeNav !== 'dashboard';

  const handleBack = () => {
    if (drillDownAccountId !== null) {
      setDrillDownAccountId(null);
      return;
    }
    if (navHistory.length > 0) {
      const prevTab = navHistory[navHistory.length - 1];
      setNavHistory((prev) => prev.slice(0, -1));
      setActiveNav(prevTab);
      try {
        window.history.replaceState({ nav: prevTab }, '', `#${prevTab}`);
      } catch {
        // Ignore history restrictions
      }
    } else if (activeNav !== 'dashboard') {
      setActiveNav('dashboard');
      try {
        window.history.replaceState({ nav: 'dashboard' }, '', '#dashboard');
      } catch {
        // Ignore history restrictions
      }
    }
    setMobileMenuOpen(false);
    mainScrollRef.current?.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen bg-[#22252a] text-gray-100 flex flex-col app-shell-print-hide">
      {/* Top 3-Zone Bar */}
      <header className="bg-[#2b2f36] border-b border-gray-800 h-16 px-4 lg:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden p-2 rounded-lg text-gray-300 hover:bg-[#1c1f24] hover:text-white"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          {canGoBack && (
            <button
              type="button"
              onClick={handleBack}
              title="Go Back"
              aria-label="Go Back"
              className="px-2.5 py-1.5 text-xs font-medium text-gray-200 hover:text-white bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623]/60 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#f5a623]" />
              <span className="hidden sm:inline">Back</span>
            </button>
          )}
          <div className="flex items-center gap-2.5 shrink-0">
            <ClaudiaRingMark size={32} />
            <div className="hidden sm:block">
              <div className="font-display font-bold text-white text-sm leading-none tracking-tight">MyBUK</div>
              <div className="text-[11px] text-gray-400 mt-0.5">Your Business. Your Accountant.</div>
            </div>
          </div>

          <div className="h-6 w-px bg-gray-700 hidden sm:block" />

          <select
            value={activeOrg.id}
            onChange={(e) => setActiveOrgId(Number(e.target.value))}
            aria-label="Select business"
            className="px-2.5 py-1.5 text-xs font-semibold text-gray-100 bg-[#1c1f24] border border-gray-700 rounded-xl max-w-[220px] truncate focus:border-[#f5a623] focus:outline-none"
          >
            {orgList.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={refreshAll}
            disabled={loadingOrgData}
            title="Refresh Ledger"
            className="p-2 text-gray-400 hover:text-white hover:bg-[#1c1f24] rounded-xl transition"
          >
            <RefreshCw className={`w-4 h-4 ${loadingOrgData ? 'animate-spin text-[#f5a623]' : ''}`} />
          </button>

          {!driveConnected ? (
            <button
              type="button"
              onClick={() => handleGoogleSignIn(true)}
              className="px-3 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 rounded-xl whitespace-nowrap shrink-0 transition"
            >
              Connect Drive & Gmail
            </button>
          ) : (
            <span
              title={`Mapped Drive Email: ${autoDriveEmail || activeOrg.driveConnectedEmail || dbUser?.email || ''}`}
              className="hidden md:inline-block text-xs text-emerald-400 font-medium whitespace-nowrap"
            >
              Drive & MyBUK AI Mapped
            </span>
          )}

          <div className="hidden sm:block text-xs text-gray-300 truncate max-w-[160px]">
            {dbUser?.displayName || dbUser?.email}
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="px-2.5 py-1.5 text-xs font-medium text-gray-300 hover:text-white bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800 flex items-center gap-1 whitespace-nowrap shrink-0 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Sidebar Navigation */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-16 left-0 z-40 block' : 'hidden'
          } lg:block w-64 shrink-0 bg-[#2b2f36] border-r border-gray-800 overflow-y-auto p-4 space-y-5 no-print`}
        >
          {NAV_GROUPS.map((group) => (
            <div key={group.heading} className="space-y-1">
              <div className="px-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                {group.heading}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const active = activeNav === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs transition ${
                      active
                        ? 'bg-[#f5a623]/15 text-[#f5a623] font-semibold'
                        : 'text-gray-300 font-medium hover:text-white hover:bg-[#1c1f24]'
                    }`}
                  >
                    <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#f5a623]' : 'text-gray-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </aside>

        {/* Main Workspace Canvas */}
        <main ref={mainScrollRef} className="flex-1 p-5 lg:p-8 overflow-y-auto max-w-[1440px] w-full mx-auto">
          {workspaceError && (
            <div className="mb-5 bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">
              {workspaceError}
            </div>
          )}

          {activeNav === 'dashboard' && (
            <DashboardView
              org={activeOrg}
              statements={statements}
              arAgeing={arAgeing}
              apAgeing={apAgeing}
              journals={journals}
              taxLive={taxLive}
              onNavigate={navigateTo}
            />
          )}

          {activeNav === 'ai' && (
            <AiAccountantView
              org={activeOrg}
              driveConnected={driveConnected}
              onConnectDrive={() => void handleGoogleSignIn(true)}
              onJournalPosted={refreshAll}
            />
          )}

          {activeNav === 'trial_balance' && (
            <TrialBalanceView
              org={activeOrg}
              trialBalance={statements?.trialBalance || null}
              periods={periods}
              startDate={startDate}
              endDate={endDate}
              onChangeDates={(s, e) => {
                setStartDate(s);
                setEndDate(e);
              }}
              onRefresh={refreshAll}
              onDrillDown={(accId) => setDrillDownAccountId(accId)}
            />
          )}

          {activeNav === 'journals' && (
            <JournalsAndLedgerView
              org={activeOrg}
              accounts={accounts}
              journals={journals}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'coa' && (
            <ChartOfAccountsView
              org={activeOrg}
              accounts={accounts}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'banking' && (
            <BankingView
              org={activeOrg}
              accounts={accounts}
              bankAccounts={bankAccounts}
              transactions={bankTransactions}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'sales' && (
            <InvoicesAndExpensesView
              mode="sales"
              org={activeOrg}
              accounts={accounts}
              contacts={contacts}
              invoices={invoices}
              ageing={arAgeing}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'purchases' && (
            <InvoicesAndExpensesView
              mode="purchase"
              org={activeOrg}
              accounts={accounts}
              contacts={contacts}
              invoices={invoices}
              ageing={apAgeing}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'contacts' && (
            <ContactsView org={activeOrg} contacts={contacts} onRefresh={refreshAll} />
          )}

          {activeNav === 'payroll' && (
            <PayrollView
              org={activeOrg}
              employees={employees}
              runs={payrollRuns}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'assets' && (
            <FixedAssetsView
              org={activeOrg}
              assets={assets}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'liabilities' && (
            <LiabilitiesView
              org={activeOrg}
              liabilities={liabilities}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'inventory' && (
            <InventoryView
              org={activeOrg}
              items={inventoryItems}
              movements={inventoryMovements}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'taxation' && (
            <TaxationView
              org={activeOrg}
              configs={taxConfigs}
              filings={taxFilings}
              liveEstimates={taxLive}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'reports' && (
            <FinancialReportsView
              org={activeOrg}
              statements={statements}
              arAgeing={arAgeing}
              apAgeing={apAgeing}
              startDate={startDate}
              endDate={endDate}
              onChangeDates={(s, e) => {
                setStartDate(s);
                setEndDate(e);
              }}
              onDrillDown={(accId) => setDrillDownAccountId(accId)}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'budgets' && (
            <BudgetsView org={activeOrg} accounts={accounts} />
          )}

          {activeNav === 'documents' && (
            <DocumentsDriveView
              org={activeOrg}
              documents={documents}
              driveConnected={driveConnected}
              autoDriveRootId={autoDriveRootId}
              autoDriveAiId={autoDriveAiId}
              onDriveConnected={() => setDriveConnected(true)}
              onOrgUpdated={handleOrgUpdated}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsAndAuditView
              org={activeOrg}
              organizations={orgList}
              plans={plans}
              onSelectOrg={(id) => setActiveOrgId(id)}
              onOrgCreated={(created) => {
                setOrganizations((prev) => [...prev, created]);
                setActiveOrgId(created.id);
              }}
              onOrgUpdated={handleOrgUpdated}
              onRefresh={refreshAll}
            />
          )}
        </main>
      </div>

      <AccountDrillDownModal
        org={activeOrg}
        accountId={drillDownAccountId}
        startDate={startDate}
        endDate={endDate}
        onClose={() => setDrillDownAccountId(null)}
      />
    </div>
  );
}
