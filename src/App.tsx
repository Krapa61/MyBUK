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
  Briefcase,
  ChevronDown,
  ChevronRight,
  Bell,
  User,
} from 'lucide-react';
import {
  getLinkedProviders,
  getWorkspaceAccessToken,
  getWorkspaceDriveLabel,
  getWorkspaceMailLabel,
  getWorkspaceProvider,
  initFirebaseAuth,
  signInWithWorkspaceProvider,
  signOutMyBuk,
  unlinkWorkspaceProvider,
  type WorkspaceProvider,
} from './lib/firebase';
import {
  autoMapClientDriveWorkspace,
  clearDriveFolderCache,
  listInboxEmails,
  sendWorkspaceEmail,
  syncMyBukGoogleTasks,
  syncDriveIndustryStructure,
  type InboxEmailMessage,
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
  type BusinessTask,
  type ComplianceItem,
} from './services/mybukApi';
import { computeBusinessManagerPulse } from './lib/businessManagerPure';
import { ClaudiaRingMark } from './components/Formatters';
import {
  EmailReaderModal,
  MessengerInboxControl,
  NewEmailNotificationToast,
} from './components/InboxMessenger';
import { SignInScreen, BusinessOnboardingForm } from './components/OnboardingAuthScreen';
import { DashboardView, AiAccountantView, type NavSection } from './components/DashboardAndAiView';
import { BusinessManagerView } from './components/BusinessManagerView';
import { BusinessValuationView } from './components/BusinessValuationView';
import { BusinessPerformanceView, BusinessScenariosView } from './components/BusinessAdvisoryViews';
import {
  AccountDrillDownModal,
  TrialBalanceView,
  JournalsAndLedgerView,
  ChartOfAccountsView,
} from './components/AccountingCoreViews';
import { ContactsView } from './components/OperationsViews';
import { SalesInvoicingView } from './components/SalesInvoicingView';
import { PurchasesInvoicingView } from './components/PurchasesInvoicingView';
import { BankingXeroView } from './components/BankingXeroView';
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
  ProfileView,
  SettingsAndAuditView,
} from './components/ReportsAndDriveViews';

function isNetworkOrWorkspaceSessionError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const text = error instanceof Error
    ? `${error.message}\n${code}`
    : `${code}\n${String(error || '')}`;
  const normalized = text.toLowerCase();
  return (
    normalized.includes('offline') ||
    normalized.includes('network-request-failed') ||
    normalized.includes('network error') ||
    normalized.includes('failed to fetch') ||
    normalized.includes('could not reach') ||
    normalized.includes('unavailable') ||
    normalized.includes('auth/user-token-expired') ||
    normalized.includes('invalid_grant') ||
    normalized.includes('401') ||
    normalized.includes('403') ||
    normalized.includes('session expired') ||
    normalized.includes('authorization is required')
  );
}

const NAV_GROUPS: Array<{
  heading: string;
  items: Array<{ id: NavSection; label: string; icon: React.ComponentType<{ className?: string }> }>;
}> = [
  {
    heading: 'Workspace',
    items: [
      { id: 'dashboard', label: 'Business Overview', icon: LayoutDashboard },
      { id: 'manager', label: 'Business Manager', icon: Briefcase },
      { id: 'ai', label: 'Jasper AI', icon: BrainCircuit },
      { id: 'documents', label: 'File Manager', icon: FolderSync },
    ],
  },
  {
    heading: 'Operations & Team',
    items: [
      { id: 'contacts', label: 'Clients & Vendors', icon: Users },
      { id: 'inventory', label: 'Inventory & Stock', icon: Package },
      { id: 'payroll', label: 'Team & Payroll', icon: Wallet },
    ],
  },
  {
    heading: 'Advisory & Planning',
    items: [
      { id: 'performance', label: 'Business Performance', icon: BarChart3 },
      { id: 'valuation', label: 'My Business Valuation', icon: TrendingUp },
      { id: 'scenarios', label: 'What-If Scenarios', icon: BrainCircuit },
      { id: 'budgets', label: 'Plans & Budgets', icon: TrendingUp },
    ],
  },
  {
    heading: 'Sales, Billing & Banking',
    items: [
      { id: 'sales', label: 'Quotes & Billing', icon: FileText },
      { id: 'purchases', label: 'Purchasing & Expenses', icon: Receipt },
      { id: 'banking', label: 'Bank & Cash', icon: Landmark },
      { id: 'assets', label: 'Property & Equipment', icon: HardDrive },
      { id: 'liabilities', label: 'Loans & Credit', icon: CreditCard },
    ],
  },
  {
    heading: 'Ledger, Tax & Company',
    items: [
      { id: 'taxation', label: 'Compliance & Tax', icon: Percent },
      { id: 'reports', label: 'Financial Reports', icon: BarChart3 },
      { id: 'trial_balance', label: 'Trial Balance', icon: Scale },
      { id: 'journals', label: 'General Ledger', icon: BookOpen },
      { id: 'coa', label: 'Account Categories', icon: ListTree },
      { id: 'profile', label: 'Profile', icon: User },
      { id: 'settings', label: 'Company & Team', icon: Settings },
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
  const [signInBusyProvider, setSignInBusyProvider] = useState<WorkspaceProvider | null>(null);
  const [authError, setAuthError] = useState('');
  const [profileLoadFailed, setProfileLoadFailed] = useState(false);

  const [dbUser, setDbUser] = useState<MyBukUser | null>(null);
  const [plans, setPlans] = useState<Record<string, SubscriptionPlan>>({});
  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [activeOrgId, setActiveOrgId] = useState<number | null>(null);

  const [activeNav, setActiveNav] = useState<NavSection>(getInitialNav);
  const [navHistory, setNavHistory] = useState<NavSection[]>([]);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const inboxMenuRef = useRef<HTMLDivElement | null>(null);
  const notificationMenuRef = useRef<HTMLDivElement | null>(null);
  const desktopSidebarRef = useRef<HTMLElement | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [inboxPopoverOpen, setInboxPopoverOpen] = useState(false);
  const [notificationPopoverOpen, setNotificationPopoverOpen] = useState(false);
  const [syncingGoogleTasks, setSyncingGoogleTasks] = useState(false);
  const [notificationSyncMessage, setNotificationSyncMessage] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [desktopMenuCollapsed, setDesktopMenuCollapsed] = useState(false);
  const [collapsedNavGroups, setCollapsedNavGroups] = useState<Record<string, boolean>>(() => {
    const initialNav = getInitialNav();
    return Object.fromEntries(
      NAV_GROUPS.map((group) => [
        group.heading,
        group.heading !== 'Workspace' && !group.items.some((item) => item.id === initialNav),
      ])
    );
  });
  const [startDate, setStartDate] = useState(`${currentYear}-01-01`);
  const [endDate, setEndDate] = useState(`${currentYear}-12-31`);
  const [reportTab, setReportTab] = useState<FinancialReportTab>('pnl');
  const [startContextualAiChat, setStartContextualAiChat] = useState(false);
  const [contextualAiOpen, setContextualAiOpen] = useState(false);
  const [drillDownAccountId, setDrillDownAccountId] = useState<number | null>(null);
  const [inboxEmails, setInboxEmails] = useState<InboxEmailMessage[]>([]);
  const [syncingInbox, setSyncingInbox] = useState(false);
  const [inboxError, setInboxError] = useState('');
  const [readingEmail, setReadingEmail] = useState<InboxEmailMessage | null>(null);
  const [openedEmailIds, setOpenedEmailIds] = useState<Record<string, boolean>>({});
  const [newEmailToast, setNewEmailToast] = useState<InboxEmailMessage | null>(null);
  const knownEmailIdsRef = useRef<Set<string>>(new Set());
  const hasInitialInboxSyncRef = useRef(false);
  const [draftEmailTrigger, setDraftEmailTrigger] = useState<{
    email: InboxEmailMessage;
    seq: number;
  } | null>(null);

  const [loadingOrgData, setLoadingOrgData] = useState(false);
  const workspaceRequestRef = useRef(0);
  const [loadedWorkspaceOrgId, setLoadedWorkspaceOrgId] = useState<number | null>(null);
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
  const [businessTasks, setBusinessTasks] = useState<BusinessTask[]>([]);
  const [complianceItems, setComplianceItems] = useState<ComplianceItem[]>([]);
  const [budgets, setBudgets] = useState<any[]>([]);

  const orgList = Array.isArray(organizations) ? organizations : [];
  const activeOrg = orgList.find((o) => o.id === activeOrgId) || orgList[0] || null;
  const accountInitial =
    String(dbUser?.displayName || dbUser?.email || 'U').trim().charAt(0).toUpperCase() || 'U';

  const handleOrgUpdated = (upd: Organization) => {
    setOrganizations((prev) => prev.map((o) => (o.id === upd.id ? { ...o, ...upd } : o)));
  };

  const currentUidRef = useRef<string | null>(null);

  const resetAllAccountAndOrgState = () => {
    workspaceRequestRef.current += 1;
    clearDriveFolderCache();
    setProfileLoadFailed(false);
    setDbUser(null);
    setOrganizations([]);
    setActiveOrgId(null);
    setLoadedWorkspaceOrgId(null);
    setWorkspaceError('');
    setLoadingOrgData(false);
    setAccounts([]);
    setStatements(null);
    setArAgeing(null);
    setApAgeing(null);
    setPeriods([]);
    setJournals([]);
    setContacts([]);
    setInvoices([]);
    setBankAccounts([]);
    setBankTransactions([]);
    setEmployees([]);
    setPayrollRuns([]);
    setAssets([]);
    setLiabilities([]);
    setInventoryItems([]);
    setInventoryMovements([]);
    setTaxConfigs([]);
    setTaxFilings([]);
    setTaxLive(null);
    setDocuments([]);
    setBusinessTasks([]);
    setComplianceItems([]);
    setBudgets([]);
    setDriveConnected(false);
    setAutoDriveRootId('');
    setAutoDriveAiId('');
    setAutoDriveEmail('');
    setInboxEmails([]);
    setInboxError('');
    setReadingEmail(null);
    setOpenedEmailIds({});
    setNewEmailToast(null);
    knownEmailIdsRef.current.clear();
    hasInitialInboxSyncRef.current = false;
    setDraftEmailTrigger(null);
    setContextualAiOpen(false);
    setStartContextualAiChat(false);
    setDrillDownAccountId(null);
  };

  useEffect(() => {
    mybukApi
      .getPlans()
      .then((res) => setPlans(res?.plans && typeof res.plans === 'object' ? res.plans : {}))
      .catch(() => {});

    const unsub = initFirebaseAuth(async (user, idToken, wsToken, redirectError) => {
      if (redirectError) {
        setAuthError(redirectError.message || 'Authentication failed.');
      }
      const initialToken = wsToken || getWorkspaceAccessToken();
      if (!user || !idToken) {
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthReady(true);
        return;
      }
      if (!initialToken) {
        await signOutMyBuk();
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('Your Gmail or Outlook account is not mapped to this MyBUK session. Sign in again to map your account.');
        setAuthReady(true);
        return;
      }

      const uid = user.uid;
      if (currentUidRef.current !== uid) {
        if (currentUidRef.current !== null) {
          setActiveNav('dashboard');
          setNavHistory([]);
        }
        resetAllAccountAndOrgState();
        currentUidRef.current = uid;
      }
      setDriveConnected(Boolean(initialToken));

      try {
        const me = await mybukApi.getMe();
        if (currentUidRef.current !== uid) return;
        const nextOrgs = (Array.isArray(me?.organizations) ? me.organizations : []).map((org) => ({
          ...org,
          tinNumber: String(org.tinNumber || '').trim(),
        }));
        const registeredEmail = String(me?.user?.email || '').trim().toLowerCase();
        const hasMappedEmailMismatch = nextOrgs.some((org) =>
          String(org.driveConnectedEmail || '').trim() &&
          String(org.driveConnectedEmail).trim().toLowerCase() !== registeredEmail
        );
        if (registeredEmail && hasMappedEmailMismatch) {
          await signOutMyBuk();
          currentUidRef.current = null;
          setSignedInUid(null);
          resetAllAccountAndOrgState();
          setAuthError('Your Gmail or Outlook account is not mapped to this MyBUK workspace. Sign in again to map the correct account.');
          setAuthReady(true);
          return;
        }
        setProfileLoadFailed(false);
        setAuthError('');
        setDbUser(me?.user || null);
        setOrganizations(nextOrgs);
        setActiveOrgId((prev) =>
          prev && nextOrgs.some((o) => o.id === prev)
            ? prev
            : nextOrgs[0]?.id ?? null
        );
        setSignedInUid(uid);
      } catch (err: any) {
        if (currentUidRef.current !== uid) return;
        if (isNetworkOrWorkspaceSessionError(err)) {
          await signOutMyBuk();
          currentUidRef.current = null;
          setSignedInUid(null);
          resetAllAccountAndOrgState();
          setAuthError('Your account session ended because the connection was lost. Sign in again to map your account.');
          setAuthReady(true);
          return;
        }
        setProfileLoadFailed(true);
        setAuthError(formatWorkspaceAuthError(err));
        setSignedInUid(uid);
      } finally {
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;

      if (
        !desktopMenuCollapsed &&
        desktopSidebarRef.current &&
        !desktopSidebarRef.current.contains(event.target)
      ) {
        setDesktopMenuCollapsed(true);
      }
      if (
        mobileMenuOpen &&
        desktopSidebarRef.current &&
        !desktopSidebarRef.current.contains(event.target)
      ) {
        setMobileMenuOpen(false);
      }
      if (
        accountMenuOpen &&
        !accountMenuRef.current?.contains(event.target)
      ) {
        setAccountMenuOpen(false);
      }
      if (
        inboxPopoverOpen &&
        !inboxMenuRef.current?.contains(event.target)
      ) {
        setInboxPopoverOpen(false);
      }
      if (
        notificationPopoverOpen &&
        !notificationMenuRef.current?.contains(event.target)
      ) {
        setNotificationPopoverOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setAccountMenuOpen(false);
        setInboxPopoverOpen(false);
        setNotificationPopoverOpen(false);
        setMobileMenuOpen(false);
        setDesktopMenuCollapsed(true);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [accountMenuOpen, inboxPopoverOpen, notificationPopoverOpen, mobileMenuOpen, desktopMenuCollapsed]);

  useEffect(() => {
    const canvas = mainScrollRef.current;
    if (!canvas) return;

    const handleCanvasPointerDown = () => {
      if (!desktopMenuCollapsed) {
        setDesktopMenuCollapsed(true);
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };

    canvas.addEventListener('pointerdown', handleCanvasPointerDown);
    return () => canvas.removeEventListener('pointerdown', handleCanvasPointerDown);
  }, [desktopMenuCollapsed, mobileMenuOpen, activeNav]);

  useEffect(() => {
    if (!newEmailToast) return;
    const timer = window.setTimeout(() => {
      setNewEmailToast((current) => (current?.id === newEmailToast.id ? null : current));
    }, 10000);
    return () => window.clearTimeout(timer);
  }, [newEmailToast]);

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
      const targetGroup = NAV_GROUPS.find((group) => group.items.some((item) => item.id === nextNav));
      if (targetGroup) {
        setCollapsedNavGroups((prev) =>
          prev[targetGroup.heading] ? { ...prev, [targetGroup.heading]: false } : prev
        );
      }
      setNavHistory((prev) => prev.slice(0, -1));
      setMobileMenuOpen(false);
      mainScrollRef.current?.scrollTo({ top: 0 });
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [drillDownAccountId]);

  const loadOrganizationWorkspace = async (orgId: number, sDate = startDate, eDate = endDate) => {
    const requestId = ++workspaceRequestRef.current;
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
        taskRes,
        compRes,
        budRes,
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
        mybukApi.getBusinessTasks(orgId).catch(() => ({ tasks: [] as BusinessTask[] })),
        mybukApi.getComplianceItems(orgId).catch(() => ({ items: [] as ComplianceItem[] })),
        mybukApi.getBudgets(orgId, currentYear).catch(() => ({ budgets: [] as any[] })),
      ]);

      if (requestId !== workspaceRequestRef.current) return;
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
      setBusinessTasks(Array.isArray(taskRes?.tasks) ? taskRes.tasks : []);
      setComplianceItems(Array.isArray(compRes?.items) ? compRes.items : []);
      setBudgets(Array.isArray(budRes?.budgets) ? budRes.budgets : []);
      setLoadedWorkspaceOrgId(orgId);
    } catch (err: any) {
      if (requestId !== workspaceRequestRef.current) return;
      if (isNetworkOrWorkspaceSessionError(err)) {
        await signOutMyBuk();
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('Your account session ended because the connection was lost. Sign in again to map your account.');
        setAuthReady(true);
        return;
      }
      setWorkspaceError(err?.message || 'Failed to load financial workspace.');
    } finally {
      if (requestId === workspaceRequestRef.current) setLoadingOrgData(false);
    }
  };

  useEffect(() => {
    if (activeOrg?.id) {
      void loadOrganizationWorkspace(activeOrg.id, startDate, endDate);
    }
  }, [activeOrg?.id, startDate, endDate]);

  useEffect(() => {
    if (!activeOrg?.id || !signedInUid) return;
    const effectUid = currentUidRef.current;
    if (!effectUid || effectUid !== signedInUid) return;

    if (activeOrg.driveRootFolderId && !autoDriveRootId) {
      setAutoDriveRootId(activeOrg.driveRootFolderId);
    }
    if (activeOrg.driveAiFolderId && !autoDriveAiId) {
      setAutoDriveAiId(activeOrg.driveAiFolderId);
    }
    if (activeOrg.driveConnectedEmail && !autoDriveEmail) {
      setAutoDriveEmail(activeOrg.driveConnectedEmail);
    }

    const token = getWorkspaceAccessToken();
    if (!token && !autoDriveRootId && !autoDriveAiId) return;

    if (token) {
      const provider = getWorkspaceProvider();
      void autoMapClientDriveWorkspace({
        accessToken: token,
        provider,
        org: activeOrg,
        userEmail: dbUser?.email || autoDriveEmail || undefined,
        existingRootId: activeOrg.driveRootFolderId || autoDriveRootId || undefined,
        existingAiFolderId: activeOrg.driveAiFolderId || autoDriveAiId || undefined,
      })
        .then((mapped) => {
          if (currentUidRef.current !== effectUid) return;
          setAutoDriveRootId(mapped.rootFolderId);
          setAutoDriveAiId(mapped.aiFolderId);
          if (mapped.mailboxEmail) setAutoDriveEmail(mapped.mailboxEmail);
          if (mapped.updatedOrg) {
            handleOrgUpdated(mapped.updatedOrg);
          }
        })
        .catch((err: unknown) => {
          if (currentUidRef.current !== effectUid) return;
          if (isNetworkOrWorkspaceSessionError(err)) {
            void handleSignOut().finally(() => {
              setAuthError('Your account session ended because Google/Outlook access was lost. Sign in again to map your account.');
            });
            return;
          }
          void syncDriveIndustryStructure({
            org: activeOrg,
            folderNames: [...new Set(
              getIndustryProfiles(activeOrg.industries, activeOrg.industry)
                .flatMap((profile) => profile.driveFolders)
            )],
            existingRootId: activeOrg.driveRootFolderId || autoDriveRootId || undefined,
            onRootSynced: (rootFolderId, updatedOrg) => {
              if (currentUidRef.current !== effectUid) return;
              setAutoDriveRootId(rootFolderId);
              if (updatedOrg) handleOrgUpdated(updatedOrg);
            },
          });
        });
    } else if (
      (!activeOrg.driveRootFolderId && autoDriveRootId) ||
      (!activeOrg.driveAiFolderId && autoDriveAiId)
    ) {
      void mybukApi
        .updateOrgSettings(activeOrg.id, {
          ...(autoDriveRootId && !activeOrg.driveRootFolderId ? { driveRootFolderId: autoDriveRootId } : {}),
          ...(autoDriveAiId && !activeOrg.driveAiFolderId ? { driveAiFolderId: autoDriveAiId } : {}),
          ...(autoDriveEmail ? { driveConnectedEmail: autoDriveEmail } : {}),
        })
        .then((r) => {
          if (currentUidRef.current !== effectUid) return;
          handleOrgUpdated({ ...activeOrg, ...r.organization });
        })
        .catch(() => {});
    }
  }, [signedInUid, activeOrg?.id, activeOrg?.name, activeOrg?.industry, activeOrg?.industries, activeOrg?.driveRootFolderId, activeOrg?.driveAiFolderId, driveConnected, autoDriveRootId, autoDriveAiId]);

  const syncAppInbox = async (silent = false): Promise<InboxEmailMessage[] | null> => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setInboxEmails([]);
      return null;
    }
    if (!silent) {
      setSyncingInbox(true);
    }
    setInboxError('');
    try {
      const msgs = await listInboxEmails({
        accessToken: token,
        maxResults: 12,
      });
      if (hasInitialInboxSyncRef.current) {
        const newlyArrived = msgs.find(
          (m) => m.isUnread && !knownEmailIdsRef.current.has(m.id) && !openedEmailIds[m.id]
        );
        if (newlyArrived) {
          setNewEmailToast(newlyArrived);
        }
      } else {
        const recentThresholdMs = Date.now() - 10 * 60 * 1000;
        const freshUnread = msgs.find((m) => {
          if (!m.isUnread || openedEmailIds[m.id]) return false;
          const receivedMs = m.receivedAt ? new Date(m.receivedAt).getTime() : 0;
          return receivedMs >= recentThresholdMs;
        });
        if (freshUnread) {
          setNewEmailToast(freshUnread);
        }
        hasInitialInboxSyncRef.current = true;
      }
      for (const m of msgs) {
        knownEmailIdsRef.current.add(m.id);
      }
      setInboxEmails(msgs);
      return msgs;
    } catch (err: any) {
      if (isNetworkOrWorkspaceSessionError(err)) {
        void handleSignOut();
        setAuthError('Your account session ended because Gmail/Outlook access was lost. Sign in again to map your account.');
        return null;
      }
      setInboxError(err?.message || 'Could not read inbox emails.');
      return null;
    } finally {
      if (!silent) {
        setSyncingInbox(false);
      }
    }
  };

  useEffect(() => {
    if (!activeOrg?.id || !getWorkspaceAccessToken()) {
      if (!getWorkspaceAccessToken()) {
        setInboxEmails([]);
        setInboxError('');
      }
      return;
    }
    void syncAppInbox();
    const timer = window.setInterval(() => {
      void syncAppInbox(true);
    }, 20000);
    return () => window.clearInterval(timer);
  }, [activeOrg?.id, driveConnected]);

  const formatWorkspaceAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    if (raw.trim().startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as { error?: string };
        const inner = String(parsed?.error || '').toLowerCase();
        if (inner.includes('offline') || inner.includes('unavailable')) {
          return 'Could not connect to your MyBUK cloud workspace. Check your internet connection and click Retry Connection.';
        }
        if (inner.includes('permission') || inner.includes('insufficient')) {
          return 'Your account does not have permission to access this workspace yet. Try signing out and back in.';
        }
        if (parsed?.error) return parsed.error;
      } catch {
        // Fall through
      }
    }
    return raw || 'Failed to load user workspace.';
  };

  const loadCurrentUser = async (expectedUid?: string): Promise<Organization[]> => {
    const targetUid = expectedUid ?? currentUidRef.current;
    setAuthError('');
    try {
      const me = await mybukApi.getMe();
      if (targetUid && currentUidRef.current !== targetUid) return [];
      const registeredEmail = String(me?.user?.email || '').trim().toLowerCase();
      const nextOrgs = (Array.isArray(me?.organizations) ? me.organizations : []).map((org) => ({
        ...org,
        tinNumber: String(org.tinNumber || '').trim(),
        ...(org.driveConnectedEmail
          ? {}
          : registeredEmail
            ? { driveConnectedEmail: registeredEmail }
            : {}),
      }));
      setProfileLoadFailed(false);
      setDbUser(me?.user || null);
      if (registeredEmail) {
        setAutoDriveEmail((current) => current || registeredEmail);
      }
      setOrganizations(nextOrgs);
      setActiveOrgId((prev) =>
        prev && nextOrgs.some((o) => o.id === prev)
          ? prev
          : nextOrgs[0]?.id ?? null
      );
      return nextOrgs;
    } catch (err: any) {
      if (targetUid && currentUidRef.current !== targetUid) return [];
      if (isNetworkOrWorkspaceSessionError(err)) {
        await signOutMyBuk();
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('Your account session ended because the connection was lost. Sign in again to map your account.');
        setAuthReady(true);
        return [];
      }
      setProfileLoadFailed(true);
      setAuthError(formatWorkspaceAuthError(err));
      return [];
    }
  };

  const handleWorkspaceSignIn = async (
    provider: WorkspaceProvider = getWorkspaceProvider(),
    forceConsent = false,
    basicMicrosoftOnly = false,
    linkPending = false
  ) => {
    if (signInBusyProvider) return;
    setSignInBusyProvider(provider);
    setAuthError('');
    try {
      const res = await signInWithWorkspaceProvider(provider, forceConsent, {
        basicProfileOnly: basicMicrosoftOnly,
        linkPending,
      });
      if (!res) return;
      const uid = res.user.uid;
      const uidChanged = currentUidRef.current !== uid;
      if (uidChanged) {
        if (currentUidRef.current !== null) {
          setActiveNav('dashboard');
          setNavHistory([]);
        }
        resetAllAccountAndOrgState();
        currentUidRef.current = uid;
      }
      const loadedOrgs = await loadCurrentUser(uid);
      if (currentUidRef.current !== uid) return;
      const signedInEmail =
        res.user.email ||
        res.user.providerData?.find((p) => p?.email)?.email ||
        '';
      const normalizedSignedInEmail = signedInEmail.trim().toLowerCase();
      const mappedMismatch = loadedOrgs.some((org) =>
        String(org.driveConnectedEmail || '').trim() &&
        String(org.driveConnectedEmail).trim().toLowerCase() !== normalizedSignedInEmail
      );
      if (normalizedSignedInEmail && mappedMismatch) {
        await signOutMyBuk();
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('The signed-in Gmail or Outlook account does not match this MyBUK workspace. Sign in with the mapped account.');
        setAuthReady(true);
        return;
      }
      setSignedInUid(uid);
      const targetOrg =
        (!uidChanged && loadedOrgs.find((o) => o.id === activeOrgId)) ||
        loadedOrgs[0] ||
        null;
      const token = res.workspaceAccessToken;
      setDriveConnected(Boolean(token));
      if (token) {
        try {
          const mapped = await autoMapClientDriveWorkspace({
            accessToken: token,
            provider: res.provider,
            org: targetOrg,
            userEmail: signedInEmail || undefined,
            existingRootId: targetOrg?.driveRootFolderId || undefined,
            existingAiFolderId: targetOrg?.driveAiFolderId || undefined,
          });
          if (currentUidRef.current !== uid) return;
          setAutoDriveRootId(mapped.rootFolderId);
          setAutoDriveAiId(mapped.aiFolderId);
          setAutoDriveEmail(signedInEmail || mapped.mailboxEmail || '');
          if (mapped.updatedOrg) {
            handleOrgUpdated(mapped.updatedOrg);
          }
        } catch {
          // Non-blocking: Drive mapping can also be re-synced inside File Manager
        }
      }
    } catch (err: any) {
      if (isNetworkOrWorkspaceSessionError(err)) {
        await signOutMyBuk();
        currentUidRef.current = null;
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('Your account session ended because the connection was lost. Sign in again to map your account.');
        setAuthReady(true);
        return;
      }
      setAuthError(
        err?.message ||
          (provider === 'microsoft'
            ? 'Outlook / Microsoft sign-in was cancelled or failed.'
            : 'Google sign-in was cancelled or failed.')
      );
    } finally {
      setSignInBusyProvider(null);
    }
  };

  const handleSignOut = async () => {
    setAccountMenuOpen(false);
    setInboxPopoverOpen(false);
    currentUidRef.current = null;
    await signOutMyBuk();
    setSignedInUid(null);
    setActiveNav('dashboard');
    setNavHistory([]);
    resetAllAccountAndOrgState();
    setAuthError('');
  };

  const handleUnlinkProviderAndSignOut = async (providerToUnlink: WorkspaceProvider) => {
    try {
      await unlinkWorkspaceProvider(providerToUnlink);
    } catch {
      // Ignore if already unlinked
    }
    await handleSignOut();
  };

  useEffect(() => {
    if (!signedInUid) return;
    const handleOffline = () => {
      void handleSignOut().finally(() => {
        setAuthError('Your account session ended because the internet connection was lost. Sign in again to map your account.');
      });
    };
    if (!navigator.onLine) {
      handleOffline();
    }
    window.addEventListener('offline', handleOffline);
    return () => window.removeEventListener('offline', handleOffline);
  }, [signedInUid]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#22252a] flex flex-col items-center justify-center gap-3 text-sm text-gray-300">
        <ClaudiaRingMark size={40} />
        <span>Initializing My Workspace...</span>
      </div>
    );
  }

  if (!signedInUid) {
    return (
      <SignInScreen
        onSignIn={(provider, options) =>
          handleWorkspaceSignIn(
            provider,
            Boolean(options?.forceConsent),
            Boolean(options?.basicProfileOnly),
            Boolean(options?.linkPending)
          )
        }
        busyProvider={signInBusyProvider}
        error={authError}
      />
    );
  }

  if (!activeOrg) {
    return (
      <div key={signedInUid} className="min-h-screen bg-[#22252a] text-gray-100 flex flex-col">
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
          {profileLoadFailed ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="font-display text-xl font-semibold text-white">
                  Unable to reach your workspace
                </h2>
                <p className="text-sm text-gray-300">
                  {authError || 'Could not connect to your MyBUK cloud workspace right now.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void loadCurrentUser()}
                  className="px-4 py-2 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 text-xs font-bold rounded-xl whitespace-nowrap transition"
                >
                  Retry Connection
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-4 py-2 bg-[#1c1f24] border border-gray-700 hover:border-gray-500 text-gray-200 text-xs font-medium rounded-xl whitespace-nowrap transition"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : (
            <>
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
                  setProfileLoadFailed(false);
                  setOrganizations([created]);
                  setActiveOrgId(created.id);
                }}
              />
            </>
          )}
        </main>
      </div>
    );
  }

  const refreshAll = () => void loadOrganizationWorkspace(activeOrg.id, startDate, endDate);
  const handleProfileRefresh = async () => {
    if (loadingOrgData || signInBusyProvider) return;
    let token = getWorkspaceAccessToken();
    if (!token) {
      const provider = getWorkspaceProvider();
      await handleWorkspaceSignIn(provider, true);
      token = getWorkspaceAccessToken();
    }
    if (token) {
      setDriveConnected(true);
      setInboxError('');
      const provider = getWorkspaceProvider();
      try {
        const mapped = await autoMapClientDriveWorkspace({
          accessToken: token,
          provider,
          org: activeOrg,
          userEmail: dbUser?.email || autoDriveEmail || activeOrg.driveConnectedEmail || undefined,
          existingRootId: activeOrg.driveRootFolderId || autoDriveRootId || undefined,
          existingAiFolderId: activeOrg.driveAiFolderId || autoDriveAiId || undefined,
        });
        setAutoDriveRootId(mapped.rootFolderId);
        setAutoDriveAiId(mapped.aiFolderId);
        if (mapped.mailboxEmail) setAutoDriveEmail(mapped.mailboxEmail);
        if (mapped.updatedOrg) handleOrgUpdated(mapped.updatedOrg);
      } catch {
        setWorkspaceError('Workspace refreshed, but the file manager folder mapping needs to be retried.');
      }
      await syncAppInbox();
      if (provider === 'google') {
        await handleSyncGoogleTasks();
      }
    }
    refreshAll();
  };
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
    setDesktopMenuCollapsed(true);
    if (tab === 'ai') {
      closeContextualAi();
    } else if (!contextualAiOpen) {
      setStartContextualAiChat(false);
    }
    if (tab !== activeNav) {
      setNavHistory((prev) => [...prev.slice(-19), activeNav]);
      setActiveNav(tab);
      const targetGroup = NAV_GROUPS.find((g) => g.items.some((item) => item.id === tab));
      if (targetGroup) {
        setCollapsedNavGroups((prev) =>
          prev[targetGroup.heading] ? { ...prev, [targetGroup.heading]: false } : prev
        );
      }
      try {
        window.history.pushState({ nav: tab }, '', `#${tab}`);
      } catch {
        // Ignore history restrictions in sandboxed environments
      }
    }
    setMobileMenuOpen(false);
    mainScrollRef.current?.scrollTo({ top: 0 });
  };

  const managerPulse = computeBusinessManagerPulse({
    tasks: businessTasks,
    complianceItems,
    arAgeing,
    apAgeing,
    bankTransactions,
    inventoryItems,
    journals,
    employees,
    payrollRuns,
    contacts,
    taxFilings,
    budgets,
    statements,
  });

  const todayIso = new Date().toISOString().slice(0, 10);
  const notificationItems = [
    ...complianceItems
      .filter((item) => item.status !== 'completed')
      .map((item) => ({
        id: `compliance-${item.id}`,
        title: item.title,
        detail: `${item.authority || 'Compliance'} · due ${String(item.dueDate).slice(0, 10)}`,
        dueDate: String(item.dueDate).slice(0, 10),
        module: 'manager',
        tone: String(item.dueDate).slice(0, 10) < todayIso ? 'urgent' : 'warning',
      })),
    ...businessTasks
      .filter((task) => task.status !== 'done')
      .filter((task) => Boolean(task.dueDate))
      .map((task) => ({
        id: `task-${task.id}`,
        title: task.title,
        detail: `${task.category} · due ${String(task.dueDate).slice(0, 10)}`,
        dueDate: String(task.dueDate).slice(0, 10),
        module: task.linkedModule || 'manager',
        tone: String(task.dueDate).slice(0, 10) < todayIso ? 'urgent' : 'warning',
      })),
    ...taxFilings
      .filter((filing) => {
        if (filing.status === 'submitted' || String(filing.taxType || '').toLowerCase() === 'ipa') return false;
        const dueTime = new Date(`${String(filing.endDate).slice(0, 10)}T00:00:00.000Z`).valueOf();
        const todayTime = new Date(`${todayIso}T00:00:00.000Z`).valueOf();
        if (Number.isNaN(dueTime)) return false;
        const days = Math.ceil((dueTime - todayTime) / 86400000);
        return days >= -30 && days <= 30;
      })
      .map((filing) => ({
        id: `tax-${filing.id}`,
        title: `${String(filing.taxType || 'tax').toUpperCase()} filing — ${filing.periodLabel}`,
        detail: `${filing.status === 'approved_for_filing' ? 'Ready to submit' : 'Estimated — approval required'} · period ends ${String(filing.endDate).slice(0, 10)}`,
        dueDate: String(filing.endDate).slice(0, 10),
        module: 'taxation',
        tone: filing.status === 'approved_for_filing' ? 'warning' : 'info',
      })),
  ].sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const handleSyncGoogleTasks = async () => {
    if (getWorkspaceProvider() !== 'google') {
      setNotificationSyncMessage('Sign in with Google to synchronize MyBUK reminders.');
      return;
    }
    setSyncingGoogleTasks(true);
    setNotificationSyncMessage('');
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        await signOutMyBuk();
        setSignedInUid(null);
        resetAllAccountAndOrgState();
        setAuthError('Your account session ended because Google Workspace access is unavailable. Sign in again to map your account.');
        return;
      }
      let result;
      try {
        result = await syncMyBukGoogleTasks({
          accessToken: token,
          reminders: notificationItems.map((item) => ({
            id: item.id,
            title: item.title,
            notes: item.detail,
            dueDate: item.dueDate,
          })),
        });
      } catch (syncError) {
        const message = syncError instanceof Error ? syncError.message : '';
        if (/permission|scope|access|403|401/i.test(message)) {
          await signOutMyBuk();
          setSignedInUid(null);
          resetAllAccountAndOrgState();
          setAuthError('Your account session ended because Google Tasks access was lost. Sign in again to map your account.');
          return;
        } else {
          throw syncError;
        }
      }
      const dueReminders = complianceItems.filter((item) => {
        if (item.status === 'completed' || item.reminderSentAt) return false;
        const due = String(item.dueDate).slice(0, 10);
        const leadDays = 30;
        const dueTime = new Date(`${due}T00:00:00.000Z`).valueOf();
        const todayTime = new Date(`${todayIso}T00:00:00.000Z`).valueOf();
        const days = Math.ceil((dueTime - todayTime) / 86400000);
        return days >= 0 && days <= leadDays;
      });
      for (const item of dueReminders) {
        const recipient = String(item.reminderEmail || activeOrg.driveConnectedEmail || dbUser?.email || '').trim();
        if (!recipient) continue;
        await sendWorkspaceEmail({
          accessToken: token,
          toEmail: recipient,
          subject: `MyBUK reminder: ${item.title} due ${String(item.dueDate).slice(0, 10)}`,
          bodyText:
            `Dear ${activeOrg.name} owner,\n\n` +
            `This is a reminder that "${item.title}" is due on ${String(item.dueDate).slice(0, 10)}.\n` +
            `${item.authority ? `Authority / issuer: ${item.authority}\n` : ''}` +
            `${item.referenceNumber ? `Reference: ${item.referenceNumber}\n` : ''}` +
            `${item.notes ? `Notes: ${item.notes}\n` : ''}` +
            `\nPlease prepare and complete this requirement before the due date.\n\nMyBUK`,
          provider: getWorkspaceProvider(),
        });
        await mybukApi.markComplianceReminderSent(activeOrg.id, item.id);
      }
      setNotificationSyncMessage(
        result.syncedCount
          ? `Synced ${result.syncedCount} reminder${result.syncedCount === 1 ? '' : 's'} to Google Tasks.`
          : 'Google Tasks are already synchronized.'
      );
    } catch (error) {
      setNotificationSyncMessage(error instanceof Error ? error.message : 'Could not synchronize Google Tasks.');
    } finally {
      setSyncingGoogleTasks(false);
    }
  };

  return (
    <div key={signedInUid} className={`${activeNav === 'ai' ? 'h-screen overflow-hidden' : 'min-h-screen'} bg-[#22252a] text-gray-100 flex flex-col app-shell-print-hide`}>
      {/* Top 3-Zone Bar */}
      <header className="bg-[#2b2f36] border-b border-gray-800 h-14 sm:h-16 px-1.5 min-[360px]:px-2 sm:px-4 lg:px-6 flex items-center justify-between gap-1 min-[360px]:gap-1.5 sm:gap-4 sticky top-0 z-30 no-print">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden flex h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 shrink-0 items-center justify-center rounded-lg text-gray-300 hover:bg-[#1c1f24] hover:text-white"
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
            <div className="hidden min-[360px]:block w-7 h-7 sm:w-8 sm:h-8 shrink-0 [&>svg]:h-full [&>svg]:w-full">
              <ClaudiaRingMark size={30} />
            </div>
            <span className="hidden sm:inline font-display font-bold text-white text-sm tracking-tight whitespace-nowrap">
              MyBUK
            </span>
          </div>

          <div className="h-5 w-px bg-gray-700 hidden sm:block" />

          <select
            value={activeOrg.id}
            onChange={(e) => setActiveOrgId(Number(e.target.value))}
            aria-label="Select business"
            className="min-w-0 px-1.5 min-[360px]:px-2 py-1.5 text-[10px] min-[360px]:text-[11px] sm:text-xs font-semibold text-gray-100 bg-[#1c1f24] border border-gray-700 rounded-xl w-[72px] min-[360px]:w-[92px] sm:w-[180px] lg:w-[220px] truncate focus:border-[#f5a623] focus:outline-none"
          >
            {orgList.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} ({o.currency})
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-0.5 min-[360px]:gap-1 sm:gap-2 shrink-0">
          {(() => {
            const unreadCount = inboxEmails.filter(
              (m) => m.isUnread && !openedEmailIds[m.id]
            ).length;
            const handleOpenEmailInPopup = (email: InboxEmailMessage) => {
              setOpenedEmailIds((prev) => ({ ...prev, [email.id]: true }));
              setReadingEmail(email);
              setNewEmailToast((curr) => (curr?.id === email.id ? null : curr));
            };
            const handleRefreshMessengerInbox = () => {
              if (!getWorkspaceAccessToken()) {
                void handleSignOut().finally(() => {
                  setAuthError('Your account session ended because inbox access is unavailable. Sign in again to map your account.');
                });
                return;
              }
              void syncAppInbox();
            };
            return (
              <MessengerInboxControl
                menuRef={inboxMenuRef}
                isOpen={inboxPopoverOpen}
                onToggle={() => {
                  const next = !inboxPopoverOpen;
                  setAccountMenuOpen(false);
                  setInboxPopoverOpen(next);
                  if (next) {
                    if (!getWorkspaceAccessToken()) {
                      void handleSignOut().finally(() => {
                        setAuthError('Your account session ended because inbox access is unavailable. Sign in again to map your account.');
                      });
                    } else if (inboxError || (inboxEmails.length === 0 && !syncingInbox)) {
                      void syncAppInbox();
                    }
                  }
                }}
                onClose={() => setInboxPopoverOpen(false)}
                emails={inboxEmails}
                openedEmailIds={openedEmailIds}
                unreadCount={unreadCount}
                syncing={syncingInbox}
                error={inboxError}
                hasLiveToken={Boolean(getWorkspaceAccessToken())}
                connectedEmail={activeOrg.driveConnectedEmail || dbUser?.email || undefined}
                onRefresh={handleRefreshMessengerInbox}
                onSelectEmail={handleOpenEmailInPopup}
              />
            );
          })()}

          <div ref={notificationMenuRef} className="relative">
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setInboxPopoverOpen(false);
                const next = !notificationPopoverOpen;
                setNotificationPopoverOpen(next);
                if (next && getWorkspaceProvider() === 'google') {
                  void handleSyncGoogleTasks();
                }
              }}
              title="Notifications"
              aria-label="Open notifications"
              aria-expanded={notificationPopoverOpen}
              className="relative flex h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-gray-600 bg-[#1c1f24] text-gray-300 transition hover:border-[#f5a623] hover:text-white"
            >
              <Bell className="h-4 w-4" />
              {notificationItems.length > 0 && (
                <span className="absolute -right-1 -top-1 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[#f5a623] px-1 text-[9px] font-bold text-gray-950">
                  {notificationItems.length > 99 ? '99+' : notificationItems.length}
                </span>
              )}
            </button>
            {notificationPopoverOpen && (
              <div className="absolute right-0 top-11 z-50 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl border border-gray-700 bg-[#25282d] shadow-2xl">
                <div className="flex items-center justify-between border-b border-gray-700 px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-white">Notifications</div>
                    <div className="mt-0.5 text-[11px] text-gray-400">Reminders and filing deadlines</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSyncGoogleTasks()}
                    disabled={syncingGoogleTasks}
                    className="rounded-lg border border-gray-700 bg-[#1c1f24] px-2.5 py-1.5 text-[11px] font-semibold text-gray-200 hover:border-[#f5a623] disabled:opacity-50"
                  >
                    {syncingGoogleTasks ? 'Syncing...' : 'Sync Google Tasks'}
                  </button>
                </div>
                {notificationSyncMessage && (
                  <div className="border-b border-gray-700 px-4 py-2 text-[11px] text-[#f5a623]">
                    {notificationSyncMessage}
                  </div>
                )}
                <div className="max-h-[420px] overflow-y-auto">
                  {notificationItems.length === 0 ? (
                    <div className="px-4 py-8 text-center text-xs text-gray-400">
                      No pending reminders.
                    </div>
                  ) : notificationItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => {
                        setNotificationPopoverOpen(false);
                        navigateTo(item.module === 'manager' ? 'manager' : item.module as NavSection);
                      }}
                      className="flex w-full items-start gap-3 border-b border-gray-800 px-4 py-3 text-left transition hover:bg-[#1c1f24]"
                    >
                      <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                        item.tone === 'urgent'
                          ? 'bg-red-400'
                          : item.tone === 'warning'
                            ? 'bg-[#f5a623]'
                            : 'bg-sky-400'
                      }`} />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-white">{item.title}</span>
                        <span className="mt-1 block text-[11px] leading-relaxed text-gray-400">{item.detail}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div ref={accountMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setAccountMenuOpen((open) => !open)}
              title="Account menu"
              aria-label="Open account menu"
              aria-expanded={accountMenuOpen}
              aria-controls="account-menu"
              className="flex h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-full border border-gray-600 bg-[#1c1f24] text-[11px] min-[360px]:text-xs sm:text-sm font-bold text-white transition hover:border-[#f5a623] hover:bg-gray-800"
            >
              {accountInitial}
            </button>
            {accountMenuOpen && (() => {
              const linkedProviders = getLinkedProviders();
              const hasGoogleAndMicrosoft =
                linkedProviders.some((p) => p.providerId === 'google.com') &&
                linkedProviders.some((p) => p.providerId === 'microsoft.com');
              return (
                <div
                  id="account-menu"
                  className="absolute right-0 top-full z-50 mt-2 w-60 overflow-hidden rounded-xl border border-gray-700 bg-[#202328] py-1 shadow-xl"
                >
                  <div className="border-b border-gray-700 px-3 py-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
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
                        onClick={() => void handleProfileRefresh()}
                        disabled={loadingOrgData || Boolean(signInBusyProvider)}
                        title={getWorkspaceAccessToken()
                          ? 'Refresh MyBUK and mailbox'
                          : 'Refresh MyBUK and mailbox'}
                        aria-label="Refresh profile and mailbox"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition hover:bg-gray-800 hover:text-[#f5a623] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-4 w-4 ${loadingOrgData || signInBusyProvider ? 'animate-spin text-[#f5a623]' : ''}`} />
                      </button>
                    </div>
                    <div className="mt-1 truncate text-[11px] text-[#f5a623]">
                      {getWorkspaceMailLabel()} · {getWorkspaceDriveLabel()}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigateTo('profile')}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
                  >
                    <User className="h-4 w-4 text-gray-400" />
                    Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo('settings')}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
                  >
                    <Settings className="h-4 w-4 text-gray-400" />
                    Settings
                  </button>
                  {hasGoogleAndMicrosoft && (
                    <button
                      type="button"
                      onClick={() => void handleUnlinkProviderAndSignOut('microsoft')}
                      className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-amber-300 transition hover:bg-[#2b2f36] hover:text-amber-200"
                    >
                      <DoorOpen className="h-4 w-4 text-amber-400" />
                      Separate Microsoft account
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-xs text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
                  >
                    <DoorOpen className="h-4 w-4 text-gray-400" />
                    Sign out
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      </header>

      <div className="flex flex-1 min-h-0 min-w-0">
        {/* Sidebar Navigation */}
        <aside
          ref={desktopSidebarRef}
          className={`${
            mobileMenuOpen ? 'fixed top-14 bottom-0 left-0 z-40 block sm:top-16' : 'hidden'
          } ${desktopMenuCollapsed ? 'lg:hidden' : 'lg:block'} w-64 shrink-0 bg-[#2b2f36] border-r border-gray-800 overflow-y-auto p-4 space-y-4 no-print`}
        >
          {NAV_GROUPS.map((group) => {
            const isCollapsed = Boolean(collapsedNavGroups[group.heading]);
            const hasActiveChild = group.items.some((item) => item.id === activeNav);
            return (
              <div key={group.heading} className="space-y-1">
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedNavGroups((prev) => ({
                      ...prev,
                      [group.heading]: !prev[group.heading],
                    }))
                  }
                  aria-expanded={!isCollapsed}
                  className="w-full flex items-center justify-between px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-gray-500 hover:text-gray-300 transition"
                >
                  <span className={hasActiveChild && isCollapsed ? 'text-[#f5a623]' : ''}>
                    {group.heading}
                  </span>
                  {isCollapsed ? (
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                  )}
                </button>
                {!isCollapsed &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeNav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigateTo(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-xs transition ${
                          active
                            ? 'bg-[#f5a623]/15 text-[#f5a623] font-semibold'
                            : 'text-gray-300 font-medium hover:text-white hover:bg-[#1c1f24]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#f5a623]' : 'text-gray-400'}`} />
                          <span className="truncate">{item.label}</span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            );
          })}
          <div className="rounded-xl border border-gray-700/80 bg-[#272a30] px-3 py-3">
            <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-gray-500">
              Active business
            </div>
            <div className="mt-1 truncate text-xs font-semibold text-gray-100">{activeOrg.name}</div>
            <div className="mt-1 text-[11px] text-gray-400">
              {activeOrg.country || 'Business'} <span className="mx-1 text-gray-600">·</span>
              <span>{activeOrg.currency}</span>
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
              managerPulse={managerPulse}
              onNavigate={navigateTo}
            />
          )}

          {activeNav === 'manager' && (
            <BusinessManagerView
              org={activeOrg}
              tasks={businessTasks}
              complianceItems={complianceItems}
              statements={statements}
              arAgeing={arAgeing}
              apAgeing={apAgeing}
              bankTransactions={bankTransactions}
              inventoryItems={inventoryItems}
              journals={journals}
              employees={employees}
              payrollRuns={payrollRuns}
              contacts={contacts}
              taxFilings={taxFilings}
              budgets={budgets}
              onNavigate={navigateTo}
              onRefresh={refreshAll}
              onAskJasper={() => {
                setStartContextualAiChat(true);
                setContextualAiOpen(true);
              }}
            />
          )}

          {activeNav === 'valuation' && <BusinessValuationView key={activeOrg.id} org={activeOrg} />}
          {activeNav === 'performance' && <BusinessPerformanceView key={activeOrg.id} org={activeOrg} />}
          {activeNav === 'scenarios' && <BusinessScenariosView key={activeOrg.id} org={activeOrg} />}

          {activeNav === 'ai' && (
            <AiAccountantView
              org={activeOrg}
              onJournalPosted={refreshAll}
              screenContext={aiScreenContext}
              startWithNewChat={startContextualAiChat}
              layout="page"
              driveConnected={driveConnected}
              onConnectDrive={async () => {
                if (getWorkspaceAccessToken()) {
                  setDriveConnected(true);
                  return;
                }
                await handleWorkspaceSignIn(getWorkspaceProvider(), false);
              }}
              invoices={invoices}
              sharedInboxEmails={inboxEmails}
              onRefreshInbox={syncAppInbox}
              draftEmailSignal={draftEmailTrigger}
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
              trialBalance={statements?.trialBalance || null}
              onDrillDown={(accId) => setDrillDownAccountId(accId)}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'banking' && (
            <BankingXeroView
              org={activeOrg}
              accounts={accounts}
              bankAccounts={bankAccounts}
              transactions={bankTransactions}
              invoices={invoices}
              journals={journals}
              trialBalance={statements?.trialBalance || null}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'sales' && (
            <SalesInvoicingView
              org={activeOrg}
              accounts={accounts}
              contacts={contacts}
              invoices={invoices}
              inventoryItems={inventoryItems}
              journals={journals}
              ageing={arAgeing}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
            />
          )}

          {activeNav === 'purchases' && (
            <PurchasesInvoicingView
              org={activeOrg}
              accounts={accounts}
              contacts={contacts}
              invoices={invoices}
              inventoryItems={inventoryItems}
              journals={journals}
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
              key={activeOrg.id}
              org={activeOrg}
              configs={taxConfigs}
              filings={taxFilings}
              liveEstimates={taxLive}
              onRefresh={refreshAll}
              onOrgUpdated={handleOrgUpdated}
              onOpenProfile={() => navigateTo('profile')}
              onFilingCreated={(filing) => {
                setTaxFilings((current) => [
                  filing,
                  ...current.filter((item) => Number(item.id) !== Number(filing.id)),
                ].sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || ''))));
              }}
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
              loading={loadingOrgData}
              reportReady={loadedWorkspaceOrgId === activeOrg.id && !workspaceError &&
                statements?.startDate === startDate && statements?.endDate === endDate}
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
              autoDriveAiId={autoDriveAiId}
              onDriveConnected={() => setDriveConnected(true)}
              onOrgUpdated={handleOrgUpdated}
              onRefresh={refreshAll}
            />
          )}

          {activeNav === 'profile' && (
            <ProfileView
              key={activeOrg.id}
              org={activeOrg}
              user={dbUser}
              onOrgUpdated={handleOrgUpdated}
              onUserUpdated={(updatedUser) => setDbUser(updatedUser)}
              onOpenSettings={() => navigateTo('settings')}
              onRefreshConnection={() => void handleProfileRefresh()}
              refreshBusy={loadingOrgData || Boolean(signInBusyProvider)}
            />
          )}

          {activeNav === 'settings' && (
            <SettingsAndAuditView
              key={activeOrg.id}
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

      {contextualAiOpen && activeNav !== 'ai' && (
        <aside
          role="dialog"
          aria-label={`Ask Jasper about ${activeModuleLabel}`}
          className="fixed bottom-20 left-3 right-3 z-50 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[360px]"
        >
          <AiAccountantView
            org={activeOrg}
            onJournalPosted={refreshAll}
            screenContext={aiScreenContext}
            startWithNewChat={startContextualAiChat}
            layout="popup"
            onClose={closeContextualAi}
            driveConnected={driveConnected}
            onConnectDrive={async () => {
              if (getWorkspaceAccessToken()) {
                setDriveConnected(true);
                return;
              }
              await handleWorkspaceSignIn(getWorkspaceProvider(), false);
            }}
            invoices={invoices}
            sharedInboxEmails={inboxEmails}
            onRefreshInbox={syncAppInbox}
            draftEmailSignal={draftEmailTrigger}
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
          className="fixed bottom-3 right-3 z-20 inline-flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-[#f5a623]/60 bg-[#f5a623] text-gray-950 shadow-lg shadow-black/30 transition hover:scale-105 hover:bg-[#ffb638] sm:bottom-4 sm:right-4"
        >
          <BrainCircuit className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
        </button>
      )}

      <NewEmailNotificationToast
        email={newEmailToast}
        onRead={(email) => {
          setOpenedEmailIds((prev) => ({ ...prev, [email.id]: true }));
          setReadingEmail(email);
          setNewEmailToast(null);
        }}
        onDismiss={() => setNewEmailToast(null)}
      />

      <EmailReaderModal
        email={readingEmail}
        onClose={() => setReadingEmail(null)}
        onDraftReply={(email) => {
          setDraftEmailTrigger((prev) => ({
            email,
            seq: (prev?.seq || 0) + 1,
          }));
          if (activeNav !== 'ai') {
            navigateTo('ai');
          }
        }}
      />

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
