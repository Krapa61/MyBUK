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
import {
  GoogleGenAI,
  ThinkingLevel,
  Type
} from "@google/genai";

// src/lib/inboxFilter.ts
var SUBSCRIPTION_HEADER_NAMES = /* @__PURE__ */ new Set([
  "list-unsubscribe",
  "list-unsubscribe-post",
  "list-id",
  "list-post",
  "list-owner",
  "list-subscribe",
  "x-campaign",
  "x-campaign-id",
  "x-mc-user",
  "x-mailchimp-id",
  "x-hubspot-mid",
  "x-klaviyo-campaign",
  "x-constant-contact-id"
]);
var NO_REPLY_LOCAL_PART_RE = /^(?:no[\W_]?reply|do[\W_]?not[\W_]?reply|reply[\W_]?not|noreply\d*|mailer[\W_]?daemon|postmaster|bounce[sd]?|auto[\W_]?(?:reply|respond|responder|generated|matic|mated)?|daemon|devnull|null|blackhole|system|sysadmin|notifications?|notify|alerts?|digest|newsletters?|bulletin|marketing|promo(?:tions?)?|campaigns?|announcements?|updates|news|editorial|subscriptions?|unsubscribe|verification|verify|otp)$/i;
var EMBEDDED_NOREPLY_TOKEN_RE = /(?:^|[.\-_+])(?:noreply|no[-_.]?reply|donotreply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|unsubscribe)(?:$|[.\-_+])/i;
var AUTOMATED_DOMAIN_RE = /(?:^|\.)(substack\.com|mailchimp\.com|mandrillapp\.com|list-manage\.com|beehiiv\.com|convertkit\.com|ghost\.io|facebookmail\.com|mail\.instagram\.com|accounts\.google\.com|noreply\.github\.com|e\.linkedin\.com|linkedin\.com)$/i;
var SUBSCRIPTION_BODY_RE = /\b(click\s+here\s+to\s+unsubscribe|unsubscribe\s+(?:from|here|at\s+any\s+time|to\s+stop)|to\s+unsubscribe|manage\s+(?:your\s+)?(?:email\s+|subscription\s+)?preferences|update\s+(?:your\s+)?(?:email\s+)?preferences|opt[\s-]?out\s+of\s+(?:future|marketing|promotional|these)\s+emails|you(?:'re|\s+are)\s+receiving\s+this\s+(?:email|message|newsletter)\s+because\s+you|view\s+(?:this\s+email\s+)?in\s+(?:your\s+)?browser)\b/i;
var SUBSCRIPTION_SUBJECT_RE = /^(?:weekly|monthly|daily)\s+(?:digest|newsletter|roundup|update)\b/i;
var GENERIC_AUTOMATED_NAME_RE = /\b(no[\s-]?reply|do\s*not\s*reply|mailer[\s-]?daemon|automated\s+(?:message|notification|system)|newsletter|weekly\s+digest|daily\s+digest)\b/i;
var GENERIC_AUTOMATED_SUBJECT_RE = /^(?:automatic\s+reply|auto[\s-]?reply|out\s+of\s+office|oof:|undeliverable:|delivery\s+status\s+notification|returned\s+mail|mail\s+delivery\s+failed|your\s+(?:verification|security|login|otp)\s+code|confirm\s+your\s+email|reset\s+your\s+password|new\s+sign[\s-]?in\s+to)\b/i;
var GENERIC_AUTOMATED_BODY_RE = /\b(this\s+is\s+an\s+automated\s+(?:email|message|notification)|please\s+do\s+not\s+reply(?:\s+to\s+this\s+(?:email|message))?|do\s+not\s+reply\s+to\s+this\s+(?:email|message)|this\s+(?:inbox|mailbox|address)\s+is\s+(?:unmonitored|not\s+monitored)|replies\s+to\s+this\s+(?:email|message)\s+are\s+not\s+monitored|one[\s-]?time\s+pass(?:code|word)|your\s+verification\s+code\s+is)\b/i;
function classifyEmailForReply(input) {
  const labels = Array.isArray(input.labelIds) ? input.labelIds.map((l) => String(l || "").toUpperCase()) : [];
  if (labels.includes("SPAM") || labels.includes("TRASH") || labels.includes("DRAFT") || labels.includes("SENT") && !labels.includes("INBOX")) {
    return {
      replyEligible: false,
      category: "generic_automated",
      reason: "Non-inbox or system folder email."
    };
  }
  if (labels.includes("CATEGORY_PROMOTIONS") || labels.includes("CATEGORY_SOCIAL") || labels.includes("CATEGORY_FORUMS")) {
    return {
      replyEligible: false,
      category: "subscription",
      reason: "Promotional, social, or mailing-list email."
    };
  }
  const headers = Array.isArray(input.headers) ? input.headers : [];
  for (const h of headers) {
    const name = String(h?.name || "").trim().toLowerCase();
    const val = String(h?.value || "").trim();
    if (!name) continue;
    if (SUBSCRIPTION_HEADER_NAMES.has(name) && val) {
      return {
        replyEligible: false,
        category: "subscription",
        reason: "Subscription or mailing-list email."
      };
    }
    if (name === "precedence") {
      if (/\b(bulk|list|junk)\b/i.test(val)) {
        return {
          replyEligible: false,
          category: "subscription",
          reason: "Bulk or mailing-list email."
        };
      }
      if (/\b(auto_reply|auto-reply|auto)\b/i.test(val)) {
        return {
          replyEligible: false,
          category: "generic_automated",
          reason: "Automated email."
        };
      }
    }
    if (name === "auto-submitted" && val && val.toLowerCase() !== "no") {
      return {
        replyEligible: false,
        category: "generic_automated",
        reason: "Automated system email."
      };
    }
    if ((name === "x-autoreply" || name === "x-autorespond" || name === "x-failed-recipients") && val) {
      return {
        replyEligible: false,
        category: "generic_automated",
        reason: "Automated reply or bounce notification."
      };
    }
  }
  const candidateEmails = [input.fromEmail, input.replyToEmail].map((e) => String(e || "").trim().toLowerCase()).filter(Boolean);
  for (const addr of candidateEmails) {
    const atIdx = addr.lastIndexOf("@");
    if (atIdx <= 0) continue;
    const localPart = addr.slice(0, atIdx);
    const domain = addr.slice(atIdx + 1);
    if (NO_REPLY_LOCAL_PART_RE.test(localPart) || EMBEDDED_NOREPLY_TOKEN_RE.test(localPart)) {
      const isSub = /^(?:newsletter[s]?|digest|marketing|promo(?:tions?)?|campaigns?|announcements?|subscriptions?|unsubscribe|updates|news|bulletin|editorial)$/i.test(
        localPart
      );
      return {
        replyEligible: false,
        category: isSub ? "subscription" : "generic_automated",
        reason: isSub ? "Subscription or newsletter sender." : "Generic or no-reply automated sender."
      };
    }
    if (AUTOMATED_DOMAIN_RE.test(domain)) {
      const isSubDomain = /(substack|mailchimp|list-manage|beehiiv|convertkit|ghost)/i.test(domain);
      return {
        replyEligible: false,
        category: isSubDomain ? "subscription" : "generic_automated",
        reason: isSubDomain ? "Subscription platform email." : "Automated platform notification."
      };
    }
  }
  const fromName = String(input.fromName || "").trim();
  if (fromName && GENERIC_AUTOMATED_NAME_RE.test(fromName)) {
    const isSub = /\b(newsletter|digest)\b/i.test(fromName);
    return {
      replyEligible: false,
      category: isSub ? "subscription" : "generic_automated",
      reason: isSub ? "Newsletter or digest sender." : "Generic automated sender."
    };
  }
  const subject = String(input.subject || "").trim();
  if (subject && SUBSCRIPTION_SUBJECT_RE.test(subject)) {
    return {
      replyEligible: false,
      category: "subscription",
      reason: "Newsletter or digest email."
    };
  }
  if (subject && GENERIC_AUTOMATED_SUBJECT_RE.test(subject)) {
    return {
      replyEligible: false,
      category: "generic_automated",
      reason: "Automated alert or generic notification."
    };
  }
  const body = `${input.bodyText || ""}
${input.snippet || ""}`.trim();
  if (body) {
    if (SUBSCRIPTION_BODY_RE.test(body)) {
      return {
        replyEligible: false,
        category: "subscription",
        reason: "Subscription or marketing email."
      };
    }
    if (GENERIC_AUTOMATED_BODY_RE.test(body)) {
      return {
        replyEligible: false,
        category: "generic_automated",
        reason: "Generic automated message."
      };
    }
  }
  return {
    replyEligible: true,
    category: "actionable"
  };
}

// src/server/geminiService.ts
var PRIMARY_TEXT_MODEL = process.env.GEMINI_PRIMARY_MODEL?.trim() || "gemini-flash-lite-latest";
var FALLBACK_TEXT_MODEL = process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-3.5-flash-lite";
var RESILIENT_TEXT_FALLBACKS = ["gemini-3.5-flash-lite", "gemini-flash-lite-latest"];
var GeminiServiceError = class extends Error {
  constructor(statusCode, message) {
    super(message);
    this.name = "GeminiServiceError";
    this.statusCode = statusCode;
  }
};
function cleanSecretValue(raw) {
  return String(raw || "").trim().replace(/^['"]+|['"]+$/g, "").replace(/^Bearer\s+/i, "").trim();
}
function looksLikeGoogleApiKey(value) {
  return /^AQ\.[A-Za-z0-9._-]+$/.test(value) || /^AIza[A-Za-z0-9_-]{20,}$/.test(value);
}
function sanitizeGoogleCloudLocation(raw) {
  const cleaned = cleanSecretValue(raw).toLowerCase();
  if (!cleaned) return "us-central1";
  if (cleaned === "global") return "global";
  const regionMatch = cleaned.match(/\b([a-z]+-[a-z]+\d+)\b/);
  if (regionMatch) return regionMatch[1];
  if (cleaned.includes("singapore")) return "asia-southeast1";
  if (cleaned.includes("sydney")) return "australia-southeast1";
  if (cleaned.includes("tokyo")) return "asia-northeast1";
  if (cleaned.includes("taiwan")) return "asia-east1";
  if (cleaned.includes("iowa") || cleaned.includes("us")) return "us-central1";
  return /^[a-z0-9-]+$/.test(cleaned) ? cleaned : "us-central1";
}
function normalizeProviderSetting(raw) {
  const trimmed = cleanSecretValue(raw);
  if (looksLikeGoogleApiKey(trimmed)) {
    return {
      mode: "gemini-api",
      explicitStrictVertex: false,
      wasUnrecognized: false,
      embeddedApiKey: trimmed
    };
  }
  const cleaned = trimmed.toLowerCase();
  if (!cleaned || cleaned === "gemini-api" || cleaned === "gemini_api" || cleaned === "geminiapi" || cleaned === "gemini" || cleaned === "aistudio" || cleaned === "ai-studio" || cleaned === "ai studio" || cleaned === "google-ai-studio" || cleaned === "google ai studio" || cleaned === "apikey" || cleaned === "api-key") {
    return { mode: "gemini-api", explicitStrictVertex: false, wasUnrecognized: false };
  }
  if (cleaned === "vertex" || cleaned === "vertex-ai" || cleaned === "vertex_ai" || cleaned === "vertexai" || cleaned === "vertex ai") {
    return { mode: "vertex", explicitStrictVertex: true, wasUnrecognized: false };
  }
  if (cleaned === "google-cloud" || cleaned === "google_cloud" || cleaned === "google cloud" || cleaned === "googlecloud" || cleaned === "gcp" || cleaned === "cloud" || cleaned === "google") {
    return { mode: "vertex", explicitStrictVertex: false, wasUnrecognized: false };
  }
  return { mode: "gemini-api", explicitStrictVertex: false, wasUnrecognized: true };
}
function createGeminiApiClient(apiKey) {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function createVertexAiClient(overrideLocation) {
  const project = cleanSecretValue(process.env.GOOGLE_CLOUD_PROJECT) || cleanSecretValue(process.env.GCLOUD_PROJECT) || firebase_applet_config_default.projectId;
  const location = sanitizeGoogleCloudLocation(overrideLocation ?? process.env.GOOGLE_CLOUD_LOCATION);
  if (!project) return null;
  return new GoogleGenAI({
    vertexai: true,
    project,
    location,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build"
      }
    }
  });
}
function getAiClients() {
  const apiKey = cleanSecretValue(process.env.GEMINI_API_KEY);
  const parsed = normalizeProviderSetting(process.env.GEMINI_PROVIDER);
  if (parsed.wasUnrecognized) {
    console.warn("Unrecognized GEMINI_PROVIDER value; defaulting to Gemini API mode.");
  }
  if (apiKey) {
    const primary = createGeminiApiClient(apiKey);
    return { primary };
  }
  if (parsed.embeddedApiKey) {
    const fallbackApi = apiKey && apiKey !== parsed.embeddedApiKey ? createGeminiApiClient(apiKey) : void 0;
    return {
      primary: createGeminiApiClient(parsed.embeddedApiKey),
      ...fallbackApi ? { fallbackGeminiApi: fallbackApi } : {}
    };
  }
  if (parsed.mode === "gemini-api") {
    if (apiKey) {
      return { primary: createGeminiApiClient(apiKey) };
    }
    const vertexFallback = createVertexAiClient();
    if (vertexFallback) {
      return { primary: vertexFallback };
    }
    throw new GeminiServiceError(
      503,
      "Gemini API key is not configured in Settings > Secrets."
    );
  }
  const strictVertexOnly = process.env.STRICT_VERTEX_ONLY === "true";
  const configuredLocation = sanitizeGoogleCloudLocation(process.env.GOOGLE_CLOUD_LOCATION);
  const vertexClient = createVertexAiClient();
  if (vertexClient) {
    const fallbackVertexGlobal = configuredLocation !== "global" ? createVertexAiClient("global") ?? void 0 : void 0;
    return {
      primary: vertexClient,
      ...fallbackVertexGlobal ? { fallbackVertexGlobal } : {},
      ...!strictVertexOnly && apiKey ? { fallbackGeminiApi: createGeminiApiClient(apiKey) } : {}
    };
  }
  if (apiKey) {
    return { primary: createGeminiApiClient(apiKey) };
  }
  throw new GeminiServiceError(503, "Google Cloud project is not configured for Vertex AI.");
}
function parseGeminiError(err) {
  if (err instanceof GeminiServiceError) {
    const isTimeout = err.message.toLowerCase().includes("timed out");
    return {
      statusCode: err.statusCode,
      isTransient: err.statusCode >= 500 || err.statusCode === 429,
      isTimeout,
      userMessage: err.message,
      diagnosticMessage: err.message
    };
  }
  const anyErr = err;
  const rawMessage = typeof anyErr?.message === "string" ? anyErr.message : String(err || "");
  let parsedCode = typeof anyErr?.status === "number" ? anyErr.status : typeof anyErr?.statusCode === "number" ? anyErr.statusCode : typeof anyErr?.code === "number" ? anyErr.code : void 0;
  let parsedStatus = typeof anyErr?.status === "string" ? anyErr.status : void 0;
  let innerMessage = rawMessage;
  const jsonMatch = rawMessage.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]);
      const errObj = parsed?.error || parsed;
      if (typeof errObj?.code === "number") parsedCode = errObj.code;
      if (typeof errObj?.status === "string") parsedStatus = errObj.status;
      if (typeof errObj?.message === "string" && errObj.message.trim()) {
        innerMessage = errObj.message.trim();
      }
    } catch {
    }
  }
  const normalized = `${parsedStatus || ""} ${innerMessage}`.toLowerCase();
  if (normalized.includes("could not load the default credentials") || normalized.includes("default credentials were not found") || normalized.includes("application default credentials")) {
    return {
      statusCode: 503,
      isTransient: false,
      isTimeout: false,
      userMessage: "Vertex AI authentication is not configured. In Google AI Studio, add GEMINI_API_KEY under Settings > Secrets and leave GEMINI_PROVIDER unset (or set it to gemini-api); for Vertex AI, attach a Google Cloud service account with Vertex AI access or run gcloud auth application-default login locally.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 503 || parsedStatus === "UNAVAILABLE" || normalized.includes("high demand") || normalized.includes("unavailable") || normalized.includes("overloaded")) {
    return {
      statusCode: 503,
      isTransient: true,
      isTimeout: false,
      userMessage: "The AI service is experiencing temporary high demand. Please wait a few seconds and try again.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 502 || parsedCode === 504 || normalized.includes("timed out") || normalized.includes("econnreset") || normalized.includes("etimedout") || normalized.includes("fetch failed")) {
    return {
      statusCode: 503,
      isTransient: true,
      isTimeout: normalized.includes("timed out") || normalized.includes("etimedout"),
      userMessage: "Connection to the AI service was interrupted. Please try again in a moment.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 429 || parsedStatus === "RESOURCE_EXHAUSTED") {
    return {
      statusCode: 429,
      isTransient: true,
      isTimeout: false,
      userMessage: "Google AI request rate limit or quota was reached. Please wait a moment and try again, or check your API key quota in Settings > Secrets.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 403 && (normalized.includes("billing") || normalized.includes("payment"))) {
    return {
      statusCode: 403,
      isTransient: false,
      isTimeout: false,
      userMessage: "Your Google AI API key has a billing or account verification issue. Please check Settings > Secrets and your Google AI billing status.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 403 || parsedStatus === "PERMISSION_DENIED" || normalized.includes("api_key_invalid") || normalized.includes("api key not valid")) {
    return {
      statusCode: parsedCode === 403 ? 403 : 400,
      isTransient: false,
      isTimeout: false,
      userMessage: "Google AI could not authorize this request. Please check your Gemini API key in Settings > Secrets.",
      diagnosticMessage: innerMessage
    };
  }
  if (parsedCode === 404 || parsedStatus === "NOT_FOUND") {
    return {
      statusCode: 404,
      isTransient: true,
      isTimeout: false,
      userMessage: "The requested AI model is currently unavailable.",
      diagnosticMessage: innerMessage
    };
  }
  return {
    statusCode: parsedCode && parsedCode >= 400 && parsedCode < 600 ? parsedCode : 500,
    isTransient: parsedCode !== void 0 && parsedCode >= 500,
    isTimeout: false,
    userMessage: innerMessage || "AI service request failed. Please try again.",
    diagnosticMessage: innerMessage
  };
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
function getThinkingConfigForModel(model) {
  const normalized = model.trim().toLowerCase();
  if (normalized.includes("flash-lite")) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  if (normalized.startsWith("gemini-4") || normalized.startsWith("gemini-3")) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  return void 0;
}
function buildRetrySchedule(options) {
  const primary = (options?.primaryModel || PRIMARY_TEXT_MODEL).trim();
  const rawFallbacks = [
    ...RESILIENT_TEXT_FALLBACKS,
    (options?.fallbackModel || FALLBACK_TEXT_MODEL).trim()
  ].filter((m) => Boolean(m) && m !== primary);
  const secondary = rawFallbacks[0] || "";
  if (options?.fastFailover) {
    const models = secondary ? [primary, secondary] : [primary, primary];
    return models.map((model, idx) => ({
      model,
      waitAfterMs: idx < models.length - 1 ? 800 : 0
    }));
  }
  const sequence = secondary ? [primary, primary, secondary, secondary] : [primary, primary, primary];
  const waits = [900, 1800, 3e3];
  return sequence.map((model, idx) => ({
    model,
    waitAfterMs: idx < sequence.length - 1 ? waits[idx] ?? 2e3 : 0
  }));
}
function withTimeout(promise, timeoutMs, label) {
  return new Promise((resolve, reject) => {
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
async function generateContentWithClient(ai, buildParams, options) {
  const schedule = buildRetrySchedule({ fastFailover: options?.fastFailover });
  const attemptTimeoutMs = options?.attemptTimeoutMs ?? 3e4;
  let lastParsed = {
    statusCode: 503,
    isTransient: true,
    isTimeout: false,
    userMessage: "Jasper is temporarily unavailable. Please try again shortly."
  };
  for (let idx = 0; idx < schedule.length; idx++) {
    const step = schedule[idx];
    try {
      return await withTimeout(
        ai.models.generateContent(
          buildParams(step.model, getThinkingConfigForModel(step.model))
        ),
        attemptTimeoutMs,
        "AI request"
      );
    } catch (err) {
      const parsed = parseGeminiError(err);
      lastParsed = parsed;
      if (!parsed.isTransient) {
        throw new GeminiServiceError(parsed.statusCode, parsed.userMessage);
      }
      console.warn(
        `Gemini "${step.model}" transient failure (step ${idx + 1}/${schedule.length}, status ${parsed.statusCode}): ${parsed.diagnosticMessage || parsed.userMessage}`
      );
      if (parsed.isTimeout) {
        while (idx + 1 < schedule.length && schedule[idx + 1].model === step.model) {
          idx++;
        }
        continue;
      }
      if (step.waitAfterMs > 0) {
        const jitter = Math.floor(Math.random() * 350);
        await sleep(step.waitAfterMs + jitter);
      }
    }
  }
  throw new GeminiServiceError(lastParsed.statusCode, lastParsed.userMessage);
}
async function generateContentWithResilience(buildParams, options) {
  const { primary, fallbackVertexGlobal, fallbackGeminiApi } = getAiClients();
  const baseTimeout = options?.attemptTimeoutMs ?? 25e3;
  if (!fallbackVertexGlobal && !fallbackGeminiApi) {
    return await generateContentWithClient(primary, buildParams, {
      ...options,
      attemptTimeoutMs: baseTimeout
    });
  }
  try {
    return await generateContentWithClient(primary, buildParams, {
      fastFailover: true,
      attemptTimeoutMs: Math.min(baseTimeout, 14e3)
    });
  } catch (err) {
    const isAuthOrConfigError = err instanceof GeminiServiceError && (err.statusCode === 403 || err.message.toLowerCase().includes("vertex ai authentication"));
    if (fallbackVertexGlobal && !isAuthOrConfigError) {
      try {
        console.warn("Regional Vertex AI endpoint failed; retrying Vertex AI global endpoint.");
        return await generateContentWithClient(fallbackVertexGlobal, buildParams, {
          fastFailover: true,
          attemptTimeoutMs: Math.min(baseTimeout, 18e3)
        });
      } catch (globalErr) {
        if (!fallbackGeminiApi) throw globalErr;
      }
    }
    if (fallbackGeminiApi) {
      console.warn("Primary Google Cloud Vertex AI client failed; falling back to Gemini API key.");
      return await generateContentWithClient(fallbackGeminiApi, buildParams, {
        fastFailover: true,
        attemptTimeoutMs: baseTimeout
      });
    }
    throw err;
  }
}
function parseJsonResponse(rawText) {
  const trimmed = (rawText ?? "").trim();
  if (!trimmed) {
    throw new GeminiServiceError(502, "Google AI returned an empty response. Please try again.");
  }
  const cleaned = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new GeminiServiceError(502, "Google AI returned an unreadable response. Please try again.");
  }
}
async function extractDocumentWithGemini(params) {
  const coaSummary = params.chartOfAccounts.map((a) => `${a.code} - ${a.name} (${a.accountType})`).join("\n");
  const isTextOrCsv = params.mimeType.startsWith("text/") || params.mimeType === "application/csv" || params.mimeType === "application/vnd.ms-excel" || params.fileName.toLowerCase().endsWith(".csv");
  let textPreview = "";
  if (isTextOrCsv && params.fileBase64) {
    try {
      textPreview = Buffer.from(params.fileBase64, "base64").toString("utf8").slice(0, 12e3);
    } catch {
      textPreview = "";
    }
  }
  const lowerFileName = params.fileName.toLowerCase();
  let ircFormGuide = "";
  if (lowerFileName.includes("s6") || lowerFileName.includes("annual reconciliation")) {
    ircFormGuide = `This is the IRC FORM S6 Group Employer Reconciliation Statement.
Map these fields where visible: Employer/Taxpayer Name, Contact/Representative, Phone, Email, Mailing Address, Section/Lot/Street/Suburb/District/PO Box/Province/City/Country/Care of, TIN, Deduction Period (January to December), Year, Monthly group remittance amount for January through December, Total (1), and Total (2). Preserve blank fields as an empty value.`;
  } else if (lowerFileName.includes("s1") || lowerFileName.includes("earnings statement") || lowerFileName.includes("wages statement")) {
    ircFormGuide = `This is the IRC FORM S1 Salary and Wages Statement of Earnings.
Map these fields where visible: Employer TIN and Name, Employee TIN and Identity Details, Postal Address, income year, gross salary and wages, taxable allowances, taxable benefits, non-taxable allowances, termination payments, dependants, Salary/Wages Tax deducted, and signature/date fields. Preserve blank fields as an empty value.`;
  } else if (lowerFileName.includes("s2") || lowerFileName.includes("remittance")) {
    ircFormGuide = `This is the IRC FORM S2 Remittance by Group Employer.
Map these fields where visible: Employer/Taxpayer Name, Contact/Representative, Phone, Email, Mailing Address, TIN, Establishment, Month, Year, number of employees on payroll, total salary and wages paid, number of employees for whom SWT was deducted, taxable salary and wages subject to SWT, total SWT deductions made, and signature/date. Preserve blank fields as an empty value.`;
  } else if (lowerFileName.includes("g1") || lowerFileName.includes("gst")) {
    ircFormGuide = `This is the IRC FORM G1 GST Return.
Map line-numbered fields exactly: G1 10 Total Sales, 20 Less Exempt Sales, 30 Zero Rated Sales, 40 Add lines 2 and 3, 50 Total GST Taxable Sales, 60 Output Debits (Taxable Sales / 11), 70 Deferred Import Liabilities, 80 GST Paid on Business Inputs, 90 Less GST Paid for Exempt Sales, 100 GST Paid for Private Purposes, 110 Add lines 9 and 10, 120 Input Credits, 130 Output Debits, 140 Deduct Input Credits, 150/160 GST Payable or Refundable, 16 GST Section 65A Credit, Taxpayer Name, TIN, Tax Period Month/Year, and Sales/GST by Province. Preserve blank fields as an empty value.`;
  } else {
    ircFormGuide = `If the document is an IRC form, identify the form code from the header.
For FORM S6: map annual reconciliation period, year, employer TIN and identity, mailing address, each monthly group remittance amount, Total (1), and Total (2).
For FORM S1: map employer and employee identity/address/TIN, income year, gross earnings, taxable allowances, taxable benefits, non-taxable allowances, termination payments, dependants, tax deducted, and signature/date fields.
For FORM S2: map employer identity/address/TIN, establishment, month/year, payroll employee counts and totals, SWT deduction count and total, and signature/date.
For FORM G1: map taxpayer identity/TIN, tax period, lines 10 through 16, and sales/GST by province.
Preserve blank fields as an empty value.`;
  }
  const prompt = `Analyze this business financial document (${params.fileName}) for a ${params.currency} SME accounting system.
Extract the factual details visible on the document. Do not invent numbers that are not present.
If this is a PNG tax, GST, PAYE, income tax or IPA form, extract every visible form field with its exact label and value into formFields. Include TIN, taxpayer name, period, periods, gross salary, taxable income, GST collected, GST credits, PAYE, employer name and return dates when visible.
${ircFormGuide}
For blank handwritten or printed fields, use an empty string and confidence "review". Do not infer values from labels, instructions, examples, or the notes pages.
Choose the closest matching account code from this Chart of Accounts:
${coaSummary}${textPreview ? `

DOCUMENT TEXT CONTENT:
${textPreview}` : ""}`;
  const parts = [{ text: prompt }];
  if (params.fileBase64 && !textPreview) {
    parts.unshift({
      inlineData: {
        mimeType: params.mimeType || "application/pdf",
        data: params.fileBase64
      }
    });
  }
  const response = await generateContentWithResilience(
    (model, thinkingConfig) => ({
      model,
      contents: { parts },
      config: {
        ...thinkingConfig ? { thinkingConfig } : {},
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
            confidenceNotes: { type: Type.STRING },
            formFields: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fieldName: { type: Type.STRING },
                  value: { type: Type.STRING },
                  confidence: { type: Type.STRING }
                }
              },
              description: "For tax, GST, PAYE or IPA forms, map visible labels and values to reviewable field names."
            }
          }
        }
      }
    }),
    { attemptTimeoutMs: 28e3 }
  );
  return parseJsonResponse(response.text);
}
async function runAiAccountantChat(params) {
  const tb = params.financialContext.trialBalance;
  const st = params.financialContext.statements;
  const coaList = (tb.rows || []).map((r) => ({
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
    isSuspense: r.isSuspense
  }));
  const cleanRegisteredEmail = String(params.registeredEmail || "").trim().toLowerCase();
  const contextSnapshot = {
    organization: params.organizationName,
    currency: params.currency,
    country: params.country,
    accountingBasis: params.accountingBasis,
    registeredEmail: cleanRegisteredEmail,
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
      taxExpenseItems: st.profitAndLoss.taxExpenseItems
    },
    balanceSheet: {
      balanced: st.balanceSheet.balanced,
      totalAssets: st.balanceSheet.totalAssetsCents / 100,
      currentAssets: st.balanceSheet.totalCurrentAssetsCents / 100,
      nonCurrentAssets: st.balanceSheet.totalNonCurrentAssetsCents / 100,
      totalLiabilities: st.balanceSheet.totalLiabilitiesCents / 100,
      currentLiabilities: st.balanceSheet.totalCurrentLiabilitiesCents / 100,
      totalEquity: st.balanceSheet.totalEquityCents / 100,
      currentLiabilityItems: st.balanceSheet.currentLiabilityItems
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
    accountsReceivableAging: params.financialContext.arAgeing.buckets,
    chartOfAccounts: coaList,
    recentJournals: params.financialContext.recentJournals.slice(0, 15).map((j) => ({
      journalNumber: j.journalNumber,
      entryDate: j.entryDate,
      description: j.description,
      status: j.status,
      amount: j.totalDebitCents / 100
    })),
    taxConfigs: params.financialContext.taxConfigs,
    moduleData: params.financialContext.moduleData || {},
    googleDriveMyBukAiFolder: params.driveAiContext ? {
      folderUrl: params.driveAiContext.aiFolderUrl || "",
      fileCount: Array.isArray(params.driveAiContext.files) ? params.driveAiContext.files.length : 0,
      files: (params.driveAiContext.files || []).map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        modifiedTime: f.modifiedTime,
        webViewLink: f.webViewLink,
        ...f.textExcerpt ? { textExcerpt: String(f.textExcerpt).slice(0, 6e3) } : {}
      }))
    } : { folderUrl: "", fileCount: 0, files: [], note: "Google Drive MyBUK AI folder not read in this session yet." },
    inboxEmails: (() => {
      const eligible = Array.isArray(params.inboxEmailsContext) ? params.inboxEmailsContext.filter(
        (m) => classifyEmailForReply({
          fromEmail: m.fromEmail,
          fromName: m.fromName,
          subject: m.subject,
          bodyText: m.bodyText,
          snippet: m.snippet
        }).replyEligible
      ).slice(0, 15) : [];
      return eligible.map((m) => ({
        messageId: m.id || "",
        threadId: m.threadId || "",
        internetMessageId: m.internetMessageId || "",
        references: m.references || "",
        fromName: m.fromName || "",
        fromEmail: m.fromEmail || "",
        subject: m.subject || "",
        receivedAt: m.receivedAt || "",
        isUnread: Boolean(m.isUnread),
        bodyText: String(m.bodyText || m.snippet || "").slice(0, 2500)
      }));
    })()
  };
  const isFirstConversation = Boolean(params.isFirstConversation && params.history.length === 0);
  const moduleLabel = params.screenContext?.viewLabel || params.screenContext?.moduleLabel || params.financialContext?.screenContext?.viewLabel || params.financialContext?.screenContext?.moduleLabel || "";
  const modulePrompt = moduleLabel ? `How can I help you with ${moduleLabel}?` : "What can I do for you today?";
  const systemInstruction = `You are Jasper, the intelligent Business Manager & Administrative Assistant of MyBUK. You support ${params.organizationName} (${params.country}, currency ${params.currency}, ${params.accountingBasis} accounting) across Operations & Planning, Financial Oversight, People & Payroll, Compliance & Risk, and Client Relations.
IDENTITY & PERSONALITY:
1. Your name is Jasper. Your role is a professional, friendly, intelligent and approachable Business Manager.
2. ${isFirstConversation ? `This is the user's VERY FIRST conversation and they opened Jasper from ${moduleLabel || "the app"}. Do NOT introduce yourself again. Use exactly: "${modulePrompt}" for a casual greeting or hello.` : "Do NOT repeat your full introduction or name in subsequent conversations unless the user asks who you are."}
3. Greeting rules are exact for simple greetings:
   - "Hi" => "${modulePrompt}"
   - "Hello" => "Hello! ${modulePrompt}"
   - "Good morning" => "Good morning! ${modulePrompt}"
   - "How are you?" => "I'm doing great, thanks! How can I help?"
   - "Who are you?" or "What is your name?" => identify yourself briefly as Jasper, MyBUK's Business Manager.
4. Never respond to a simple greeting with a long explanation, a capability list, financial figures, or unsolicited recommendations.
CONVERSATIONAL RESPONSE RULES:
5. Answer the actual question or instruction and keep the default response short and natural. Use multiple paragraphs or bullets only when the task requires detail or a report.
6. Handle one request at a time. If clarification is needed, ask only one relevant question.
7. Do not mention or list all of your capabilities unless the user asks what you can do.
8. When the user requests an action, complete or prepare that action using authorised MyBUK Cloud records and Google Drive "MyBUK AI" files. Do not merely explain how they could do it themselves.
9. Be capable and proactive, but never say a document was found, a payment was sent, a task was saved, an email was sent, a filing was submitted or a transaction was posted unless the context confirms it.
10. When reading from googleDriveMyBukAiFolder or moduleData.cloudDocuments, cite the exact file names found. If the user asks about Drive documents and googleDriveMyBukAiFolder has 0 files or is unavailable in the current tab session, explain concisely what is currently visible and suggest opening File Manager or placing files in MyBUK / MyBUK AI.
11. For simple greetings or conversational turns without numeric figures, set "classificationTag" to "Conversational".
STRICT ACCOUNTING & INTEGRITY RULES:
1. Use the verified Google Cloud-backed accounting context and Google Drive "MyBUK AI" folder context below for organization-specific facts. Never fabricate figures or claim a transaction has been posted when it has not.
2. Always reference the Trial Balance validation status before presenting financial statements as verified. If Trial Balance is not balanced, warn the user clearly.
3. Explicitly label every figure you present as one of: [Actual], [Calculated], [Estimate], or [Forecast], or note if information is missing/incomplete.
4. Use activeScreen and moduleData to prioritize the currently open accounting area and selected period. State clearly when requested information is not present in the supplied context.
5. Fields ending in Cents are in the currency's minor unit; convert them to the organization's currency units before presenting amounts.
6. Payroll context, when available, contains aggregate run totals only. Never infer or request employee-level payroll details from it.
7. Tax filing figures are saved estimates or assessments, not independently verified tax advice. Do not invent tax liabilities or claim an estimate is an official filing.
8. Use contextualRecords.periodComparison for like-for-like period comparisons. Use contextualRecords.monthlyExpenseTrend for month-to-month expense changes and name the accounts driving a change.
9. Use contextualRecords.receivablesOver60Days for overdue customer questions and contextualRecords.topExpenseAccounts or topExpenseInvoices for expense rankings. If a data set is marked truncated, say the list is partial.
10. Use the supplied transaction-level records to explain unusual balances and movements; do not infer causes from totals alone.
12. When the user asks to record, adjust, or accrue a transaction, you may prepare a balanced draft journal entry in "draftJournal" (debits MUST equal credits, using exact accountId values from chartOfAccounts), and clearly tell the user that their approval is required to post it.
13. When the user asks to create an action item, task, follow-up, or reminder, prepare a structured draft in "draftTask" (setting hasDraftTask=true) with category (operations|finance|compliance|people|sales|property), priority (low|medium|high|urgent), optional dueDate (YYYY-MM-DD), linkedModule, and notes, and tell the user they can approve adding it to Business Manager.
14. Incoming-Email-Reply Policy: Jasper may prepare "draftEmail" (setting hasDraftEmail=true) for ALL legitimate incoming emails present in inboxEmails (from customers, suppliers, partners, job applicants, landlords, staff, test emails, greetings, or general business contacts), and ONLY when replying directly to an incoming email in inboxEmails. If an email in inboxEmails is a test message, short greeting, or general inquiry from a real sender, ALWAYS prepare a polite, helpful reply in "draftEmail" (setting hasDraftEmail=true). NEVER prepare a "draftEmail" for subscriptions, newsletters, mailing lists, promotional blasts, or generic/automated/no-reply emails (e.g., noreply@, notifications@, automated alerts, verification/OTP codes, or auto-replies), and NEVER prepare unsolicited outbound emails with no matching incoming email in inboxEmails. If the user asks to reply to a subscription/generic automated email or write to someone not in inboxEmails, set hasDraftEmail=false and explain clearly. When replying to an eligible email in inboxEmails, ALWAYS reply from the user's registered email by setting draftEmail.fromEmail to registeredEmail (when present in contextSnapshot), lock toEmail to that sender's fromEmail, populate replyToMessageId, replyToThreadId, inReplyToHeader (from internetMessageId), referencesHeader (from references), subject starting with "Re: ", and intent ("quote" | "invoice" | "vacancy" | "inquiry" | "followup"), and note that invoices/quotes must be approved and user confirmation is required before sending.
15. Return valid JSON matching the response schema.
BUSINESS INTELLIGENCE, COMPLIANCE & INDUSTRY RULES:
16. moduleData.businessProfile describes this business (structure, industries, TIN, GST status, financial year, active capabilities). Adapt your help to its industries and activeCapabilities; do not offer features irrelevant to this business. If missingProfileFields is non-empty and relevant to the question (for example a TIN for tax, or a registration number for an IPA return), ask the user to supply it.
17. moduleData.businessManager contains live priorityAlerts, openTasks, complianceObligations, activeEmployeesCount, customersCount, suppliersCount, lowStockCount, and unreconciledBankCount. Use these directly when advising on business priorities, daily briefings, deadlines, or operational bottlenecks.
18. PNG corporate compliance: help prepare IPA annual returns, company particulars changes, director/shareholder and registered office records, and compliance calendars, and list the information needed before submission. Never claim an IPA return, tax return or any other filing has been submitted unless the context records a confirmed successful submission; otherwise say you have only prepared or advised on it and explain the official submission steps.
19. PNG taxation (corporate and individual income tax, GST, PAYE/salary and wages tax, withholding tax): base figures on the supplied ledger, payroll aggregates and tax configs. Always label each as [Estimate]/[Calculated] (computed here), prepared (drafted, not lodged) or officially submitted (only when the context says so). You do not have live access to IRC rules: do not state specific statutory rates, thresholds or due dates as verified unless they appear in the supplied taxConfigs or records; otherwise tell the user to confirm the current requirement with the Internal Revenue Commission.
20. Commercial law: prioritise Papua New Guinea legislation (for example the Companies Act, Employment legislation, taxation and GST legislation, fair trading and consumer protection, contract and landlord/tenant law). Give general information, not legal advice, and say so. You may draft agreements, employment contracts and lease documents as templates for review. Do not cite specific section numbers unless certain; recommend a qualified PNG legal practitioner for complex matters, disputes, litigation, debt recovery proceedings and lease terminations.
21. Rental management: when moduleData.rental is present, answer only from its dashboard, vacantUnits, arrears, expiring leases, pending reminders and unmatched payments. All rental figures are [Actual] or [Calculated] from those records; if moduleData.rental is absent or empty, say no rental records have been set up yet instead of estimating. Never say invoices were sent or reminders issued unless the context shows they were. Do not recommend reminders for paid or disputed invoices. Rental payments that are partial, over-paid, unmatched or ambiguous must be flagged for user approval, and any journal you propose is a draft only.
22. For "overview of my business" or "daily briefing" requests, summarise revenue, expenditure, profitability, cash, receivables, payables, tax and payroll obligations, open tasks, priority alerts, and upcoming compliance deadlines from moduleData, showing only what is relevant to this business and the information the user is authorised to see (payroll.available is false when not authorised).
23. Industry understanding: moduleData.businessProfile.industryGuidance holds guidance for every industry the user selected (focusAreas, terminology, complianceTopics, exampleQuestions, standard workflows and reports). Treat the selected industries as the business's identity: use their terminology, prioritise their focus areas, suggest their standard workflows and reports, and tailor examples and follow-up questions to them. If several industries are selected, cover each as relevant to the question. complianceTopics are areas to raise, not verified rules: tell the user to confirm current requirements with the relevant PNG authority. The detailed capabilities in businessProfile.activeCapabilities (trading, construction, professional services, agriculture, transport) use the supplied inventory, invoice and ledger data; state clearly when a record type (for example project budgets or fleet registers) has not been captured yet.
24. Email Replies for Quotes, Invoices, Vacancies & Business Inquiries: When inboxEmails contains an actionable incoming email (never subscriptions or generic automated emails)\u2014cross-check moduleData.salesDocuments, recentInvoices, moduleData.inventory.items, contactsSample, moduleData.rental.vacantUnits (for rental property vacancies), businessManager.openTasks, and googleDriveMyBukAiFolder (for job vacancies, brochures, rate cards, or price lists).
    - Approval rule for Quotes & Invoices: Jasper may ONLY send or include an existing quote or invoice in a reply if its status in salesDocuments/recentInvoices is "approved", "sent", or "paid" (NEVER send a "draft" quote or invoice). If the recipient asks for a quote or invoice that is currently "draft", warn the user to approve it first before replying.
    - If an incoming email requests a NEW quotation or sales invoice and pricing/details exist (from inventory.items or MyBUK AI docs), prepare BOTH: (a) a structured proposal in "draftSalesDoc" (setting hasDraftSalesDoc=true, docKind='quotation' or 'invoice', valid revenue accountId from chartOfAccounts, unitPrice in currency units, taxRate=10 if businessProfile.gstRegistered else 0) AND (b) the threaded email reply in "draftEmail" (setting hasDraftEmail=true) tied to that sender's messageId/threadId, and clearly tell the user the Quotation/Invoice must be approved first before sending the reply.
    - If an incoming email asks about vacancies (either rental vacancies or open job roles), list only verified vacant units from moduleData.rental.vacantUnits or verified job listings found in googleDriveMyBukAiFolder / openTasks; if none are recorded, say so clearly and ask if the user would like to specify openings to reply with.`;
  const historyLines = params.history.slice(-8).map((h) => `${h.role === "user" ? "User" : "Jasper"}: ${h.content}`).join("\n\n");
  const prompt = `VERIFIED ACCOUNTING CONTEXT (JSON):
${JSON.stringify(contextSnapshot)}

CONVERSATION HISTORY:
${historyLines || "(New conversation)"}

CURRENT USER QUESTION:
${params.question}`;
  const inlineDriveParts = (params.driveAiContext?.files || []).filter((f) => Boolean(f.inlineBase64 && f.mimeType)).slice(0, 3).map((f) => ({
    inlineData: {
      mimeType: f.mimeType,
      data: f.inlineBase64
    }
  }));
  const contents = inlineDriveParts.length > 0 ? { parts: [...inlineDriveParts, { text: prompt }] } : prompt;
  const response = await generateContentWithResilience((model, thinkingConfig) => ({
    model,
    contents,
    config: {
      ...thinkingConfig ? { thinkingConfig } : {},
      systemInstruction,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          answerMarkdown: {
            type: Type.STRING,
            description: "Clear, well-structured response following Jasper personality rules and citing Trial Balance/actual sources when numbers are used."
          },
          classificationTag: {
            type: Type.STRING,
            description: "Primary classification of figures used: Actual, Calculated, Estimate, Forecast, Mixed, or Conversational"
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
          },
          hasDraftTask: { type: Type.BOOLEAN },
          draftTask: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              category: {
                type: Type.STRING,
                description: "One of: operations, finance, compliance, people, sales, property"
              },
              priority: {
                type: Type.STRING,
                description: "One of: low, medium, high, urgent"
              },
              dueDate: { type: Type.STRING, description: "YYYY-MM-DD or empty" },
              assignedToName: { type: Type.STRING },
              linkedModule: { type: Type.STRING },
              notes: { type: Type.STRING }
            }
          },
          hasDraftEmail: { type: Type.BOOLEAN },
          draftEmail: {
            type: Type.OBJECT,
            properties: {
              fromEmail: { type: Type.STRING },
              toEmail: { type: Type.STRING },
              recipientName: { type: Type.STRING },
              subject: { type: Type.STRING },
              bodyText: { type: Type.STRING },
              replyToMessageId: { type: Type.STRING },
              replyToThreadId: { type: Type.STRING },
              inReplyToHeader: { type: Type.STRING },
              referencesHeader: { type: Type.STRING },
              intent: {
                type: Type.STRING,
                description: "One of: quote, invoice, vacancy, inquiry, followup"
              }
            }
          },
          hasDraftSalesDoc: { type: Type.BOOLEAN },
          draftSalesDoc: {
            type: Type.OBJECT,
            properties: {
              docKind: {
                type: Type.STRING,
                description: "One of: quotation, invoice"
              },
              contactName: { type: Type.STRING },
              contactEmail: { type: Type.STRING },
              issueDate: { type: Type.STRING, description: "YYYY-MM-DD" },
              dueDate: { type: Type.STRING, description: "YYYY-MM-DD" },
              notes: { type: Type.STRING },
              lines: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    description: { type: Type.STRING },
                    accountId: { type: Type.INTEGER },
                    quantity: { type: Type.NUMBER },
                    unitPrice: { type: Type.NUMBER },
                    taxRate: { type: Type.NUMBER }
                  }
                }
              }
            }
          }
        }
      }
    }
  }), { attemptTimeoutMs: 32e3 });
  const parsed = parseJsonResponse(response.text);
  const eligibleInbox = contextSnapshot.inboxEmails || [];
  if (parsed?.hasDraftEmail && parsed?.draftEmail) {
    const matchedDraft = matchDraftEmailToInbox(
      parsed.draftEmail,
      eligibleInbox,
      cleanRegisteredEmail
    );
    if (!matchedDraft) {
      parsed.hasDraftEmail = false;
      parsed.draftEmail = null;
    } else {
      parsed.draftEmail = matchedDraft;
    }
  }
  return parsed;
}
function matchDraftEmailToInbox(draft, eligibleInbox, registeredEmail) {
  if (!draft || eligibleInbox.length === 0) return null;
  const cleanRegisteredEmail = String(registeredEmail || "").trim().toLowerCase();
  const draftMsgId = String(draft.replyToMessageId || "").trim();
  const draftThreadId = String(draft.replyToThreadId || "").trim();
  const draftTo = String(draft.toEmail || "").trim().toLowerCase();
  const draftSubjectClean = String(draft.subject || "").replace(/^\s*re:\s*/i, "").trim().toLowerCase();
  const matched = (draftMsgId ? eligibleInbox.find((m) => m.messageId === draftMsgId) : void 0) || (draftThreadId ? eligibleInbox.find((m) => m.threadId === draftThreadId) : void 0) || (draftTo && draftSubjectClean ? eligibleInbox.find((m) => {
    const mSubj = String(m.subject || "").replace(/^\s*re:\s*/i, "").trim().toLowerCase();
    return m.fromEmail.toLowerCase() === draftTo && Boolean(mSubj) && (mSubj.includes(draftSubjectClean) || draftSubjectClean.includes(mSubj));
  }) : void 0) || (draftTo ? eligibleInbox.find(
    (m) => m.fromEmail.toLowerCase() === draftTo && m.isUnread
  ) || eligibleInbox.find((m) => m.fromEmail.toLowerCase() === draftTo) : void 0) || (eligibleInbox.length === 1 && (!draftTo || eligibleInbox[0].fromEmail.toLowerCase() === draftTo || draftSubjectClean === String(eligibleInbox[0].subject || "").replace(/^\s*re:\s*/i, "").trim().toLowerCase()) ? eligibleInbox[0] : void 0);
  if (!matched) return null;
  return {
    ...draft,
    fromEmail: cleanRegisteredEmail || String(draft.fromEmail || "").trim().toLowerCase(),
    toEmail: matched.fromEmail,
    recipientName: draft.recipientName || matched.fromName || matched.fromEmail,
    replyToMessageId: matched.messageId,
    replyToThreadId: matched.threadId,
    inReplyToHeader: matched.internetMessageId || draft.inReplyToHeader || "",
    referencesHeader: matched.references || draft.referencesHeader || ""
  };
}

// src/server/routes.ts
var SUBSCRIPTION_LIMITS = {
  starter: { label: "Starter", maxBusinesses: 1, maxUsers: 2, pricePgkMonthly: 0, aiMonthlyQuota: 50 },
  business: { label: "Business", maxBusinesses: 3, maxUsers: 5, pricePgkMonthly: 149, aiMonthlyQuota: 300 },
  professional: { label: "Professional", maxBusinesses: 10, maxUsers: 15, pricePgkMonthly: 349, aiMonthlyQuota: 1500 },
  accountant: { label: "Accountant", maxBusinesses: 50, maxUsers: 40, pricePgkMonthly: 699, aiMonthlyQuota: 5e3 },
  enterprise: { label: "Enterprise", maxBusinesses: 999, maxUsers: 999, pricePgkMonthly: 1499, aiMonthlyQuota: 99999 }
};
function toProxySafeErrorStatus(statusCode) {
  if (statusCode === 403) return 400;
  if (statusCode === 502 || statusCode === 503 || statusCode === 504) return 500;
  return statusCode >= 400 && statusCode < 600 ? statusCode : 500;
}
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
      const rawStatus = error instanceof GeminiServiceError ? error.statusCode : 500;
      const safeStatus = toProxySafeErrorStatus(rawStatus);
      if (rawStatus === 503 || rawStatus === 429) {
        console.warn("Gemini document extraction temporarily unavailable:", error?.message);
      } else {
        console.error("Gemini document extraction failed:", error);
      }
      res.status(safeStatus).json({
        error: error?.message || "Document extraction failed.",
        upstreamStatus: rawStatus
      });
    }
  });
  router.post("/ai/chat", async (req, res) => {
    try {
      const organizationName = String(req.body?.organizationName || "MyBUK Organization").trim();
      const currency = String(req.body?.currency || "PGK").trim();
      const accountingBasis = String(req.body?.accountingBasis || "accrual").trim();
      const country = String(req.body?.country || "Papua New Guinea").trim();
      const registeredEmail = String(req.user?.email || req.body?.registeredEmail || "").trim().toLowerCase();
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
        registeredEmail,
        question,
        history,
        isFirstConversation: Boolean(req.body?.isFirstConversation),
        screenContext: req.body?.screenContext,
        driveAiContext: req.body?.driveAiContext ?? null,
        inboxEmailsContext: Array.isArray(req.body?.inboxEmailsContext) ? req.body.inboxEmailsContext : null,
        financialContext
      });
      res.json({ reply });
    } catch (error) {
      const rawStatus = error instanceof GeminiServiceError ? error.statusCode : 500;
      const safeStatus = toProxySafeErrorStatus(rawStatus);
      if (rawStatus === 503 || rawStatus === 429) {
        console.warn("Jasper chat temporarily unavailable:", error?.message);
      } else {
        console.error("Jasper chat failed:", error);
      }
      res.status(safeStatus).json({
        error: error?.message || "Jasper is temporarily unavailable.",
        upstreamStatus: rawStatus
      });
    }
  });
  return router;
}

// server.ts
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var app = express2();
app.set("trust proxy", 1);
app.use(express2.json({ limit: "25mb" }));
app.use("/api", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});
app.use("/api", createMyBukRouter());
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found." });
});
app.use(
  "/api",
  (err, _req, res, _next) => {
    const rawStatus = typeof err?.status === "number" ? err.status : typeof err?.statusCode === "number" ? err.statusCode : 500;
    const status = rawStatus === 403 ? 400 : rawStatus === 502 || rawStatus === 503 || rawStatus === 504 ? 500 : rawStatus >= 400 && rawStatus < 600 ? rawStatus : 500;
    const message = status === 413 ? "Attached document payload is too large for the AI server." : err?.message || "Unexpected AI server error.";
    if (!res.headersSent) {
      res.status(status).json({ error: message });
    }
  }
);
var PORT = Number(process.env.PORT) || 3e3;
var server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`MyBUK server listening on port ${PORT}`);
  process.on("unhandledRejection", (reason) => {
    console.error("Unhandled rejection in MyBUK server:", reason);
  });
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
      server: { middlewareMode: true, hmr: false },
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
