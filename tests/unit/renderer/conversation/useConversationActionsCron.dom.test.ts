/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { TChatConversation } from '@/common/config/storage';
import { BackendHttpError, HttpRequestTimeoutError } from '@/common/adapter/httpBridge';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const {
  archiveMock,
  copyTextMock,
  emitterEmitMock,
  getMessagesMock,
  messageErrorMock,
  messageSuccessMock,
  mnpLookupMock,
  modalConfirmMock,
  modalWarningMock,
  navigateMock,
  removeConversationMock,
  requestPrefillMock,
  routeState,
  updateConversationMock,
} = vi.hoisted(() => ({
  archiveMock: vi.fn(),
  copyTextMock: vi.fn(),
  emitterEmitMock: vi.fn(),
  getMessagesMock: vi.fn(),
  messageErrorMock: vi.fn(),
  messageSuccessMock: vi.fn(),
  mnpLookupMock: vi.fn(),
  modalConfirmMock: vi.fn(),
  modalWarningMock: vi.fn(),
  navigateMock: vi.fn(),
  removeConversationMock: vi.fn(),
  requestPrefillMock: vi.fn(),
  routeState: { id: 'current-conversation' as string | undefined },
  updateConversationMock: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => (key === 'cron.status.defaultPrompt' ? 'Create with /cron in AionUi' : key),
  }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => navigateMock,
    useParams: () => ({ id: routeState.id }),
  };
});

vi.mock('@/common', () => ({
  ipcBridge: {
    conversation: {
      remove: { invoke: removeConversationMock },
      update: { invoke: updateConversationMock },
    },
    database: {
      getConversationMessages: { invoke: getMessagesMock },
    },
    sidebar: {
      archive: { invoke: archiveMock },
    },
  },
}));

vi.mock('@/renderer/components/chat/SendBox/MindNProgressConversationLink/api', () => ({
  mindNProgressConversationApi: { lookup: mnpLookupMock, select: vi.fn() },
}));

vi.mock('@/renderer/utils/ui/clipboard', () => ({
  copyText: copyTextMock,
}));

vi.mock('@/renderer/utils/chat/getLastAssistantText', () => ({
  getLastAssistantText: () => 'final assistant response',
}));

vi.mock('@arco-design/web-react', () => ({
  Message: {
    error: messageErrorMock,
    success: messageSuccessMock,
    warning: vi.fn(),
  },
  Modal: {
    confirm: modalConfirmMock,
    warning: modalWarningMock,
  },
}));

vi.mock('@/renderer/hooks/chat/useSendBoxDraft', () => ({
  requestConversationSendBoxPrefill: requestPrefillMock,
}));

vi.mock('@/renderer/pages/conversation/utils/conversationCache', () => ({
  refreshConversationCache: vi.fn(),
}));

vi.mock('@/renderer/utils/emitter', () => ({
  emitter: { emit: emitterEmitMock },
}));

vi.mock('@/renderer/utils/ui/focus', () => ({
  blockMobileInputFocus: vi.fn(),
  blurActiveElement: vi.fn(),
}));

import { useConversationActions } from '@/renderer/pages/conversation/GroupedHistory/hooks/useConversationActions';

const makeConversation = (id: string, type: TChatConversation['type']): TChatConversation =>
  ({
    id,
    type,
    name: id,
    created_at: 1,
    modified_at: 1,
    extra: type === 'acp' ? { backend: 'claude' } : {},
    model: {},
  }) as TChatConversation;

const renderActions = (onSessionClick?: () => void) =>
  renderHook(
    ({ visibleConversationOrderKey }: { visibleConversationOrderKey: string }) =>
      useConversationActions({
        batchMode: false,
        onSessionClick,
        selectedConversationIds: new Set(),
        setSelectedConversationIds: vi.fn(),
        toggleSelectedConversation: vi.fn(),
        markAsRead: vi.fn(),
        visibleConversationOrderKey,
      }),
    { initialProps: { visibleConversationOrderKey: '["first","second"]' } }
  );

describe('conversation menu target stability', () => {
  it('closes the open menu when automatic sorting changes the visible order', () => {
    const { result, rerender } = renderActions();
    act(() => result.current.handleOpenMenu(makeConversation('first', 'acp')));

    rerender({ visibleConversationOrderKey: '["second","first"]' });

    expect(result.current.dropdownVisibleId).toBeNull();
  });

  it('ignores a delayed close event from a different conversation menu', () => {
    const { result } = renderActions();
    act(() => result.current.handleOpenMenu(makeConversation('first', 'acp')));

    act(() => result.current.handleMenuVisibleChange('second', false));

    expect(result.current.dropdownVisibleId).toBe('first');
  });
});

describe('create scheduled task conversation action', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeState.id = 'current-conversation';
    getMessagesMock.mockResolvedValue({ items: [] });
  });

  it('prefills the current editable conversation without navigating', () => {
    const { result } = renderActions();

    act(() => result.current.handleCreateCronTask(makeConversation('current-conversation', 'acp')));

    expect(requestPrefillMock).toHaveBeenCalledWith('current-conversation', 'Create with /cron in AionUi');
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it('queues the target-scoped prefill before navigating to a background conversation', () => {
    const onSessionClick = vi.fn();
    const { result } = renderActions(onSessionClick);

    act(() => result.current.handleCreateCronTask(makeConversation('background-conversation', 'aionrs')));

    expect(requestPrefillMock).toHaveBeenCalledWith('background-conversation', 'Create with /cron in AionUi');
    expect(navigateMock).toHaveBeenCalledWith('/conversation/background-conversation');
    expect(requestPrefillMock.mock.invocationCallOrder[0]).toBeLessThan(navigateMock.mock.invocationCallOrder[0]);
    expect(onSessionClick).toHaveBeenCalledOnce();
  });

  it.each(['openclaw-gateway', 'nanobot', 'remote', 'gemini', 'codex'])(
    'routes the read-only %s conversation to a draft-preserving Guid prefill',
    (type) => {
      const { result } = renderActions();

      act(() => result.current.handleCreateCronTask(makeConversation(`readonly-${type}`, type)));

      expect(requestPrefillMock).not.toHaveBeenCalled();
      expect(navigateMock).toHaveBeenCalledWith('/guid', {
        state: {
          prefillPrompt: 'Create with /cron in AionUi',
          preservePrefillDraft: true,
          focusPrefill: true,
        },
      });
    }
  );
});

describe('conversation copy actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMessagesMock.mockResolvedValue({ items: [] });
    updateConversationMock.mockResolvedValue(true);
  });

  it('copies the last assistant response from the selected conversation', async () => {
    const conversation = makeConversation('copy-target', 'acp');
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleCopyLastOutput(conversation);
    });

    expect(getMessagesMock).toHaveBeenCalledWith({
      conversation_id: 'copy-target',
      limit: 1000,
      content_mode: 'full',
    });
    expect(copyTextMock).toHaveBeenCalledWith('final assistant response');
  });
  it.each([
    { currentPinned: false, expectedPinned: true },
    { currentPinned: true, expectedPinned: false },
  ])(
    'updates the canonical bookmark field from $currentPinned to $expectedPinned',
    async ({ currentPinned, expectedPinned }) => {
      const conversation = {
        ...makeConversation('bookmark-target', 'acp'),
        pinned: currentPinned,
        extra: { backend: 'claude', pinned: currentPinned },
      } as TChatConversation;
      const { result } = renderActions();

      await act(async () => {
        await result.current.handleTogglePin(conversation);
      });

      expect(updateConversationMock).toHaveBeenCalledWith({
        id: 'bookmark-target',
        updates: {
          pinned: expectedPinned,
          extra: { pinned: false },
        },
        merge_extra: true,
      });
    }
  );

  it('keeps the current bookmark state and reports an error when the update is rejected', async () => {
    updateConversationMock.mockResolvedValue(false);
    const conversation = makeConversation('bookmark-failure', 'acp');
    const { result } = renderActions();

    await act(async () => {
      await result.current.handleTogglePin(conversation);
    });

    expect(messageErrorMock).toHaveBeenCalledWith('conversation.history.bookmarkUpdateFailed');
  });
});

describe('permanent conversation deletion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    routeState.id = 'current-conversation';
    removeConversationMock.mockResolvedValue(true);
  });

  it('asks for irreversible confirmation before deleting', () => {
    const conversation = makeConversation('current-conversation', 'acp');
    const { result } = renderActions();

    act(() => result.current.handlePermanentDelete(conversation));

    expect(removeConversationMock).not.toHaveBeenCalled();
    expect(modalConfirmMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'conversation.history.permanentDelete',
        content: 'settings.archived.deleteConfirmContent',
        okButtonProps: { status: 'danger' },
      })
    );
  });

  it('deletes the conversation and leaves its active route after confirmation', async () => {
    const conversation = makeConversation('current-conversation', 'acp');
    const { result } = renderActions();
    act(() => result.current.handlePermanentDelete(conversation));
    const { onOk } = modalConfirmMock.mock.calls[0][0] as { onOk: () => Promise<void> };

    await act(onOk);

    expect(removeConversationMock).toHaveBeenCalledWith({ id: 'current-conversation' });
    expect(navigateMock).toHaveBeenCalledWith('/');
    expect(messageSuccessMock).toHaveBeenCalledWith('conversation.history.deleteSuccess');
  });

  it('reports failure without leaving the active route when deletion is rejected', async () => {
    removeConversationMock.mockResolvedValue(false);
    const conversation = makeConversation('current-conversation', 'acp');
    const { result } = renderActions();
    act(() => result.current.handlePermanentDelete(conversation));
    const { onOk } = modalConfirmMock.mock.calls[0][0] as { onOk: () => Promise<void> };

    await act(onOk);

    expect(messageErrorMock).toHaveBeenCalledWith('conversation.history.deleteFailed');
    expect(navigateMock).not.toHaveBeenCalled();
    expect(emitterEmitMock).not.toHaveBeenCalled();
  });

  it.each([
    new HttpRequestTimeoutError(),
    new BackendHttpError({ method: 'DELETE', path: '/c', status: 408, body: { code: 'TIMEOUT' } }),
  ])('settles the dialog and refreshes the list after a timeout (%s)', async (error) => {
    removeConversationMock.mockRejectedValueOnce(error);
    const { result } = renderActions();
    act(() => result.current.handlePermanentDelete(makeConversation('current-conversation', 'acp')));
    const { onOk } = modalConfirmMock.mock.calls[0][0] as { onOk: () => Promise<void> };
    await act(onOk);
    expect(messageErrorMock).toHaveBeenCalledWith('conversation.history.deleteTimedOut');
    expect(navigateMock).not.toHaveBeenCalled();
    expect(emitterEmitMock).toHaveBeenCalledWith('chat.history.refresh');
  });
});

/** MnP link lookup answer for a conversation on a card. */
const mnpLink = (conversationId: string, target: Record<string, unknown>) => ({
  conversationId,
  exists: true,
  target: {
    mapId: 'map',
    documentTitle: 'Release plan',
    cardId: 'card',
    cardTitle: 'Build',
    archived: false,
    ...target,
  },
  selectionAvailable: false,
  matchingViewCount: 0,
  localSelectionAvailable: false,
  localViewCount: 0,
  message: '',
});

describe('MnP primary conversation archive guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    archiveMock.mockResolvedValue(undefined);
  });

  it('stops archiving an MnP primary conversation and explains how to hand it over', async () => {
    mnpLookupMock.mockResolvedValue(mnpLink('owner', { conversationRole: 'primary', primaryConversationId: 'owner' }));
    const { result } = renderActions();

    await act(async () => result.current.handleArchive(makeConversation('owner', 'acp')));

    expect(archiveMock).not.toHaveBeenCalled();
    expect(modalWarningMock).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'conversation.history.mnpPrimaryArchiveBlockedTitle',
        content: 'conversation.history.mnpPrimaryArchiveBlocked',
      })
    );
    expect(messageSuccessMock).not.toHaveBeenCalled();
  });

  it('recognizes the primary conversation from servers that send no role', async () => {
    mnpLookupMock.mockResolvedValue(mnpLink('owner', { primaryConversationId: 'owner' }));
    const { result } = renderActions();

    await act(async () => result.current.handleArchive(makeConversation('owner', 'acp')));

    expect(archiveMock).not.toHaveBeenCalled();
    expect(modalWarningMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'an auxiliary conversation',
      () =>
        mnpLookupMock.mockResolvedValue(
          mnpLink('helper', { conversationRole: 'auxiliary', primaryConversationId: 'owner' })
        ),
    ],
    [
      'an unlinked conversation',
      () => mnpLookupMock.mockResolvedValue({ ...mnpLink('helper', {}), exists: false, target: null }),
    ],
    ['a conversation when MnP is unavailable', () => mnpLookupMock.mockRejectedValue(new Error('503'))],
  ])('archives %s', async (_case, arrange) => {
    arrange();
    const { result } = renderActions();

    await act(async () => result.current.handleArchive(makeConversation('helper', 'acp')));

    expect(archiveMock).toHaveBeenCalledWith({ item_type: 'conversation', item_id: 'helper' });
    expect(modalWarningMock).not.toHaveBeenCalled();
    expect(messageSuccessMock).toHaveBeenCalledWith('conversation.history.archiveSuccess');
  });

  it('archives without the check when MnP does not answer', async () => {
    vi.useFakeTimers();
    mnpLookupMock.mockReturnValue(new Promise(() => {}));
    const { result } = renderActions();

    let archived: Promise<void> | undefined;
    act(() => {
      archived = result.current.handleArchive(makeConversation('helper', 'acp'));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_999);
    });
    expect(archiveMock).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
      await archived;
    });
    expect(archiveMock).toHaveBeenCalledWith({ item_type: 'conversation', item_id: 'helper' });
    vi.useRealTimers();
  });

  it('archives the rest of a batch and lists the primary conversations it kept', async () => {
    mnpLookupMock.mockImplementation(async (conversationId: string) => {
      if (conversationId === 'owner') return mnpLink('owner', { conversationRole: 'primary' });
      if (conversationId === 'helper') return mnpLink('helper', { conversationRole: 'auxiliary' });
      throw new Error('offline');
    });
    const setSelectedConversationIds = vi.fn();
    const onBatchModeChange = vi.fn();
    const { result } = renderHook(() =>
      useConversationActions({
        batchMode: true,
        onBatchModeChange,
        selectedConversationIds: new Set(['owner', 'helper', 'plain']),
        setSelectedConversationIds,
        toggleSelectedConversation: vi.fn(),
        markAsRead: vi.fn(),
        markManualUnread: vi.fn(),
        clearManualUnread: vi.fn(),
        isManualUnread: () => false,
        visibleConversationOrderKey: '[]',
      })
    );

    act(() => result.current.handleBatchArchive());
    await act(async () => modalConfirmMock.mock.calls[0][0].onOk());

    expect(archiveMock.mock.calls.map(([request]) => request.item_id)).toEqual(['helper', 'plain']);
    expect(messageSuccessMock).toHaveBeenCalledWith('conversation.history.batchArchiveSuccess');
    expect(modalWarningMock).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'conversation.history.mnpPrimaryArchiveBlockedTitle' })
    );
    expect(setSelectedConversationIds).toHaveBeenCalled();
  });
});
