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
  DoorOpen,
  Menu,
  RefreshCw,
  PanelLeftClose,
  PanelLeftOpen,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  initFirebaseAuth,
  signInWithGoogle,
  signOutMyBuk,
} from './lib/firebase';
import {
  clearDriveFolderCache,
  ensureMyBukRootFolder,
  syncDriveIndustryStructure,
} from './lib/workspaceClient';
import { getIndustryProfiles } from './lib/industryProfiles';
import {
  mybukApi,
  type Account,
  type AgeingReport,
  type AiScreenContext,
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
  type FinancialReportTab,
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
      { id: 'ai', label: 'Jasper AI', icon: BrainCircuit },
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
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopMenuCollapsed, setDesktopMenuCollapsed] = useState(false);
  const [startDate, setStartDate] = useState(`${currentYear}-01-01`);
  const [endDate, setEndDate] = useState(`${currentYear}-12-31`);
  const [reportTab, setReportTab] = useState<FinancialReportTab>('pnl');
  const [startContextualAiChat, setStartContextualAiChat] = useState(false);
  const [contextualAiOpen, setContextualAiOpen] = useState(false);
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
  const accountInitial =
    String(dbUser?.displayName || dbUser?.email || 'U').trim().charAt(0).toUpperCase() || 'U';

  const handleOrgUpdated = (upd: Organization) => {
    setOrganizations((prev) => prev.map((o) => (o.id === upd.id ? upd : o)));
  };

  useEffect(() => {
    mybukApi
      .getPlans()
      .then((res) => setPlans(res?.plans && typeof res.plans === 'object' ? res.plans : {}))
      .catch(() => {});

    const unsub = initFirebaseAuth(async (user, idToken, wsToken, redirectError) => {
      if (redirectError) {
        setAuthError(redirectError.message || 'Google authentication failed.');
      }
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
    if (!accountMenuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !accountMenuRef.current?.contains(event.target)) {
        setAccountMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setAccountMenuOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen]);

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
    if (!token && !autoDriveRootId) return;

    if (token) {
      void syncDriveIndustryStructure({
        org: activeOrg,
        folderNames: [...new Set(
          getIndustryProfiles(activeOrg.industries, activeOrg.industry)
            .flatMap((profile) => profile.driveFolders)
        )],
        existingRootId: autoDriveRootId || undefined,
        onRootSynced: (rootFolderId, updatedOrg) => {
          setAutoDriveRootId(rootFolderId);
          if (updatedOrg) {
            handleOrgUpdated(updatedOrg);
          } else if (!activeOrg.driveRootFolderId && rootFolderId) {
            void mybukApi
              .updateOrgSettings(activeOrg.id, {
                driveRootFolderId: rootFolderId,
                ...(autoDriveEmail ? { driveConnectedEmail: autoDriveEmail } : {}),
              })
              .then((r) => handleOrgUpdated({ ...activeOrg, ...r.organization }))
              .catch(() => {});
          }
        },
      });
    } else if (!activeOrg.driveRootFolderId && autoDriveRootId) {
      void mybukApi
        .updateOrgSettings(activeOrg.id, {
          driveRootFolderId: autoDriveRootId,
          ...(autoDriveEmail ? { driveConnectedEmail: autoDriveEmail } : {}),
        })
        .then((r) => handleOrgUpdated({ ...activeOrg, ...r.organization }))
        .catch(() => {});
    }
  }, [activeOrg?.id, activeOrg?.name, activeOrg?.industry, activeOrg?.industries, activeOrg?.driveRootFolderId, driveConnected, autoDriveRootId]);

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
      if (!res) return;
      setDriveConnected(Boolean(res.workspaceAccessToken));
      if (res.workspaceAccessToken) {
        try {
          const root = await ensureMyBukRootFolder(
            res.workspaceAccessToken,
            activeOrg?.driveRootFolderId || autoDriveRootId || undefined
          );
          setAutoDriveRootId(root.rootFolderId);
          setAutoDriveEmail(res.user.email || '');
          if (activeOrg?.id && !activeOrg.driveRootFolderId && root.rootFolderId) {
            mybukApi
              .updateOrgSettings(activeOrg.id, {
                driveRootFolderId: root.rootFolderId,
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
    setAccountMenuOpen(false);
    await signOutMyBuk();
    clearDriveFolderCache();
    setSignedInUid(null);
    setDriveConnected(false);
    setAutoDriveRootId('');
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
            <DoorOpen className="w-3.5 h-3.5" /> Sign Out ({dbUser?.email || 'Account'})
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
            }}
          />
        </main>
      </div>
    );
  }

  const refreshAll = () => void loadOrganizationWorkspace(activeOrg.id, startDate, endDate);
  const aiContextNav =
    activeNav === 'ai' ? navHistory[navHistory.length - 1] || 'dashboard' : activeNav;
  const aiContextNavItem = NAV_GROUPS.flatMap((group) => group.items).find(
    (item) => item.id === aiContextNav
  );
  const reportTabLabels: Record<FinancialReportTab, string> = {
    pnl: 'Profit & Loss Statement',
    bs: 'Balance Sheet',
    cf: 'Cash Flow Statement',
    ageing: 'AR & AP Ageing',
  };
  const aiScreenContext: AiScreenContext = {
    moduleId: aiContextNav,
    moduleLabel: aiContextNavItem?.label || aiContextNav,
    startDate,
    endDate,
    ...(aiContextNav === 'reports'
      ? { viewId: reportTab, viewLabel: reportTabLabels[reportTab] }
      : {}),
  };
  const activeModuleLabel =
    NAV_GROUPS.flatMap((group) => group.items).find((item) => item.id === activeNav)?.label ||
    'this area';

  const closeContextualAi = () => {
    setContextualAiOpen(false);
    setStartContextualAiChat(false);
  };

  const navigateTo = (tab: NavSection) => {
    setAccountMenuOpen(false);
    if (tab === 'ai') {
      closeContextualAi();
    } else if (!contextualAiOpen) {
      setStartContextualAiChat(false);
    }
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

  return (
    <div className={`${activeNav === 'ai' ? 'h-screen overflow-hidden' : 'min-h-screen'} bg-[#22252a] text-gray-100 flex flex-col app-shell-print-hide`}>
      {/* Top 3-Zone Bar */}
      <header className="bg-[#2b2f36] border-b border-gray-800 h-16 px-3 sm:px-4 lg:px-6 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30 no-print">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden p-2 rounded-lg text-gray-300 hover:bg-[#1c1f24] hover:text-white"
            aria-label={mobileMenuOpen ? 'Minimize main menu' : 'Open main menu'}
            title={mobileMenuOpen ? 'Minimize main menu' : 'Open main menu'}
          >
            {mobileMenuOpen ? <PanelLeftClose className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => setDesktopMenuCollapsed((collapsed) => !collapsed)}
            title={desktopMenuCollapsed ? 'Open main menu' : 'Minimize main menu'}
            aria-label={desktopMenuCollapsed ? 'Open main menu' : 'Minimize main menu'}
            className="hidden lg:block p-1.5 rounded-lg text-gray-400 hover:text-white hover:bg-gray-800 transition shrink-0"
          >
            {desktopMenuCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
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
            className="px-2.5 py-1.5 text-xs font-semibold text-gray-100 bg-[#1c1f24] border border-gray-700 rounded-xl max-w-[130px] sm:max-w-[220px] truncate focus:border-[#f5a623] focus:outline-none"
          >
            {orgList.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={refreshAll}
            disabled={loadingOrgData}
            title="Refresh Ledger"
            className="hidden sm:block p-2 text-gray-400 hover:text-white hover:bg-[#1c1f24] rounded-xl transition"
          >
            <RefreshCw className={`w-4 h-4 ${loadingOrgData ? 'animate-spin text-[#f5a623]' : ''}`} />
          </button>

          {!driveConnected ? (
            <button
              type="button"
              onClick={() => handleGoogleSignIn(true)}
              className="hidden md:inline-flex px-3 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 rounded-xl whitespace-nowrap shrink-0 transition"
            >
              Connect Drive & Gmail
            </button>
          ) : (
            <span className="hidden md:inline-block text-xs text-emerald-400 font-medium whitespace-nowrap">
              Drive & Gmail Connected
            </span>
          )}

          <div ref={accountMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((open) => !open)}
              title="Account menu"
              aria-label="Open account menu"
              aria-expanded={accountMenuOpen}
              aria-controls="account-menu"
              className="flex h-9 w-9 items-center justify-center rounded-full border border-gray-600 bg-[#1c1f24] text-sm font-bold text-white transition hover:border-[#f5a623] hover:bg-gray-800"
            >
              {accountInitial}
            </button>
            {accountMenuOpen && (
              <div
                id="account-menu"
                className="absolute right-0 top-full z-50 mt-2 w-52 overflow-hidden rounded-xl border border-gray-700 bg-[#202328] py-1 shadow-xl"
              >
                <div className="border-b border-gray-700 px-3 py-2">
                  <div className="truncate text-xs font-semibold text-white">
                    {dbUser?.displayName || 'MyBUK Account'}
                  </div>
                  {dbUser?.email && (
                    <div className="mt-0.5 truncate text-[11px] text-gray-400">
                      {dbUser.email}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => navigateTo('settings')}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
                >
                  <Settings className="h-4 w-4 text-gray-400" />
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
                >
                  <DoorOpen className="h-4 w-4 text-gray-400" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 min-w-0">
        {/* Sidebar Navigation */}
        <aside
          className={`${
            mobileMenuOpen ? 'fixed inset-y-16 left-0 z-40 block' : 'hidden'
          } ${desktopMenuCollapsed ? 'lg:hidden' : 'lg:block'} w-64 shrink-0 bg-[#2b2f36] border-r border-gray-800 overflow-y-auto p-4 space-y-5 no-print`}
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
          <div className="rounded-xl border border-gray-700/80 bg-[#272a30] px-3 py-3">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
              Active business
            </div>
            <div className="mt-1 truncate text-xs font-semibold text-gray-100">{activeOrg.name}</div>
            <div className="mt-1 text-[11px] text-gray-400">
              {activeOrg.currency} <span className="mx-1 text-gray-600">·</span>
              <span className="capitalize">{activeOrg.accountingBasis} basis</span>
            </div>
          </div>
        </aside>

        {/* Main Workspace Canvas */}
        <main
          ref={mainScrollRef}
          className={`flex-1 min-w-0 max-w-[1440px] w-full mx-auto ${
            activeNav === 'ai' ? 'min-h-0 overflow-hidden p-3 lg:p-4' : 'p-5 lg:p-8 overflow-y-auto'
          }`}
        >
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
              onJournalPosted={refreshAll}
              screenContext={aiScreenContext}
              startWithNewChat={startContextualAiChat}
              layout="page"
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
              tab={reportTab}
              onTabChange={setReportTab}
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
            />
          )}
        </main>
      </div>

      {contextualAiOpen && activeNav !== 'ai' && (
        <aside
          role="dialog"
          aria-label={`Ask Jasper about ${activeModuleLabel}`}
          className="fixed bottom-5 right-5 z-50 w-[min(92vw,420px)]"
        >
          <AiAccountantView
            org={activeOrg}
            onJournalPosted={refreshAll}
            screenContext={aiScreenContext}
            startWithNewChat={startContextualAiChat}
            layout="popup"
            onClose={closeContextualAi}
          />
        </aside>
      )}

      {activeNav !== 'ai' && !contextualAiOpen && (
        <button
          type="button"
          onClick={() => {
            setStartContextualAiChat(true);
            setContextualAiOpen(true);
          }}
          title={`Ask Jasper about ${activeModuleLabel}`}
          aria-label={`Ask Jasper about ${activeModuleLabel}`}
          className="fixed bottom-5 right-5 z-20 inline-flex items-center gap-2 rounded-full border border-[#f5a623]/40 bg-[#f5a623] px-4 py-3 text-xs font-bold text-gray-950 shadow-xl shadow-black/30 transition hover:bg-[#ffb638]"
        >
          <BrainCircuit className="h-4 w-4" />
          Ask Jasper
        </button>
      )}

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
