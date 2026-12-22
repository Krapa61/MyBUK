import React from 'react';
import {
  MessageCircle,
  RefreshCw,
  MailOpen,
  Reply,
  X,
} from 'lucide-react';
import type { InboxEmailMessage } from '../lib/workspaceClient';
import { Modal } from './Modal';

function formatEmailTimestamp(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  const now = new Date();
  const sameDay =
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate();
  if (sameDay) {
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return dt.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatEmailFullDate(raw: string): string {
  if (!raw) return '';
  const dt = new Date(raw);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function getSenderInitial(email: InboxEmailMessage): string {
  const label = (email.fromName || email.fromEmail || 'M').trim();
  return label.charAt(0).toUpperCase() || 'M';
}

export function MessengerInboxControl({
  menuRef,
  isOpen,
  onToggle,
  onClose,
  emails,
  openedEmailIds,
  unreadCount,
  syncing,
  error,
  hasLiveToken,
  connectedEmail,
  onRefresh,
  onSelectEmail,
}: {
  menuRef: React.RefObject<HTMLDivElement | null>;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  emails: InboxEmailMessage[];
  openedEmailIds: Record<string, boolean>;
  unreadCount: number;
  syncing: boolean;
  error: string;
  hasLiveToken: boolean;
  connectedEmail?: string;
  onRefresh: () => void;
  onSelectEmail: (email: InboxEmailMessage) => void;
}) {
  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={onToggle}
        title={
          unreadCount > 0
            ? `${unreadCount} new email${unreadCount === 1 ? '' : 's'} in Inbox`
            : 'Email Inbox'
        }
        aria-label={
          unreadCount > 0
            ? `Email Inbox (${unreadCount} unread)`
            : 'Open Email Inbox'
        }
        aria-expanded={isOpen}
        aria-controls="messenger-inbox-popover"
        className={`relative flex h-7 w-7 min-[360px]:h-8 min-[360px]:w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border transition whitespace-nowrap shrink-0 ${
          isOpen
            ? 'border-[#f5a623] bg-[#f5a623]/15 text-[#f5a623]'
            : unreadCount > 0
              ? 'border-[#f5a623]/60 bg-[#1c1f24] text-[#ffd18a] hover:border-[#f5a623]'
              : 'border-gray-600 bg-[#1c1f24] text-gray-200 hover:border-[#f5a623] hover:text-white'
        }`}
      >
        <MessageCircle className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
        {unreadCount > 0 ? (
          <span
            aria-hidden="true"
            className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#f5a623] px-1 text-[10px] font-bold leading-none text-gray-950 tabular-nums shadow"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : !hasLiveToken ? (
          <span
            aria-hidden="true"
            className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full border-2 border-[#2b2f36] bg-[#f5a623]"
          />
        ) : null}
      </button>

      {isOpen && (
        <div
          id="messenger-inbox-popover"
          role="dialog"
          aria-label="Messages"
          className="absolute right-0 top-full z-50 mt-2 w-[min(92vw,380px)] overflow-hidden rounded-xl border border-gray-700 bg-[#202328] shadow-2xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-gray-700 px-4 py-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-display text-sm font-semibold text-white">
                  Messages
                </span>
                {unreadCount > 0 && (
                  <span className="text-xs font-medium text-[#f5a623] tabular-nums">
                    · {unreadCount} new
                  </span>
                )}
              </div>
              {connectedEmail && (
                <div className="truncate text-[11px] text-gray-400">
                  {connectedEmail}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                disabled={syncing}
                onClick={onRefresh}
                title="Refresh emails"
                aria-label="Refresh emails"
                className="rounded-lg p-1.5 text-gray-300 transition hover:bg-[#2b2f36] hover:text-white disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-[#f5a623]' : ''}`} />
              </button>
            </div>
          </div>

          <div className="max-h-[380px] overflow-y-auto divide-y divide-gray-800">
            {error ? (
              <div className="p-4 space-y-2.5 text-xs">
                <div className="text-red-300 leading-relaxed">{error}</div>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onRefresh}
                  className="rounded-lg bg-[#f5a623] px-3 py-1.5 text-xs font-bold text-gray-950 hover:bg-[#ffb638] transition"
                >
                  Retry
                </button>
              </div>
            ) : !hasLiveToken && emails.length === 0 ? (
              <div className="p-4 flex items-center justify-between gap-3 text-xs text-gray-300">
                <span>
                  Connect your inbox{connectedEmail ? ` (${connectedEmail})` : ''} so Jasper can check incoming emails and reply.
                </span>
                <button
                  type="button"
                  disabled={syncing}
                  onClick={onRefresh}
                  className="rounded-lg bg-[#f5a623] px-3 py-1.5 text-xs font-bold text-gray-950 hover:bg-[#ffb638] shrink-0 transition"
                >
                  {syncing ? 'Connecting...' : 'Connect Inbox'}
                </button>
              </div>
            ) : syncing && emails.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-400">
                Checking incoming emails...
              </div>
            ) : emails.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-400">
                No incoming messages right now.
              </div>
            ) : (
              emails.map((email) => {
                const isUnread = email.isUnread && !openedEmailIds[email.id];
                return (
                  <button
                    key={email.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onSelectEmail(email);
                    }}
                    className={`w-full px-4 py-3 text-left transition hover:bg-[#2b2f36] flex items-start gap-3 ${
                      isUnread ? 'bg-[#252830]' : ''
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-xs font-bold ${
                        isUnread
                          ? 'border-[#f5a623]/60 bg-[#f5a623]/15 text-[#f5a623]'
                          : 'border-gray-700 bg-[#17191d] text-gray-300'
                      }`}
                    >
                      {getSenderInitial(email)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`truncate text-xs ${
                            isUnread ? 'font-bold text-white' : 'font-medium text-gray-200'
                          }`}
                        >
                          {email.fromName || email.fromEmail}
                        </span>
                        <span className="shrink-0 text-[11px] text-gray-400 tabular-nums">
                          {formatEmailTimestamp(email.receivedAt)}
                        </span>
                      </div>
                      <div
                        className={`mt-0.5 truncate text-xs ${
                          isUnread ? 'font-semibold text-gray-100' : 'text-gray-300'
                        }`}
                      >
                        {isUnread && (
                          <span className="mr-1.5 font-bold text-[#f5a623]">New ·</span>
                        )}
                        {email.subject}
                      </div>
                      {email.snippet && (
                        <div className="mt-0.5 truncate text-[11px] text-gray-400">
                          {email.snippet}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function NewEmailNotificationToast({
  email,
  replyStatus = 'idle',
  preparedDraft,
  replyError,
  onRead,
  onDraftWithJasper,
  onReviewReply,
  onDismiss,
}: {
  email: InboxEmailMessage | null;
  replyStatus?: 'idle' | 'preparing' | 'ready' | 'error';
  preparedDraft?: {
    fromEmail?: string;
    toEmail?: string;
    subject?: string;
    bodyText?: string;
  } | null;
  replyError?: string;
  onRead: (email: InboxEmailMessage) => void;
  onDraftWithJasper?: (email: InboxEmailMessage) => void;
  onReviewReply?: () => void;
  onDismiss: () => void;
}) {
  if (!email) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed right-4 top-20 z-40 w-[min(92vw,380px)] rounded-xl border border-[#f5a623]/60 bg-[#202328] p-3.5 shadow-2xl no-print"
    >
      <div className="flex items-start gap-3">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#f5a623]/15 text-[#f5a623]">
          <MailOpen className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#f5a623]">
              {replyStatus === 'ready'
                ? 'Jasper prepared a reply'
                : replyStatus === 'preparing'
                  ? 'New email · Jasper is drafting a reply...'
                  : 'New email'}
            </span>
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              className="rounded p-0.5 text-gray-400 transition hover:bg-[#2b2f36] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-0.5 truncate text-xs font-semibold text-white">
            {email.fromName || email.fromEmail}
          </div>
          <div className="mt-0.5 truncate text-xs text-gray-300">{email.subject}</div>
          {replyStatus === 'preparing' && (
            <div className="mt-1.5 text-[11px] text-gray-400">
              Preparing reply from your registered email...
            </div>
          )}
          {replyStatus === 'ready' && preparedDraft && (
            <div className="mt-2 rounded-lg border border-gray-700 bg-[#17191d] px-2.5 py-2 text-[11px] space-y-1">
              {preparedDraft.fromEmail && (
                <div className="truncate text-gray-400">
                  From: <span className="text-gray-200">{preparedDraft.fromEmail}</span>
                </div>
              )}
              {preparedDraft.bodyText && (
                <div className="line-clamp-2 text-gray-300 leading-snug">
                  {preparedDraft.bodyText}
                </div>
              )}
            </div>
          )}
          {replyStatus === 'error' && replyError && (
            <div className="mt-1.5 text-[11px] text-amber-300">{replyError}</div>
          )}
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            {replyStatus === 'ready' && onReviewReply ? (
              <button
                type="button"
                onClick={onReviewReply}
                className="rounded-lg bg-[#f5a623] px-3 py-1.5 text-xs font-bold text-gray-950 transition hover:bg-[#ffb638]"
              >
                Review &amp; Send Reply
              </button>
            ) : onDraftWithJasper && replyStatus !== 'preparing' ? (
              <button
                type="button"
                onClick={() => onDraftWithJasper(email)}
                className="rounded-lg bg-[#f5a623] px-3 py-1.5 text-xs font-bold text-gray-950 transition hover:bg-[#ffb638]"
              >
                Draft Reply with Jasper
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => onRead(email)}
              className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs font-medium text-gray-200 transition hover:bg-[#2b2f36] hover:text-white"
            >
              Read
            </button>
            <button
              type="button"
              onClick={onDismiss}
              className="rounded-lg border border-gray-700 px-3 py-1.5 text-xs font-medium text-gray-400 transition hover:bg-[#2b2f36] hover:text-white"
            >
              Dismiss
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function EmailReaderModal({
  email,
  onClose,
  onDraftReply,
}: {
  email: InboxEmailMessage | null;
  onClose: () => void;
  onDraftReply?: (email: InboxEmailMessage) => void;
}) {
  return (
    <Modal
      isOpen={Boolean(email)}
      onClose={onClose}
      title={email?.subject || 'Read Email'}
      size="lg"
    >
      {email && (
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-gray-700 pb-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#f5a623]/40 bg-[#f5a623]/15 text-sm font-bold text-[#f5a623]">
                {getSenderInitial(email)}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">
                  {email.fromName || email.fromEmail}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-400">
                  <span className="truncate">{email.fromEmail}</span>
                  {email.receivedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {formatEmailFullDate(email.receivedAt)}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="max-h-[55vh] overflow-y-auto rounded-xl border border-gray-700/80 bg-[#1c1f24] p-4 text-sm leading-relaxed text-gray-100 whitespace-pre-wrap break-words">
            {email.bodyText || email.snippet || 'No message body available.'}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-700 pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-700 px-4 py-2 text-xs font-medium text-gray-200 transition hover:bg-[#343942]"
            >
              Close
            </button>
            {onDraftReply && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDraftReply(email);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#f5a623] px-4 py-2 text-xs font-bold text-gray-950 transition hover:bg-[#ffb638]"
              >
                <Reply className="h-3.5 w-3.5" />
                Draft Reply with Jasper
              </button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
