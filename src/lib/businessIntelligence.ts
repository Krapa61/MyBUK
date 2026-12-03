import { getIndustryIds, getIndustryProfiles, type IndustryId } from './industryProfiles.ts';
import { INDUSTRY_AI_GUIDANCE } from './industryGuidance.ts';

export type BusinessCapabilityId =
  | 'rental_management'
  | 'trading_retail'
  | 'construction_projects'
  | 'professional_services'
  | 'agriculture'
  | 'transport_fleet';

export type BusinessCapability = {
  id: BusinessCapabilityId;
  label: string;
  industries: IndustryId[];
  focusAreas: string[];
  suggestedQuestions: string[];
};

export const BUSINESS_CAPABILITIES: readonly BusinessCapability[] = [
  {
    id: 'rental_management',
    label: 'Property & Rental Management',
    industries: ['property_services'],
    focusAreas: [
      'Property register, rental units, ownership and lease agreements',
      'Tenant register, deposits, lease start/expiry, payment history and arrears',
      'Recurring rental invoicing, payment reminders and payment reconciliation',
      'Rent collection, occupancy, vacancy and revenue by property',
    ],
    suggestedQuestions: [
      'How much rent have we collected this month?',
      'Which tenants have not paid?',
      'Which leases are expiring soon?',
      'What is our occupancy rate?',
    ],
  },
  {
    id: 'trading_retail',
    label: 'Trading & Retail',
    industries: ['wholesale_retail', 'manufacturing'],
    focusAreas: [
      'Sales, customer accounts and gross profit analysis',
      'Inventory, stock movements and stock alerts',
      'Supplier invoices and purchase orders',
    ],
    suggestedQuestions: ['What is our gross margin?', 'Which stock items are running low?'],
  },
  {
    id: 'construction_projects',
    label: 'Construction & Projects',
    industries: ['construction'],
    focusAreas: [
      'Project budgets, contracts and progress claims',
      'Project expenditure, labour and materials tracking',
      'Project profitability',
    ],
    suggestedQuestions: ['Which projects are over budget?', 'What is each project\'s profitability?'],
  },
  {
    id: 'professional_services',
    label: 'Professional Services',
    industries: ['professional_services', 'ict', 'administration_support'],
    focusAreas: [
      'Client management, service invoicing and receivables',
      'Project costing, staff utilisation and contract administration',
    ],
    suggestedQuestions: ['Which clients owe us money?', 'Which engagements are most profitable?'],
  },
  {
    id: 'agriculture',
    label: 'Agriculture',
    industries: ['agriculture'],
    focusAreas: [
      'Production costs, harvest records and inventory',
      'Sales, farm operating expenses and production profitability',
    ],
    suggestedQuestions: ['What did the last harvest cost to produce?', 'What is our production profitability?'],
  },
  {
    id: 'transport_fleet',
    label: 'Transport & Logistics',
    industries: ['transport_logistics'],
    focusAreas: [
      'Fleet register, driver records and maintenance schedules',
      'Fuel and vehicle operating costs, transport revenue and fleet profitability',
    ],
    suggestedQuestions: ['What are our fuel costs this quarter?', 'Which vehicles are least profitable?'],
  },
];

// Applies to every business regardless of industry.
export const CORE_BUSINESS_FUNCTIONS = [
  'Accounting and financial reporting',
  'PNG taxation (GST, PAYE / salary and wages tax, withholding tax, income tax)',
  'Corporate compliance (IPA annual returns, company particulars, registrations)',
  'Business administration, reminders and document management',
] as const;

export type OrganizationProfileInput = {
  name?: string;
  legalName?: string;
  tinNumber?: string;
  gstRegistered?: boolean;
  country?: string;
  currency?: string;
  industry?: string;
  industries?: unknown;
  accountingBasis?: string;
  fiscalYearStartMonth?: number;
  registrationNumber?: string;
  businessStructure?: string;
  natureOfBusiness?: string;
  registeredAddress?: string;
  employeeCount?: number;
  businessLocations?: string[];
};

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function getActiveCapabilities(industries?: unknown, fallback?: unknown): BusinessCapability[] {
  const ids = new Set<IndustryId>(getIndustryIds(industries, fallback));
  return BUSINESS_CAPABILITIES.filter((capability) => capability.industries.some((id) => ids.has(id)));
}

export function buildBusinessProfile(org: OrganizationProfileInput) {
  const industryProfiles = getIndustryProfiles(org.industries, org.industry);
  const capabilities = getActiveCapabilities(org.industries, org.industry);
  const startMonth = Math.min(12, Math.max(1, Math.trunc(Number(org.fiscalYearStartMonth) || 1)));
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;

  const missingProfileFields: string[] = [];
  if (!org.registrationNumber) missingProfileFields.push('Business registration number');
  if (!org.businessStructure) missingProfileFields.push('Business structure');
  if (!org.natureOfBusiness) missingProfileFields.push('Nature of business activities');
  if (!org.registeredAddress) missingProfileFields.push('Registered address');
  if (!org.tinNumber) missingProfileFields.push('Tax Identification Number (TIN)');
  if (!Number.isFinite(org.employeeCount)) missingProfileFields.push('Number of employees');
  if (!org.businessLocations?.length) missingProfileFields.push('Business locations');

  return {
    businessName: org.name || '',
    legalName: org.legalName || org.name || '',
    registrationNumber: org.registrationNumber || null,
    businessStructure: org.businessStructure || null,
    industries: industryProfiles.map((profile) => profile.label),
    natureOfBusiness: org.natureOfBusiness || null,
    registeredAddress: org.registeredAddress || null,
    tin: org.tinNumber || null,
    gstRegistered: Boolean(org.gstRegistered),
    financialYear: `${MONTH_NAMES[startMonth - 1]} to ${MONTH_NAMES[endMonth - 1]}`,
    employeeCount: Number.isFinite(org.employeeCount) ? org.employeeCount : null,
    businessLocations: org.businessLocations || [],
    country: org.country || 'Papua New Guinea',
    industryGuidance: industryProfiles.map((profile) => ({
      industry: profile.label,
      ...INDUSTRY_AI_GUIDANCE[profile.id],
      standardWorkflows: profile.workflows,
      standardReports: profile.reports,
    })),
    activeCapabilities: capabilities.map((capability) => ({
      id: capability.id,
      label: capability.label,
      focusAreas: capability.focusAreas,
    })),
    coreFunctions: CORE_BUSINESS_FUNCTIONS,
    missingProfileFields,
  };
}
