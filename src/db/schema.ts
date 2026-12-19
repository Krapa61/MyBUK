import {
  bigint,
  boolean,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { relations } from 'drizzle-orm';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  emailVerified: boolean('email_verified').notNull().default(false),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organizations = pgTable('organizations', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  legalName: text('legal_name').notNull().default(''),
  tinNumber: text('tin_number').notNull().default(''),
  gstRegistered: boolean('gst_registered').notNull().default(false),
  country: text('country').notNull().default('Papua New Guinea'),
  currency: text('currency').notNull().default('PGK'),
  accountingBasis: text('accounting_basis').notNull().default('accrual'),
  fiscalYearStartMonth: integer('fiscal_year_start_month').notNull().default(1),
  subscriptionPlan: text('subscription_plan').notNull().default('starter'),
  subscriptionStatus: text('subscription_status').notNull().default('active'),
  driveRootFolderId: text('drive_root_folder_id').notNull().default(''),
  driveConnectedEmail: text('drive_connected_email').notNull().default(''),
  incorporationDate: text('incorporation_date').notNull().default(''),
  renewalDate: text('renewal_date').notNull().default(''),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const organizationMembers = pgTable(
  'organization_members',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: text('role').notNull().default('owner'),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('org_member_unique_idx').on(t.organizationId, t.userId)]
);

export const accountingPeriods = pgTable('accounting_periods', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  status: text('status').notNull().default('open'),
  closedByUserId: integer('closed_by_user_id').references(() => users.id),
  closedAt: timestamp('closed_at'),
  reopenedByUserId: integer('reopened_by_user_id').references(() => users.id),
  reopenedAt: timestamp('reopened_at'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const chartOfAccounts = pgTable(
  'chart_of_accounts',
  {
    id: serial('id').primaryKey(),
    organizationId: integer('organization_id')
      .references(() => organizations.id, { onDelete: 'cascade' })
      .notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    accountType: text('account_type').notNull(),
    subType: text('sub_type').notNull().default(''),
    normalBalance: text('normal_balance').notNull(),
    taxCode: text('tax_code').notNull().default('NONE'),
    openingDebitCents: bigint('opening_debit_cents', { mode: 'number' }).notNull().default(0),
    openingCreditCents: bigint('opening_credit_cents', { mode: 'number' }).notNull().default(0),
    isSystem: boolean('is_system').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    description: text('description').notNull().default(''),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('coa_org_code_idx').on(t.organizationId, t.code)]
);

export const journalEntries = pgTable('journal_entries', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  journalNumber: text('journal_number').notNull(),
  entryDate: text('entry_date').notNull(),
  description: text('description').notNull(),
  reference: text('reference').notNull().default(''),
  entryType: text('entry_type').notNull().default('standard'),
  sourceModule: text('source_module').notNull().default('manual'),
  sourceRecordId: integer('source_record_id'),
  status: text('status').notNull().default('draft'),
  totalDebitCents: bigint('total_debit_cents', { mode: 'number' }).notNull().default(0),
  totalCreditCents: bigint('total_credit_cents', { mode: 'number' }).notNull().default(0),
  reversedJournalId: integer('reversed_journal_id'),
  documentId: integer('document_id'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  postedAt: timestamp('posted_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const journalLines = pgTable('journal_lines', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  journalId: integer('journal_id')
    .references(() => journalEntries.id, { onDelete: 'cascade' })
    .notNull(),
  accountId: integer('account_id')
    .references(() => chartOfAccounts.id)
    .notNull(),
  description: text('description').notNull().default(''),
  debitCents: bigint('debit_cents', { mode: 'number' }).notNull().default(0),
  creditCents: bigint('credit_cents', { mode: 'number' }).notNull().default(0),
  taxAmountCents: bigint('tax_amount_cents', { mode: 'number' }).notNull().default(0),
  taxCode: text('tax_code').notNull().default('NONE'),
  contactId: integer('contact_id'),
  lineOrder: integer('line_order').notNull().default(0),
});

export const contacts = pgTable('contacts', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  contactType: text('contact_type').notNull(),
  name: text('name').notNull(),
  email: text('email').notNull().default(''),
  phone: text('phone').notNull().default(''),
  address: text('address').notNull().default(''),
  tinNumber: text('tin_number').notNull().default(''),
  paymentTermsDays: integer('payment_terms_days').notNull().default(30),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export type InvoiceLinePayload = {
  description: string;
  accountId: number;
  quantity: number;
  unitPriceCents: number;
  taxRate: number;
  taxCents: number;
  lineTotalCents: number;
};

export const invoices = pgTable('invoices', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  direction: text('direction').notNull(),
  docKind: text('doc_kind').notNull().default('invoice'),
  invoiceNumber: text('invoice_number').notNull(),
  contactId: integer('contact_id').references(() => contacts.id),
  contactName: text('contact_name').notNull(),
  issueDate: text('issue_date').notNull(),
  dueDate: text('due_date').notNull(),
  status: text('status').notNull().default('draft'),
  subtotalCents: bigint('subtotal_cents', { mode: 'number' }).notNull().default(0),
  taxCents: bigint('tax_cents', { mode: 'number' }).notNull().default(0),
  totalCents: bigint('total_cents', { mode: 'number' }).notNull().default(0),
  paidCents: bigint('paid_cents', { mode: 'number' }).notNull().default(0),
  currency: text('currency').notNull().default('PGK'),
  linesJson: jsonb('lines_json').$type<InvoiceLinePayload[]>().notNull().default([]),
  notes: text('notes').notNull().default(''),
  journalId: integer('journal_id').references(() => journalEntries.id),
  documentId: integer('document_id'),
  createdByUserId: integer('created_by_user_id').references(() => users.id),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const bankAccounts = pgTable('bank_accounts', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  accountId: integer('account_id')
    .references(() => chartOfAccounts.id)
    .notNull(),
  bankName: text('bank_name').notNull(),
  accountName: text('account_name').notNull(),
  accountNumberMasked: text('account_number_masked').notNull().default(''),
  currency: text('currency').notNull().default('PGK'),
  openingBalanceCents: bigint('opening_balance_cents', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const bankTransactions = pgTable('bank_transactions', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  bankAccountId: integer('bank_account_id')
    .references(() => bankAccounts.id, { onDelete: 'cascade' })
    .notNull(),
  txDate: text('tx_date').notNull(),
  description: text('description').notNull(),
  reference: text('reference').notNull().default(''),
  amountCents: bigint('amount_cents', { mode: 'number' }).notNull(),
  status: text('status').notNull().default('unmatched'),
  matchedJournalId: integer('matched_journal_id').references(() => journalEntries.id),
  suggestedAccountId: integer('suggested_account_id').references(() => chartOfAccounts.id),
  importBatchId: text('import_batch_id').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const employees = pgTable('employees', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  employeeCode: text('employee_code').notNull(),
  fullName: text('full_name').notNull(),
  email: text('email').notNull().default(''),
  employmentType: text('employment_type').notNull().default('full_time'),
  position: text('position').notNull().default(''),
  department: text('department').notNull().default(''),
  baseSalaryCents: bigint('base_salary_cents', { mode: 'number' }).notNull().default(0),
  payFrequency: text('pay_frequency').notNull().default('fortnightly'),
  allowancesCents: bigint('allowances_cents', { mode: 'number' }).notNull().default(0),
  tinNumber: text('tin_number').notNull().default(''),
  superFundName: text('super_fund_name').notNull().default('NASFUND'),
  superContributing: integer('super_contributing').notNull().default(1),
  taxResidency: text('tax_residency').notNull().default('resident'),
  dependantCount: integer('dependant_count').notNull().default(0),
  employerSuperRateBps: integer('employer_super_rate_bps').notNull().default(840),
  employeeSuperRateBps: integer('employee_super_rate_bps').notNull().default(600),
  leaveBalanceDays: integer('leave_balance_days').notNull().default(0),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const payrollRuns = pgTable('payroll_runs', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  payPeriodStart: text('pay_period_start').notNull(),
  payPeriodEnd: text('pay_period_end').notNull(),
  payDate: text('pay_date').notNull(),
  status: text('status').notNull().default('draft'),
  totalGrossCents: bigint('total_gross_cents', { mode: 'number' }).notNull().default(0),
  totalPayeCents: bigint('total_paye_cents', { mode: 'number' }).notNull().default(0),
  totalSuperEmployerCents: bigint('total_super_employer_cents', { mode: 'number' }).notNull().default(0),
  totalSuperEmployeeCents: bigint('total_super_employee_cents', { mode: 'number' }).notNull().default(0),
  totalNetCents: bigint('total_net_cents', { mode: 'number' }).notNull().default(0),
  payslipsJson: jsonb('payslips_json').$type<Array<Record<string, any>>>().notNull().default([]),
  journalId: integer('journal_id').references(() => journalEntries.id),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fixedAssets = pgTable('fixed_assets', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  assetCode: text('asset_code').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  purchaseDate: text('purchase_date').notNull(),
  purchaseCostCents: bigint('purchase_cost_cents', { mode: 'number' }).notNull(),
  residualValueCents: bigint('residual_value_cents', { mode: 'number' }).notNull().default(0),
  usefulLifeYears: integer('useful_life_years').notNull().default(5),
  depreciationMethod: text('depreciation_method').notNull().default('straight_line'),
  accumulatedDepCents: bigint('accumulated_dep_cents', { mode: 'number' }).notNull().default(0),
  supplierName: text('supplier_name').notNull().default(''),
  assetAccountId: integer('asset_account_id').references(() => chartOfAccounts.id),
  depExpenseAccountId: integer('dep_expense_account_id').references(() => chartOfAccounts.id),
  accumDepAccountId: integer('accum_dep_account_id').references(() => chartOfAccounts.id),
  status: text('status').notNull().default('active'),
  disposalDate: text('disposal_date').notNull().default(''),
  disposalProceedsCents: bigint('disposal_proceeds_cents', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const liabilities = pgTable('liabilities', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  lenderName: text('lender_name').notNull(),
  liabilityType: text('liability_type').notNull(),
  principalCents: bigint('principal_cents', { mode: 'number' }).notNull(),
  outstandingCents: bigint('outstanding_cents', { mode: 'number' }).notNull(),
  interestRateBps: integer('interest_rate_bps').notNull().default(0),
  startDate: text('start_date').notNull(),
  maturityDate: text('maturity_date').notNull().default(''),
  repaymentFrequency: text('repayment_frequency').notNull().default('monthly'),
  accountId: integer('account_id').references(() => chartOfAccounts.id),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryItems = pgTable('inventory_items', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  sku: text('sku').notNull(),
  name: text('name').notNull(),
  valuationMethod: text('valuation_method').notNull().default('weighted_average'),
  quantityOnHand: integer('quantity_on_hand').notNull().default(0),
  unitCostCents: bigint('unit_cost_cents', { mode: 'number' }).notNull().default(0),
  sellingPriceCents: bigint('selling_price_cents', { mode: 'number' }).notNull().default(0),
  inventoryAccountId: integer('inventory_account_id').references(() => chartOfAccounts.id),
  cogsAccountId: integer('cogs_account_id').references(() => chartOfAccounts.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const inventoryMovements = pgTable('inventory_movements', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  itemId: integer('item_id')
    .references(() => inventoryItems.id, { onDelete: 'cascade' })
    .notNull(),
  movementType: text('movement_type').notNull(),
  quantityDelta: integer('quantity_delta').notNull(),
  unitCostCents: bigint('unit_cost_cents', { mode: 'number' }).notNull().default(0),
  totalCostCents: bigint('total_cost_cents', { mode: 'number' }).notNull().default(0),
  movementDate: text('movement_date').notNull(),
  notes: text('notes').notNull().default(''),
  journalId: integer('journal_id').references(() => journalEntries.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const taxConfigs = pgTable('tax_configs', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  taxType: text('tax_type').notNull(),
  name: text('name').notNull(),
  rateBps: integer('rate_bps').notNull().default(0),
  thresholdCents: bigint('threshold_cents', { mode: 'number' }).notNull().default(0),
  authority: text('authority').notNull().default('IRC Papua New Guinea'),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const taxFilings = pgTable('tax_filings', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  taxType: text('tax_type').notNull(),
  periodLabel: text('period_label').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  outputTaxCents: bigint('output_tax_cents', { mode: 'number' }).notNull().default(0),
  inputTaxCents: bigint('input_tax_cents', { mode: 'number' }).notNull().default(0),
  estimatedLiabilityCents: bigint('estimated_liability_cents', { mode: 'number' }).notNull().default(0),
  assessedLiabilityCents: bigint('assessed_liability_cents', { mode: 'number' }).notNull().default(0),
  status: text('status').notNull().default('estimated'),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  documentId: integer('document_id'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const budgets = pgTable('budgets', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  name: text('name').notNull(),
  fiscalYear: integer('fiscal_year').notNull(),
  periodType: text('period_type').notNull().default('monthly'),
  department: text('department').notNull().default('General'),
  accountId: integer('account_id')
    .references(() => chartOfAccounts.id)
    .notNull(),
  monthIndex: integer('month_index').notNull(),
  budgetCents: bigint('budget_cents', { mode: 'number' }).notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  docCategory: text('doc_category').notNull(),
  fiscalYear: text('fiscal_year').notNull().default('2026'),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull().default(0),
  driveFileId: text('drive_file_id').notNull().default(''),
  driveFolderId: text('drive_folder_id').notNull().default(''),
  driveWebViewLink: text('drive_web_view_link').notNull().default(''),
  extractionStatus: text('extraction_status').notNull().default('pending'),
  extractedDataJson: jsonb('extracted_data_json').$type<Record<string, any>>().notNull().default({}),
  linkedJournalId: integer('linked_journal_id').references(() => journalEntries.id),
  linkedInvoiceId: integer('linked_invoice_id').references(() => invoices.id),
  uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id').notNull(),
  action: text('action').notNull(),
  requestedByUserId: integer('requested_by_user_id').references(() => users.id),
  approvedByUserId: integer('approved_by_user_id').references(() => users.id),
  approvalStatus: text('approval_status').notNull().default('approved'),
  beforeJson: jsonb('before_json').$type<Record<string, any> | null>(),
  afterJson: jsonb('after_json').$type<Record<string, any> | null>(),
  outcome: text('outcome').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const aiConversations = pgTable('ai_conversations', {
  id: serial('id').primaryKey(),
  organizationId: integer('organization_id')
    .references(() => organizations.id, { onDelete: 'cascade' })
    .notNull(),
  userId: integer('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  title: text('title').notNull(),
  messagesJson: jsonb('messages_json')
    .$type<Array<{ role: 'user' | 'assistant'; content: string; createdAt: string; draftAction?: Record<string, any> }>>()
    .notNull()
    .default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  memberships: many(organizationMembers),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  members: many(organizationMembers),
  accounts: many(chartOfAccounts),
  journals: many(journalEntries),
  periods: many(accountingPeriods),
}));

export const organizationMembersRelations = relations(organizationMembers, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationMembers.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [organizationMembers.userId],
    references: [users.id],
  }),
}));

export const journalEntriesRelations = relations(journalEntries, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [journalEntries.organizationId],
    references: [organizations.id],
  }),
  lines: many(journalLines),
}));

export const journalLinesRelations = relations(journalLines, ({ one }) => ({
  journal: one(journalEntries, {
    fields: [journalLines.journalId],
    references: [journalEntries.id],
  }),
  account: one(chartOfAccounts, {
    fields: [journalLines.accountId],
    references: [chartOfAccounts.id],
  }),
}));
