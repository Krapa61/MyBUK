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
  question: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  financialContext: {
    trialBalance: any;
    statements: any;
    arAgeing: any;
    apAgeing: any;
    recentJournals: any[];
    taxConfigs: any[];
    budgetsCount: number;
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
    closingDebit: r.closingDebitCents / 100,
    closingCredit: r.closingCreditCents / 100,
  }));

  const contextSnapshot = {
    organization: params.organizationName,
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
  };

  const systemInstruction = `You are the MyBUK AI Accountant for ${params.organizationName} (${params.country}, currency ${params.currency}, ${params.accountingBasis} accounting).
STRICT ACCOUNTING & INTEGRITY RULES:
1. Only cite figures from the verified accounting context provided below. Never fabricate numbers or claim a transaction has been posted when it has not.
2. Always reference the Trial Balance validation status before presenting financial statements as verified. If Trial Balance is not balanced, warn the user clearly.
3. Explicitly label every figure you present as one of: [Actual], [Calculated], [Estimate], or [Forecast], or note if information is missing/incomplete.
4. When the user asks to record, adjust, or accrue a transaction, you may prepare a balanced draft journal entry in "draftJournal" (debits MUST equal credits, using exact accountId values from chartOfAccounts), and clearly tell the user that their approval is required to post it.
5. Return valid JSON matching the response schema.`;

  const historyLines = params.history
    .slice(-8)
    .map((h) => `${h.role === 'user' ? 'User' : 'AI Accountant'}: ${h.content}`)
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
  }));

  return parseJsonResponse<Record<string, any>>(response.text, {
    answerMarkdown: 'No response generated.',
    classificationTag: 'Actual',
    hasDraftJournal: false,
  });
}
