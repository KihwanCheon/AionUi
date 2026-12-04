/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  mindNProgressConversationApi,
  type MindNProgressConversationApi,
  type MindNProgressTarget,
} from '@/renderer/components/chat/SendBox/MindNProgressConversationLink/api';
import { Modal } from '@arco-design/web-react';
import type { TFunction } from 'i18next';
import React from 'react';

/** A running MnP answers well within this; past it the archive goes ahead unchecked. */
const LOOKUP_TIMEOUT_MS = 3000;
const LOOKUP_CONCURRENCY = 6;

export type MnpPrimaryConversation = { conversationId: string; target: MindNProgressTarget };

const isPrimaryTarget = (conversationId: string, target: MindNProgressTarget | null): target is MindNProgressTarget =>
  target !== null &&
  (target.conversationRole === 'primary' ||
    // Older MnP servers send the primary id without a role.
    (target.conversationRole === undefined && target.primaryConversationId === conversationId));

const lookupPrimary = async (
  api: MindNProgressConversationApi,
  conversationId: string,
  timeoutMs: number
): Promise<MnpPrimaryConversation | null> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const link = await Promise.race([
      api.lookup(conversationId),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return link && isPrimaryTarget(conversationId, link.target) ? { conversationId, target: link.target } : null;
  } catch {
    // MnP is not configured, stopped or failing: archive without the check.
    return null;
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Fork: find conversations that are the primary (담당) AI conversation of an
 * MnP card. Archiving one would leave the card without its working
 * conversation, so the user must hand the card over in MnP first. A
 * conversation whose lookup fails or times out is not reported.
 */
export async function findMnpPrimaryConversations(
  conversationIds: readonly string[],
  { api = mindNProgressConversationApi, timeoutMs = LOOKUP_TIMEOUT_MS } = {}
): Promise<MnpPrimaryConversation[]> {
  const found: MnpPrimaryConversation[] = [];
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < conversationIds.length) {
      const conversationId = conversationIds[next++];
      // Bounded workers keep a large batch from flooding MnP with lookups.
      // eslint-disable-next-line no-await-in-loop
      const primary = await lookupPrimary(api, conversationId, timeoutMs);
      if (primary) found.push(primary);
    }
  };
  await Promise.all(Array.from({ length: Math.min(LOOKUP_CONCURRENCY, conversationIds.length) }, worker));
  return found;
}

const cardLabel = ({ target }: MnpPrimaryConversation): string =>
  `${target.documentTitle.trim()} · ${target.cardTitle.trim()}`;

/** Explain why a single archive stopped. */
export function showMnpPrimaryArchiveBlocked(t: TFunction, primary: MnpPrimaryConversation): void {
  Modal.warning({
    title: t('conversation.history.mnpPrimaryArchiveBlockedTitle'),
    content: t('conversation.history.mnpPrimaryArchiveBlocked', {
      document: primary.target.documentTitle.trim(),
      card: primary.target.cardTitle.trim(),
    }),
    alignCenter: true,
    getPopupContainer: () => document.body,
  });
}

/** List the primary conversations a batch archive left in place. */
export function showMnpPrimaryArchiveSkipped(t: TFunction, skipped: readonly MnpPrimaryConversation[]): void {
  Modal.warning({
    title: t('conversation.history.mnpPrimaryArchiveBlockedTitle'),
    content: (
      <div>
        <p className='m-0 mb-8px'>{t('conversation.history.mnpPrimaryArchiveSkipped', { count: skipped.length })}</p>
        <ul className='m-0 ps-20px'>
          {skipped.map((primary) => (
            <li key={primary.conversationId}>{cardLabel(primary)}</li>
          ))}
        </ul>
      </div>
    ),
    alignCenter: true,
    getPopupContainer: () => document.body,
  });
}
