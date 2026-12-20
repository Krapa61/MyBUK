import { firestoreDbApi } from './firestoreDb';
import type { IndustryId } from '../lib/industryProfiles';
import type {
  DriveAiFolderReadResult,
  InboxEmailMessage,
} from '../lib/workspaceClient';
import type {
  BusinessTask,
  ComplianceCategory,
  ComplianceFrequency,
  ComplianceItem,
  ComplianceStatus,
  TaskCategory,
  TaskPriority,
  TaskStatus,
} from '../lib/businessManagerPure';

export type {
  BusinessTask,
  ComplianceCategory,
  ComplianceFrequency,
  ComplianceItem,
  ComplianceStatus,
  TaskCategory,
  TaskPriority,
  TaskStatus,
};

export type OrgRole = 'owner' | 'admin' | 'accountant' | 'bookkeeper' | 'finance_officer' | 'auditor';

export interface AiScreenContext {
  moduleId: string;
  moduleLabel: string;
  startDate: string;
  endDate: string;
  viewId?: string;
  viewLabel?: string;
}

export interface MyBukUser {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
}

export interface Organization {
  id: number;
  name: string;
  legalName: string;
  tinNumber: string;
  entityType?: 'business' | 'company';
  contactPhone?: string;
  contactEmail?: string;
  mailingAddress?: string;
  streetAddress?: string;
  poBox?: string;
  province?: string;
  city?: string;
  postalCode?: string;
  gstRegistered: boolean;
  country: string;
  currency: string;
  industry?: IndustryId;
  industries?: IndustryId[];
  accountingBasis: 'accrual' | 'cash';
  fiscalYearStartMonth: number;
  subscriptionPlan: string;
  subscriptionStatus: string;
  driveRootFolderId: string;
  driveAiFolderId?: string;
  driveConnectedEmail: string;
  eSignatureDataUrl?: string;
  commonSealDataUrl?: string;
  memberRole: OrgRole;
  incorporationDate?: string;
  renewalDate?: string;
}

export interface SubscriptionPlan {
  label: string;
  maxBusinesses: number;
  maxUsers: number;
  pricePgkMonthly: number;
  aiMonthlyQuota: number;
}

export interface Account {
  id: number;
  organizationId: number;
  code: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense';
  subType: string;
  normalBalance: 'debit' | 'credit';
  taxCode: string;
  description: string;
  isSystem: boolean;
  isActive: boolean;
  openingDebitCents: number;
  openingCreditCents: number;
}

export interface TrialBalanceControl {
  code: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
}

export interface TrialBalanceRow {
  accountId: number;
  code: string;
  name: string;
  accountType: string;
  subType: string;
  normalBalance: string;
  openingDebitCents: number;
  openingCreditCents: number;
  periodDebitCents: number;
  periodCreditCents: number;
  closingDebitCents: number;
  closingCreditCents: number;
  netBalanceCents: number;
  isSuspense: boolean;
  unusualBalance: boolean;
}

export interface TrialBalanceReport {
  startDate: string;
  endDate: string;
  isBalanced: boolean;
  differenceCents: number;
  journalCount: number;
  totals: {
    openingDebitCents: number;
    openingCreditCents: number;
    periodDebitCents: number;
    periodCreditCents: number;
    closingDebitCents: number;
    closingCreditCents: number;
  };
  controls: TrialBalanceControl[];
  rows: TrialBalanceRow[];
}

export interface FinancialStatementsReport {
  verified: boolean;
  startDate: string;
  endDate: string;
  trialBalance: TrialBalanceReport;
  profitAndLoss: {
    revenueItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    otherIncomeItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    cogsItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    operatingExpenseItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    employeeExpenseItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    depreciationItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    financeCostItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    taxExpenseItems: Array<{ accountId: number; code: string; name: string; amountCents: number }>;
    totalRevenueCents: number;
    totalCogsCents: number;
    grossProfitCents: number;
    totalOtherIncomeCents: number;
    totalOperatingExpensesCents: number;
    totalEmployeeExpensesCents: number;
    totalDepreciationCents: number;
    totalFinanceCostsCents: number;
    profitBeforeTaxCents: number;
    totalTaxExpenseCents: number;
    netProfitAfterTaxCents: number;
  };
  balanceSheet: {
    balanced: boolean;
    differenceCents: number;
    currentAssetItems: Array<{ accountId: number; code: string; name: string; subType: string; amountCents: number }>;
    nonCurrentAssetItems: Array<{ accountId: number; code: string; name: string; subType: string; amountCents: number }>;
    currentLiabilityItems: Array<{ accountId: number; code: string; name: string; subType: string; amountCents: number }>;
    nonCurrentLiabilityItems: Array<{ accountId: number; code: string; name: string; subType: string; amountCents: number }>;
    equityItems: Array<{ accountId: number; code: string; name: string; subType: string; amountCents: number }>;
    currentYearEarningsCents: number;
    totalCurrentAssetsCents: number;
    totalNonCurrentAssetsCents: number;
    totalAssetsCents: number;
    totalCurrentLiabilitiesCents: number;
    totalNonCurrentLiabilitiesCents: number;
    totalLiabilitiesCents: number;
    totalEquityCents: number;
    liabilitiesPlusEquityCents: number;
  };
  cashFlow: {
    cashAccountIds: number[];
    openingCashCents: number;
    cashInflowsCents: number;
    cashOutflowsCents: number;
    operatingCashFlowCents: number;
    investingCashFlowCents: number;
    financingCashFlowCents: number;
    netCashMovementCents: number;
    closingCashCents: number;
    reconciledToLedger: boolean;
  };
}

export interface AgeingReport {
  buckets: {
    currentCents: number;
    days1to30Cents: number;
    days31to60Cents: number;
    days61to90Cents: number;
    days90PlusCents: number;
    totalOutstandingCents: number;
  };
  items: Array<{
    invoiceId: number;
    invoiceNumber: string;
    contactName: string;
    issueDate: string;
    dueDate: string;
    daysOverdue: number;
    bucket: string;
    outstandingCents: number;
  }>;
}

export const mybukApi = {
  getPlans: () => firestoreDbApi.getPlans(),
  getMe: () => firestoreDbApi.getMe(),
  updateUserProfile: (body: { displayName: string }) => firestoreDbApi.updateUserProfile(body),
  createOrg: (body: {
    name: string;
    legalName?: string;
    tinNumber?: string;
    entityType?: 'business' | 'company';
    gstRegistered?: boolean;
    country?: string;
    currency?: string;
    industry?: IndustryId;
    industries?: IndustryId[];
    accountingBasis?: 'accrual' | 'cash';
    fiscalYearStartMonth?: number;
    subscriptionPlan?: string;
    incorporationDate?: string;
    renewalDate?: string;
  }) => firestoreDbApi.createOrg(body),
  updateOrgSettings: (orgId: number, body: Partial<Organization>) =>
    firestoreDbApi.updateOrgSettings(orgId, body),

  getMembers: (orgId: number) => firestoreDbApi.getMembers(orgId),
  addMember: (orgId: number, body: { email: string; role: OrgRole }) =>
    firestoreDbApi.addMember(orgId, body),

  getAccounts: (orgId: number) => firestoreDbApi.getAccounts(orgId),
  createAccount: (orgId: number, body: {
    code: string;
    name: string;
    accountType: string;
    subType?: string;
    normalBalance?: 'debit' | 'credit';
    taxCode?: string;
    openingDebit?: number;
    openingCredit?: number;
    description?: string;
  }) => firestoreDbApi.createAccount(orgId, body),
  updateAccount: (
    orgId: number,
    accountId: number,
    body: {
      code?: string;
      name?: string;
      accountType?: string;
      subType?: string;
      normalBalance?: 'debit' | 'credit';
      taxCode?: string;
      description?: string;
      isActive?: boolean;
    }
  ) => firestoreDbApi.updateAccount(orgId, accountId, body),

  getTrialBalance: (orgId: number, startDate?: string, endDate?: string) =>
    firestoreDbApi.getTrialBalance(orgId, startDate, endDate),

  getStatements: (orgId: number, startDate?: string, endDate?: string) =>
    firestoreDbApi.getStatements(orgId, startDate, endDate),

  getDrillDown: (orgId: number, accountId: number, startDate?: string, endDate?: string) =>
    firestoreDbApi.getDrillDown(orgId, accountId, startDate, endDate),

  getPeriods: (orgId: number) => firestoreDbApi.getPeriods(orgId),
  getPeriodReadiness: (orgId: number, periodId: number) =>
    firestoreDbApi.getPeriodReadiness(orgId, periodId),
  closePeriod: (orgId: number, periodId: number, notes?: string) =>
    firestoreDbApi.closePeriod(orgId, periodId, notes),
  reopenPeriod: (orgId: number, periodId: number, reason: string) =>
    firestoreDbApi.reopenPeriod(orgId, periodId, reason),

  getJournals: (orgId: number) => firestoreDbApi.getJournals(orgId),
  createJournal: (orgId: number, body: {
    entryDate: string;
    description: string;
    reference?: string;
    entryType?: string;
    sourceModule?: string;
    documentId?: number | null;
    status?: 'draft' | 'posted';
    lines: Array<{
      accountId: number;
      description?: string;
      debitAmount: number;
      creditAmount: number;
      taxCode?: string;
    }>;
  }) => firestoreDbApi.createJournal(orgId, body),
  postJournal: (orgId: number, journalId: number) =>
    firestoreDbApi.postJournal(orgId, journalId),
  reverseJournal: (orgId: number, journalId: number, reason: string) =>
    firestoreDbApi.reverseJournal(orgId, journalId, reason),

  getContacts: (orgId: number) => firestoreDbApi.getContacts(orgId),
  createContact: (orgId: number, body: any) => firestoreDbApi.createContact(orgId, body),
  updateContact: (orgId: number, contactId: number, body: any) =>
    firestoreDbApi.updateContact(orgId, contactId, body),
  deleteContact: (orgId: number, contactId: number) =>
    firestoreDbApi.deleteContact(orgId, contactId),

  getInvoices: (orgId: number) => firestoreDbApi.getInvoices(orgId),
  createInvoice: (orgId: number, body: any) => firestoreDbApi.createInvoice(orgId, body),
  updateInvoice: (orgId: number, invoiceId: number, body: any) =>
    firestoreDbApi.updateInvoice(orgId, invoiceId, body),
  deleteDraftInvoice: (orgId: number, invoiceId: number) =>
    firestoreDbApi.deleteDraftInvoice(orgId, invoiceId),
  approveInvoice: (orgId: number, invoiceId: number) =>
    firestoreDbApi.approveInvoice(orgId, invoiceId),
  updateQuoteStatus: (
    orgId: number,
    invoiceId: number,
    status: 'approved' | 'sent' | 'accepted' | 'declined'
  ) => firestoreDbApi.updateQuoteStatus(orgId, invoiceId, status),
  convertQuoteToInvoice: (
    orgId: number,
    quoteId: number,
    options?: { approveAndPost?: boolean; issueDate?: string; dueDate?: string }
  ) => firestoreDbApi.convertQuoteToInvoice(orgId, quoteId, options),
  convertPurchaseOrderToBill: (
    orgId: number,
    poId: number,
    options?: { approveAndPost?: boolean; issueDate?: string; dueDate?: string }
  ) => firestoreDbApi.convertPurchaseOrderToBill(orgId, poId, options),
  voidInvoice: (orgId: number, invoiceId: number, reason?: string) =>
    firestoreDbApi.voidInvoice(orgId, invoiceId, reason),
  payInvoice: (orgId: number, invoiceId: number, body: { amount: number; paymentDate: string; bankAccountCoaId?: number | null }) =>
    firestoreDbApi.payInvoice(orgId, invoiceId, body),
  markInvoiceSent: (orgId: number, invoiceId: number, toEmail: string) =>
    firestoreDbApi.markInvoiceSent(orgId, invoiceId, toEmail),

  getBanking: (orgId: number) => firestoreDbApi.getBanking(orgId),
  createBankAccount: (orgId: number, body: any) => firestoreDbApi.createBankAccount(orgId, body),
  importBankTransactions: (orgId: number, bankAccountId: number, transactions: any[]) =>
    firestoreDbApi.importBankTransactions(orgId, bankAccountId, transactions),
  reconcileBankTransaction: (orgId: number, txId: number, offsetAccountId: number) =>
    firestoreDbApi.reconcileBankTransaction(orgId, txId, offsetAccountId),
  matchBankTransactionToInvoice: (orgId: number, txId: number, invoiceId: number) =>
    firestoreDbApi.matchBankTransactionToInvoice(orgId, txId, invoiceId),

  getPayroll: (orgId: number) => firestoreDbApi.getPayroll(orgId),
  createEmployee: (orgId: number, body: any) => firestoreDbApi.createEmployee(orgId, body),
  createPayrollRun: (orgId: number, body: { payPeriodStart: string; payPeriodEnd: string; payDate: string; approveAndPost: boolean }) =>
    firestoreDbApi.createPayrollRun(orgId, body),

  getAssets: (orgId: number) => firestoreDbApi.getAssets(orgId),
  createAsset: (orgId: number, body: any) => firestoreDbApi.createAsset(orgId, body),
  runDepreciation: (orgId: number, entryDate: string) =>
    firestoreDbApi.runDepreciation(orgId, entryDate),

  getLiabilities: (orgId: number) => firestoreDbApi.getLiabilities(orgId),
  createLiability: (orgId: number, body: any) => firestoreDbApi.createLiability(orgId, body),
  repayLiability: (orgId: number, id: number, body: { principalAmount: number; interestAmount: number; paymentDate: string }) =>
    firestoreDbApi.repayLiability(orgId, id, body),

  getInventory: (orgId: number) => firestoreDbApi.getInventory(orgId),
  createInventoryItem: (orgId: number, body: any) => firestoreDbApi.createInventoryItem(orgId, body),
  recordInventoryMovement: (orgId: number, itemId: number, body: any) =>
    firestoreDbApi.recordInventoryMovement(orgId, itemId, body),

  getTaxation: (orgId: number) => firestoreDbApi.getTaxation(orgId),
  seedDemoData: (orgId: number) => firestoreDbApi.seedDemoData(orgId),
  saveTaxConfig: (orgId: number, body: any) => firestoreDbApi.saveTaxConfig(orgId, body),
  createTaxFiling: (orgId: number, body: any) => firestoreDbApi.createTaxFiling(orgId, body),
  deleteTaxFiling: (orgId: number, filingId: number) =>
    firestoreDbApi.deleteTaxFiling(orgId, filingId),
  markTaxFilingSubmitted: (orgId: number, filingId: number, body: any) =>
    firestoreDbApi.markTaxFilingSubmitted(orgId, filingId, body),

  getBudgets: (orgId: number, fiscalYear?: number) =>
    firestoreDbApi.getBudgets(orgId, fiscalYear),
  saveBudget: (orgId: number, body: any) => firestoreDbApi.saveBudget(orgId, body),

  getBusinessTasks: (orgId: number) => firestoreDbApi.getBusinessTasks(orgId),
  createBusinessTask: (
    orgId: number,
    body: {
      title: string;
      category?: TaskCategory;
      priority?: TaskPriority;
      status?: TaskStatus;
      dueDate?: string | null;
      assignedToName?: string;
      linkedModule?: string;
      notes?: string;
    }
  ) => firestoreDbApi.createBusinessTask(orgId, body),
  updateBusinessTask: (
    orgId: number,
    taskId: number,
    body: Partial<{
      title: string;
      category: TaskCategory;
      priority: TaskPriority;
      status: TaskStatus;
      dueDate: string | null;
      assignedToName: string;
      linkedModule: string;
      notes: string;
    }>
  ) => firestoreDbApi.updateBusinessTask(orgId, taskId, body),
  deleteBusinessTask: (orgId: number, taskId: number) =>
    firestoreDbApi.deleteBusinessTask(orgId, taskId),

  getComplianceItems: (orgId: number) => firestoreDbApi.getComplianceItems(orgId),
  createComplianceItem: (
    orgId: number,
    body: {
      title: string;
      authority: string;
      category?: ComplianceCategory;
      frequency?: ComplianceFrequency;
      dueDate: string;
      status?: ComplianceStatus;
      referenceNumber?: string;
      notes?: string;
      reminderEmail?: string;
      reminderDays?: number;
    }
  ) => firestoreDbApi.createComplianceItem(orgId, body),
  seedDefaultComplianceItems: (orgId: number) =>
    firestoreDbApi.seedDefaultComplianceItems(orgId),
  updateComplianceItem: (
    orgId: number,
    itemId: number,
    body: Partial<{
      title: string;
      authority: string;
      category: ComplianceCategory;
      frequency: ComplianceFrequency;
      dueDate: string;
      status: ComplianceStatus;
      referenceNumber: string;
      notes: string;
      reminderEmail: string;
      reminderDays: number;
    }>
  ) => firestoreDbApi.updateComplianceItem(orgId, itemId, body),
  markComplianceReminderSent: (orgId: number, itemId: number) =>
    firestoreDbApi.markComplianceReminderSent(orgId, itemId),
  deleteComplianceItem: (orgId: number, itemId: number) =>
    firestoreDbApi.deleteComplianceItem(orgId, itemId),

  getDocuments: (orgId: number) => firestoreDbApi.getDocuments(orgId),
  extractDocumentFields: (
    orgId: number,
    body: { fileName: string; mimeType: string; fileBase64: string }
  ) => firestoreDbApi.extractDocumentFields(orgId, body),
  registerDocument: (orgId: number, body: {
    title: string;
    fileName: string;
    docCategory: string;
    fiscalYear?: string;
    mimeType: string;
    sizeBytes?: number;
    driveFileId?: string;
    driveFolderId?: string;
    driveWebViewLink?: string;
    fileBase64?: string;
    extractedDataJson?: Record<string, any>;
    extractionStatus?: 'pending' | 'extracted' | 'error';
  }) => firestoreDbApi.registerDocument(orgId, body),
  deleteDocument: (orgId: number, docId: number) =>
    firestoreDbApi.deleteDocument(orgId, docId),

  getAiConversations: (orgId: number) => firestoreDbApi.getAiConversations(orgId),
  renameAiConversation: (orgId: number, conversationId: number, title: string) =>
    firestoreDbApi.renameAiConversation(orgId, conversationId, title),
  deleteAiConversation: (orgId: number, conversationId: number) =>
    firestoreDbApi.deleteAiConversation(orgId, conversationId),
  sendAiChat: (
    orgId: number,
    body: {
      question: string;
      conversationId?: number | null;
      screenContext?: AiScreenContext | null;
      driveAiContext?: DriveAiFolderReadResult | null;
      inboxEmailsContext?: InboxEmailMessage[] | null;
    }
  ) => firestoreDbApi.sendAiChat(orgId, body),

  getAuditLogs: (orgId: number) => firestoreDbApi.getAuditLogs(orgId),
};
