import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import {
  buildRetrySchedule,
  GeminiServiceError,
  getThinkingConfigForModel,
  parseGeminiError,
} from './geminiService.ts';

test('buildRetrySchedule uses active Gemini models with exponential backoff', () => {
  const schedule = buildRetrySchedule({
    primaryModel: 'gemini-4-hydrogen',
    fallbackModel: 'gemini-3.5-flash-lite',
  });

  assert.deepEqual(
    schedule.map((s) => s.model),
    [
      'gemini-4-hydrogen',
      'gemini-4-hydrogen',
      'gemini-3.5-flash-lite',
      'gemini-3.5-flash-lite',
    ]
  );
  assert.ok(schedule[0].waitAfterMs >= 800);
  assert.ok(schedule[1].waitAfterMs > schedule[0].waitAfterMs);
  assert.ok(schedule[2].waitAfterMs > schedule[1].waitAfterMs);
  assert.equal(schedule[3].waitAfterMs, 0);
});

test('getThinkingConfigForModel matches ThinkingLevel rules per model family', () => {
  assert.deepEqual(getThinkingConfigForModel('gemini-4-hydrogen'), {
    thinkingLevel: ThinkingLevel.LOW,
  });
  assert.deepEqual(getThinkingConfigForModel('gemini-3.5-flash-lite'), {
    thinkingLevel: ThinkingLevel.MINIMAL,
  });
});

test('parseGeminiError preserves timeout messages and distinguishes 503 high demand vs 403 billing', () => {
  const timeoutParsed = parseGeminiError(
    new GeminiServiceError(503, 'AI request timed out. Please try again.')
  );
  assert.equal(timeoutParsed.statusCode, 503);
  assert.equal(timeoutParsed.isTransient, true);
  assert.equal(timeoutParsed.isTimeout, true);
  assert.equal(timeoutParsed.userMessage, 'AI request timed out. Please try again.');

  const highDemandParsed = parseGeminiError({
    status: 503,
    message: JSON.stringify({
      error: {
        code: 503,
        status: 'UNAVAILABLE',
        message: 'This model is currently experiencing high demand.',
      },
    }),
  });
  assert.equal(highDemandParsed.statusCode, 503);
  assert.equal(highDemandParsed.isTransient, true);
  assert.equal(highDemandParsed.isTimeout, false);
  assert.match(highDemandParsed.userMessage, /high demand/i);

  const billingParsed = parseGeminiError({
    status: 403,
    message: JSON.stringify({
      error: {
        code: 403,
        status: 'PERMISSION_DENIED',
        message: 'Your billing account has a payment or verification issue.',
      },
    }),
  });
  assert.equal(billingParsed.statusCode, 403);
  assert.equal(billingParsed.isTransient, false);
  assert.match(billingParsed.userMessage, /Settings > Secrets/i);
  assert.match(billingParsed.userMessage, /billing/i);
});
