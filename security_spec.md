# MyBUK Firestore Security Specification (Phase 0)

## Authentication & Identity Rules
- All data paths require Firebase Authentication (`request.auth != null`) and verified email (`request.auth.token.email_verified == true`) for writes and private data access.
- Document IDs across all collections and subcollections must satisfy `^[a-zA-Z0-9_-]+$` (`isValidId`).
- Global catch-all denies all unpermitted reads and writes (`allow read, write: if false;`).

## Multi-Tenant RBAC & Access Matrix
| Collection | Roles / Conditions | Read | Create | Update | Delete |
|---|---|---|---|---|---|
| `/users/{userId}` | Owner (`request.auth.uid == userId`) | get only | owner + verified | owner + verified (immutable `uid`, `id`, `createdAt`) | deny |
| `/userMemberships/{userId}/orgs/{orgDocId}` | Owner or Org Admin (`owner`/`admin`) | get, list (owner only, O(1)) | org bootstrap owner via `getAfter`, org admin, or invited user claiming matching invite | org admin | org admin or owner |
| `/pendingInvites/{inviteId}` | Invitee matching `email` or Org Admin | get, list (email == token email) or org admin | org admin | deny | invitee or org admin |
| `/organizations/{orgDocId}` | Org Members (`members/{uid}`) | get (member or ownerUid) | signed-in verified `ownerUid == uid` | org admin (`owner`, `admin`) | deny |
| `/organizations/{orgDocId}/members/{memberKey}` | Org Members / Admins | get, list (member) | bootstrap owner, org admin, or invite claimant | org admin | org admin |
| `/organizations/{orgDocId}/periods/{periodId}` | Approvers (`owner`, `admin`, `accountant`) & Admins | member | approver or bootstrap | approver to close; admin (`owner`, `admin`) to reopen | deny |
| `/organizations/{orgDocId}/accounts/{accountId}` | Approvers | member | approver or bootstrap | approver | deny |
| `/organizations/{orgDocId}/journals/{journalId}` | Writers (`owner`, `admin`, `accountant`, `bookkeeper`, `finance_officer`) & Approvers | member | writer (`draft`) or approver (`posted`); enforces `totalDebitCents == totalCreditCents > 0` | approver (`draft->posted` or `posted->reversed`); terminal lock on `reversed` | deny |
| `/organizations/{orgDocId}/journalLines/{lineId}` | Writers / Approvers | member | writer (strict non-negative single-sided debit or credit) | deny (immutable) | deny |
| `/organizations/{orgDocId}/contacts/{contactId}` | Writers | member | writer | writer | writer |
| `/organizations/{orgDocId}/invoices/{invoiceId}` | Writers / Approvers | member | writer (`draft`) or approver | writer (`mark-sent`) or approver (`pay`) | deny |
| `/organizations/{orgDocId}/bankAccounts/{bankAccountId}` | Approvers | member | approver | approver | deny |
| `/organizations/{orgDocId}/bankTransactions/{txId}` | Writers / Approvers | member | writer | approver | deny |
| `/organizations/{orgDocId}/employees/{employeeId}` | Writers | member | writer | writer | deny |
| `/organizations/{orgDocId}/payrollRuns/{runId}` | Approvers | member | approver | approver (`status != 'posted'`) | deny |
| `/organizations/{orgDocId}/fixedAssets/{assetId}` | Approvers | member | approver | approver | deny |
| `/organizations/{orgDocId}/liabilities/{liabilityId}` | Approvers | member | approver | approver | deny |
| `/organizations/{orgDocId}/inventoryItems/{itemId}` | Writers / Approvers | member | writer | approver | deny |
| `/organizations/{orgDocId}/inventoryMovements/{movementId}` | Approvers | member | approver | deny (immutable) | deny |
| `/organizations/{orgDocId}/taxConfigs/{configId}` | Approvers | member | approver or bootstrap | approver | deny |
| `/organizations/{orgDocId}/taxFilings/{filingId}` | Approvers | member | approver | approver (`status != 'approved_for_filing'`) | deny |
| `/organizations/{orgDocId}/budgets/{budgetId}` | Writers | member | writer | writer | deny |
| `/organizations/{orgDocId}/documents/{docId}` | Writers | member | writer | writer | deny |
| `/organizations/{orgDocId}/auditLogs/{logId}` | Org Members | member | member or bootstrap | deny (immutable) | deny |
| `/organizations/{orgDocId}/aiConversations/{convId}` | Conversation Owner (`userUid == uid`) within Org | member & owner | member & owner | member & owner | owner |
| `/organizations/{orgDocId}/businessTasks/{taskId}` | Writers / Admins | member | writer | writer (terminal lock on `done` unless admin) | admin |
| `/organizations/{orgDocId}/complianceItems/{itemId}` | Writers / Admins | member | writer | writer (terminal lock on `completed` unless admin) | admin |
| `/test/connection` | Signed-in connectivity probe | get (`docId == 'connection'`) | deny | deny | deny |
