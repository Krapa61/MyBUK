import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyEmailForReply } from './inboxFilter';

test('allows direct customer, supplier, applicant, and general business emails', () => {
  const customer = classifyEmailForReply({
    fromName: 'John Kila',
    fromEmail: 'john.kila@pacifictrade.pg',
    subject: 'Request for Quote - 12 Office Desks',
    bodyText: 'Hi team, could you send us a quotation for 12 office desks delivered to Lae?',
  });
  assert.equal(customer.replyEligible, true);
  assert.equal(customer.category, 'actionable');

  const supplier = classifyEmailForReply({
    fromName: 'Accounts Team',
    fromEmail: 'accounts@highlandsfreight.com.pg',
    subject: 'Updated freight schedule for June',
    bodyText: 'Please confirm if your warehouse is open Saturday morning.',
  });
  assert.equal(supplier.replyEligible, true);

  const applicant = classifyEmailForReply({
    fromName: 'Mary Vele',
    fromEmail: 'mary.vele@gmail.com',
    subject: 'Application for Accounts Officer vacancy',
    bodyText: 'Hello, are there any finance positions currently open at your Port Moresby office?',
  });
  assert.equal(applicant.replyEligible, true);

  const selfTest = classifyEmailForReply({
    fromName: 'Owner',
    fromEmail: 'krapawid61@gmail.com',
    subject: 'Test quote inquiry',
    bodyText: 'Hi, please quote 5 laptops.',
    labelIds: ['INBOX', 'SENT', 'UNREAD'],
  });
  assert.equal(selfTest.replyEligible, true);

  const sentOnly = classifyEmailForReply({
    fromName: 'Owner',
    fromEmail: 'krapawid61@gmail.com',
    subject: 'Outbound email',
    bodyText: 'Sent to a client earlier.',
    labelIds: ['SENT'],
  });
  assert.equal(sentOnly.replyEligible, false);
});

test('rejects subscriptions, newsletters, and promotional emails', () => {
  const withUnsubHeader = classifyEmailForReply({
    fromName: 'Cloud Weekly',
    fromEmail: 'team@cloudinsights.io',
    subject: 'Top SaaS stories this week',
    bodyText: 'Here are the top stories...',
    headers: [{ name: 'List-Unsubscribe', value: '<https://cloudinsights.io/unsub>' }],
  });
  assert.equal(withUnsubHeader.replyEligible, false);
  assert.equal(withUnsubHeader.category, 'subscription');

  const withGmailPromo = classifyEmailForReply({
    fromName: 'Vendor Deals',
    fromEmail: 'hello@vendorstore.com',
    subject: '50% off supplies',
    labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'],
  });
  assert.equal(withGmailPromo.replyEligible, false);
  assert.equal(withGmailPromo.category, 'subscription');

  const withBodyFooter = classifyEmailForReply({
    fromName: 'Industry Briefing',
    fromEmail: 'editorial@bizbrief.co',
    subject: 'Weekly Digest: PNG Economy',
    bodyText: 'Read more online. Click here to unsubscribe or manage your email preferences.',
  });
  assert.equal(withBodyFooter.replyEligible, false);
  assert.equal(withBodyFooter.category, 'subscription');
});

test('rejects generic, no-reply, OTP, and automated system emails', () => {
  const noReply = classifyEmailForReply({
    fromName: 'Bank Portal',
    fromEmail: 'no-reply@bspportal.pg',
    subject: 'Statement ready',
    bodyText: 'Your monthly e-statement is ready.',
  });
  assert.equal(noReply.replyEligible, false);
  assert.equal(noReply.category, 'generic_automated');

  const autoHeader = classifyEmailForReply({
    fromName: 'Sarah',
    fromEmail: 'sarah@client.com',
    subject: 'Automatic reply: Out of office',
    bodyText: 'I am away until Monday.',
    headers: [{ name: 'Auto-Submitted', value: 'auto-replied' }],
  });
  assert.equal(autoHeader.replyEligible, false);
  assert.equal(autoHeader.category, 'generic_automated');

  const otpEmail = classifyEmailForReply({
    fromName: 'Auth Service',
    fromEmail: 'auth@appservice.io',
    subject: 'Your verification code',
    bodyText: 'Your verification code is 482910. Please do not reply to this email.',
  });
  assert.equal(otpEmail.replyEligible, false);
  assert.equal(otpEmail.category, 'generic_automated');
});
