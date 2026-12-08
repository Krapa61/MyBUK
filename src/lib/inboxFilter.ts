export interface EmailClassificationInput {
  fromEmail?: string | null;
  fromName?: string | null;
  replyToEmail?: string | null;
  subject?: string | null;
  bodyText?: string | null;
  snippet?: string | null;
  headers?: Array<{ name?: string; value?: string }> | null;
  labelIds?: string[] | null;
  inferenceClassification?: string | null;
}

export type EmailReplyCategory = 'actionable' | 'subscription' | 'generic_automated';

export interface EmailClassificationResult {
  replyEligible: boolean;
  category: EmailReplyCategory;
  reason?: string;
}

const SUBSCRIPTION_HEADER_NAMES = new Set([
  'list-unsubscribe',
  'list-unsubscribe-post',
  'list-id',
  'list-post',
  'list-owner',
  'list-subscribe',
  'x-campaign',
  'x-campaign-id',
  'x-mc-user',
  'x-mailchimp-id',
  'x-hubspot-mid',
  'x-klaviyo-campaign',
  'x-constant-contact-id',
]);

const NO_REPLY_LOCAL_PART_RE =
  /^(?:no[\W_]?reply|do[\W_]?not[\W_]?reply|reply[\W_]?not|noreply\d*|mailer[\W_]?daemon|postmaster|bounce[sd]?|auto[\W_]?(?:reply|respond|responder|generated|matic|mated)?|daemon|devnull|null|blackhole|system|sysadmin|notifications?|notify|alerts?|digest|newsletters?|bulletin|marketing|promo(?:tions?)?|campaigns?|announcements?|updates|news|editorial|subscriptions?|unsubscribe|verification|verify|otp)$/i;

const EMBEDDED_NOREPLY_TOKEN_RE =
  /(?:^|[.\-_+])(?:noreply|no[-_.]?reply|donotreply|do[-_.]?not[-_.]?reply|mailer[-_.]?daemon|unsubscribe)(?:$|[.\-_+])/i;

const AUTOMATED_DOMAIN_RE =
  /(?:^|\.)(substack\.com|mailchimp\.com|mandrillapp\.com|list-manage\.com|beehiiv\.com|convertkit\.com|ghost\.io|facebookmail\.com|mail\.instagram\.com|accounts\.google\.com|noreply\.github\.com|e\.linkedin\.com|linkedin\.com)$/i;

const SUBSCRIPTION_BODY_RE =
  /\b(click\s+here\s+to\s+unsubscribe|unsubscribe\s+(?:from|here|at\s+any\s+time|to\s+stop)|to\s+unsubscribe|manage\s+(?:your\s+)?(?:email\s+|subscription\s+)?preferences|update\s+(?:your\s+)?(?:email\s+)?preferences|opt[\s-]?out\s+of\s+(?:future|marketing|promotional|these)\s+emails|you(?:'re|\s+are)\s+receiving\s+this\s+(?:email|message|newsletter)\s+because\s+you|view\s+(?:this\s+email\s+)?in\s+(?:your\s+)?browser)\b/i;

const SUBSCRIPTION_SUBJECT_RE =
  /^(?:weekly|monthly|daily)\s+(?:digest|newsletter|roundup|update)\b/i;

const GENERIC_AUTOMATED_NAME_RE =
  /\b(no[\s-]?reply|do\s*not\s*reply|mailer[\s-]?daemon|automated\s+(?:message|notification|system)|newsletter|weekly\s+digest|daily\s+digest)\b/i;

const GENERIC_AUTOMATED_SUBJECT_RE =
  /^(?:automatic\s+reply|auto[\s-]?reply|out\s+of\s+office|oof:|undeliverable:|delivery\s+status\s+notification|returned\s+mail|mail\s+delivery\s+failed|your\s+(?:verification|security|login|otp)\s+code|confirm\s+your\s+email|reset\s+your\s+password|new\s+sign[\s-]?in\s+to)\b/i;

const GENERIC_AUTOMATED_BODY_RE =
  /\b(this\s+is\s+an\s+automated\s+(?:email|message|notification)|please\s+do\s+not\s+reply(?:\s+to\s+this\s+(?:email|message))?|do\s+not\s+reply\s+to\s+this\s+(?:email|message)|this\s+(?:inbox|mailbox|address)\s+is\s+(?:unmonitored|not\s+monitored)|replies\s+to\s+this\s+(?:email|message)\s+are\s+not\s+monitored|one[\s-]?time\s+pass(?:code|word)|your\s+verification\s+code\s+is)\b/i;

export function classifyEmailForReply(
  input: EmailClassificationInput
): EmailClassificationResult {
  const labels = Array.isArray(input.labelIds)
    ? input.labelIds.map((l) => String(l || '').toUpperCase())
    : [];

  if (
    labels.includes('SPAM') ||
    labels.includes('TRASH') ||
    labels.includes('DRAFT') ||
    (labels.includes('SENT') && !labels.includes('INBOX'))
  ) {
    return {
      replyEligible: false,
      category: 'generic_automated',
      reason: 'Non-inbox or system folder email.',
    };
  }

  if (
    labels.includes('CATEGORY_PROMOTIONS') ||
    labels.includes('CATEGORY_SOCIAL') ||
    labels.includes('CATEGORY_FORUMS')
  ) {
    return {
      replyEligible: false,
      category: 'subscription',
      reason: 'Promotional, social, or mailing-list email.',
    };
  }

  const headers = Array.isArray(input.headers) ? input.headers : [];
  for (const h of headers) {
    const name = String(h?.name || '').trim().toLowerCase();
    const val = String(h?.value || '').trim();
    if (!name) continue;

    if (SUBSCRIPTION_HEADER_NAMES.has(name) && val) {
      return {
        replyEligible: false,
        category: 'subscription',
        reason: 'Subscription or mailing-list email.',
      };
    }

    if (name === 'precedence') {
      if (/\b(bulk|list|junk)\b/i.test(val)) {
        return {
          replyEligible: false,
          category: 'subscription',
          reason: 'Bulk or mailing-list email.',
        };
      }
      if (/\b(auto_reply|auto-reply|auto)\b/i.test(val)) {
        return {
          replyEligible: false,
          category: 'generic_automated',
          reason: 'Automated email.',
        };
      }
    }

    if (name === 'auto-submitted' && val && val.toLowerCase() !== 'no') {
      return {
        replyEligible: false,
        category: 'generic_automated',
        reason: 'Automated system email.',
      };
    }

    if (
      (name === 'x-autoreply' || name === 'x-autorespond' || name === 'x-failed-recipients') &&
      val
    ) {
      return {
        replyEligible: false,
        category: 'generic_automated',
        reason: 'Automated reply or bounce notification.',
      };
    }
  }

  const candidateEmails = [input.fromEmail, input.replyToEmail]
    .map((e) => String(e || '').trim().toLowerCase())
    .filter(Boolean);

  for (const addr of candidateEmails) {
    const atIdx = addr.lastIndexOf('@');
    if (atIdx <= 0) continue;
    const localPart = addr.slice(0, atIdx);
    const domain = addr.slice(atIdx + 1);

    if (NO_REPLY_LOCAL_PART_RE.test(localPart) || EMBEDDED_NOREPLY_TOKEN_RE.test(localPart)) {
      const isSub = /^(?:newsletter[s]?|digest|marketing|promo(?:tions?)?|campaigns?|announcements?|subscriptions?|unsubscribe|updates|news|bulletin|editorial)$/i.test(
        localPart
      );
      return {
        replyEligible: false,
        category: isSub ? 'subscription' : 'generic_automated',
        reason: isSub
          ? 'Subscription or newsletter sender.'
          : 'Generic or no-reply automated sender.',
      };
    }

    if (AUTOMATED_DOMAIN_RE.test(domain)) {
      const isSubDomain = /(substack|mailchimp|list-manage|beehiiv|convertkit|ghost)/i.test(domain);
      return {
        replyEligible: false,
        category: isSubDomain ? 'subscription' : 'generic_automated',
        reason: isSubDomain
          ? 'Subscription platform email.'
          : 'Automated platform notification.',
      };
    }
  }

  const fromName = String(input.fromName || '').trim();
  if (fromName && GENERIC_AUTOMATED_NAME_RE.test(fromName)) {
    const isSub = /\b(newsletter|digest)\b/i.test(fromName);
    return {
      replyEligible: false,
      category: isSub ? 'subscription' : 'generic_automated',
      reason: isSub ? 'Newsletter or digest sender.' : 'Generic automated sender.',
    };
  }

  const subject = String(input.subject || '').trim();
  if (subject && SUBSCRIPTION_SUBJECT_RE.test(subject)) {
    return {
      replyEligible: false,
      category: 'subscription',
      reason: 'Newsletter or digest email.',
    };
  }
  if (subject && GENERIC_AUTOMATED_SUBJECT_RE.test(subject)) {
    return {
      replyEligible: false,
      category: 'generic_automated',
      reason: 'Automated alert or generic notification.',
    };
  }

  const body = `${input.bodyText || ''}\n${input.snippet || ''}`.trim();
  if (body) {
    if (SUBSCRIPTION_BODY_RE.test(body)) {
      return {
        replyEligible: false,
        category: 'subscription',
        reason: 'Subscription or marketing email.',
      };
    }
    if (GENERIC_AUTOMATED_BODY_RE.test(body)) {
      return {
        replyEligible: false,
        category: 'generic_automated',
        reason: 'Generic automated message.',
      };
    }
  }

  return {
    replyEligible: true,
    category: 'actionable',
  };
}
