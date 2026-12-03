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
      const status = error instanceof GeminiServiceError ? error.statusCode : 500;
      if (status === 503 || status === 429) {
        console.warn('Gemini document extraction temporarily unavailable:', error?.message);
      } else {
        console.error('Gemini document extraction failed:', error);
      }
      res.status(status).json({ error: error?.message || 'Document extraction failed.' });
    }
  });

  router.post('/ai/chat', async (req: AuthRequest, res: Response) => {
    try {
      const organizationName = String(req.body?.organizationName || 'MyBUK Organization').trim();
      const currency = String(req.body?.currency || 'PGK').trim();
      const accountingBasis = String(req.body?.accountingBasis || 'accrual').trim();
      const country = String(req.body?.country || 'Papua New Guinea').trim();
      const businessTypes = Array.isArray(req.body?.businessTypes) ? req.body.businessTypes : [];
      const industrySummary = String(req.body?.industrySummary || 'General SME').trim();
      const organizationProfile = req.body?.organizationProfile || null;
      const isFirstConversation = Boolean(req.body?.isFirstConversation);
      const question = String(req.body?.question || '').trim();
      const history = Array.isArray(req.body?.history) ? req.body.history : [];
      const driveAiContext = req.body?.driveAiContext || null;
      const financialContext = req.body?.financialContext;

      if (!question || !financialContext) {
        res.status(400).json({ error: 'Question and workspace context are required.' });
        return;
      }

      const reply = await runAiAccountantChat({
        organizationName,
        currency,
        accountingBasis,
        country,
        businessTypes,
        industrySummary,
        organizationProfile,
        isFirstConversation,
        question,
        history,
        driveAiContext,
        financialContext,
      });

      res.json({ reply });
    } catch (error: any) {
      const status = error instanceof GeminiServiceError ? error.statusCode : 500;
      if (status === 503 || status === 429) {
        console.warn('Jasper AI chat temporarily unavailable:', error?.message);
      } else {
        console.error('Jasper AI chat failed:', error);
      }
      res.status(status).json({
        error: error?.message || 'Jasper is temporarily unavailable.',
      });
    }
  });

  return router;
}
