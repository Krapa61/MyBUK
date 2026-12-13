import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canLinkPendingEmail,
  planCrossEmailProviderSeparation,
} from './accountSeparation.ts';

test('canLinkPendingEmail only allows identical non-empty emails (case-insensitive)', () => {
  assert.equal(canLinkPendingEmail('KennethRapa61@gmail.com', 'kennethrapa61@gmail.com'), true);
  assert.equal(canLinkPendingEmail('kennethrapa61@gmail.com', 'krapawid61@gmail.com'), false);
  assert.equal(canLinkPendingEmail('', 'krapawid61@gmail.com'), false);
  assert.equal(canLinkPendingEmail('kennethrapa61@gmail.com', ''), false);
});

test('planCrossEmailProviderSeparation does nothing when Google and Microsoft share the same email', () => {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider: 'microsoft',
    primaryEmail: 'kennethrapa61@gmail.com',
    providerData: [
      { providerId: 'google.com', email: 'kennethrapa61@gmail.com' },
      { providerId: 'microsoft.com', email: 'KennethRapa61@gmail.com' },
    ],
  });
  assert.equal(plan.shouldSeparate, false);
  assert.equal(plan.shouldSignOutAndRetry, false);
});

test('planCrossEmailProviderSeparation unlinks secondary Microsoft account and prompts retry when user clicks Microsoft', () => {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider: 'microsoft',
    primaryEmail: 'krapawid61@gmail.com',
    providerData: [
      { providerId: 'google.com', email: 'krapawid61@gmail.com' },
      { providerId: 'microsoft.com', email: 'kennethrapa61@gmail.com' },
    ],
  });
  assert.equal(plan.shouldSeparate, true);
  assert.equal(plan.providerToUnlink, 'microsoft.com');
  assert.equal(plan.shouldSignOutAndRetry, true);
  assert.equal(plan.unlinkedEmail, 'kennethrapa61@gmail.com');
  assert.equal(plan.keptEmail, 'krapawid61@gmail.com');
  assert.match(plan.userMessage || '', /Continue with Microsoft \(Outlook\)/);
});

test('planCrossEmailProviderSeparation uses clickedEmail fallback if providerData email is missing', () => {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider: 'microsoft',
    primaryEmail: 'krapawid61@gmail.com',
    clickedEmail: 'kennethrapa61@gmail.com',
    providerData: [
      { providerId: 'google.com', email: 'krapawid61@gmail.com' },
      { providerId: 'microsoft.com', email: null },
    ],
  });
  assert.equal(plan.shouldSeparate, true);
  assert.equal(plan.providerToUnlink, 'microsoft.com');
  assert.equal(plan.shouldSignOutAndRetry, true);
  assert.equal(plan.unlinkedEmail, 'kennethrapa61@gmail.com');
});

test('planCrossEmailProviderSeparation silently unlinks foreign Microsoft email when primary Google owner signs in', () => {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider: 'google',
    primaryEmail: 'krapawid61@gmail.com',
    providerData: [
      { providerId: 'google.com', email: 'krapawid61@gmail.com' },
      { providerId: 'microsoft.com', email: 'kennethrapa61@gmail.com' },
    ],
  });
  assert.equal(plan.shouldSeparate, true);
  assert.equal(plan.providerToUnlink, 'microsoft.com');
  assert.equal(plan.shouldSignOutAndRetry, false);
});

test('planCrossEmailProviderSeparation unlinks secondary Google account when primary owner is Microsoft', () => {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider: 'google',
    primaryEmail: 'kennethrapa61@gmail.com',
    providerData: [
      { providerId: 'microsoft.com', email: 'kennethrapa61@gmail.com' },
      { providerId: 'google.com', email: 'krapawid61@gmail.com' },
    ],
  });
  assert.equal(plan.shouldSeparate, true);
  assert.equal(plan.providerToUnlink, 'google.com');
  assert.equal(plan.shouldSignOutAndRetry, true);
  assert.match(plan.userMessage || '', /Continue with Google \(Gmail\)/);
});
