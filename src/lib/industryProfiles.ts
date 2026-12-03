export type IndustryId =
  | 'agriculture'
  | 'mining'
  | 'manufacturing'
  | 'construction'
  | 'wholesale_retail'
  | 'accommodation_tourism'
  | 'transport_logistics'
  | 'ict'
  | 'financial_insurance'
  | 'property_services'
  | 'professional_services'
  | 'administration_support'
  | 'utilities'
  | 'education'
  | 'health_social_care'
  | 'arts_recreation'
  | 'security_facilities'
  | 'other';

export type IndustryAccountTemplate = {
  code: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense';
  subType: string;
  normalBalance: 'debit' | 'credit';
  taxCode: string;
  isSystem: boolean;
};

export type IndustryProfile = {
  id: IndustryId;
  label: string;
  accounts: IndustryAccountTemplate[];
  workflows: string[];
  reports: string[];
  driveFolders: string[];
};

export const INDUSTRY_PROFILES: readonly IndustryProfile[] = [
  {
    id: 'agriculture',
    label: 'Agriculture, forestry & fishing',
    accounts: [
      { code: '1210', name: 'Produce & Livestock Inventory', accountType: 'asset', subType: 'inventory', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Agriculture & Primary Produce Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5100', name: 'Farm Inputs & Production Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Record harvest, catch or livestock sales', 'Track farm inputs and supplier bills', 'Reconcile produce and inventory movements'],
    reports: ['Primary produce revenue', 'Farm input and production costs', 'Inventory summary'],
    driveFolders: ['Farm Operations', 'Crop, Livestock & Catch Records', 'Inputs & Equipment', 'Harvest & Sales'],
  },
  {
    id: 'mining',
    label: 'Mining & quarrying',
    accounts: [
      { code: '1550', name: 'Mining Plant & Equipment', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Mineral & Quarry Sales Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5110', name: 'Mining & Quarry Production Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Record production and sales by site', 'Track equipment purchases and maintenance', 'Reconcile freight and export costs'],
    reports: ['Production and sales summary', 'Site operating costs', 'Equipment and depreciation summary'],
    driveFolders: ['Site Operations', 'Production & Sales', 'Equipment & Maintenance', 'Freight & Exports'],
  },
  {
    id: 'manufacturing',
    label: 'Manufacturing',
    accounts: [
      { code: '1210', name: 'Raw Materials Inventory', accountType: 'asset', subType: 'inventory', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '1220', name: 'Work in Progress Inventory', accountType: 'asset', subType: 'inventory', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '5120', name: 'Manufacturing Production Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '4300', name: 'Manufactured Goods Sales', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Track raw materials and finished goods', 'Review production purchases and costs', 'Reconcile stock counts to inventory'],
    reports: ['Inventory and cost of goods sold', 'Production cost summary', 'Sales and gross margin'],
    driveFolders: ['Production', 'Raw Materials', 'Finished Goods', 'Quality & Suppliers'],
  },
  {
    id: 'construction',
    label: 'Construction',
    accounts: [
      { code: '1210', name: 'Project Work in Progress', accountType: 'asset', subType: 'current_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Construction Contract Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5130', name: 'Project Materials & Subcontractor Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Track costs by project or contract', 'Review supplier and subcontractor bills', 'Reconcile project work in progress'],
    reports: ['Project income and costs', 'Work in progress summary', 'Subcontractor cost summary'],
    driveFolders: ['Projects', 'Contracts & Claims', 'Site Costs', 'Subcontractors'],
  },
  {
    id: 'wholesale_retail',
    label: 'Wholesale & retail trade',
    accounts: [
      { code: '4300', name: 'Product Sales Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5140', name: 'Freight In & Goods Handling', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6810', name: 'Merchant & Point of Sale Fees', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Record sales by channel or point of sale', 'Track stock purchases and counts', 'Reconcile merchant settlements and fees'],
    reports: ['Sales and gross margin', 'Inventory valuation', 'Merchant fee summary'],
    driveFolders: ['Purchasing & Imports', 'Inventory', 'Sales & Point of Sale', 'Returns & Credits'],
  },
  {
    id: 'accommodation_tourism',
    label: 'Accommodation, tourism & food services',
    accounts: [
      { code: '4300', name: 'Accommodation & Tour Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '4310', name: 'Food & Beverage Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5150', name: 'Food & Beverage Cost of Sales', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile bookings, deposits and customer receipts', 'Track food and beverage purchases', 'Review supplier bills and operating expenses'],
    reports: ['Accommodation and tour revenue', 'Food and beverage costs', 'Booking deposits and receipts'],
    driveFolders: ['Reservations & Guest Records', 'Tours & Activities', 'Food & Beverage', 'Suppliers & Receipts'],
  },
  {
    id: 'transport_logistics',
    label: 'Transport, postal & logistics services',
    accounts: [
      { code: '4300', name: 'Freight & Passenger Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6410', name: 'Fleet Fuel & Operating Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6620', name: 'Fleet Repairs & Maintenance', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Record freight and delivery income', 'Track fuel and running costs', 'Review fleet repairs and maintenance'],
    reports: ['Transport service revenue', 'Fleet fuel and operating costs', 'Vehicle maintenance summary'],
    driveFolders: ['Fleet & Maintenance', 'Trips & Deliveries', 'Fuel Records', 'Customer Contracts'],
  },
  {
    id: 'ict',
    label: 'Information, communications & technology',
    accounts: [
      { code: '4300', name: 'ICT & Telecommunications Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6310', name: 'Software, Cloud & Data Services', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '1550', name: 'ICT Equipment & Infrastructure', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
    ],
    workflows: ['Separate project and recurring service income', 'Track software and cloud subscriptions', 'Review equipment purchases and renewals'],
    reports: ['ICT service revenue', 'Software and cloud costs', 'Equipment and depreciation summary'],
    driveFolders: ['Client Projects', 'Service Agreements', 'Software & Subscriptions', 'Equipment & Licences'],
  },
  {
    id: 'financial_insurance',
    label: 'Financial & insurance services',
    accounts: [
      { code: '4300', name: 'Financial & Insurance Fee Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6910', name: 'Payment Processing & Finance Costs', accountType: 'expense', subType: 'finance_cost', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '6310', name: 'Financial Systems & Software Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile fee income and customer receipts', 'Match payment settlement reports', 'Review receivables and finance costs'],
    reports: ['Fee and commission income', 'Payment settlement summary', 'Receivables and finance costs'],
    driveFolders: ['Client Agreements', 'Fee Statements', 'Payment Settlements', 'Policies & Renewals'],
  },
  {
    id: 'property_services',
    label: 'Real estate, rental & property services',
    accounts: [
      { code: '1520', name: 'Investment Property', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Rental & Property Service Income', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6110', name: 'Property Management & Maintenance', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile rent and tenant receipts', 'Track property repairs and operating costs', 'Review rent arrears and lease renewals'],
    reports: ['Rental income summary', 'Rent arrears', 'Property operating costs'],
    driveFolders: ['Leases & Tenancies', 'Rental Statements', 'Property Maintenance', 'Rates & Insurance'],
  },
  {
    id: 'professional_services',
    label: 'Professional, scientific & technical services',
    accounts: [
      { code: '4300', name: 'Professional & Consulting Fees', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6310', name: 'Professional Software & Subscriptions', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6710', name: 'Contractor & Specialist Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Track client engagements and billable expenses', 'Reconcile consulting invoices and receipts', 'Review contractor and specialist costs'],
    reports: ['Professional fee income', 'Client and project profitability', 'Contractor cost summary'],
    driveFolders: ['Client Engagements', 'Contracts & Proposals', 'Billable Expenses', 'Deliverables'],
  },
  {
    id: 'administration_support',
    label: 'Administrative & support services',
    accounts: [
      { code: '4300', name: 'Administrative Services Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6720', name: 'Business Support Delivery Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6810', name: 'Recruitment & Service Marketing', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile contract and retainer income', 'Track staff and contractor costs', 'Review recurring client expenses'],
    reports: ['Support service revenue', 'Staff and contractor costs', 'Operating expense summary'],
    driveFolders: ['Client Services', 'Contracts & Service Agreements', 'Staff & Contractors', 'Operating Expenses'],
  },
  {
    id: 'utilities',
    label: 'Utilities, energy & waste services',
    accounts: [
      { code: '1550', name: 'Utility Network & Plant', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Utility & Waste Service Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5160', name: 'Network & Utility Operating Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile customer billing and receipts', 'Track network operating costs', 'Review infrastructure maintenance spending'],
    reports: ['Utility service revenue', 'Network operating costs', 'Infrastructure maintenance summary'],
    driveFolders: ['Infrastructure', 'Operations', 'Customer Billing', 'Maintenance & Suppliers'],
  },
  {
    id: 'education',
    label: 'Education & training',
    accounts: [
      { code: '2250', name: 'Tuition Fees Received in Advance', accountType: 'liability', subType: 'current_liability', normalBalance: 'credit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Tuition & Training Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6540', name: 'Learning Materials & Delivery Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile course fees and deposits', 'Track training delivery costs', 'Review supplier bills for learning materials'],
    reports: ['Tuition and training revenue', 'Fees received in advance', 'Learning material costs'],
    driveFolders: ['Enrolments & Fees', 'Classes & Training', 'Learning Materials', 'Staff & Payroll'],
  },
  {
    id: 'health_social_care',
    label: 'Health care & social assistance',
    accounts: [
      { code: '1210', name: 'Medical & Care Supplies Inventory', accountType: 'asset', subType: 'inventory', normalBalance: 'debit', taxCode: 'NONE', isSystem: false },
      { code: '4300', name: 'Health & Care Services Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '5170', name: 'Clinical & Care Supply Costs', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile service fees and receipts', 'Track medical and care supply purchases', 'Review payroll and supplier costs'],
    reports: ['Health and care service revenue', 'Medical supply costs', 'Receivables summary'],
    driveFolders: ['Service Billing', 'Medical Supplies & Suppliers', 'Supplier Invoices', 'Finance & Payroll'],
  },
  {
    id: 'arts_recreation',
    label: 'Arts, entertainment & recreation',
    accounts: [
      { code: '4300', name: 'Events & Recreation Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6810', name: 'Production & Event Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6820', name: 'Ticketing & Booking Fees', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile ticket and event receipts', 'Track production and artist costs', 'Review sponsorship and grant income'],
    reports: ['Event income and costs', 'Ticketing fee summary', 'Sponsorship and grant income'],
    driveFolders: ['Events & Productions', 'Ticketing & Sales', 'Artist & Supplier Bills', 'Sponsorship & Grants'],
  },
  {
    id: 'security_facilities',
    label: 'Security & facilities services',
    accounts: [
      { code: '4300', name: 'Security & Facilities Service Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
      { code: '6730', name: 'Security & Facilities Delivery Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
      { code: '6410', name: 'Service Fleet & Travel Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
    ],
    workflows: ['Reconcile service contract income', 'Track staffing and contractor costs', 'Review uniforms, equipment and fleet costs'],
    reports: ['Contract service revenue', 'Service delivery costs', 'Fleet and travel costs'],
    driveFolders: ['Contracts & Site Operations', 'Staff & Rosters', 'Equipment & Uniforms', 'Supplier Bills'],
  },
  {
    id: 'other',
    label: 'Other / general business',
    accounts: [],
    workflows: ['Record customer invoices and receipts', 'Track supplier bills and expenses', 'Review GST and monthly financial statements'],
    reports: ['Profit and loss', 'Balance sheet', 'Cash flow summary'],
    driveFolders: [],
  },
];

const OTHER_INDUSTRY_PROFILE = INDUSTRY_PROFILES.find((profile) => profile.id === 'other')!;

export function isIndustryId(value: unknown): value is IndustryId {
  return typeof value === 'string' && INDUSTRY_PROFILES.some((profile) => profile.id === value);
}

export function getIndustryIds(industries?: unknown, fallback?: unknown): IndustryId[] {
  const selected = Array.isArray(industries) ? industries.filter(isIndustryId) : [];
  const validIds = selected.length ? selected : isIndustryId(fallback) ? [fallback] : [];
  return [...new Set(validIds)];
}

export function getIndustryProfiles(industries?: unknown, fallback?: unknown): IndustryProfile[] {
  return getIndustryIds(industries, fallback).map((industryId) => getIndustryProfile(industryId));
}

export function getIndustryProfile(industryId?: string | null): IndustryProfile {
  return INDUSTRY_PROFILES.find((profile) => profile.id === industryId) || OTHER_INDUSTRY_PROFILE;
}
