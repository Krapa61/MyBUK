import type { IndustryId } from './industryProfiles.ts';

export type IndustryAiGuidance = {
  /** What the AI should proactively understand and help with for this industry. */
  focusAreas: string[];
  /** Industry vocabulary the AI should recognise and use. */
  terminology: string[];
  /** Regulators and obligations that commonly apply; the AI must tell users to verify current requirements. */
  complianceTopics: string[];
  /** Typical questions users in this industry ask, used as examples. */
  exampleQuestions: string[];
};

export const INDUSTRY_AI_GUIDANCE: Record<IndustryId, IndustryAiGuidance> = {
  agriculture: {
    focusAreas: ['Harvest, catch and livestock sales', 'Farm inputs, production costs and seasonal cash flow', 'Produce and livestock inventory', 'Production profitability by crop, catch or product'],
    terminology: ['harvest', 'copra', 'cocoa', 'coffee', 'palm oil', 'livestock', 'catch', 'cooperative', 'smallholder'],
    complianceTopics: ['Agriculture and fisheries regulators and export or quarantine permits', 'Forestry licences and permits', 'Land and customary land arrangements'],
    exampleQuestions: ['What did this season\'s harvest cost to produce?', 'Which product is most profitable?'],
  },
  mining: {
    focusAreas: ['Production and sales by site', 'Mining equipment, depreciation and maintenance', 'Freight and export costs', 'Site operating costs'],
    terminology: ['tenement', 'exploration licence', 'royalty', 'tonnage', 'site', 'quarry', 'concentrate'],
    complianceTopics: ['Mining and exploration licences and the Mineral Resources Authority', 'Environmental permits', 'Royalties and mining-specific tax treatment', 'Landowner and community agreements'],
    exampleQuestions: ['What are our operating costs per site?', 'How much equipment depreciation did we record?'],
  },
  manufacturing: {
    focusAreas: ['Raw materials, work in progress and finished goods', 'Production cost and cost of goods sold', 'Stock counts against inventory', 'Sales and gross margin'],
    terminology: ['bill of materials', 'work in progress', 'finished goods', 'yield', 'batch'],
    complianceTopics: ['Product standards and licensing', 'Import duty on raw materials', 'Workplace safety obligations'],
    exampleQuestions: ['What is our gross margin by product?', 'How much raw material stock is on hand?'],
  },
  construction: {
    focusAreas: ['Project budgets, contracts and variations', 'Project expenditure, labour and materials', 'Progress claims and retentions', 'Subcontractor costs and project profitability'],
    terminology: ['progress claim', 'variation', 'retention', 'BOQ', 'subcontractor', 'work in progress'],
    complianceTopics: ['Contractor registration and licensing', 'Contract and subcontract terms', 'Workplace safety obligations', 'GST on contract payments'],
    exampleQuestions: ['Which projects are over budget?', 'What is the profit on each project?'],
  },
  wholesale_retail: {
    focusAreas: ['Sales, customers and gross profit', 'Inventory, stock movements and stock alerts', 'Supplier invoices and purchase orders', 'Merchant and point-of-sale settlements'],
    terminology: ['SKU', 'stock take', 'markup', 'margin', 'POS', 'wholesale', 'shrinkage'],
    complianceTopics: ['GST on sales and purchases', 'Import duty and customs for imported stock', 'Consumer protection and fair trading', 'Business and trading licences'],
    exampleQuestions: ['Which items are running low?', 'What is our gross margin this month?'],
  },
  accommodation_tourism: {
    focusAreas: ['Bookings, deposits and guest receipts', 'Accommodation, tour and food and beverage revenue', 'Food and beverage cost of sales', 'Seasonality and occupancy-driven cash flow'],
    terminology: ['booking', 'deposit', 'occupancy', 'room night', 'tour package', 'lodge', 'cost of sales'],
    complianceTopics: ['Tourism accreditation and licences', 'Food handling and liquor licensing', 'GST on accommodation and tours', 'Booking deposits held in advance'],
    exampleQuestions: ['How much revenue came from accommodation versus food and beverage?', 'How much do we hold in booking deposits?'],
  },
  transport_logistics: {
    focusAreas: ['Fleet register, drivers and maintenance schedules', 'Fuel and vehicle operating costs', 'Freight and passenger revenue', 'Fleet and route profitability'],
    terminology: ['fleet', 'freight', 'consignment', 'waybill', 'haulage', 'maintenance schedule'],
    complianceTopics: ['Vehicle, vessel and aircraft registration and operator licences', 'Driver licensing and safety obligations', 'Insurance renewals', 'Fuel and customs costs'],
    exampleQuestions: ['What are our fuel costs this quarter?', 'Which vehicles are least profitable?'],
  },
  ict: {
    focusAreas: ['Project versus recurring service revenue', 'Software, cloud and subscription costs', 'Equipment, licences and renewals', 'Client contracts and service agreements'],
    terminology: ['subscription', 'SaaS', 'retainer', 'licence', 'managed service', 'SLA'],
    complianceTopics: ['Telecommunications and ICT licensing', 'Data protection and client confidentiality', 'GST on software and services'],
    exampleQuestions: ['What is our recurring revenue?', 'How much do we spend on software subscriptions?'],
  },
  financial_insurance: {
    focusAreas: ['Fee, commission and premium income', 'Payment settlements and reconciliations', 'Receivables and finance costs', 'Policy and agreement renewals'],
    terminology: ['premium', 'commission', 'settlement', 'brokerage', 'fee income', 'claims'],
    complianceTopics: ['Financial and insurance licensing and the Bank of PNG or Securities Commission where relevant', 'Anti-money-laundering obligations', 'GST treatment of financial supplies', 'Client money handling'],
    exampleQuestions: ['What fee income did we earn this month?', 'Which settlements are unreconciled?'],
  },
  property_services: {
    focusAreas: ['Properties, rental units, leases and tenants', 'Rent invoicing, collection and arrears', 'Occupancy, vacancy and revenue by property', 'Property operating and maintenance costs'],
    terminology: ['tenant', 'lease', 'arrears', 'bond or security deposit', 'vacancy', 'rent roll'],
    complianceTopics: ['Landlord and tenant obligations and lease terms', 'GST on commercial and residential rent', 'Land titles and ownership records', 'Rates and insurance renewals'],
    exampleQuestions: ['Which tenants have not paid?', 'What is our occupancy rate?'],
  },
  professional_services: {
    focusAreas: ['Clients, engagements and billable expenses', 'Fee income and project costing', 'Staff utilisation and contractor costs', 'Receivables and contract administration'],
    terminology: ['engagement', 'retainer', 'billable hours', 'utilisation', 'disbursement', 'work in progress'],
    complianceTopics: ['Professional registration and practising requirements', 'GST on professional fees', 'Client contracts and confidentiality'],
    exampleQuestions: ['Which clients owe us money?', 'Which engagements are most profitable?'],
  },
  administration_support: {
    focusAreas: ['Contract and retainer income', 'Staff and contractor costs', 'Recurring client services and expenses', 'Client receivables'],
    terminology: ['retainer', 'labour hire', 'service contract', 'placement', 'outsourced services'],
    complianceTopics: ['Employment and labour-hire obligations', 'PAYE and superannuation for placed staff', 'Business licences'],
    exampleQuestions: ['What do our staff and contractor costs total?', 'Which clients are overdue?'],
  },
  utilities: {
    focusAreas: ['Customer billing and receipts', 'Network and plant operating costs', 'Infrastructure maintenance and capital spending', 'Waste and service revenue'],
    terminology: ['network', 'metering', 'tariff', 'plant', 'infrastructure', 'service connection'],
    complianceTopics: ['Utility and energy regulation and licences', 'Environmental permits and waste handling', 'Safety obligations for infrastructure'],
    exampleQuestions: ['What are our network operating costs?', 'How much customer billing is outstanding?'],
  },
  education: {
    focusAreas: ['Tuition and training fees, including fees received in advance', 'Learning materials and delivery costs', 'Enrolment-based receivables', 'Staff and payroll costs'],
    terminology: ['tuition', 'enrolment', 'term', 'semester', 'scholarship', 'fees in advance'],
    complianceTopics: ['Education and training accreditation', 'GST treatment of educational services', 'Student fee refund policies', 'Teacher registration and employment obligations'],
    exampleQuestions: ['How much tuition do we hold in advance?', 'Which students have unpaid fees?'],
  },
  health_social_care: {
    focusAreas: ['Service fees and receipts', 'Medical and care supplies and stock', 'Payroll and supplier costs', 'Receivables from patients, clients or funders'],
    terminology: ['patient', 'clinic', 'consumables', 'care plan', 'funder', 'supplies'],
    complianceTopics: ['Health service registration and practitioner licensing', 'Patient privacy and records', 'Medical supply and pharmaceutical rules', 'GST treatment of health services'],
    exampleQuestions: ['What are our medical supply costs?', 'How much do funders owe us?'],
  },
  arts_recreation: {
    focusAreas: ['Event and ticket revenue', 'Production, artist and booking-fee costs', 'Sponsorships and grants', 'Event-by-event profitability'],
    terminology: ['ticketing', 'sponsorship', 'grant', 'production', 'venue', 'booking fee'],
    complianceTopics: ['Event permits and venue licences', 'Grant acquittal obligations', 'Intellectual property and performance rights'],
    exampleQuestions: ['Which event made the most profit?', 'How much sponsorship income have we received?'],
  },
  security_facilities: {
    focusAreas: ['Service contract income by client', 'Guard, staffing and contractor costs', 'Uniforms, equipment and fleet costs', 'Roster and contract profitability'],
    terminology: ['guard', 'roster', 'site contract', 'patrol', 'facilities management', 'uniform'],
    complianceTopics: ['Security operator licensing', 'Employment, PAYE and superannuation for staff', 'Contract and insurance requirements'],
    exampleQuestions: ['Which contracts are most profitable?', 'What do we spend on staffing per site?'],
  },
  other: {
    focusAreas: ['Customer invoices and receipts', 'Supplier bills and expenses', 'GST and financial statements'],
    terminology: [],
    complianceTopics: ['General business registration, GST and PAYE obligations'],
    exampleQuestions: ['Give me an overview of my business today.', 'What are my outstanding invoices?'],
  },
};
