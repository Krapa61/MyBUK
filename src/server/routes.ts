import express, { type Response } from 'express';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import {
  extractDocumentWithGemini,
  GeminiServiceError,
  runAiAccountantChat,
} from './geminiService.ts';

const SUBSCRIPTION_LIMITS: Record<
  string,
  { label: string; maxBusinesses: number; maxUsers: number; pricePgkMonthly: number; aiMonthlyQuota: number }
> = {
  starter: { label: 'Starter', maxBusinesses: 1, maxUsers: 2, pricePgkMonthly: 0, aiMonthlyQuota: 50 },
  business: { label: 'Business', maxBusinesses: 3, maxUsers: 5, pricePgkMonthly: 149, aiMonthlyQuota: 300 },
  professional: { label: 'Professional', maxBusinesses: 10, maxUsers: 15, pricePgkMonthly: 349, aiMonthlyQuota: 1500 },
  accountant: { label: 'Accountant', maxBusinesses: 50, maxUsers: 40, pricePgkMonthly: 699, aiMonthlyQuota: 5000 },
  enterprise: { label: 'Enterprise', maxBusinesses: 999, maxUsers: 999, pricePgkMonthly: 1499, aiMonthlyQuota: 99999 },
};

function toProxySafeErrorStatus(statusCode: number): number {
  // Reverse proxy intercepts 403 -> /forbidden.html and 502/503/504 -> /warmup.html ("Starting Server...")
  if (statusCode === 403) return 400;
  if (statusCode === 502 || statusCode === 503 || statusCode === 504) return 500;
  return statusCode >= 400 && statusCode < 600 ? statusCode : 500;
}

export function createMyBukRouter(): express.Router {
  const router = express.Router();

  router.get('/plans', (_req, res) => {
    res.json({ plans: SUBSCRIPTION_LIMITS });
  });

  // Protect server-side Gemini AI proxy endpoints with verified Firebase Auth token
  router.use(requireAuth);

  router.post('/ai/extract-document', async (req: AuthRequest, res: Response) => {
    try {
      const fileName = String(req.body?.fileName || 'Document').trim();
      const mimeType = String(req.body?.mimeType || 'application/pdf').trim();
      const fileBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64 : '';
      const currency = String(req.body?.currency || 'PGK').trim();
      const chartOfAccounts = Array.isArray(req.body?.chartOfAccounts) ? req.body.chartOfAccounts : [];

      if (!fileBase64) {
        res.status(400).json({ error: 'Document file content is required for extraction.' });
        return;
      }

      const extractedDataJson = await extractDocumentWithGemini({
        fileName,
        mimeType,
        fileBase64,
        currency,
        chartOfAccounts,
      });
      res.json({ extractedDataJson });
    } catch (error: any) {
      const rawStatus = error instanceof GeminiServiceError ? error.statusCode : 500;
      const safeStatus = toProxySafeErrorStatus(rawStatus);
      if (rawStatus === 503 || rawStatus === 429) {
        console.warn('Gemini document extraction temporarily unavailable:', error?.message);
      } else {
        console.error('Gemini document extraction failed:', error);
      }
      res.status(safeStatus).json({
        error: error?.message || 'Document extraction failed.',
        upstreamStatus: rawStatus,
      });
    }
  });

  router.post('/ai/chat', async (req: AuthRequest, res: Response) => {
    try {
      const organizationName = String(req.body?.organizationName || 'MyBUK Organization').trim();
      const currency = String(req.body?.currency || 'PGK').trim();
      const accountingBasis = String(req.body?.accountingBasis || 'accrual').trim();
      const country = String(req.body?.country || 'Papua New Guinea').trim();
      const registeredEmail = String(req.user?.email || req.body?.registeredEmail || '').trim().toLowerCase();
      const question = String(req.body?.question || '').trim();
      const history = Array.isArray(req.body?.history) ? req.body.history : [];
      const financialContext = req.body?.financialContext;

      if (!question || !financialContext) {
        res.status(400).json({ error: 'Financial question and verified context are required.' });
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
        inboxEmailsContext: Array.isArray(req.body?.inboxEmailsContext)
          ? req.body.inboxEmailsContext
          : null,
        financialContext,
      });

      res.json({ reply });
    } catch (error: any) {
      const rawStatus = error instanceof GeminiServiceError ? error.statusCode : 500;
      const safeStatus = toProxySafeErrorStatus(rawStatus);
      if (rawStatus === 503 || rawStatus === 429) {
        console.warn('Jasper chat temporarily unavailable:', error?.message);
      } else {
        console.error('Jasper chat failed:', error);
      }
      res.status(safeStatus).json({
        error: error?.message || 'Jasper is temporarily unavailable.',
        upstreamStatus: rawStatus,
      });
    }
  });

  return router;
}
