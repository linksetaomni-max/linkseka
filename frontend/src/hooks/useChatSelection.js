import { useEffect, useState } from 'react';

const MAX_BULK_CHATS = 100;

/**
 * Keeps bulk-selection state synchronized with the currently visible chat list.
 * @param {{
 *   filteredChats: import('../lib/types.js').InboxChat[],
 *   bulkAction: string | null,
 *   pushToast: (toast: import('../lib/types.js').InboxToast) => void
 * }} options
 */
export function useChatSelection({ filteredChats, bulkAction, pushToast }) {
  const [selectedChatIds, setSelectedChatIds] = useState(() => new Set());

  const selectedCount = selectedChatIds.size;
  const allVisibleSelected =
    filteredChats.length > 0 && filteredChats.every((item) => selectedChatIds.has(item.id));

  useEffect(() => {
    const visibleIds = new Set(filteredChats.map((item) => item.id));
    setSelectedChatIds((previous) => {
      const next = new Set([...previous].filter((id) => visibleIds.has(id)));
      return next.size === previous.size ? previous : next;
    });
  }, [filteredChats]);

  const toggleChatSelection = (chatId) => {
    if (bulkAction) return;
    if (!selectedChatIds.has(chatId) && selectedChatIds.size >= MAX_BULK_CHATS) {
      pushToast({
        type: 'warning',
        title: 'Pilihan mencapai batas',
        text: `Maksimal ${MAX_BULK_CHATS} chat dapat dipilih sekaligus.`,
      });
      return;
    }
    setSelectedChatIds((previous) => {
      const next = new Set(previous);
      if (next.has(chatId)) next.delete(chatId);
      else next.add(chatId);
      return next;
    });
  };

  const toggleSelectVisible = () => {
    if (bulkAction) return;
    setSelectedChatIds((previous) => {
      const next = new Set(previous);
      if (allVisibleSelected) {
        for (const item of filteredChats) next.delete(item.id);
        return next;
      }
      for (const item of filteredChats) {
        if (next.size >= MAX_BULK_CHATS) break;
        next.add(item.id);
      }
      return next;
    });
    if (
      !allVisibleSelected &&
      filteredChats.some((item) => !selectedChatIds.has(item.id)) &&
      selectedChatIds.size >= MAX_BULK_CHATS
    ) {
      pushToast({
        type: 'warning',
        title: 'Pilihan mencapai batas',
        text: `Maksimal ${MAX_BULK_CHATS} chat dapat dipilih sekaligus.`,
      });
    }
  };

  return {
    selectedChatIds,
    setSelectedChatIds,
    selectedCount,
    allVisibleSelected,
    toggleChatSelection,
    toggleSelectVisible,
  };
}
