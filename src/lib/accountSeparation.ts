export interface LinkedProviderEntry {
  providerId?: string | null;
  email?: string | null;
}

export type AuthProviderId = 'google.com' | 'microsoft.com';

export interface CrossEmailSeparationPlan {
  shouldSeparate: boolean;
  providerToUnlink?: AuthProviderId;
  shouldSignOutAndRetry: boolean;
  unlinkedEmail?: string;
  keptEmail?: string;
  userMessage?: string;
}

export function normalizeAuthEmail(email?: string | null): string {
  return String(email || '').trim().toLowerCase();
}

export function canLinkPendingEmail(
  pendingEmail?: string | null,
  signedInEmail?: string | null
): boolean {
  const pending = normalizeAuthEmail(pendingEmail);
  const signedIn = normalizeAuthEmail(signedInEmail);
  return Boolean(pending) && Boolean(signedIn) && pending === signedIn;
}

/**
 * Detects whether a single Firebase UID has both Google and Microsoft linked
 * under different email addresses (e.g. from an earlier cross-email link)
 * and chooses the foreign secondary provider to unlink so each email owns an
 * isolated account.
 */
export function planCrossEmailProviderSeparation(params: {
  clickedProvider: 'google' | 'microsoft';
  primaryEmail?: string | null;
  clickedEmail?: string | null;
  providerData?: LinkedProviderEntry[] | null;
}): CrossEmailSeparationPlan {
  const providers = params.providerData || [];
  const googleEntry = providers.find((p) => p?.providerId === 'google.com');
  const msEntry = providers.find((p) => p?.providerId === 'microsoft.com');
  if (!googleEntry || !msEntry) {
    return { shouldSeparate: false, shouldSignOutAndRetry: false };
  }

  const clickedEmail = normalizeAuthEmail(params.clickedEmail);
  const googleEmail =
    normalizeAuthEmail(googleEntry.email) ||
    (params.clickedProvider === 'google' ? clickedEmail : '');
  const msEmail =
    normalizeAuthEmail(msEntry.email) ||
    (params.clickedProvider === 'microsoft' ? clickedEmail : '');

  if (!googleEmail || !msEmail || googleEmail === msEmail) {
    return { shouldSeparate: false, shouldSignOutAndRetry: false };
  }

  const primary = normalizeAuthEmail(params.primaryEmail);
  const clickedProviderId: AuthProviderId =
    params.clickedProvider === 'microsoft' ? 'microsoft.com' : 'google.com';

  let ownerProviderId: AuthProviderId;
  if (primary === googleEmail) {
    ownerProviderId = 'google.com';
  } else if (primary === msEmail) {
    ownerProviderId = 'microsoft.com';
  } else {
    ownerProviderId =
      clickedProviderId === 'microsoft.com' ? 'google.com' : 'microsoft.com';
  }

  const providerToUnlink: AuthProviderId =
    ownerProviderId === 'google.com' ? 'microsoft.com' : 'google.com';

  const unlinkedRawEmail =
    providerToUnlink === 'microsoft.com'
      ? String(msEntry.email || msEmail)
      : String(googleEntry.email || googleEmail);
  const keptRawEmail =
    ownerProviderId === 'google.com'
      ? String(googleEntry.email || googleEmail)
      : String(msEntry.email || msEmail);

  const shouldSignOutAndRetry = clickedProviderId === providerToUnlink;
  const retryButtonLabel =
    clickedProviderId === 'microsoft.com'
      ? 'Continue with Microsoft (Outlook)'
      : 'Continue with Google (Gmail)';

  return {
    shouldSeparate: true,
    providerToUnlink,
    shouldSignOutAndRetry,
    unlinkedEmail: unlinkedRawEmail,
    keptEmail: keptRawEmail,
    userMessage: shouldSignOutAndRetry
      ? `Separated ${unlinkedRawEmail} from ${keptRawEmail}'s account. Click ${retryButtonLabel} once more to sign into ${unlinkedRawEmail} as its own MyBUK account.`
      : undefined,
  };
}
