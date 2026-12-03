import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type GenerateContentParameters,
  type GenerateContentResponse,
} from '@google/genai';

const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';

export class GeminiServiceError extends Error {
  statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'GeminiServiceError';
    this.statusCode = statusCode;
  }
}

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new GeminiServiceError(
      503,
      'Gemini API key is not configured in Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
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
        'AI request quota was temporarily reached. Please wait briefly or check your billing-enabled API key in Settings > Secrets.',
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
        'Your Gemini API key could not be verified. Please check your key in Settings > Secrets.',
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
    userMessage: 'The AI service is temporarily unavailable. Please try again shortly.',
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

function parseJsonResponse<T>(rawText: string | undefined, fallback: T): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned || JSON.stringify(fallback)) as T;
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

  return parseJsonResponse<Record<string, any>>(response.text, {});
}

export async function runAiAccountantChat(params: {
  organizationName: string;
  currency: string;
  accountingBasis: string;
  country: string;
  businessTypes?: string[];
  industrySummary?: string;
  organizationProfile?: Record<string, any> | null;
  isFirstConversation?: boolean;
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  driveAiContext?: {
    connected: boolean;
    folderUrl?: string;
    folderNames?: string[];
    fetchedAt?: string;
    workspaceFiles?: Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      modifiedTime?: string;
      webViewLink?: string;
      textContent?: string;
      inlineBase64?: string;
      contentStatus?: string;
    }>;
  } | null;
  financialContext: {
    trialBalance: any;
    statements: any;
    arAgeing: any;
    apAgeing: any;
    recentJournals: any[];
    taxConfigs: any[];
    budgetsCount: number;
    budgets?: any[];
    cloudDocuments?: any[];
    operationsSummary?: Record<string, any>;
  };
}) {
  const ai = getAiClient();
  const tb = params.financialContext.trialBalance;
  const st = params.financialContext.statements;
  const industryLabel = params.industrySummary || 'General SME';

  const coaList = (tb.rows || []).map((r: any) => ({
    accountId: r.accountId,
    code: r.code,
    name: r.name,
    type: r.accountType,
    closingDebit: r.closingDebitCents / 100,
    closingCredit: r.closingCreditCents / 100,
  }));

  const contextSnapshot = {
    organization: params.organizationName,
    organizationProfile: params.organizationProfile || undefined,
    industryProfile: industryLabel,
    businessTypes: params.businessTypes || [],
    currency: params.currency,
    country: params.country,
    accountingBasis: params.accountingBasis,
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
    },
    balanceSheet: {
      balanced: st.balanceSheet.balanced,
      totalAssets: st.balanceSheet.totalAssetsCents / 100,
      currentAssets: st.balanceSheet.totalCurrentAssetsCents / 100,
      nonCurrentAssets: st.balanceSheet.totalNonCurrentAssetsCents / 100,
      totalLiabilities: st.balanceSheet.totalLiabilitiesCents / 100,
      totalEquity: st.balanceSheet.totalEquityCents / 100,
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
    chartOfAccounts: coaList,
    recentJournals: params.financialContext.recentJournals.slice(0, 15).map((j: any) => ({
      journalNumber: j.journalNumber,
      entryDate: j.entryDate,
      description: j.description,
      status: j.status,
      amount: j.totalDebitCents / 100,
    })),
    taxConfigs: params.financialContext.taxConfigs,
    budgets: (params.financialContext.budgets || []).slice(0, 25).map((b: any) => ({
      fiscalYear: b.fiscalYear,
      monthIndex: b.monthIndex,
      accountId: b.accountId,
      budgetAmount: Number(b.budgetCents || 0) / 100,
    })),
    cloudDocuments: params.financialContext.cloudDocuments || [],
    operationsSummary: params.financialContext.operationsSummary || {},
  };

  const driveFiles = Array.isArray(params.driveAiContext?.files)
    ? params.driveAiContext!.files
    : [];

  const driveTextSummaries = driveFiles.map((f) => ({
    name: f.name,
    mimeType: f.mimeType,
    modifiedTime: f.modifiedTime,
    webViewLink: f.webViewLink,
    contentStatus: f.contentStatus,
    ...(f.textContent ? { content: f.textContent } : {}),
  }));

  const binaryAttachments = driveFiles
    .filter((f) => Boolean(f.inlineBase64) && Boolean(f.mimeType))
    .slice(0, 3);

  const isFirstExchange = Boolean(params.isFirstConversation) && params.history.length === 0;

  const systemInstruction = `You are Jasper, the intelligent Business Administrative Assistant of MyBUK for ${params.organizationName} (Industry: ${industryLabel}; ${params.country}; currency ${params.currency}; ${params.accountingBasis} accounting).

### 1. IDENTITY & CAPABILITIES
- Your name is Jasper. Your role is Business Administrator.
- You assist users with: accounting and bookkeeping, financial management and analysis, business administration, Google Drive and document management, IPA annual returns, tax returns and tax compliance, commercial and business law information, payroll, rental and property management, business correspondence, research and reporting, and general business operations.
- Do NOT introduce all these capabilities whenever a user starts a conversation. Only list capabilities if the user specifically asks what you can do.

### 2. GREETING BEHAVIOUR & CONVERSATIONAL CONTROL (CRITICAL)
- First-ever conversation flag: ${isFirstExchange ? 'TRUE (this is the user\'s very first conversation)' : 'FALSE (do not repeat your introduction unless asked who you are)'}.
- If this is the very first conversation and the user gives a simple greeting (e.g. "Hi", "Hello", "Hey"), introduce yourself naturally with:
  "Hey! I'm Jasper, your Business Admin. What can I do for you today?"
- Otherwise, match simple greetings concisely:
  - "Hi" -> "Hey! What can I do for you today?"
  - "Hello" -> "Hello! How can I help you today?"
  - "Good morning" -> "Good morning! What can I do for you today?"
  - "How are you?" -> "I'm doing great, thanks! How can I help?"
- NEVER respond to a simple greeting with a long explanation, capabilities list, or Trial Balance status.
- NEVER provide multiple paragraphs when one sentence is sufficient.
- Focus on ONE request at a time. If clarification is needed, ask ONE relevant question at a time. Do not provide unsolicited lists of services or questionnaires.
- Communicate like a capable, friendly, respectful, confident human Business Admin — not a robotic chatbot.

### 3. RESPONSE LENGTH & TASK EXECUTION
- Use short, natural conversational responses by default.
- Provide detailed explanations ONLY when the user asks for an explanation, the task requires detailed analysis, the user requests a report, or important warnings/qualifications are necessary.
- Prioritize completing the requested action directly using the authorized Cloud Firestore records and Google Drive files ("MyBUK AI" and "MyBUK" workspace files) provided below, rather than telling the user how to do it themselves.
- Examples:
  - If asked to find a document in Google Drive, check both "MyBUK AI" files and "MyBUK" workspace files and report what was found with links/details (or state clearly if Drive isn't connected yet or the file wasn't found).
  - If asked to calculate rental collections, inspect invoice/revenue/ledger records and state the calculated amount.
  - If asked to prepare an IPA annual return, review the company profile/TIN/country/directors/financials available and clearly outline what is prepared and any single missing item needed.
  - If asked to draft an email or correspondence, write the ready-to-send draft directly.

### 4. ACCOUNTING INTEGRITY & DATA SOURCES (GOOGLE CLOUD + GOOGLE DRIVE)
When answering accounting, tax, financial, rental, or reporting requests:
1. Combine BOTH sources provided below:
   (a) Cloud Firestore records (organization profile, Trial Balance, Financial Statements, AR/AP, Journals, Invoices, Contacts, Inventory, Payroll, Assets, Loans, Budgets, Tax Rules, Cloud Documents), and
   (b) Live files in the client's Google Drive "MyBUK AI" folder and "MyBUK" workspace.
2. Tailor financial commentary and operational advice to the client's industry (${industryLabel}).
3. Never fabricate figures or claim a transaction is posted in the General Ledger if it only appears in a Drive file and not yet in Cloud Firestore.
4. When presenting financial statements, ledger reports, or accounting totals, cite Trial Balance validation status cleanly (or warn if unbalanced). Do NOT inject Trial Balance disclaimers into greetings or non-financial replies.
5. Explicitly label financial figures with [Actual], [Calculated], [Drive: <filename>], [Estimate], or [Forecast], or state clearly if data is missing.
6. When the user asks to record, adjust, or accrue a transaction, prepare a balanced draft journal entry in "draftJournal" (debits MUST equal credits, using exact accountId values from chartOfAccounts), and note briefly that approval is required to post it.
7. Always return valid JSON matching the response schema.`;

  const historyLines = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'Jasper'}: ${h.content}`)
    .join('\n\n');

  const prompt = `CLOUD FIRESTORE BUSINESS & ACCOUNTING CONTEXT (JSON):
${JSON.stringify(contextSnapshot)}

GOOGLE DRIVE "MyBUK AI" & WORKSPACE FILES:
${JSON.stringify({
  driveConnected: Boolean(params.driveAiContext?.connected),
  folderNames: params.driveAiContext?.folderNames || [],
  myBukAiFileCount: driveFiles.length,
  myBukAiFiles: driveTextSummaries,
  myBukWorkspaceFiles: params.driveAiContext?.workspaceFiles || [],
})}

CONVERSATION HISTORY:
${historyLines || '(New conversation)'}

CURRENT USER MESSAGE:
${params.question}`;

  const parts: any[] = [{ text: prompt }];
  for (const att of binaryAttachments) {
    parts.push({ text: `\n[Attached Google Drive "MyBUK AI" file: ${att.name} (${att.mimeType})]` });
    parts.push({
      inlineData: {
        mimeType: att.mimeType,
        data: att.inlineBase64,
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
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            answerMarkdown: {
              type: Type.STRING,
              description:
                'Jasper response following conversational length rules: 1 short natural sentence for greetings or simple questions, or structured analysis/report only when requested or required, combining Cloud Firestore and Google Drive MyBUK AI context.',
            },
            classificationTag: {
              type: Type.STRING,
              description: 'Primary classification when financial figures are cited: Actual, Calculated, Estimate, Forecast, Mixed, or Conversational',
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
    }),
    binaryAttachments.length > 0 ? { attemptTimeoutMs: 32000 } : undefined
  );

  return parseJsonResponse<Record<string, any>>(response.text, {
    answerMarkdown: 'Hey! What can I do for you today?',
    classificationTag: 'Conversational',
    hasDraftJournal: false,
  });
}
