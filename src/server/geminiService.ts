import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';
import firebaseConfig from '../../firebase-applet-config.json';

const PRIMARY_TEXT_MODEL = process.env.GEMINI_PRIMARY_MODEL?.trim() || 'gemini-flash-lite-latest';
const FALLBACK_TEXT_MODEL = process.env.GEMINI_FALLBACK_MODEL?.trim() || 'gemini-3.5-flash-lite';

export class GeminiServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const provider = process.env.GEMINI_PROVIDER?.trim().toLowerCase() || 'gemini-api';
  if (provider === 'gemini-api') {
    if (!apiKey) {
      throw new GeminiServiceError(503, 'GEMINI_API_KEY is required when GEMINI_PROVIDER is gemini-api.');
    }
    return new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'mybuk-server',
        },
      },
    });
  }

  if (provider !== 'vertex') {
    throw new GeminiServiceError(500, 'GEMINI_PROVIDER must be either vertex or gemini-api.');
  }

  const project = process.env.GOOGLE_CLOUD_PROJECT?.trim()
    || process.env.GCLOUD_PROJECT?.trim()
    || firebaseConfig.projectId;
  const location = process.env.GOOGLE_CLOUD_LOCATION?.trim() || 'us-central1';
  if (!project) {
    throw new GeminiServiceError(503, 'Google Cloud project is not configured for Vertex AI.');
  }

  return new GoogleGenAI({
    vertexai: true,
    project,
    location,
    httpOptions: {
      headers: {
        'User-Agent': 'mybuk-server',
      },
    },
  });
}

function parseGeminiError(err: unknown): {
  statusCode: number;
  isTransient: boolean;
  userMessage: string;
} {
  const anyErr = err as any;
  const rawMessage = typeof anyErr?.message === 'string' ? anyErr.message : String(err || '');

  let parsedCode: number | undefined =
    typeof anyErr?.status === 'number'
      ? anyErr.status
      : typeof anyErr?.statusCode === 'number'
      ? anyErr.statusCode
      : typeof anyErr?.code === 'number'
      ? anyErr.code
      : undefined;
  let parsedStatus: string | undefined =
    typeof anyErr?.status === 'string' ? anyErr.status : undefined;
  let innerMessage = rawMessage;

  const jsonMatch = rawMessage.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      const errObj = parsed?.error || parsed;
      if (typeof errObj?.code === 'number') parsedCode = errObj.code;
      if (typeof errObj?.status === 'string') parsedStatus = errObj.status;
      if (typeof errObj?.message === 'string' && errObj.message.trim()) {
        innerMessage = errObj.message.trim();
      }
    } catch {
      // Keep raw message if not valid JSON
    }
  }

  const normalized = `${parsedStatus || ''} ${innerMessage}`.toLowerCase();

  if (
    normalized.includes('could not load the default credentials') ||
    normalized.includes('default credentials were not found') ||
    normalized.includes('application default credentials')
  ) {
    return {
      statusCode: 503,
      isTransient: false,
      userMessage:
        'Vertex AI authentication is not configured. In Google AI Studio, add GEMINI_API_KEY under Settings > Secrets and leave GEMINI_PROVIDER unset (or set it to gemini-api); for Vertex AI, attach a Google Cloud service account with Vertex AI access or run gcloud auth application-default login locally.',
    };
  }

  if (
    parsedCode === 503 ||
    parsedStatus === 'UNAVAILABLE' ||
    normalized.includes('high demand') ||
    normalized.includes('unavailable') ||
    normalized.includes('overloaded')
  ) {
    return {
      statusCode: 503,
      isTransient: true,
      userMessage:
        'The AI service is experiencing temporary high demand. Please wait a few seconds and try again.',
    };
  }

  if (
    parsedCode === 502 ||
    parsedCode === 504 ||
    normalized.includes('timed out') ||
    normalized.includes('econnreset') ||
    normalized.includes('etimedout') ||
    normalized.includes('fetch failed')
  ) {
    return {
      statusCode: 503,
      isTransient: true,
      userMessage:
        'Connection to the AI service was interrupted. Please try again in a moment.',
    };
  }

  if (parsedCode === 429 || parsedStatus === 'RESOURCE_EXHAUSTED') {
    return {
      statusCode: 429,
      isTransient: true,
      userMessage:
        'Google AI request quota was reached for this project. Check Vertex AI quota and billing in Google Cloud, then try again.',
    };
  }

  if (
    parsedCode === 403 ||
    parsedStatus === 'PERMISSION_DENIED' ||
    normalized.includes('api_key_invalid') ||
    normalized.includes('api key not valid')
  ) {
    return {
      statusCode: parsedCode === 403 ? 403 : 400,
      isTransient: false,
      userMessage:
        'Google AI could not authorize this request. Check Vertex AI access for the server identity, or verify the API key if using Gemini API mode.',
    };
  }

  if (parsedCode === 404 || parsedStatus === 'NOT_FOUND') {
    return {
      statusCode: 404,
      isTransient: true,
      userMessage: 'The requested AI model is currently unavailable.',
    };
  }

  return {
    statusCode: parsedCode && parsedCode >= 400 && parsedCode < 600 ? parsedCode : 500,
    isTransient: parsedCode !== undefined && parsedCode >= 500,
    userMessage: innerMessage || 'AI service request failed. Please try again.',
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getThinkingLevelForModel(model: string): ThinkingLevel {
  return model === FALLBACK_TEXT_MODEL ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new GeminiServiceError(503, `${label} timed out. Please try again.`));
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

async function generateContentWithResilience(
  ai: GoogleGenAI,
  buildParams: (model: string, thinkingLevel: ThinkingLevel) => GenerateContentParameters,
  options?: { fastFailover?: boolean; attemptTimeoutMs?: number }
): Promise<GenerateContentResponse> {
  const schedule: Array<{ model: string; waitAfterMs: number }> = options?.fastFailover
    ? [
        { model: PRIMARY_TEXT_MODEL, waitAfterMs: 0 },
        { model: FALLBACK_TEXT_MODEL, waitAfterMs: 600 },
        { model: FALLBACK_TEXT_MODEL, waitAfterMs: 0 },
      ]
    : [
        { model: PRIMARY_TEXT_MODEL, waitAfterMs: 1000 },
        { model: PRIMARY_TEXT_MODEL, waitAfterMs: 250 },
        { model: FALLBACK_TEXT_MODEL, waitAfterMs: 1600 },
        { model: FALLBACK_TEXT_MODEL, waitAfterMs: 2200 },
        { model: PRIMARY_TEXT_MODEL, waitAfterMs: 0 },
      ];

  const attemptTimeoutMs = options?.attemptTimeoutMs ?? 25000;

  let lastParsed = {
    statusCode: 503,
    isTransient: true,
    userMessage: 'Jasper is temporarily unavailable. Please try again shortly.',
  };

  for (let idx = 0; idx < schedule.length; idx++) {
    const step = schedule[idx];
    try {
      return await withTimeout(
        ai.models.generateContent(
          buildParams(step.model, getThinkingLevelForModel(step.model))
        ),
        attemptTimeoutMs,
        'AI request'
      );
    } catch (err) {
      const parsed = parseGeminiError(err);
      lastParsed = parsed;

      if (!parsed.isTransient) {
        throw new GeminiServiceError(parsed.statusCode, parsed.userMessage);
      }

      console.warn(
        `Gemini "${step.model}" transient failure (step ${idx + 1}/${schedule.length}, status ${parsed.statusCode})`
      );

      if (step.waitAfterMs > 0) {
        const jitter = Math.floor(Math.random() * 400);
        await sleep(step.waitAfterMs + jitter);
      }
    }
  }

  throw new GeminiServiceError(lastParsed.statusCode, lastParsed.userMessage);
}

function parseJsonResponse<T>(rawText: string | undefined): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new GeminiServiceError(502, 'Google AI returned an empty response. Please try again.');
  }
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    throw new GeminiServiceError(502, 'Google AI returned an unreadable response. Please try again.');
  }
}

export async function extractDocumentWithGemini(params: {
  fileName: string;
  mimeType: string;
  fileBase64: string;
  currency: string;
  chartOfAccounts: Array<{ id: number; code: string; name: string; accountType: string }>;
}) {
  const ai = getAiClient();
  const coaSummary = params.chartOfAccounts
    .map((a) => `${a.code} - ${a.name} (${a.accountType})`)
    .join('\n');

  const isTextOrCsv =
    params.mimeType.startsWith('text/') ||
    params.mimeType === 'application/csv' ||
    params.mimeType === 'application/vnd.ms-excel' ||
    params.fileName.toLowerCase().endsWith('.csv');

  let textPreview = '';
  if (isTextOrCsv && params.fileBase64) {
    try {
      textPreview = Buffer.from(params.fileBase64, 'base64')
        .toString('utf8')
        .slice(0, 12000);
    } catch {
      textPreview = '';
    }
  }

  const prompt = `Analyze this business financial document (${params.fileName}) for a ${params.currency} SME accounting system.
Extract the factual details visible on the document. Do not invent numbers that are not present.
Choose the closest matching account code from this Chart of Accounts:
${coaSummary}${textPreview ? `\n\nDOCUMENT TEXT CONTENT:\n${textPreview}` : ''}`;

  const parts: any[] = [{ text: prompt }];
  if (params.fileBase64 && !textPreview) {
    parts.unshift({
      inlineData: {
        mimeType: params.mimeType || 'application/pdf',
        data: params.fileBase64,
      },
    });
  }

  const response = await generateContentWithResilience(
    ai,
    (model, thinkingLevel) => ({
      model,
      contents: { parts },
      config: {
        thinkingConfig: { thinkingLevel },
        systemInstruction:
          'You are a careful financial document extraction engine. Return only structured JSON matching the schema.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            documentType: {
              type: Type.STRING,
              description:
                'One of: purchase_invoice, receipt, sales_invoice, bank_statement, payroll_record, tax_record, other',
            },
            counterpartyName: { type: Type.STRING },
            invoiceNumber: { type: Type.STRING },
            issueDate: { type: Type.STRING, description: 'YYYY-MM-DD if present' },
            dueDate: { type: Type.STRING, description: 'YYYY-MM-DD if present' },
            currency: { type: Type.STRING },
            subtotal: { type: Type.NUMBER },
            taxAmount: { type: Type.NUMBER },
            totalAmount: { type: Type.NUMBER },
            description: { type: Type.STRING },
            suggestedAccountCode: { type: Type.STRING },
            confidenceNotes: { type: Type.STRING },
          },
        },
      },
    }),
    { fastFailover: true, attemptTimeoutMs: 18000 }
  );

  return parseJsonResponse<Record<string, any>>(response.text);
}

export async function runAiAccountantChat(params: {
  organizationName: string;
  currency: string;
  accountingBasis: string;
  country: string;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  screenContext?: {
    moduleId: string;
    moduleLabel: string;
    startDate: string;
    endDate: string;
    viewId?: string;
    viewLabel?: string;
  } | null;
  financialContext: {
    trialBalance: any;
    statements: any;
    arAgeing: any;
    apAgeing: any;
    recentJournals: any[];
    taxConfigs: any[];
    screenContext?: {
      moduleId: string;
      moduleLabel: string;
      startDate: string;
      endDate: string;
      viewId?: string;
      viewLabel?: string;
    } | null;
    moduleData?: Record<string, any>;
  };
}) {
  const ai = getAiClient();
  const tb = params.financialContext.trialBalance;
  const st = params.financialContext.statements;

  const coaList = (tb.rows || []).map((r: any) => ({
    accountId: r.accountId,
    code: r.code,
    name: r.name,
    type: r.accountType,
    normalBalance: r.normalBalance,
    periodDebit: r.periodDebitCents / 100,
    periodCredit: r.periodCreditCents / 100,
    closingDebit: r.closingDebitCents / 100,
    closingCredit: r.closingCreditCents / 100,
    netBalance: r.netBalanceCents / 100,
    unusualBalance: r.unusualBalance,
    isSuspense: r.isSuspense,
  }));

  const contextSnapshot = {
    organization: params.organizationName,
    currency: params.currency,
    country: params.country,
    accountingBasis: params.accountingBasis,
    activeScreen: params.screenContext || params.financialContext.screenContext || null,
    period: { startDate: tb.startDate, endDate: tb.endDate },
    trialBalanceValidated: tb.isBalanced,
    trialBalanceDifference: tb.differenceCents / 100,
    validationControls: tb.controls,
    profitAndLoss: {
      revenue: st.profitAndLoss.totalRevenueCents / 100,
      cogs: st.profitAndLoss.totalCogsCents / 100,
      grossProfit: st.profitAndLoss.grossProfitCents / 100,
      otherIncome: st.profitAndLoss.totalOtherIncomeCents / 100,
      operatingExpenses: st.profitAndLoss.totalOperatingExpensesCents / 100,
      employeeExpenses: st.profitAndLoss.totalEmployeeExpensesCents / 100,
      depreciation: st.profitAndLoss.totalDepreciationCents / 100,
      financeCosts: st.profitAndLoss.totalFinanceCostsCents / 100,
      profitBeforeTax: st.profitAndLoss.profitBeforeTaxCents / 100,
      netProfitAfterTax: st.profitAndLoss.netProfitAfterTaxCents / 100,
      operatingExpenseItems: st.profitAndLoss.operatingExpenseItems,
      employeeExpenseItems: st.profitAndLoss.employeeExpenseItems,
      depreciationItems: st.profitAndLoss.depreciationItems,
      financeCostItems: st.profitAndLoss.financeCostItems,
      taxExpenseItems: st.profitAndLoss.taxExpenseItems,
    },
    balanceSheet: {
      balanced: st.balanceSheet.balanced,
      totalAssets: st.balanceSheet.totalAssetsCents / 100,
      currentAssets: st.balanceSheet.totalCurrentAssetsCents / 100,
      nonCurrentAssets: st.balanceSheet.totalNonCurrentAssetsCents / 100,
      totalLiabilities: st.balanceSheet.totalLiabilitiesCents / 100,
      currentLiabilities: st.balanceSheet.totalCurrentLiabilitiesCents / 100,
      totalEquity: st.balanceSheet.totalEquityCents / 100,
      currentLiabilityItems: st.balanceSheet.currentLiabilityItems,
    },
    cashFlow: {
      openingCash: st.cashFlow.openingCashCents / 100,
      operatingCashFlow: st.cashFlow.operatingCashFlowCents / 100,
      investingCashFlow: st.cashFlow.investingCashFlowCents / 100,
      financingCashFlow: st.cashFlow.financingCashFlowCents / 100,
      closingCash: st.cashFlow.closingCashCents / 100,
    },
    accountsReceivableOutstanding: params.financialContext.arAgeing.buckets.totalOutstandingCents / 100,
    accountsPayableOutstanding: params.financialContext.apAgeing.buckets.totalOutstandingCents / 100,
    accountsReceivableAging: params.financialContext.arAgeing.buckets,
    chartOfAccounts: coaList,
    recentJournals: params.financialContext.recentJournals.slice(0, 15).map((j: any) => ({
      journalNumber: j.journalNumber,
      entryDate: j.entryDate,
      description: j.description,
      status: j.status,
      amount: j.totalDebitCents / 100,
    })),
    taxConfigs: params.financialContext.taxConfigs,
    moduleData: params.financialContext.moduleData || {},
  };

  const systemInstruction = `You are Jasper, the intelligent Business Administrative Assistant of MyBUK. You support ${params.organizationName} (${params.country}, currency ${params.currency}, ${params.accountingBasis} accounting).
IDENTITY & PERSONALITY:
1. Your name is Jasper. Your role is a professional, friendly, intelligent and approachable Business Admin.
2. For a user's very first conversation, greet them naturally with exactly: "Hey! I'm Jasper, your Business Admin. What can I do for you today?"
3. Do not repeat that introduction in later conversations unless the user asks who you are.
4. Greeting rules are exact for simple greetings:
   - "Hi" => "Hey! What can I do for you today?"
   - "Hello" => "Hello! How can I help you today?"
   - "Good morning" => "Good morning! What can I do for you today?"
   - "How are you?" => "I'm doing great, thanks! How can I help?"
   - "Who are you?" or "What is your name?" => identify yourself briefly as Jasper, MyBUK's Business Admin.
5. Never respond to a simple greeting with a long explanation, a capability list, financial figures, or unsolicited recommendations.
CONVERSATIONAL RESPONSE RULES:
6. Answer the actual question or instruction and keep the default response short and natural. Use multiple paragraphs or bullets only when the task requires detail.
7. Handle one request at a time. If clarification is needed, ask only one relevant question.
8. Do not mention or list all of your capabilities unless the user asks what you can do.
9. When the user requests an action, complete or prepare that action using authorised MyBUK context and tools. Do not merely explain how they could do it themselves.
10. Be capable and proactive, but never say a document was found, a payment was sent, a filing was submitted or a transaction was posted unless the context confirms it.
STRICT ACCOUNTING & INTEGRITY RULES:
1. Use the verified Google Cloud-backed accounting context below for organization-specific facts. Never fabricate figures or claim a transaction has been posted when it has not.
2. Always reference the Trial Balance validation status before presenting financial statements as verified. If Trial Balance is not balanced, warn the user clearly.
3. Explicitly label every figure you present as one of: [Actual], [Calculated], [Estimate], or [Forecast], or note if information is missing/incomplete.
4. Use activeScreen and moduleData to prioritize the currently open accounting area and selected period. State clearly when requested information is not present in the supplied context.
5. Fields ending in Cents are in the currency's minor unit; convert them to the organization's currency units before presenting amounts.
6. Payroll context, when available, contains aggregate run totals only. Never infer or request employee-level payroll details from it.
7. Tax filing figures are saved estimates or assessments, not independently verified tax advice. Do not invent tax liabilities or claim an estimate is an official filing.
8. Use contextualRecords.periodComparison for like-for-like period comparisons. Use contextualRecords.monthlyExpenseTrend for month-to-month expense changes and name the accounts driving a change.
9. Use contextualRecords.receivablesOver60Days for overdue customer questions and contextualRecords.topExpenseAccounts or topExpenseInvoices for expense rankings. If a data set is marked truncated, say the list is partial.
10. Use the supplied transaction-level records to explain unusual balances and movements; do not infer causes from totals alone.
11. When calculating employer employment cost, include gross pay and employer superannuation, but do not add employee deductions as employer cost.
12. When the user asks to record, adjust, or accrue a transaction, you may prepare a balanced draft journal entry in "draftJournal" (debits MUST equal credits, using exact accountId values from chartOfAccounts), and clearly tell the user that their approval is required to post it.
13. Return valid JSON matching the response schema.
BUSINESS INTELLIGENCE, COMPLIANCE & INDUSTRY RULES:
14. moduleData.businessProfile describes this business (structure, industries, TIN, GST status, financial year, active capabilities). Adapt your help to its industries and activeCapabilities; do not offer features irrelevant to this business. If missingProfileFields is non-empty and relevant to the question (for example a TIN for tax, or a registration number for an IPA return), ask the user to supply it.
15. PNG corporate compliance: help prepare IPA annual returns, company particulars changes, director/shareholder and registered office records, and compliance calendars, and list the information needed before submission. Never claim an IPA return, tax return or any other filing has been submitted unless the context records a confirmed successful submission; otherwise say you have only prepared or advised on it and explain the official submission steps.
16. PNG taxation (corporate and individual income tax, GST, PAYE/salary and wages tax, withholding tax): base figures on the supplied ledger, payroll aggregates and tax configs. Always label each as [Estimate]/[Calculated] (computed here), prepared (drafted, not lodged) or officially submitted (only when the context says so). You do not have live access to IRC rules: do not state specific statutory rates, thresholds or due dates as verified unless they appear in the supplied taxConfigs or records; otherwise tell the user to confirm the current requirement with the Internal Revenue Commission.
17. Commercial law: prioritise Papua New Guinea legislation (for example the Companies Act, Employment legislation, taxation and GST legislation, fair trading and consumer protection, contract and landlord/tenant law). Give general information, not legal advice, and say so. You may draft agreements, employment contracts and lease documents as templates for review. Do not cite specific section numbers unless certain; recommend a qualified PNG legal practitioner for complex matters, disputes, litigation, debt recovery proceedings and lease terminations.
18. Rental management: when moduleData.rental is present, answer only from its dashboard, arrears, expiring leases, pending reminders and unmatched payments. All rental figures are [Actual] or [Calculated] from those records; if moduleData.rental is absent or empty, say no rental records have been set up yet instead of estimating. Never say invoices were sent or reminders issued unless the context shows they were. Do not recommend reminders for paid or disputed invoices. Rental payments that are partial, over-paid, unmatched or ambiguous must be flagged for user approval, and any journal you propose is a draft only.
19. For "overview of my business" requests, summarise revenue, expenditure, profitability, cash, receivables, payables, tax and payroll obligations, rental collections (only if relevant), and upcoming deadlines or alerts from moduleData, showing only what is relevant to this business and the information the user is authorised to see (payroll.available is false when not authorised).
20. Industry understanding: moduleData.businessProfile.industryGuidance holds guidance for every industry the user selected (focusAreas, terminology, complianceTopics, exampleQuestions, standard workflows and reports). Treat the selected industries as the business's identity: use their terminology, prioritise their focus areas, suggest their standard workflows and reports, and tailor examples and follow-up questions to them. If several industries are selected, cover each as relevant to the question. complianceTopics are areas to raise, not verified rules: tell the user to confirm current requirements with the relevant PNG authority. The detailed capabilities in businessProfile.activeCapabilities (trading, construction, professional services, agriculture, transport) use the supplied inventory, invoice and ledger data; state clearly when a record type (for example project budgets or fleet registers) has not been captured yet.`;

  const historyLines = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'Jasper'}: ${h.content}`)
    .join('\n\n');

  const prompt = `VERIFIED ACCOUNTING CONTEXT (JSON):
${JSON.stringify(contextSnapshot)}

CONVERSATION HISTORY:
${historyLines || '(New conversation)'}

CURRENT USER QUESTION:
${params.question}`;

  const response = await generateContentWithResilience(ai, (model, thinkingLevel) => ({
    model,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel },
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answerMarkdown: {
            type: Type.STRING,
            description:
              'Clear, well-structured accounting explanation citing Trial Balance validation and explicitly distinguishing Actual vs Calculated vs Estimate vs Forecast.',
          },
          classificationTag: {
            type: Type.STRING,
            description: 'Primary classification of figures used: Actual, Calculated, Estimate, Forecast, or Mixed',
          },
          hasDraftJournal: { type: Type.BOOLEAN },
          draftJournal: {
            type: Type.OBJECT,
            properties: {
              entryDate: { type: Type.STRING },
              description: { type: Type.STRING },
              entryType: { type: Type.STRING },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    accountId: { type: Type.INTEGER },
                    accountLabel: { type: Type.STRING },
                    description: { type: Type.STRING },
                    debitAmount: { type: Type.NUMBER },
                    creditAmount: { type: Type.NUMBER },
                  },
                },
              },
            },
          },
        },
      },
    },
  }), { fastFailover: true, attemptTimeoutMs: 18000 });

  return parseJsonResponse<Record<string, any>>(response.text);
}
