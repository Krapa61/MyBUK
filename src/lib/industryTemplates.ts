export type BusinessIndustryId =
  | 'retail_wholesale'
  | 'construction_contracting'
  | 'transport_logistics'
  | 'hospitality_food'
  | 'agriculture_agribusiness'
  | 'professional_services'
  | 'healthcare_pharmacy'
  | 'manufacturing_processing'
  | 'real_estate_property'
  | 'technology_ict';

export interface IndustryCoaAddition {
  code: string;
  name: string;
  accountType: 'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense';
  subType: string;
  normalBalance: 'debit' | 'credit';
  taxCode: string;
  description: string;
}

export interface IndustryStarterItem {
  sku: string;
  name: string;
  valuationMethod: 'weighted_average' | 'fifo';
  defaultSellingPricePgk: number;
}

export interface IndustryTemplate {
  id: BusinessIndustryId;
  label: string;
  shortLabel: string;
  description: string;
  driveSubfolders: string[];
  coaAdditions: IndustryCoaAddition[];
  taxGuidanceNote: string;
  starterInventory: IndustryStarterItem[];
  aiQuickPrompts: Array<{ title: string; prompt: string }>;
  setupChecklist: string[];
}

export const BUSINESS_INDUSTRY_TEMPLATES: IndustryTemplate[] = [
  {
    id: 'retail_wholesale',
    label: 'Retail & Wholesale Trading',
    shortLabel: 'Retail & Wholesale',
    description: 'Trade stores, supermarkets, distributors, and merchandise resellers.',
    driveSubfolders: ['POS Z-Reports', 'Supplier Price Lists', 'Stocktake Sheets'],
    coaAdditions: [
      {
        code: '4010',
        name: 'POS & Retail Counter Sales',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Daily counter and point-of-sale retail revenue.',
      },
      {
        code: '4020',
        name: 'Wholesale & Trade Distribution Sales',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Bulk B2B and trade account sales.',
      },
      {
        code: '5010',
        name: 'Merchandise & Freight-Inwards COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Wholesale stock purchases, import duties, and landed freight.',
      },
      {
        code: '6820',
        name: 'Storefront, Packaging & Shrinkage',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Bags, shelving, barcode labels, and stock shrinkage.',
      },
    ],
    taxGuidanceNote:
      'Retail & Wholesale: Track 10% Output GST on POS Z-reports and claim 10% Input GST on landed stock & freight invoices.',
    starterInventory: [
      { sku: 'RET-SKU-001', name: 'Core Merchandise Line A', valuationMethod: 'weighted_average', defaultSellingPricePgk: 50 },
      { sku: 'RET-SKU-002', name: 'Wholesale Carton Pack', valuationMethod: 'weighted_average', defaultSellingPricePgk: 240 },
    ],
    aiQuickPrompts: [
      {
        title: 'Gross Margin & Stock Review',
        prompt: 'Analyze our Retail/Wholesale gross margin, inventory valuation, and fast/slow stock risks using cloud data and MyBUK AI files.',
      },
    ],
    setupChecklist: [
      'Upload daily POS Z-reports or stock sheets to MyBUK AI for automated AI commentary',
      'Verify stock items in Inventory before issuing Sales Invoices',
      'Reconcile EFTPOS/cash settlements in Banking & Reconcile',
    ],
  },
  {
    id: 'construction_contracting',
    label: 'Construction, Civil Works & Contracting',
    shortLabel: 'Construction',
    description: 'Building contractors, civil engineers, electrical, plumbing, and site works.',
    driveSubfolders: ['Progress Claims & Retention', 'Subcontractor Agreements', 'BOQ & Site Costing'],
    coaAdditions: [
      {
        code: '1150',
        name: 'Contract Retention Receivable',
        accountType: 'asset',
        subType: 'accounts_receivable',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Retention held by project principals until defects liability ends.',
      },
      {
        code: '4050',
        name: 'Progress Billing & Contract Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Certified milestone and progress claim billings.',
      },
      {
        code: '5050',
        name: 'Subcontractor & Site Materials COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Direct timber, cement, steel, and trade subcontractor costs.',
      },
      {
        code: '6450',
        name: 'Plant, Equipment Hire & Site Fuel',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Excavator hire, scaffolding, generator fuel, and site consumables.',
      },
    ],
    taxGuidanceNote:
      'Construction: Monitor Business Payments Withholding Tax (BPWT) on eligible subcontractors and separate retention receivables.',
    starterInventory: [
      { sku: 'CON-MAT-001', name: 'Site Consumables & Hardware Bulk', valuationMethod: 'fifo', defaultSellingPricePgk: 150 },
    ],
    aiQuickPrompts: [
      {
        title: 'Project Margin & Retention Check',
        prompt: 'Prepare a Construction financial summary comparing contract revenue, subcontractor/material COGS, and open retentions from Drive MyBUK AI and cloud ledger.',
      },
    ],
    setupChecklist: [
      'Drop BOQ or progress claim spreadsheets into MyBUK AI for AI margin analysis',
      'Track subcontractor invoices under Purchases & Expenses with WHT compliance',
      'Register heavy machinery and tools under Fixed Assets',
    ],
  },
  {
    id: 'transport_logistics',
    label: 'Transport, Logistics & Freight',
    shortLabel: 'Transport & Logistics',
    description: 'Haulage, courier, marine charter, clearing & forwarding, and fleet operators.',
    driveSubfolders: ['Waybills & Manifests', 'Fleet Maintenance & Fuel Logs', 'Road Permits & Insurance'],
    coaAdditions: [
      {
        code: '1520',
        name: 'Commercial Fleet & Vehicles',
        accountType: 'asset',
        subType: 'fixed_asset',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Trucks, prime movers, trailers, and commercial vans.',
      },
      {
        code: '4060',
        name: 'Freight, Haulage & Charter Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Linehaul, container cartage, and logistics charter fees.',
      },
      {
        code: '5060',
        name: 'Direct Fleet Fuel & Road User Costs',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Diesel, toll/wharfage charges, and trip-direct driver allowances.',
      },
      {
        code: '6620',
        name: 'Fleet Tyres, Servicing & Parts',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Preventive servicing, tyres, and mechanical repairs.',
      },
    ],
    taxGuidanceNote:
      'Transport & Logistics: Claim Input GST on commercial diesel, tyres, and wharfage; schedule fleet depreciation accurately.',
    starterInventory: [
      { sku: 'LOG-PRT-001', name: 'Fleet Spare Parts & Lubricants', valuationMethod: 'weighted_average', defaultSellingPricePgk: 120 },
    ],
    aiQuickPrompts: [
      {
        title: 'Fleet Fuel & Margin Report',
        prompt: 'Review our Transport & Logistics revenue vs direct fuel and maintenance costs using MyBUK AI manifests/logs and cloud financials.',
      },
    ],
    setupChecklist: [
      'Place monthly fuel logs or trip manifests in MyBUK AI for route cost analysis',
      'Register trucks and trailers in Fixed Assets for monthly depreciation',
      'Log driver wages and trip allowances in Payroll (PNG)',
    ],
  },
  {
    id: 'hospitality_food',
    label: 'Hospitality, Catering & Food Service',
    shortLabel: 'Hospitality & F&B',
    description: 'Hotels, lodges, restaurants, cafes, bakeries, and event caterers.',
    driveSubfolders: ['POS & Kitchen Reports', 'Liquor & Health Permits', 'Supplier Produce Invoices'],
    coaAdditions: [
      {
        code: '4030',
        name: 'Food, Beverage & Dining Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Restaurant, takeaway, bar, and catering sales.',
      },
      {
        code: '4040',
        name: 'Accommodation & Event Bookings',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Room nights, conference hire, and venue deposits.',
      },
      {
        code: '5020',
        name: 'Kitchen Ingredients & Beverage COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Perishable produce, meats, dry goods, and bar stock.',
      },
      {
        code: '6150',
        name: 'Linen, Catering & Guest Supplies',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Tableware, takeaway containers, laundry, and room amenities.',
      },
    ],
    taxGuidanceNote:
      'Hospitality: Reconcile daily POS dining/bar splits and maintain strict FIFO food stock rotation records.',
    starterInventory: [
      { sku: 'HSP-FB-001', name: 'Kitchen Dry Goods & Produce Stock', valuationMethod: 'fifo', defaultSellingPricePgk: 35 },
      { sku: 'HSP-BV-002', name: 'Beverage & Bar Stock', valuationMethod: 'fifo', defaultSellingPricePgk: 25 },
    ],
    aiQuickPrompts: [
      {
        title: 'Food Cost % & Occupancy Analysis',
        prompt: 'Calculate our Food & Beverage COGS percentage and hospitality operating profit from cloud ledger and MyBUK AI POS sheets.',
      },
    ],
    setupChecklist: [
      'Save weekly POS or occupancy sheets in MyBUK AI for trend reporting',
      'Track perishable stock using FIFO inventory valuation',
      'Record hospitality shift staff in Payroll (PNG)',
    ],
  },
  {
    id: 'agriculture_agribusiness',
    label: 'Agriculture, Forestry & Fisheries',
    shortLabel: 'Agriculture',
    description: 'Crop farming, coffee/cocoa/copra trading, poultry, livestock, and fisheries.',
    driveSubfolders: ['Harvest & Yield Logs', 'Export & Quarantine Docs', 'Input & Chemical Receipts'],
    coaAdditions: [
      {
        code: '1220',
        name: 'Agricultural Produce & Inputs Inventory',
        accountType: 'asset',
        subType: 'inventory',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Harvested produce awaiting sale, seed, and fertilizer on hand.',
      },
      {
        code: '4070',
        name: 'Harvest, Produce & Livestock Sales',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Domestic and export agricultural commodity sales.',
      },
      {
        code: '5070',
        name: 'Seed, Feed, Fertilizer & Farm Inputs',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Direct crop inputs, animal feed, bags, and processing.',
      },
      {
        code: '6630',
        name: 'Farm Machinery & Cold Chain Maintenance',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Tractor upkeep, dryers, irrigation, and cold storage servicing.',
      },
    ],
    taxGuidanceNote:
      'Agribusiness: Distinguish zero-rated agricultural exports from domestic taxable sales under PNG GST rules.',
    starterInventory: [
      { sku: 'AGR-CRP-001', name: 'Graded Commodity Bag (60kg)', valuationMethod: 'weighted_average', defaultSellingPricePgk: 450 },
    ],
    aiQuickPrompts: [
      {
        title: 'Harvest Yield & Input Cost Report',
        prompt: 'Analyze our agricultural produce sales versus seed/feed/fertilizer input costs using MyBUK AI harvest logs and cloud books.',
      },
    ],
    setupChecklist: [
      'Store harvest weight logs or buyer outturn sheets in MyBUK AI',
      'Log farm input purchases in Purchases & Expenses',
      'Check export vs domestic GST codes in Taxation (IRC)',
    ],
  },
  {
    id: 'professional_services',
    label: 'Professional & Consulting Services',
    shortLabel: 'Professional Services',
    description: 'Consultancies, law firms, accountants, engineers, architects, and agencies.',
    driveSubfolders: ['Client Engagement Letters', 'Timesheets & Retainers', 'Sub-Consultant Bills'],
    coaAdditions: [
      {
        code: '4080',
        name: 'Retainer & Consulting Fee Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Professional advisory, audit, legal, and project retainers.',
      },
      {
        code: '4090',
        name: 'Reimbursable Client Disbursements',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Travel, filing fees, and expenses billed back to clients.',
      },
      {
        code: '5080',
        name: 'External Specialist & Sub-Consultant Costs',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Direct outsourced specialist and project delivery fees.',
      },
      {
        code: '6720',
        name: 'Licensing, Certifications & Practice Insurance',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Professional indemnity insurance, practicing certificates, and memberships.',
      },
    ],
    taxGuidanceNote:
      'Professional Services: Monitor Accounts Receivable ageing on retainers and check non-resident or contractor withholding taxes.',
    starterInventory: [],
    aiQuickPrompts: [
      {
        title: 'Utilisation, Retainers & AR Ageing',
        prompt: 'Prepare a Professional Services profitability and overdue client retainer report combining MyBUK AI timesheets/notes and cloud AR ageing.',
      },
    ],
    setupChecklist: [
      'Save engagement scopes or timesheet summaries in MyBUK AI',
      'Track client retainers and overdue receivables in Sales & Invoicing',
      'Configure staff salaries & NASFUND in Payroll (PNG)',
    ],
  },
  {
    id: 'healthcare_pharmacy',
    label: 'Healthcare, Clinic & Pharmacy',
    shortLabel: 'Healthcare & Pharmacy',
    description: 'Private medical clinics, pharmacies, dental practices, and diagnostic labs.',
    driveSubfolders: ['Medical Supply Invoices', 'Clinic Billing Summaries', 'Practitioner Licenses'],
    coaAdditions: [
      {
        code: '4085',
        name: 'Consultation & Clinical Service Fees',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'NONE',
        description: 'Patient consultations, procedures, and diagnostic services.',
      },
      {
        code: '4086',
        name: 'Dispensary & Medical Supply Sales',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Pharmacy dispensing and medical supply retail sales.',
      },
      {
        code: '5085',
        name: 'Pharmaceuticals & Lab Consumables COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Direct medicines, vaccines, reagents, and clinical supplies.',
      },
      {
        code: '6640',
        name: 'Medical Equipment Calibration & Waste Disposal',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Clinical waste compliance, sterilization, and instrument calibration.',
      },
    ],
    taxGuidanceNote:
      'Healthcare & Pharmacy: Separate GST-exempt medical consultations from taxable retail pharmacy items in invoicing.',
    starterInventory: [
      { sku: 'MED-PHM-001', name: 'Essential Dispensary Stock Batch', valuationMethod: 'fifo', defaultSellingPricePgk: 45 },
    ],
    aiQuickPrompts: [
      {
        title: 'Clinic vs Dispensary Performance',
        prompt: 'Compare our Clinical Consultation revenue with Dispensary sales and pharmaceutical COGS from cloud books and MyBUK AI.',
      },
    ],
    setupChecklist: [
      'Archive de-identified daily clinic summaries or supplier drug lists in MyBUK AI',
      'Use FIFO valuation in Inventory for expiry-sensitive medical stock',
      'Verify exempt vs 10% GST line items on Sales Invoices',
    ],
  },
  {
    id: 'manufacturing_processing',
    label: 'Manufacturing, Workshop & Processing',
    shortLabel: 'Manufacturing',
    description: 'Factories, food processing, timber milling, metal fabrication, and bottling.',
    driveSubfolders: ['Bills of Materials (BOM)', 'Production & Batch Logs', 'Raw Material POs'],
    coaAdditions: [
      {
        code: '1210',
        name: 'Raw Materials & Work-in-Progress Inventory',
        accountType: 'asset',
        subType: 'inventory',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Unprocessed raw inputs and partially completed production batches.',
      },
      {
        code: '1530',
        name: 'Plant, Machinery & Production Tooling',
        accountType: 'asset',
        subType: 'fixed_asset',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Production lines, CNC/lathe equipment, and industrial ovens.',
      },
      {
        code: '5030',
        name: 'Direct Factory Labour & Production COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Direct production wages, packaging, and raw material usage.',
      },
      {
        code: '6250',
        name: 'Factory Power, Steam & Packaging',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Industrial electricity, boiler fuel, and plant overheads.',
      },
    ],
    taxGuidanceNote:
      'Manufacturing: Capitalize heavy factory machinery under Fixed Assets (1530) and reconcile raw materials vs finished COGS.',
    starterInventory: [
      { sku: 'MFG-RAW-001', name: 'Primary Raw Material Stock', valuationMethod: 'weighted_average', defaultSellingPricePgk: 85 },
      { sku: 'MFG-FIN-002', name: 'Finished Manufactured Unit', valuationMethod: 'weighted_average', defaultSellingPricePgk: 195 },
    ],
    aiQuickPrompts: [
      {
        title: 'Production Cost & Factory Overhead',
        prompt: 'Analyze our manufacturing unit cost, factory overhead ratio, and finished goods margin from MyBUK AI production logs and cloud ledger.',
      },
    ],
    setupChecklist: [
      'Upload Bills of Materials or batch yield sheets to MyBUK AI',
      'Track raw materials and finished goods in Inventory',
      'Schedule machinery depreciation monthly in Fixed Assets',
    ],
  },
  {
    id: 'real_estate_property',
    label: 'Real Estate & Property Management',
    shortLabel: 'Real Estate',
    description: 'Commercial landlords, residential estates, strata managers, and realtors.',
    driveSubfolders: ['Tenant Leases & Bonds', 'Property Maintenance Quotes', 'Rates & Body Corp Notices'],
    coaAdditions: [
      {
        code: '2450',
        name: 'Tenant Security Deposits & Bonds Held',
        accountType: 'liability',
        subType: 'current_liability',
        normalBalance: 'credit',
        taxCode: 'NONE',
        description: 'Refundable security bonds held on behalf of tenants.',
      },
      {
        code: '4110',
        name: 'Residential & Commercial Lease Income',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Monthly property rent and outgoing recoveries.',
      },
      {
        code: '6160',
        name: 'Property Rates, Strata & Land Tax',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Municipal rates, land lease rentals, and body corporate levies.',
      },
      {
        code: '6650',
        name: 'Building Upkeep & Property Management',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Plumbing, painting, security, and premises repairs.',
      },
    ],
    taxGuidanceNote:
      'Real Estate: Separate commercial leases (10% GST) from residential leases and record tenant bonds in liability 2450 (not income).',
    starterInventory: [],
    aiQuickPrompts: [
      {
        title: 'Rent Roll & Maintenance Yield',
        prompt: 'Prepare a Real Estate net rental yield and tenant arrears report from cloud AR ageing and MyBUK AI lease schedules.',
      },
    ],
    setupChecklist: [
      'Place rent rolls or lease summaries inside MyBUK AI for automated yield analysis',
      'Record tenant security bonds to account 2450 (Liability), not revenue',
      'Monitor overdue rent invoices in Sales & Invoicing',
    ],
  },
  {
    id: 'technology_ict',
    label: 'Technology, ICT & Media',
    shortLabel: 'Technology & ICT',
    description: 'Software/SaaS, IT managed services, telecoms, ISP, and digital media.',
    driveSubfolders: ['SaaS Vendor Invoices', 'Client SLA Contracts', 'Cloud Usage Statements'],
    coaAdditions: [
      {
        code: '4120',
        name: 'Software Subscriptions & SaaS Revenue',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'Recurring monthly or annual license & platform fees.',
      },
      {
        code: '4130',
        name: 'Implementation & Support Retainers',
        accountType: 'revenue',
        subType: 'operating_revenue',
        normalBalance: 'credit',
        taxCode: 'GST_10',
        description: 'IT integration, managed support, and custom engineering.',
      },
      {
        code: '5090',
        name: 'Cloud Hosting & API Infrastructure COGS',
        accountType: 'cogs',
        subType: 'cogs',
        normalBalance: 'debit',
        taxCode: 'NONE',
        description: 'Direct cloud compute, bandwidth, domain, and API costs.',
      },
      {
        code: '6750',
        name: 'Software Licenses & R&D Subscriptions',
        accountType: 'expense',
        subType: 'operating_expense',
        normalBalance: 'debit',
        taxCode: 'GST_10',
        description: 'Internal productivity tools, security, and dev licenses.',
      },
    ],
    taxGuidanceNote:
      'Technology & ICT: Check cross-border software/hosting payments for PNG withholding tax obligations alongside domestic 10% GST.',
    starterInventory: [],
    aiQuickPrompts: [
      {
        title: 'Recurring Revenue & Cloud Margin',
        prompt: 'Analyze our Technology/SaaS recurring revenue vs cloud hosting COGS and runway using cloud books and MyBUK AI.',
      },
    ],
    setupChecklist: [
      'Save cloud billing exports or SLA summaries in MyBUK AI',
      'Separate direct hosting COGS (5090) from internal R&D tools (6750)',
      'Monitor recurring client subscriptions via Sales & Invoicing',
    ],
  },
];

const TEMPLATE_MAP = new Map<string, IndustryTemplate>(
  BUSINESS_INDUSTRY_TEMPLATES.map((t) => [t.id, t])
);

export function getIndustryTemplates(ids?: string[] | null): IndustryTemplate[] {
  if (!Array.isArray(ids)) return [];
  const seen = new Set<string>();
  const out: IndustryTemplate[] = [];
  for (const id of ids) {
    const clean = String(id || '').trim();
    if (!clean || seen.has(clean)) continue;
    const tpl = TEMPLATE_MAP.get(clean);
    if (tpl) {
      seen.add(clean);
      out.push(tpl);
    }
  }
  return out;
}

export function formatIndustrySummary(ids?: string[] | null): string {
  const tpls = getIndustryTemplates(ids);
  if (tpls.length === 0) return 'General SME';
  return tpls.map((t) => t.shortLabel).join(' · ');
}

export function buildIndustryPreparationBundle(ids?: string[] | null) {
  const templates = getIndustryTemplates(ids);
  const coaMap = new Map<string, IndustryCoaAddition>();
  const subfolderSet = new Set<string>();
  const inventoryMap = new Map<string, IndustryStarterItem>();
  const taxNotes: string[] = [];
  const aiQuickPrompts: Array<{ title: string; prompt: string }> = [];
  const checklist: string[] = [];

  for (const tpl of templates) {
    for (const acc of tpl.coaAdditions) {
      if (!coaMap.has(acc.code)) coaMap.set(acc.code, acc);
    }
    for (const folder of tpl.driveSubfolders) {
      subfolderSet.add(folder);
    }
    for (const item of tpl.starterInventory) {
      if (!inventoryMap.has(item.sku)) inventoryMap.set(item.sku, item);
    }
    taxNotes.push(tpl.taxGuidanceNote);
    for (const p of tpl.aiQuickPrompts) {
      aiQuickPrompts.push(p);
    }
    for (const step of tpl.setupChecklist) {
      checklist.push(step);
    }
  }

  return {
    templates,
    industrySummary: formatIndustrySummary(ids),
    coaAdditions: Array.from(coaMap.values()),
    driveSubfolders: Array.from(subfolderSet),
    starterInventory: Array.from(inventoryMap.values()),
    taxNotes,
    aiQuickPrompts,
    checklist,
  };
}
