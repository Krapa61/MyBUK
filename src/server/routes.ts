import express, { type Response } from 'express';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { requireAuth, type AuthRequest } from '../middleware/auth.ts';
import { adminAuth, adminDb } from '../lib/firebase-admin.ts';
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

const sha256 = (value: string) => crypto.createHash('sha256').update(value).digest('hex');

const PASSWORD_RESET_PIN_EXCLUDED_EMAILS = new Set([
  'krapawid61@gmail.com',
]);

const pinResetDocRef = (email: string) =>
  adminDb.collection('passwordResetPins').doc(sha256(email));

async function sendPasswordResetPin(email: string, pin: string): Promise<void> {
  const host = process.env.SMTP_HOST?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASSWORD?.trim();
  if (!host || !user || !pass) {
    throw new Error('Password reset email delivery is not configured. Configure SMTP_HOST, SMTP_USER and SMTP_PASSWORD.');
  }
  const from = process.env.SMTP_FROM?.trim() || user;
  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });
  await transporter.sendMail({
    from: `MyBUK <${from}>`,
    to: email,
    subject: 'Your MyBUK password reset PIN',
    text:
      `Your MyBUK password reset PIN is ${pin}.\n\n` +
      'It expires in 10 minutes and can only be used once.',
    html:
      `<p>Your MyBUK password reset PIN is:</p>` +
      `<h1 style="letter-spacing:6px">${pin}</h1>` +
      `<p>This PIN expires in 10 minutes and can only be used once.</p>`,
  });
}

export function createMyBukRouter(): express.Router {
  const router = express.Router();

  router.get('/plans', (_req, res) => {
    res.json({ plans: SUBSCRIPTION_LIMITS });
  });

  router.post('/auth/request-password-reset-pin', async (req: express.Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Enter a valid email address.' });
        return;
      }
      if (PASSWORD_RESET_PIN_EXCLUDED_EMAILS.has(email)) {
        res.status(400).json({
          error: 'Password reset PIN delivery is unavailable for this account. Use Google sign-in.',
        });
        return;
      }
      const userRecord = await adminAuth.getUserByEmail(email).catch(() => null);
      if (!userRecord) {
        res.status(404).json({ error: 'No MyBUK account was found for this email address.' });
        return;
      }
      if (!userRecord.providerData.some((provider) => provider.providerId === 'password')) {
        res.status(400).json({
          error: 'This account uses Google or Microsoft sign-in. Reset the provider password and continue with that provider.',
        });
        return;
      }

      const pin = String(crypto.randomInt(100000, 1000000));
      const now = Date.now();
      await pinResetDocRef(email).set({
        email,
        pinHash: sha256(pin),
        expiresAt: now + 10 * 60 * 1000,
        attempts: 0,
        resetTokenHash: null,
        resetTokenExpiresAt: null,
        updatedAt: now,
      });
      await sendPasswordResetPin(email, pin);
      res.json({
        success: true,
        message: 'A 6-digit reset PIN was sent to your email. Enter it below.',
      });
    } catch (error: any) {
      console.error('Password reset PIN request failed:', error);
      const status = error?.message?.includes('not configured') ? 503 : 500;
      res.status(status).json({ error: error?.message || 'Unable to send the password reset PIN.' });
    }
  });

  router.post('/auth/verify-password-reset-pin', async (req: express.Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const pin = String(req.body?.pin || '').trim();
      if (!email || !/^\d{6}$/.test(pin)) {
        res.status(400).json({ error: 'Enter the 6-digit PIN sent to your email.' });
        return;
      }
      const ref = pinResetDocRef(email);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(400).json({ error: 'Reset PIN is missing or expired. Request a new PIN.' });
        return;
      }
      const data = snap.data() || {};
      if (Number(data.expiresAt || 0) < Date.now()) {
        await ref.delete();
        res.status(400).json({ error: 'Reset PIN has expired. Request a new PIN.' });
        return;
      }
      if (Number(data.attempts || 0) >= 5) {
        await ref.delete();
        res.status(429).json({ error: 'Too many incorrect attempts. Request a new PIN.' });
        return;
      }
      const storedPinHash = String(data.pinHash || '');
      const submittedPinHash = sha256(pin);
      const pinMatches =
        storedPinHash.length === submittedPinHash.length &&
        crypto.timingSafeEqual(
          Buffer.from(storedPinHash, 'hex'),
          Buffer.from(submittedPinHash, 'hex')
        );
      if (!pinMatches) {
        await ref.set({ attempts: Number(data.attempts || 0) + 1 }, { merge: true });
        res.status(400).json({ error: 'Incorrect PIN. Check the email and try again.' });
        return;
      }
      const resetToken = crypto.randomBytes(32).toString('hex');
      await ref.set({
        resetTokenHash: sha256(resetToken),
        resetTokenExpiresAt: Date.now() + 10 * 60 * 1000,
        pinHash: null,
      }, { merge: true });
      res.json({ success: true, resetToken });
    } catch (error: any) {
      console.error('Password reset PIN verification failed:', error);
      res.status(500).json({ error: 'Unable to verify the reset PIN.' });
    }
  });

  router.post('/auth/reset-password-with-pin', async (req: express.Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const resetToken = String(req.body?.resetToken || '').trim();
      const newPassword = String(req.body?.newPassword || '');
      if (!email || !resetToken || newPassword.length < 6) {
        res.status(400).json({ error: 'Valid reset data and a password of at least 6 characters are required.' });
        return;
      }
      const ref = pinResetDocRef(email);
      const snap = await ref.get();
      if (!snap.exists) {
        res.status(400).json({ error: 'Reset session has expired. Request a new PIN.' });
        return;
      }
      const data = snap.data() || {};
      if (
        Number(data.resetTokenExpiresAt || 0) < Date.now() ||
        !data.resetTokenHash ||
        sha256(resetToken) !== String(data.resetTokenHash)
      ) {
        res.status(400).json({ error: 'Reset session is invalid or expired. Request a new PIN.' });
        return;
      }
      const userRecord = await adminAuth.getUserByEmail(email).catch(() => null);
      if (!userRecord) {
        res.status(404).json({ error: 'No MyBUK account was found for this email address.' });
        return;
      }
      await adminAuth.updateUser(userRecord.uid, { password: newPassword });
      await ref.delete();
      res.json({ success: true, message: 'Password reset successfully. You can now sign in.' });
    } catch (error: any) {
      console.error('Password reset with PIN failed:', error);
      res.status(500).json({ error: 'Unable to reset the password.' });
    }
  });

  router.post('/auth/secure-reset-password', async (req: express.Request, res: Response) => {
    try {
      const email = String(req.body?.email || '').trim().toLowerCase();
      const verificationText = String(req.body?.verificationText || '').trim().toLowerCase();
      const newPassword = String(req.body?.newPassword || '');

      if (!email || !email.includes('@')) {
        res.status(400).json({ error: 'Valid email address is required.' });
        return;
      }
      if (!verificationText) {
        res.status(400).json({ error: 'Please enter your registered Business Name or TIN number for security verification.' });
        return;
      }
      if (!newPassword || newPassword.length < 6) {
        res.status(400).json({ error: 'New password must be at least 6 characters long.' });
        return;
      }

      const userRecord = await adminAuth.getUserByEmail(email).catch(() => null);
      if (!userRecord) {
        res.status(404).json({ error: 'No account found with this email address.' });
        return;
      }

      const userMembershipsSnap = await adminDb.collection('userMemberships').doc(userRecord.uid).collection('orgs').get();
      let verified = false;

      for (const mDoc of userMembershipsSnap.docs) {
        const m = mDoc.data();
        const orgDocId = String(m.orgDocId || m.organizationId);
        const orgSnap = await adminDb.collection('organizations').doc(orgDocId).get();
        if (orgSnap.exists) {
          const org = orgSnap.data() || {};
          const orgName = String(org.name || '').trim().toLowerCase();
          const legalName = String(org.legalName || '').trim().toLowerCase();
          const tin = String(org.tinNumber || org.ircTin || '').trim().toLowerCase();

          if (
            (orgName && orgName.includes(verificationText)) ||
            (legalName && legalName.includes(verificationText)) ||
            (tin && tin === verificationText)
          ) {
            verified = true;
            break;
          }
        }
      }

      if (!verified) {
        res.status(403).json({ error: 'Security verification failed. The Business Name or TIN number did not match this account.' });
        return;
      }

      await adminAuth.updateUser(userRecord.uid, { password: newPassword });
      res.json({ success: true, message: 'Password updated successfully. You can now sign in with your new password.' });
    } catch (error: any) {
      console.error('Secure password reset failed:', error);
      res.status(500).json({ error: error?.message || 'Password reset failed.' });
    }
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
