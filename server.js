// server.ts
import "dotenv/config";
import express2 from "express";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";

// src/server/routes.ts
import express from "express";

// src/lib/firebase-admin.ts
import { initializeApp, getApps } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

// firebase-applet-config.json
var firebase_applet_config_default = {
  projectId: "gen-lang-client-0070682113",
  appId: "1:282269151174:web:216a120b80890773204cc7",
  apiKey: "AIzaSyASqHmDAESumXMISVVtgAkxthPYNpiiEEA",
  authDomain: "gen-lang-client-0070682113.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-mybuk-1addd1cc-8c12-479f-b6b8-92ca10622a36",
  storageBucket: "gen-lang-client-0070682113.firebasestorage.app",
  messagingSenderId: "282269151174",
  measurementId: "",
  oAuthClientId: "282269151174-91aocb4i88r6vqfde0eoc8m6l0o6tkcr.apps.googleusercontent.com",
  recaptchaSiteKey: ""
};

// src/lib/firebase-admin.ts
if (!getApps().length) {
  initializeApp({
    projectId: firebase_applet_config_default.projectId
  });
}
var adminAuth = getAuth();

// src/middleware/auth.ts
var requireAuth = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ error: "Unauthorized: Missing authentication token" });
    return;
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: "Unauthorized: Empty authentication token" });
    return;
  }
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error("Error verifying Firebase ID token:", error);
    res.status(401).json({ error: "Unauthorized: Invalid or expired session token" });
  }
};

// src/server/geminiService.ts
import { GoogleGenAI, Type } from "@google/genai";
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      "Gemini API key is not configured in environment variables (Settings > Secrets)."
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
async function extractDocumentWithGemini(params) {
  const ai = getAiClient();
  const coaSummary = params.chartOfAccounts.map((a) => `${a.code} - ${a.name} (${a.accountType})`).join("\n");
  const prompt = `Analyze this business financial document (${params.fileName}) for a ${params.currency} SME accounting system.
Extract the factual details visible on the document. Do not invent numbers that are not present.
Choose the closest matching account code from this Chart of Accounts:
${coaSummary}`;
  const parts = [{ text: prompt }];
  if (params.fileBase64) {
    parts.unshift({
      inlineData: {
        mimeType: params.mimeType || "application/pdf",
        data: params.fileBase64
      }
    });
  }
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: { parts },
    config: {
      systemInstruction: "You are a careful financial document extraction engine. Return only structured JSON matching the schema.",
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          documentType: {
            type: Type.STRING,
            description: "One of: purchase_invoice, receipt, sales_invoice, bank_statement, payroll_record, tax_record, other"
          },
          counterpartyName: { type: Type.STRING },
          invoiceNumber: { type: Type.STRING },
          issueDate: { type: Type.STRING, description: "YYYY-MM-DD if present" },
          dueDate: { type: Type.STRING, description: "YYYY-MM-DD if present" },
          currency: { type: Type.STRING },
          subtotal: { type: Type.NUMBER },
          taxAmount: { type: Type.NUMBER },
          totalAmount: { type: Type.NUMBER },
          description: { type: Type.STRING },
          suggestedAccountCode: { type: Type.STRING },
          confidenceNotes: { type: Type.STRING }
        }
      }
    }
  });
  const text = (response.text ?? "{}").trim();
  return JSON.parse(text);
}
async function runAiAccountantChat(params) {
  const ai = getAiClient();
  const tb = params.financialContext.trialBalance;
  const st = params.financialContext.statements;
  const coaList = (tb.rows || []).map((r) => ({
    accountId: r.accountId,
    code: r.code,
    name: r.name,
    type: r.accountType,
    closingDebit: r.closingDebitCents / 100,
    closingCredit: r.closingCreditCents / 100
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
      netProfitAfterTax: st.profitAndLoss.netProfitAfterTaxCents / 100
    },
    balanceSheet: {
      balanced: st.balanceSheet.balanced,
      totalAssets: st.balanceSheet.totalAssetsCents / 100,
      currentAssets: st.balanceSheet.totalCurrentAssetsCents / 100,
      nonCurrentAssets: st.balanceSheet.totalNonCurrentAssetsCents / 100,
      totalLiabilities: st.balanceSheet.totalLiabilitiesCents / 100,
      totalEquity: st.balanceSheet.totalEquityCents / 100
    },
    cashFlow: {
      openingCash: st.cashFlow.openingCashCents / 100,
      operatingCashFlow: st.cashFlow.operatingCashFlowCents / 100,
      investingCashFlow: st.cashFlow.investingCashFlowCents / 100,
      financingCashFlow: st.cashFlow.financingCashFlowCents / 100,
      closingCash: st.cashFlow.closingCashCents / 100
    },
    accountsReceivableOutstanding: params.financialContext.arAgeing.buckets.totalOutstandingCents / 100,
    accountsPayableOutstanding: params.financialContext.apAgeing.buckets.totalOutstandingCents / 100,
    chartOfAccounts: coaList,
    recentJournals: params.financialContext.recentJournals.slice(0, 15).map((j) => ({
      journalNumber: j.journalNumber,
      entryDate: j.entryDate,
      description: j.description,
      status: j.status,
      amount: j.totalDebitCents / 100
    })),
    taxConfigs: params.financialContext.taxConfigs
  };
  const systemInstruction = `You are the MyBUK AI Accountant for ${params.organizationName} (${params.country}, currency ${params.currency}, ${params.accountingBasis} accounting).
STRICT ACCOUNTING & INTEGRITY RULES:
1. Only cite figures from the verified accounting context provided below. Never fabricate numbers or claim a transaction has been posted when it has not.
2. Always reference the Trial Balance validation status before presenting financial statements as verified. If Trial Balance is not balanced, warn the user clearly.
3. Explicitly label every figure you present as one of: [Actual], [Calculated], [Estimate], or [Forecast], or note if information is missing/incomplete.
4. When the user asks to record, adjust, or accrue a transaction, you may prepare a balanced draft journal entry in "draftJournal" (debits MUST equal credits, using exact accountId values from chartOfAccounts), and clearly tell the user that their approval is required to post it.
5. Return valid JSON matching the response schema.`;
  const historyLines = params.history.slice(-8).map((h) => `${h.role === "user" ? "User" : "AI Accountant"}: ${h.content}`).join("\n\n");
  const prompt = `VERIFIED ACCOUNTING CONTEXT (JSON):
${JSON.stringify(contextSnapshot)}

CONVERSATION HISTORY:
${historyLines || "(New conversation)"}

CURRENT USER QUESTION:
${params.question}`;
  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answerMarkdown: {
            type: Type.STRING,
            description: "Clear, well-structured accounting explanation citing Trial Balance validation and explicitly distinguishing Actual vs Calculated vs Estimate vs Forecast."
          },
          classificationTag: {
            type: Type.STRING,
            description: "Primary classification of figures used: Actual, Calculated, Estimate, Forecast, or Mixed"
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
                    creditAmount: { type: Type.NUMBER }
                  }
                }
              }
            }
          }
        }
      }
    }
  });
  const text = (response.text ?? "{}").trim();
  return JSON.parse(text);
}

// src/server/routes.ts
var SUBSCRIPTION_LIMITS = {
  starter: { label: "Starter", maxBusinesses: 1, maxUsers: 2, pricePgkMonthly: 0, aiMonthlyQuota: 50 },
  business: { label: "Business", maxBusinesses: 3, maxUsers: 5, pricePgkMonthly: 149, aiMonthlyQuota: 300 },
  professional: { label: "Professional", maxBusinesses: 10, maxUsers: 15, pricePgkMonthly: 349, aiMonthlyQuota: 1500 },
  accountant: { label: "Accountant", maxBusinesses: 50, maxUsers: 40, pricePgkMonthly: 699, aiMonthlyQuota: 5e3 },
  enterprise: { label: "Enterprise", maxBusinesses: 999, maxUsers: 999, pricePgkMonthly: 1499, aiMonthlyQuota: 99999 }
};
function createMyBukRouter() {
  const router = express.Router();
  router.get("/plans", (_req, res) => {
    res.json({ plans: SUBSCRIPTION_LIMITS });
  });
  router.use(requireAuth);
  router.post("/ai/extract-document", async (req, res) => {
    try {
      const fileName = String(req.body?.fileName || "Document").trim();
      const mimeType = String(req.body?.mimeType || "application/pdf").trim();
      const fileBase64 = typeof req.body?.fileBase64 === "string" ? req.body.fileBase64 : "";
      const currency = String(req.body?.currency || "PGK").trim();
      const chartOfAccounts = Array.isArray(req.body?.chartOfAccounts) ? req.body.chartOfAccounts : [];
      if (!fileBase64) {
        res.status(400).json({ error: "Document file content is required for extraction." });
        return;
      }
      const extractedDataJson = await extractDocumentWithGemini({
        fileName,
        mimeType,
        fileBase64,
        currency,
        chartOfAccounts
      });
      res.json({ extractedDataJson });
    } catch (error) {
      console.error("Gemini document extraction failed:", error);
      res.status(500).json({ error: error?.message || "Document extraction failed." });
    }
  });
  router.post("/ai/chat", async (req, res) => {
    try {
      const organizationName = String(req.body?.organizationName || "MyBUK Organization").trim();
      const currency = String(req.body?.currency || "PGK").trim();
      const accountingBasis = String(req.body?.accountingBasis || "accrual").trim();
      const country = String(req.body?.country || "Papua New Guinea").trim();
      const question = String(req.body?.question || "").trim();
      const history = Array.isArray(req.body?.history) ? req.body.history : [];
      const financialContext = req.body?.financialContext;
      if (!question || !financialContext) {
        res.status(400).json({ error: "Financial question and verified context are required." });
        return;
      }
      const reply = await runAiAccountantChat({
        organizationName,
        currency,
        accountingBasis,
        country,
        question,
        history,
        financialContext
      });
      res.json({ reply });
    } catch (error) {
      console.error("AI Accountant chat failed:", error);
      res.status(500).json({ error: error?.message || "AI Accountant is temporarily unavailable." });
    }
  });
  return router;
}

// server.ts
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var app = express2();
app.set("trust proxy", 1);
app.use(express2.json({ limit: "25mb" }));
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});
app.use("/api", createMyBukRouter());
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
var PORT = Number(process.env.PORT) || 3e3;
var server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyBUK server listening on port ${PORT}`);
});
server.requestTimeout = 3e5;
server.headersTimeout = 65e3;
server.keepAliveTimeout = 6e4;
var distDir = path.join(__dirname, "dist");
var distIndex = path.join(distDir, "index.html");
var isDev = process.env.NODE_ENV !== "production";
if (isDev) {
  try {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } catch (e) {
    console.warn("Vite middleware initialization warning:", e);
  }
} else if (fs.existsSync(distDir)) {
  app.use(express2.static(distDir));
  app.get("*", (_req, res) => {
    if (fs.existsSync(distIndex)) {
      res.sendFile(distIndex);
    } else {
      res.status(404).send("Built assets missing");
    }
  });
}
