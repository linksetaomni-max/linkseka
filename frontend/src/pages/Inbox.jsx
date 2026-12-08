import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  ChevronUp,
  CircleX,
  Copy,
  Eraser,
  MapPin,
  MessageSquare,
  MessageSquarePlus,
  MessagesSquare,
  MoreHorizontal,
  Paperclip,
  PencilLine,
  Reply,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Sparkles,
  Tag,
  Ticket,
  Trash2,
  UserRound,
  UserRoundPlus,
  WifiOff,
  X,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Spinner,
  StatusDot,
  cn,
} from '../components/ui.jsx';
import { api } from '../lib/api.js';
import {
  dayDivider,
  formatPhone,
  formatTime,
  sameDay,
  timeAgo,
} from '../lib/format.js';
import { useChatSelection } from '../hooks/useChatSelection.js';

function AckIcon({ ack }) {
  const rank =
    ack === 'read' || ack >= 4
      ? 4
      : ack === 'delivered' || ack >= 3
        ? 3
        : ack === 'sent' || ack >= 2
          ? 2
          : 1;
  if (rank >= 4) return <CheckCheck className="h-3 w-3 text-sky-600" />;
  if (rank >= 3) return <CheckCheck className="h-3 w-3" />;
  if (rank >= 2) return <Check className="h-3 w-3" />;
  return <Check className="h-3 w-3 opacity-50" />;
}

function isSafeMediaHref(url) {
  if (typeof url !== 'string' || !url) return false;
  if (url.startsWith('/api/')) return true;
  try {
    return new URL(url).protocol === 'https:';
  } catch {
    return false;
  }
}

const EDIT_WINDOW_MS = 15 * 60 * 1000;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const CHAT_LABELS = {
  follow_up: { name: 'Follow up', tone: 'sky' },
  lost: { name: 'Lost', tone: 'red' },
};

const ACCOUNT_TONES = [
  {
    column: 'border-sky-200/80 bg-sky-50/30',
    header: 'from-sky-50 via-white to-white',
    accent: 'text-sky-700',
    accentBg: 'bg-sky-500',
    chip: 'border-sky-200 bg-sky-50 text-sky-700',
    avatar: 'ring-sky-200',
    unread: 'border-sky-200 bg-sky-50/80',
    active: 'border-sky-300 bg-white shadow-[0_10px_24px_-16px_rgba(2,132,199,0.55)] ring-1 ring-sky-200',
    button: 'bg-sky-600 hover:bg-sky-700',
  },
  {
    column: 'border-emerald-200/80 bg-emerald-50/30',
    header: 'from-emerald-50 via-white to-white',
    accent: 'text-emerald-700',
    accentBg: 'bg-emerald-500',
    chip: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    avatar: 'ring-emerald-200',
    unread: 'border-emerald-200 bg-emerald-50/80',
    active: 'border-emerald-300 bg-white shadow-[0_10px_24px_-16px_rgba(5,150,105,0.55)] ring-1 ring-emerald-200',
    button: 'bg-emerald-600 hover:bg-emerald-700',
  },
  {
    column: 'border-violet-200/80 bg-violet-50/30',
    header: 'from-violet-50 via-white to-white',
    accent: 'text-violet-700',
    accentBg: 'bg-violet-500',
    chip: 'border-violet-200 bg-violet-50 text-violet-700',
    avatar: 'ring-violet-200',
    unread: 'border-violet-200 bg-violet-50/80',
    active: 'border-violet-300 bg-white shadow-[0_10px_24px_-16px_rgba(124,58,237,0.55)] ring-1 ring-violet-200',
    button: 'bg-violet-600 hover:bg-violet-700',
  },
  {
    column: 'border-amber-200/80 bg-amber-50/30',
    header: 'from-amber-50 via-white to-white',
    accent: 'text-amber-700',
    accentBg: 'bg-amber-500',
    chip: 'border-amber-200 bg-amber-50 text-amber-700',
    avatar: 'ring-amber-200',
    unread: 'border-amber-200 bg-amber-50/80',
    active: 'border-amber-300 bg-white shadow-[0_10px_24px_-16px_rgba(217,119,6,0.55)] ring-1 ring-amber-200',
    button: 'bg-amber-600 hover:bg-amber-700',
  },
  {
    column: 'border-rose-200/80 bg-rose-50/30',
    header: 'from-rose-50 via-white to-white',
    accent: 'text-rose-700',
    accentBg: 'bg-rose-500',
    chip: 'border-rose-200 bg-rose-50 text-rose-700',
    avatar: 'ring-rose-200',
    unread: 'border-rose-200 bg-rose-50/80',
    active: 'border-rose-300 bg-white shadow-[0_10px_24px_-16px_rgba(225,29,72,0.55)] ring-1 ring-rose-200',
    button: 'bg-rose-600 hover:bg-rose-700',
  },
  {
    column: 'border-cyan-200/80 bg-cyan-50/30',
    header: 'from-cyan-50 via-white to-white',
    accent: 'text-cyan-700',
    accentBg: 'bg-cyan-500',
    chip: 'border-cyan-200 bg-cyan-50 text-cyan-700',
    avatar: 'ring-cyan-200',
    unread: 'border-cyan-200 bg-cyan-50/80',
    active: 'border-cyan-300 bg-white shadow-[0_10px_24px_-16px_rgba(8,145,178,0.55)] ring-1 ring-cyan-200',
    button: 'bg-cyan-600 hover:bg-cyan-700',
  },
];

function accountTone(accountId, accounts) {
  const index = accounts.findIndex((account) => account.id === accountId);
  return ACCOUNT_TONES[(index >= 0 ? index : 0) % ACCOUNT_TONES.length];
}

function ChatLabelBadge({ label, className }) {
  const meta = CHAT_LABELS[label];
  if (!meta) return null;
  return (
    <Badge tone={meta.tone} className={cn('shrink-0 px-1.5 py-0.5 text-[9px] font-bold', className)}>
      {meta.name}
    </Badge>
  );
}

function ChatSelectBox({ checked, disabled, label, onChange, className }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onChange();
      }}
      className={cn(
        'grid h-4 w-4 shrink-0 place-items-center rounded-[4px] border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300 disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-red-600 bg-red-600 text-white'
          : 'border-red-400 bg-white text-transparent hover:border-red-600 hover:bg-red-50',
        className,
      )}
    >
      <Check className="h-3 w-3" strokeWidth={3} />
    </button>
  );
}

/**
 * @param {import('../lib/types.js').InboxMessage | null | undefined} message
 * @returns {{ allowed: boolean, reason: string }}
 */
function editState(message) {
  if (!message?.fromMe) return { allowed: false, reason: 'Hanya pesan keluar yang bisa diedit' };
  if (message.deleted || message.revoked) return { allowed: false, reason: 'Pesan sudah dihapus' };
  if (!message.hasWaId) return { allowed: false, reason: 'Pesan ini tidak tersinkron dengan WhatsApp' };
  if (Date.now() - message.createdAt > EDIT_WINDOW_MS) {
    return { allowed: false, reason: 'Batas edit WhatsApp 15 menit sudah lewat' };
  }
  return { allowed: true, reason: 'Edit pesan di WhatsApp' };
}

/**
 * @param {import('../lib/types.js').InboxProps} props
 */
export default function Inbox({
  state,
  isAdmin,
  activeChatId,
  onSelectChat,
  inboxAccountId,
  setInboxAccountId,
  syncTick,
  syncEvent,
  templateInsert,
  onTemplateHandled,
  refresh,
  pushToast,
  onNewTicket,
  onOpenTicket,
  onConnectAccount,
  onOpenSettings,
  onNewChat,
  notificationPermission,
  onRequestNotifications,
}) {
  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [chatPages, setChatPages] = useState({});
  const [refreshedChatSnapshots, setRefreshedChatSnapshots] = useState({});
  const [loadingChatAccount, setLoadingChatAccount] = useState(null);
  const [refreshingInbox, setRefreshingInbox] = useState(false);
  const [thread, setThread] = useState(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [editTarget, setEditTarget] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [lightbox, setLightbox] = useState(null);
  const [chatMenu, setChatMenu] = useState(null);
  const [quickReply, setQuickReply] = useState(null);
  const [quickReplyText, setQuickReplyText] = useState('');
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [savingChatLabel, setSavingChatLabel] = useState(false);
  const [renameChat, setRenameChat] = useState(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [chatDelete, setChatDelete] = useState(null);
  const [deletingChat, setDeletingChat] = useState(false);
  const [bulkAction, setBulkAction] = useState(null);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [attachment, setAttachment] = useState(null);
  const [replyTo, setReplyTo] = useState(null);
  const scrollRef = useRef(null);
  const textareaRef = useRef(null);
  const fileRef = useRef(null);
  const threadRef = useRef(null);
  const chatQuery = search.trim().toLowerCase();

  const copyText = useCallback(async (text) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ type: 'success', title: 'Tersalin', text: 'Teks pesan berhasil disalin.' });
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      document.body.removeChild(textarea);
      pushToast(
        copied
          ? { type: 'success', title: 'Tersalin', text: 'Teks pesan berhasil disalin.' }
          : { type: 'error', title: 'Gagal menyalin', text: 'Browser tidak mengizinkan akses clipboard.' },
      );
    }
  }, [pushToast]);

  const copyImage = useCallback(async (mediaUrl) => {
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
        throw new Error('Image clipboard is not supported');
      }
      const response = await fetch(mediaUrl, { credentials: 'include' });
      if (!response.ok) throw new Error('Image could not be downloaded');
      const sourceBlob = await response.blob();
      const bitmap = await createImageBitmap(sourceBlob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d');
      context.drawImage(bitmap, 0, 0);
      bitmap.close();
      const pngBlob = await new Promise((resolve, reject) => {
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Image conversion failed'))), 'image/png');
      });
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
      pushToast({ type: 'success', title: 'Gambar tersalin', text: 'Gambar siap ditempel ke aplikasi lain.' });
    } catch (error) {
      pushToast({
        type: 'error',
        title: 'Gagal menyalin gambar',
        text: error?.message === 'Image clipboard is not supported'
          ? 'Browser ini belum mendukung penyalinan gambar. Gunakan Chrome atau Edge versi terbaru.'
          : 'Gambar tidak dapat disalin. Coba buka gambar terlebih dahulu.',
      });
    }
  }, [pushToast]);

  useEffect(() => {
    threadRef.current = thread;
  }, [thread]);

  const accountById = useMemo(
    () => Object.fromEntries(state.accounts.map((account) => [account.id, account])),
    [state.accounts],
  );
  const selectedAccountId = state.accounts.some((item) => item.id === inboxAccountId)
    ? inboxAccountId
    : state.accounts[0]?.id || '';
  const selectedAccount = accountById[selectedAccountId] || null;

  const allChats = useMemo(() => {
    const chatsById = new Map();
    for (const account of state.accounts) {
      const key = `${account.id}\u0000${chatQuery}`;
      for (const chat of chatPages[key]?.chats || []) chatsById.set(chat.id, chat);
    }
    for (const chat of state.chats) chatsById.set(chat.id, chat);
    for (const chat of refreshedChatSnapshots[`${selectedAccountId}\u0000${chatQuery}`] || []) {
      chatsById.set(chat.id, chat);
    }
    return [...chatsById.values()];
  }, [state.accounts, state.chats, chatPages, refreshedChatSnapshots, selectedAccountId, chatQuery]);
  const activeChat = allChats.find((chat) => chat.id === activeChatId) || null;
  const threadChat = thread?.chat?.id === activeChatId ? thread.chat : null;
  const lastThreadMessageId =
    thread?.chat?.id === activeChatId && thread.messages?.length
      ? thread.messages[thread.messages.length - 1].id
      : null;
  const chat = threadChat || activeChat;
  const account = chat ? accountById[chat.accountId] : null;
  const connected = account?.status === 'connected';
  const effectiveMode = chat?.effectiveMode || 'manual';
  const ticketForChat = state.tickets.find(
    (ticket) => ticket.chatId === activeChatId && ticket.status !== 'resolved',
  );

  const filteredChats = useMemo(() => {
    const query = search.trim().toLowerCase();
    return allChats.filter((item) => {
      if (item.accountId !== selectedAccountId) return false;
      if (unreadOnly && !(item.unread > 0)) return false;
      if (!query) return true;
      return (
        item.name.toLowerCase().includes(query) ||
        (item.lastPreview || '').toLowerCase().includes(query)
      );
    });
  }, [allChats, selectedAccountId, search, unreadOnly]);

  const unreadByAccount = useMemo(
    () =>
      Object.fromEntries(
        state.accounts.map((item) => [
          item.id,
          state.stats.unreadByAccount?.[item.id] ??
            state.chats.reduce(
              (total, chat) => total + (chat.accountId === item.id ? chat.unread || 0 : 0),
              0,
            ),
        ]),
      ),
    [state.accounts, state.chats, state.stats.unreadByAccount],
  );
  const selectedUnread = unreadByAccount[selectedAccountId] || 0;

  useEffect(() => {
    setRefreshedChatSnapshots({});
  }, [syncTick]);

  const refreshInbox = async () => {
    if (refreshingInbox) return;
    setRefreshingInbox(true);
    try {
      const currentChatId = activeChatId;
      const [page, latestThread] = await Promise.all([
        api.chats({ accountId: selectedAccountId, q: chatQuery, limit: 100 }),
        currentChatId ? api.messages(currentChatId) : Promise.resolve(null),
        refresh({ throwOnError: true }),
      ]);
      const key = `${selectedAccountId}\u0000${chatQuery}`;
      setRefreshedChatSnapshots((current) => ({ ...current, [key]: page.chats }));
      setChatPages((current) => ({
        ...current,
        [key]: { chats: page.chats, nextCursor: page.nextCursor, hasMore: page.hasMore },
      }));
      if (latestThread?.chat?.id === currentChatId) setThread(latestThread);
      pushToast({
        type: 'success',
        title: 'Percakapan diperbarui',
        text: 'Daftar dan pesan terbaru yang sudah diterima server berhasil dimuat.',
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memperbarui percakapan', text: err.message });
    } finally {
      setRefreshingInbox(false);
    }
  };

  const loadMoreChats = async (accountId) => {
    const key = `${accountId}\u0000${chatQuery}`;
    const currentPage = chatPages[key];
    const initialPage = state.chatPages?.[accountId];
    const hasMore = currentPage ? currentPage.hasMore : initialPage?.hasMore;
    if (!hasMore || loadingChatAccount) return;
    setLoadingChatAccount(accountId);
    try {
      const page = await api.chats({
        accountId,
        q: chatQuery,
        cursor: currentPage ? currentPage.nextCursor : initialPage?.cursor,
        limit: 100,
      });
      setChatPages((current) => ({
        ...current,
        [key]: {
          chats: [...(current[key]?.chats || []), ...page.chats],
          nextCursor: page.nextCursor,
          hasMore: page.hasMore,
        },
      }));
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memuat daftar chat', text: err.message });
    } finally {
      setLoadingChatAccount(null);
    }
  };

  const chatGroups = useMemo(
    () =>
      state.accounts
        .map((item) => ({
          account: item,
          chats: filteredChats.filter((chat) => chat.accountId === item.id),
        }))
        .filter((group) => group.account.id === selectedAccountId),
    [state.accounts, filteredChats, selectedAccountId],
  );

  const {
    selectedChatIds,
    setSelectedChatIds,
    selectedCount,
    allVisibleSelected,
    toggleChatSelection,
    toggleSelectVisible,
  } = useChatSelection({ filteredChats, bulkAction, pushToast });

  const selectAccount = (accountId) => {
    if (accountId === selectedAccountId) return;
    setInboxAccountId(accountId);
    setSelectedChatIds(new Set());
    setBulkDeleteOpen(false);
    if (activeChatId) onSelectChat(null);
  };

  useEffect(() => {
    setLoadingThread(!!activeChatId);
    setLoadingOlder(false);
    setThread(null);
    setText('');
    setMenu(null);
    setChatMenu(null);
    setQuickReply(null);
    setEditTarget(null);
  }, [activeChatId]);

  useEffect(() => {
    if (!activeChatId) return undefined;
    let cancelled = false;
    api
      .messages(activeChatId)
      .then((data) => {
        if (!cancelled) setThread(data);
      })
      .catch((err) => {
        if (!cancelled) {
          pushToast({ type: 'error', title: 'Gagal memuat percakapan', text: err.message });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingThread(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeChatId, pushToast]);

  useEffect(() => {
    if (!activeChatId) return;
    const current = threadRef.current;
    if (current?.chat?.id !== activeChatId || !current.messages?.length) return;
    if (syncEvent?.chatId && syncEvent.chatId !== activeChatId) return;
    if (syncEvent && !syncEvent.chatId && syncEvent.accountId !== current.chat.accountId) return;
    if (syncEvent?.reason === 'chat-deleted') {
      setThread(null);
      onSelectChat(null);
      return;
    }

    let cancelled = false;
    const refreshEditedThread = ['edited', 'revoked', 'ack', 'media', 'history'].includes(
      syncEvent?.reason,
    );
    const refreshThread = async () => {
      if (refreshEditedThread) {
        const data = await api.messages(activeChatId, { limit: 300 });
        if (!cancelled) setThread(data);
        return;
      }

      const byId = new Map((current.messages || []).map((message) => [message.id, message]));
      let cursor = current.messages[current.messages.length - 1].id;
      let latestPage = null;
      do {
        latestPage = await api.messages(activeChatId, { after: cursor, limit: 200 });
        if (cancelled) return;
        if (latestPage.resetRequired) {
          setThread(latestPage);
          return;
        }
        for (const message of latestPage.messages) byId.set(message.id, message);
        if (latestPage.messages.length) {
          cursor = latestPage.messages[latestPage.messages.length - 1].id;
        }
      } while (latestPage.hasMoreNewer && latestPage.messages.length);

      setThread((latest) => {
        if (!latest || latest.chat?.id !== activeChatId) return latest;
        return {
          ...latest,
          chat: latestPage.chat,
          account: latestPage.account,
          messages: [...byId.values()],
          hasMoreNewer: latestPage.hasMoreNewer,
        };
      });
    };
    refreshThread().catch((err) => {
      if (!cancelled) {
        pushToast({ type: 'error', title: 'Gagal memperbarui percakapan', text: err.message });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeChatId, syncEvent, syncTick, pushToast, onSelectChat]);

  useEffect(() => {
    if (!activeChatId) return;
    const current = allChats.find((item) => item.id === activeChatId);
    if (current?.unread > 0) {
      api
        .read(current.id)
        .then(() => refresh())
        .catch(() => {});
    }
  }, [activeChatId, allChats, refresh]);

  useEffect(() => {
    if (!lastThreadMessageId) return;
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [lastThreadMessageId, thread?.chat?.id]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  useEffect(() => {
    if (!templateInsert || !activeChatId) return;
    setText((current) =>
      current.trim() ? `${current.replace(/\s+$/, '')}\n${templateInsert.text}` : templateInsert.text,
    );
    requestAnimationFrame(() => textareaRef.current?.focus());
    onTemplateHandled?.();
    pushToast({ type: 'success', title: 'Template dimasukkan', text: 'Teks bisa diedit sebelum dikirim.' });
  }, [templateInsert, activeChatId, onTemplateHandled, pushToast]);

  useEffect(() => {
    if (!attachment) return undefined;
    const url = attachment.previewUrl;
    return () => URL.revokeObjectURL(url);
  }, [attachment]);

  useEffect(() => {
    setAttachment(null);
    setReplyTo(null);
  }, [activeChatId]);

  const reloadThread = useCallback(async () => {
    if (!activeChatId) return;
    try {
      const data = await api.messages(activeChatId);
      setThread(data);
    } catch {
      /* ignore */
    }
  }, [activeChatId]);

  const loadOlder = async () => {
    if (!activeChatId || loadingOlder || !thread?.hasMore || !thread.messages?.length) return;
    const el = scrollRef.current;
    const previousHeight = el?.scrollHeight || 0;
    const previousTop = el?.scrollTop || 0;
    setLoadingOlder(true);
    try {
      const data = await api.messages(activeChatId, { before: thread.messages[0].id });
      setThread((current) => {
        if (!current || current.chat?.id !== activeChatId) return current;
        if (data.resetRequired) return data;
        return {
          ...current,
          messages: [...data.messages, ...(current.messages || [])],
          hasMore: !!data.hasMore,
        };
      });
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (!el) return;
          el.scrollTop = previousTop + (el.scrollHeight - previousHeight);
        });
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memuat pesan lama', text: err.message });
    } finally {
      setLoadingOlder(false);
    }
  };

  const changeMode = async (mode) => {
    if (!activeChatId) return;
    try {
      await api.chatMode(activeChatId, mode);
      await refresh();
      await reloadThread();
      if (mode === 'bot') {
        pushToast({ type: 'info', title: 'Mode AI aktif', text: 'Pesan masuk akan dibalas otomatis.' });
      } else if (mode === 'manual') {
        pushToast({ type: 'info', title: 'Mode manual aktif', text: 'Kamu akan membalas sendiri di chat ini.' });
      }
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengubah mode', text: err.message });
    }
  };

  const attachImage = (file) => {
    if (!file) return false;
    if (!IMAGE_TYPES.includes(file.type)) {
      pushToast({
        type: 'warning',
        title: 'Format tidak didukung',
        text: 'Pilih gambar JPEG, PNG, atau WebP.',
      });
      return false;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      pushToast({
        type: 'warning',
        title: 'Gambar terlalu besar',
        text: 'Maksimal 5 MB untuk sekali kirim.',
      });
      return false;
    }
    setAttachment({ file, previewUrl: URL.createObjectURL(file) });
    textareaRef.current?.focus();
    return true;
  };

  const onPickFile = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    attachImage(file);
  };

  const onPasteImage = (event) => {
    const items = Array.from(event.clipboardData?.items || []);
    const files = Array.from(event.clipboardData?.files || []);
    const file =
      items.find((item) => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile() ||
      files.find((item) => item.type.startsWith('image/'));
    if (!file) return;
    event.preventDefault();
    attachImage(file);
  };

  const send = async () => {
    const body = text.trim();
    if (sending || !activeChatId) return;
    if (!body && !attachment) return;
    if (!connected) {
      pushToast({ type: 'warning', title: 'Nomor belum terhubung', text: 'Sambungkan WhatsApp untuk membalas.' });
      return;
    }
    setSending(true);
    try {
      if (attachment) {
        await api.sendImage(activeChatId, attachment.file, {
          caption: body,
          replyTo: replyTo?.id,
        });
      } else {
        await api.send(activeChatId, body, replyTo?.id);
      }
      setText('');
      setAttachment(null);
      setReplyTo(null);
      await reloadThread();
      await refresh();
    } catch (err) {
      pushToast({
        type: 'error',
        title: attachment ? 'Gambar gagal dikirim' : 'Pesan gagal dikirim',
        text: err.message,
      });
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  const runDelete = async () => {
    if (!confirm) return;
    setDeleting(true);
    try {
      if (confirm.mode === 'revoke') {
        await api.revokeMessage(confirm.message.id);
        pushToast({ type: 'success', title: 'Pesan dihapus untuk semua', text: 'Pesan telah ditarik dari WhatsApp.' });
      } else {
        await api.hideMessage(confirm.message.id);
        pushToast({ type: 'success', title: 'Pesan dihapus', text: 'Pesan disembunyikan dari dashboard.' });
      }
      setConfirm(null);
      await reloadThread();
      await refresh();
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menghapus pesan', text: err.message });
    } finally {
      setDeleting(false);
    }
  };

  const saveEdit = async () => {
    if (!editTarget) return;
    const body = editDraft.trim();
    if (!body || body === editTarget.text) return;
    setSavingEdit(true);
    try {
      await api.editMessage(editTarget.id, body);
      setEditTarget(null);
      await reloadThread();
      await refresh();
      pushToast({
        type: 'success',
        title: 'Pesan diperbarui',
        text: 'Perubahan sudah diterapkan ke pesan WhatsApp.',
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengedit pesan', text: err.message });
    } finally {
      setSavingEdit(false);
    }
  };

  const openQuickReply = (event, item) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 16);
    const height = 196;
    setChatMenu(null);
    setQuickReplyText('');
    setQuickReply({
      chat: item,
      tone: accountTone(item.accountId, state.accounts),
      left: Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8),
      top:
        rect.bottom + height + 12 > window.innerHeight
          ? Math.max(8, rect.top - height - 6)
          : rect.bottom + 8,
    });
  };

  const sendQuickReply = async () => {
    const target = quickReply?.chat;
    const body = quickReplyText.trim();
    if (!target || !body || sendingQuickReply) return;
    if (accountById[target.accountId]?.status !== 'connected') {
      pushToast({
        type: 'warning',
        title: 'Nomor belum terhubung',
        text: 'Hubungkan akun WhatsApp terlebih dahulu untuk mengirim balasan.',
      });
      return;
    }
    setSendingQuickReply(true);
    try {
      await api.send(target.id, body);
      setQuickReply(null);
      setQuickReplyText('');
      await refresh();
      pushToast({ type: 'success', title: 'Balasan terkirim', text: `Pesan ke ${target.name} sudah dikirim.` });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengirim balasan', text: err.message });
    } finally {
      setSendingQuickReply(false);
    }
  };

  const openRowMenu = (event, item) => {
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const width = 224;
    const height = item.label ? 292 : 248;
    setChatMenu({
      chat: item,
      left: Math.min(Math.max(8, rect.right - width), window.innerWidth - width - 8),
      top:
        rect.bottom + height + 12 > window.innerHeight
          ? Math.max(8, rect.top - height - 6)
          : rect.bottom + 6,
    });
  };

  const changeChatLabel = async (label) => {
    const target = chatMenu?.chat;
    if (!target || savingChatLabel) return;
    setSavingChatLabel(true);
    try {
      const data = await api.updateChat(target.id, { label });
      setThread((prev) => (prev?.chat?.id === data.chat.id ? { ...prev, chat: data.chat } : prev));
      setChatMenu(null);
      await refresh();
      pushToast({
        type: 'success',
        title: label ? `Label ${CHAT_LABELS[label].name} diterapkan` : 'Label chat dihapus',
        text: label ? `Chat ${target.name} sudah ditandai.` : `Tanda pada ${target.name} sudah dihapus.`,
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengubah label chat', text: err.message });
    } finally {
      setSavingChatLabel(false);
    }
  };

  const startRename = (target) => {
    setChatMenu(null);
    setRenameChat(target);
    setRenameDraft(target.name || '');
  };

  const saveRename = async () => {
    const name = renameDraft.trim();
    if (!renameChat) return;
    if (!name || name === renameChat.name) {
      setRenameChat(null);
      return;
    }
    setSavingRename(true);
    try {
      const data = await api.updateChat(renameChat.id, { name });
      setThread((prev) => (prev?.chat?.id === data.chat.id ? { ...prev, chat: data.chat } : prev));
      await refresh();
      pushToast({ type: 'success', title: 'Nama kontak diperbarui', text: data.chat.name });
      setRenameChat(null);
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal mengganti nama', text: err.message });
    } finally {
      setSavingRename(false);
    }
  };

  const saveChatAsContact = async () => {
    if (!chat || savingContact || chat.isGroup) return;
    setSavingContact(true);
    try {
      const data = await api.saveContactFromChat(chat.id, {
        name: chat.name,
        phone: chat.phone,
      });
      pushToast({
        type: 'success',
        title: 'Kontak tersimpan',
        text: data.contact.name,
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menyimpan kontak', text: err.message });
    } finally {
      setSavingContact(false);
    }
  };

  const runBulkLabel = async (label) => {
    if (!selectedChatIds.size || bulkAction) return;
    const ids = [...selectedChatIds];
    const labelName = CHAT_LABELS[label]?.name || label;
    setBulkAction(label);
    try {
      const result = await api.bulkLabelChats(ids, label);
      setSelectedChatIds(new Set(result.failed.map((item) => item.id)));
      await refresh();
      if (result.failed.length) {
        pushToast({
          type: 'warning',
          title: 'Label diterapkan sebagian',
          text: `${result.updated} chat berhasil, ${result.failed.length} gagal.`,
        });
      } else {
        pushToast({
          type: 'success',
          title: `Label ${labelName} diterapkan`,
          text: `${result.updated} chat sudah diperbarui.`,
        });
      }
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal memberi label chat', text: err.message });
    } finally {
      setBulkAction(null);
    }
  };

  const runBulkDelete = async () => {
    if (!selectedChatIds.size || bulkAction) return;
    const ids = [...selectedChatIds];
    setBulkAction('delete');
    try {
      const result = await api.bulkDeleteChats(ids, false);
      const failedIds = new Set(result.failed.map((item) => item.id));
      setSelectedChatIds(failedIds);
      setBulkDeleteOpen(false);
      if (activeChatId && ids.includes(activeChatId) && !failedIds.has(activeChatId)) {
        onSelectChat(null);
      }
      await refresh();
      if (result.failed.length) {
        pushToast({
          type: 'warning',
          title: 'Sebagian chat dihapus',
          text: `${result.deleted} chat berhasil dihapus, ${result.failed.length} gagal.`,
        });
      } else {
        pushToast({
          type: 'success',
          title: 'Chat dipilih dihapus',
          text: `${result.deleted} chat dihapus dari dashboard.`,
        });
      }
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menghapus chat pilihan', text: err.message });
    } finally {
      setBulkAction(null);
    }
  };

  const runDeleteChat = async () => {
    if (!chatDelete) return;
    const target = chatDelete;
    setDeletingChat(true);
    try {
      await api.deleteChat(target.chat.id, target.mode === 'remote');
      setChatDelete(null);
      if (activeChatId === target.chat.id) onSelectChat(null);
      await refresh();
      pushToast({
        type: 'success',
        title: 'Chat dihapus',
        text:
          target.mode === 'remote'
            ? `Chat ${target.chat.name} dihapus dari WhatsApp.`
            : `Chat ${target.chat.name} dihapus dari dashboard.`,
      });
    } catch (err) {
      pushToast({ type: 'error', title: 'Gagal menghapus chat', text: err.message });
    } finally {
      setDeletingChat(false);
    }
  };

  const messages = thread?.chat?.id === activeChatId ? thread.messages || [] : [];
  const notificationLabel =
    notificationPermission === 'granted'
      ? 'Notifikasi chat aktif'
      : notificationPermission === 'denied'
        ? 'Notifikasi chat diblokir browser'
        : 'Aktifkan notifikasi chat';
  const NotificationIcon = notificationPermission === 'granted' ? BellRing : Bell;
  const menuChat = chatMenu
    ? state.chats.find((item) => item.id === chatMenu.chat.id) || chatMenu.chat
    : null;
  const menuConnected = menuChat ? accountById[menuChat.accountId]?.status === 'connected' : false;
  const quickReplyConnected = quickReply
    ? accountById[quickReply.chat.accountId]?.status === 'connected'
    : false;

  return (
    <div className="flex h-full overflow-hidden rounded-3xl border border-slate-200 bg-white backdrop-blur-xl">
      <div
        className={cn(
          'w-full shrink-0 flex-row border-r border-slate-200 lg:flex',
          'lg:w-[400px] xl:w-[420px]',
          activeChatId ? 'hidden lg:flex' : 'flex',
        )}
      >
        <aside className="flex w-[76px] shrink-0 flex-col border-r border-slate-200 bg-slate-50/80">
          <div className="border-b border-slate-200 px-2 pb-3 pt-4 text-center">
            <MessagesSquare className="mx-auto h-4 w-4 text-slate-500" />
            <p className="mt-1 text-[8px] font-bold uppercase tracking-[0.12em] text-slate-500">Akun</p>
          </div>
          <nav aria-label="Pilih akun WhatsApp" className="scroll-slim flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto p-1.5">
            {state.accounts.map((item) => {
              const tone = accountTone(item.id, state.accounts);
              const shortLabel = item.label.replace(/^Nomor WhatsApp\s*/i, 'Akun ');
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={selectedAccountId === item.id}
                  onClick={() => selectAccount(item.id)}
                  title={item.label}
                  className={cn(
                    'flex min-h-[62px] w-full flex-col items-center justify-center gap-1 rounded-xl border px-1 py-1.5 transition',
                    selectedAccountId === item.id
                      ? tone.chip
                      : 'border-transparent bg-transparent text-slate-500 hover:border-slate-200 hover:bg-white hover:text-slate-800',
                  )}
                >
                  <span className="relative grid h-6 w-6 place-items-center">
                    <MessageSquare className={cn('h-4 w-4', selectedAccountId === item.id && tone.accent)} />
                    <StatusDot
                      status={item.status}
                      className="absolute -right-1 -top-1 h-2.5 w-2.5 ring-2 ring-slate-50"
                    />
                  </span>
                  <span className="max-w-full truncate text-[9px] font-semibold">{shortLabel}</span>
                  {unreadByAccount[item.id] > 0 && (
                    <span className="grid min-w-[16px] place-items-center rounded-full bg-red-600 px-1 text-[9px] font-bold leading-4 text-white">
                      {unreadByAccount[item.id] > 99 ? '99+' : unreadByAccount[item.id]}
                    </span>
                  )}
                </button>
              );
            })}
            {!state.accounts.length && (
              <p className="px-1 text-center text-[9px] text-slate-400">Belum ada akun</p>
            )}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-slate-200 px-4 pb-3 pt-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Kotak masuk</h2>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {selectedAccount?.label || 'Pilih akun'}
                {selectedUnread > 0 ? ` · ${selectedUnread} belum dibaca` : ''}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <IconButton
                label={notificationLabel}
                onClick={onRequestNotifications}
                disabled={notificationPermission === 'granted' || notificationPermission === 'denied' || notificationPermission === 'unsupported'}
                className={cn(
                  'h-8 w-8 rounded-lg border',
                  notificationPermission === 'granted'
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-600'
                    : 'border-amber-200 bg-amber-50 text-amber-600 hover:border-amber-300 hover:text-amber-700',
                )}
              >
                <NotificationIcon className="h-4 w-4" />
              </IconButton>
              <IconButton
                label="Chat baru"
                onClick={onNewChat}
                className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:border-indigo-200 hover:text-indigo-600"
              >
                <MessageSquarePlus className="h-4 w-4" />
              </IconButton>
            </div>
          </div>

          <div className="relative mt-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Cari nama atau pesan…"
              className="h-9 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-xs text-slate-700 outline-none placeholder:text-slate-400 focus:border-indigo-300"
            />
          </div>

          <div className="mt-2 flex items-center gap-1.5">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5" aria-label="Filter percakapan">
              <button
                type="button"
                aria-pressed={!unreadOnly}
                onClick={() => {
                  setUnreadOnly(false);
                  setSelectedChatIds(new Set());
                }}
                className={cn(
                  'rounded-md px-2.5 py-1 text-[10px] font-semibold transition',
                  !unreadOnly ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                Semua
              </button>
              <button
                type="button"
                aria-pressed={unreadOnly}
                onClick={() => {
                  setUnreadOnly(true);
                  setSelectedChatIds(new Set());
                }}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[10px] font-semibold transition',
                  unreadOnly ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700',
                )}
              >
                Belum dibaca
                {selectedUnread > 0 && (
                  <span className="grid min-w-4 place-items-center rounded-full bg-red-600 px-1 text-[9px] leading-4 text-white">
                    {selectedUnread > 99 ? '99+' : selectedUnread}
                  </span>
                )}
              </button>
            </div>
            <span className="ml-auto text-[10px] text-slate-500">
              {filteredChats.length} chat
            </span>
            <IconButton
              label="Refresh daftar dan pesan"
              onClick={refreshInbox}
              disabled={refreshingInbox}
              className="h-8 w-8 rounded-lg border border-slate-200 bg-white hover:border-indigo-200 hover:text-indigo-600 disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', refreshingInbox && 'animate-spin')} />
            </IconButton>
          </div>

          {selectedCount > 0 && (
            <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-2">
              <div className="flex items-center gap-2">
                <ChatSelectBox
                  checked={allVisibleSelected}
                  disabled={!!bulkAction || !filteredChats.length}
                  label={allVisibleSelected ? 'Batalkan pilihan semua chat' : 'Pilih semua chat yang tampil'}
                  onChange={toggleSelectVisible}
                />
                <span className="text-[11px] font-bold text-slate-700">{selectedCount} dipilih</span>
                <button
                  type="button"
                  onClick={() => setSelectedChatIds(new Set())}
                  disabled={!!bulkAction}
                  className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[10px] font-medium text-slate-500 transition hover:bg-slate-200 hover:text-slate-800 disabled:opacity-50"
                >
                  <X className="h-3 w-3" /> Batal
                </button>
              </div>
              <div className="mt-2 flex gap-1.5">
                {isAdmin && (
                  <Button
                    variant="danger"
                    size="sm"
                    icon={Trash2}
                    disabled={!!bulkAction}
                    onClick={() => setBulkDeleteOpen(true)}
                    className="flex-1 px-2 text-[10px] font-bold"
                  >
                    Hapus
                  </Button>
                )}
                <Button
                  size="sm"
                  icon={Tag}
                  loading={bulkAction === 'follow_up'}
                  disabled={!!bulkAction}
                  onClick={() => runBulkLabel('follow_up')}
                  className="flex-1 bg-blue-600 px-2 text-[10px] font-bold text-white shadow-none hover:bg-blue-700"
                >
                  Follow up
                </Button>
                <Button
                  size="sm"
                  icon={CircleX}
                  loading={bulkAction === 'lost'}
                  disabled={!!bulkAction}
                  onClick={() => runBulkLabel('lost')}
                  className="flex-1 bg-red-600 px-2 text-[10px] font-bold text-white shadow-none hover:bg-red-700"
                >
                  Lost
                </Button>
              </div>
            </div>
          )}
        </div>

        <div className="min-h-0 flex-1 p-2">
          {!selectedAccountId && (
            <EmptyState
              icon={MessageSquare}
              title="Belum ada akun"
              description="Tambahkan akun WhatsApp untuk mulai menerima percakapan."
              className="px-3 py-10"
            />
          )}
          {chatGroups.map(({ account: groupAccount, chats }) => {
            const pageKey = `${groupAccount.id}\u0000${chatQuery}`;
            const accountPage = chatPages[pageKey];
            const hasMoreChats = accountPage
              ? accountPage.hasMore
              : state.chatPages?.[groupAccount.id]?.hasMore;
            const tone = accountTone(groupAccount.id, state.accounts);
            return (
              <section
                key={groupAccount.id}
                className="h-full min-h-0"
              >
                <div
                  className="scroll-slim h-full overflow-y-auto"
                >
                  {chats.length ? (
                    chats.map((item) => (
                      <div
                        key={item.id}
                        className={cn(
                          'group relative mb-2 rounded-2xl border p-2 transition-all duration-200',
                          activeChatId === item.id
                            ? tone.active
                            : item.unread > 0
                              ? cn(tone.unread, 'shadow-sm')
                              : 'border-slate-200/70 bg-white shadow-[0_2px_8px_-6px_rgba(15,23,42,0.35)] hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-md',
                          selectedChatIds.has(item.id) && 'ring-2 ring-red-300',
                        )}
                      >
                        <div className="flex items-start gap-2">
                          <ChatSelectBox
                            checked={selectedChatIds.has(item.id)}
                            disabled={!!bulkAction}
                            label={`Pilih chat ${item.name}`}
                            onChange={() => toggleChatSelection(item.id)}
                            className="ml-0.5 mt-1"
                          />
                          <div className="min-w-0 flex-1">
                            <button
                              type="button"
                              onClick={() => onSelectChat(item.id)}
                              aria-label={`Buka chat ${item.name}${item.unread > 0 ? `, ${item.unread} belum dibaca` : ''}`}
                              className="flex w-full min-w-0 items-start gap-2.5 text-left"
                            >
                            <Avatar
                              name={item.name}
                              isGroup={item.isGroup}
                              size="sm"
                              className={cn('ring-2 ring-offset-2 ring-offset-white', tone.avatar)}
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-start gap-1.5">
                                <p
                                  className={cn(
                                    'min-w-0 flex-1 text-[12px] font-bold leading-[1.35] [overflow-wrap:anywhere]',
                                    item.unread > 0 ? tone.accent : 'text-slate-800',
                                  )}
                                >
                                  {item.name}
                                </p>
                                <ChatLabelBadge label={item.label} />
                              </div>
                              <p
                                className={cn(
                                  'mt-1 line-clamp-2 text-[11px] leading-relaxed [overflow-wrap:anywhere]',
                                  item.unread > 0 ? 'font-medium text-slate-700' : 'text-slate-500',
                                )}
                              >
                                {item.lastPreview || 'Belum ada pesan'}
                              </p>
                            </div>
                          </button>
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                <span className={cn('max-w-[92px] truncate text-[9px] font-bold uppercase tracking-[0.08em]', tone.accent)}>
                                  {groupAccount.label}
                                </span>
                                {item.effectiveMode === 'bot' ? (
                                  <span className={cn('flex items-center gap-0.5 text-[9px] font-semibold', tone.accent)}>
                                    <Sparkles className="h-2.5 w-2.5" /> AI
                                  </span>
                                ) : (
                                  <span className="flex items-center gap-0.5 text-[9px] font-medium text-slate-500">
                                    <UserRound className="h-2.5 w-2.5" /> Manual
                                  </span>
                                )}
                                {item.isGroup && <span className="text-[9px] text-slate-500">· Grup</span>}
                                <span className="ml-auto text-[9px] font-medium text-slate-400">
                                  {timeAgo(item.lastMessageAt)}
                                </span>
                                {item.unread > 0 && (
                                  <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-600 px-1 text-[9px] font-bold text-white shadow-sm shadow-red-200">
                                    {item.unread > 9 ? '9+' : item.unread}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={(event) => openQuickReply(event, item)}
                                  title="Balas cepat"
                                  aria-label={`Balas cepat ${item.name}`}
                                  className={cn(
                                    'grid h-6 w-6 place-items-center rounded-lg text-white shadow-sm transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
                                    tone.button,
                                  )}
                                >
                                  <Reply className="h-3 w-3" strokeWidth={2.5} />
                                </button>
                                {isAdmin && (
                                  <button
                                    type="button"
                                    onClick={(event) => openRowMenu(event, item)}
                                    title="Opsi chat"
                                    aria-label={`Opsi chat ${item.name}`}
                                    className="grid h-6 w-6 place-items-center rounded-lg border border-slate-200 bg-white text-slate-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-300"
                                  >
                                    <MoreHorizontal className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            </div>
                        </div>
                      </div>
                    ))
                  ) : (
                    <EmptyState
                      icon={MessageSquare}
                      title={search ? 'Tidak ada hasil' : 'Belum ada chat'}
                      description={
                        search
                          ? `Tidak ada pesan di ${groupAccount.label} yang cocok.`
                          : 'Pesan baru dari akun ini akan tampil di kolom ini.'
                      }
                      className="px-3 py-10"
                    />
                  )}
                  {hasMoreChats && (
                    <button
                      type="button"
                      onClick={() => loadMoreChats(groupAccount.id)}
                      disabled={!!loadingChatAccount}
                      className="my-2 w-full rounded-lg px-3 py-2 text-[10px] font-medium text-indigo-600 transition hover:bg-indigo-50 disabled:opacity-50"
                    >
                      {loadingChatAccount === groupAccount.id ? 'Memuat…' : 'Muat chat sebelumnya'}
                    </button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
        </div>
      </div>

      <div className={cn('min-w-0 flex-1 flex-col', activeChatId ? 'flex' : 'hidden lg:flex')}>
        {!chat ? (
          <div className="flex h-full flex-col">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3 lg:hidden">
              <button
                type="button"
                onClick={() => onSelectChat(null)}
                className="flex items-center gap-1.5 text-xs text-slate-500"
              >
                <ArrowLeft className="h-4 w-4" /> Daftar chat
              </button>
            </div>
            <EmptyState
              icon={MessagesSquare}
              title="Pilih percakapan"
              description="Buka salah satu chat untuk membaca riwayat, membalas dengan AI, atau membuat tiket."
              className="m-auto py-16"
            />
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5 border-b border-slate-200 px-3 py-2.5 sm:px-4">
              <IconButton
                label="Kembali ke daftar chat"
                className="lg:hidden"
                onClick={() => onSelectChat(null)}
              >
                <ArrowLeft className="h-4 w-4" />
              </IconButton>
              <Avatar name={chat.name} isGroup={chat.isGroup} size="md" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-sm font-semibold text-slate-900">{chat.name}</h2>
                  <ChatLabelBadge label={chat.label} />
                  {chat.isGroup && <Badge tone="violet">Grup</Badge>}
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-slate-500">
                  <StatusDot status={account?.status} className="h-1.5 w-1.5" />
                  <span className="truncate">
                    {account?.label || 'WhatsApp'}
                    {!chat.isGroup && chat.phone && ` · ${formatPhone(chat.phone)}`}
                  </span>
                </div>
              </div>
              {!chat.isGroup && (
                <Button
                  variant="secondary"
                  size="sm"
                  icon={UserRoundPlus}
                  onClick={saveChatAsContact}
                  loading={savingContact}
                  title="Simpan percakapan ini sebagai kontak"
                >
                  <span className="hidden sm:inline">Simpan kontak</span>
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                icon={Ticket}
                onClick={() =>
                  ticketForChat ? onOpenTicket(ticketForChat.id) : onNewTicket(activeChatId)
                }
                title={ticketForChat ? 'Buka tiket terkait' : 'Buat tiket dari percakapan ini'}
              >
                <span className="hidden sm:inline">{ticketForChat ? ticketForChat.code : 'Tiket'}</span>
              </Button>
              {isAdmin && (
                <IconButton
                  label="Opsi chat"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const width = 224;
                    const height = chat.label ? 292 : 248;
                    setChatMenu({
                      chat,
                      left: Math.min(
                        Math.max(8, rect.right - width),
                        window.innerWidth - width - 8,
                      ),
                      top:
                        rect.bottom + height + 12 > window.innerHeight
                          ? Math.max(8, rect.top - height - 6)
                          : rect.bottom + 6,
                    });
                  }}
                >
                  <MoreHorizontal className="h-4 w-4" />
                </IconButton>
              )}
            </div>

            {!chat.isGroup && (
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-3 py-1.5 sm:px-4">
                <div className="flex items-center gap-2">
                  <div className="flex rounded-lg bg-slate-100 p-0.5">
                    <button
                      type="button"
                      onClick={() => changeMode('bot')}
                      className={cn(
                        'flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition',
                        effectiveMode === 'bot'
                          ? 'bg-indigo-100 text-indigo-700 shadow-[inset_0_0_0_1px_rgba(79,70,229,0.22)]'
                          : 'text-slate-500 hover:text-slate-700',
                      )}
                    >
                      <Sparkles className="h-3 w-3" /> AI
                    </button>
                    <button
                      type="button"
                      onClick={() => changeMode('manual')}
                      className={cn(
                        'flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-medium transition',
                        effectiveMode === 'manual'
                          ? 'bg-white text-slate-900 shadow-[inset_0_0_0_1px_rgba(15,23,42,0.08)]'
                          : 'text-slate-500 hover:text-slate-700',
                      )}
                    >
                      <UserRound className="h-3 w-3" /> Manual
                    </button>
                  </div>
                  {(chat.modeOverride || 'inherit') !== 'inherit' && (
                    <button
                      type="button"
                      onClick={() => changeMode('inherit')}
                      className="flex items-center gap-1 text-[10px] text-slate-500 transition hover:text-slate-600"
                      title={`Ikuti pengaturan akun (${account?.mode === 'manual' ? 'Manual' : 'AI'})`}
                    >
                      <RotateCcw className="h-2.5 w-2.5" /> ikut akun
                    </button>
                  )}
                </div>
                <span className="truncate text-[10px] text-slate-500">
                  {effectiveMode === 'bot'
                    ? state.settings.hasKey
                      ? 'Balasan otomatis aktif'
                      : 'AI belum siap'
                    : 'Balasan manual'}
                </span>
              </div>
            )}

            {!connected && (
              <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700 sm:px-4">
                <WifiOff className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">
                  Nomor ini belum terhubung. Riwayat tetap bisa dibaca, tetapi pesan tidak dapat dikirim.
                </span>
                {isAdmin && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onConnectAccount(chat.accountId)}
                  >
                    Hubungkan
                  </Button>
                )}
              </div>
            )}

            {connected && !chat.isGroup && effectiveMode === 'bot' && !state.settings.hasKey && (
              <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-700 sm:px-4">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">Bot AI aktif di chat ini, tapi API key Gemini belum diisi.</span>
                {isAdmin && (
                  <Button size="sm" variant="secondary" onClick={onOpenSettings}>
                    Isi API key
                  </Button>
                )}
              </div>
            )}

            {connected && !chat.isGroup && effectiveMode === 'bot' && state.settings.hasKey && (
              <div className="flex flex-wrap items-center gap-2 border-b border-indigo-200 bg-indigo-50 px-3 py-1.5 text-[11px] text-indigo-700/90 sm:px-4">
                <Sparkles className="h-3.5 w-3.5 shrink-0" />
                <span className="flex-1">
                  AI membalas otomatis. Ambil alih jika ingin membalas sendiri.
                </span>
                <button
                  type="button"
                  onClick={() => changeMode('manual')}
                  className="rounded-lg border border-slate-200 bg-slate-100 px-2 py-1 text-[10px] font-medium text-slate-600 transition hover:bg-slate-200"
                >
                  Ambil alih
                </button>
              </div>
            )}

            <div ref={scrollRef} className="chat-pattern scroll-slim flex-1 overflow-y-auto px-3 py-4 sm:px-5">
              {loadingThread ? (
                <div className="flex h-full items-center justify-center">
                  <Spinner className="h-6 w-6" />
                </div>
              ) : messages.length ? (
                <div className="space-y-1.5">
                  {thread?.hasMore && (
                    <div className="flex justify-center pb-1">
                      <button
                        type="button"
                        onClick={loadOlder}
                        disabled={loadingOlder}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-[10px] font-medium text-slate-600 shadow-sm transition hover:border-indigo-200 hover:text-indigo-600 disabled:cursor-wait disabled:opacity-60"
                      >
                        {loadingOlder ? (
                          <Spinner className="h-3 w-3" />
                        ) : (
                          <ChevronUp className="h-3 w-3" />
                        )}
                        Muat pesan sebelumnya
                      </button>
                    </div>
                  )}
                  {messages.map((message, index) => {
                    const previous = messages[index - 1];
                    const showDivider = !previous || !sameDay(previous.createdAt, message.createdAt);
                    const showSender = chat.isGroup && !message.fromMe;
                    return (
                      <div key={message.id}>
                        {showDivider && (
                          <div className="my-3 flex items-center gap-3">
                            <span className="h-px flex-1 bg-slate-100" />
                            <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-500">
                              {dayDivider(message.createdAt)}
                            </span>
                            <span className="h-px flex-1 bg-slate-100" />
                          </div>
                        )}
                        <div className={cn('group flex', message.fromMe ? 'justify-end' : 'justify-start')}>
                          <div
                            className={cn(
                              'relative max-w-[86%] rounded-2xl px-3.5 py-2 text-[12.5px] leading-relaxed shadow-sm sm:max-w-[70%]',
                              message.deleted
                                ? 'border border-dashed border-slate-200 bg-slate-50 text-slate-500'
                                : message.fromMe
                                  ? 'chat-message chat-message--outgoing rounded-br-md border border-indigo-200 bg-indigo-50 text-slate-800'
                                  : 'chat-message chat-message--incoming rounded-bl-md border border-slate-200 bg-white text-slate-800',
                            )}
                          >
                            {showSender && !message.deleted && (
                              <p className="mb-0.5 text-[9px] font-semibold uppercase tracking-wide text-indigo-600/70">
                                {message.senderName}
                              </p>
                            )}
                            {message.aiGenerated && !message.deleted && (
                              <span className="mb-1 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-[0.1em] text-indigo-600">
                                <Sparkles className="h-2.5 w-2.5" /> LINKSENKA AI
                              </span>
                            )}
                            {message.deleted ? (
                              <span className="flex items-center gap-1.5 text-[11px] italic">
                                <Eraser className="h-3 w-3" />
                                Pesan telah dihapus
                              </span>
                            ) : (
                              <>
                                {message.quotedText && (
                                  <div className="mb-1.5 rounded-lg border-l-2 border-indigo-400/80 bg-slate-900/[0.04] px-2 py-1">
                                    {message.quotedFrom && (
                                      <p className="text-[9px] font-semibold uppercase tracking-wide text-indigo-600/70">
                                        {message.quotedFrom}
                                      </p>
                                    )}
                                    <p className="line-clamp-3 break-words text-[11px] leading-snug text-slate-600">
                                      {message.quotedText}
                                    </p>
                                  </div>
                                )}
                                {message.mediaUrl &&
                                  (message.mediaType === 'image' ||
                                    message.mediaType?.startsWith('image/') ||
                                    message.mediaType === 'sticker') && (
                                    <button
                                      type="button"
                                      onClick={() => setLightbox(message.mediaUrl)}
                                      className="mb-1.5 block max-w-full cursor-zoom-in overflow-hidden rounded-xl"
                                      aria-label="Buka gambar"
                                    >
                                      <img
                                        src={message.mediaUrl}
                                        alt="Media WhatsApp"
                                        loading="lazy"
                                        className={cn(
                                          'block h-auto w-auto max-w-full rounded-xl object-contain',
                                          message.mediaType === 'sticker' ? 'max-h-32' : 'max-h-72',
                                        )}
                                      />
                                    </button>
                                  )}
                                {(message.mediaType === 'image' ||
                                  message.mediaType?.startsWith('image/') ||
                                  message.mediaType === 'sticker') && !message.mediaUrl && (
                                  <p className="mb-1.5 text-[11px] text-slate-500">Lampiran gambar tidak tersedia</p>
                                )}
                                {message.mediaType === 'location' && (
                                  isSafeMediaHref(message.mediaUrl) ? (
                                    <a
                                      href={message.mediaUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="mb-1.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                                    >
                                      <MapPin className="h-3.5 w-3.5" />
                                      {message.text || 'Buka lokasi di peta'}
                                    </a>
                                  ) : (
                                    <p className="mb-1.5 inline-flex items-center gap-1.5 text-[11px] text-slate-600">
                                      <MapPin className="h-3.5 w-3.5" />
                                      {message.text || 'Lokasi dibagikan'}
                                    </p>
                                  )
                                )}
                                {message.text && message.mediaType !== 'location' && (
                                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                                )}
                              </>
                            )}
                            {!message.deleted && (
                              <div
                                className={cn(
                                  'chat-message-meta mt-1 flex items-center justify-end gap-1 text-[9px]',
                                  message.fromMe ? 'text-indigo-700/50' : 'text-slate-500',
                                )}
                              >
                                <span>
                                  {formatTime(message.createdAt)}
                                  {message.editedAt ? ' · diedit' : ''}
                                </span>
                                {message.fromMe && <AckIcon ack={message.ack} />}
                                {(message.text || message.mediaUrl) && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      message.mediaUrl &&
                                      (message.mediaType === 'image' ||
                                        message.mediaType?.startsWith('image/') ||
                                        message.mediaType === 'sticker')
                                        ? copyImage(message.mediaUrl)
                                        : copyText(message.text)
                                    }
                                    className="ml-0.5 rounded p-0.5 text-current opacity-50 transition hover:bg-slate-100 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                                    aria-label="Salin pesan"
                                    title="Salin pesan"
                                  >
                                    <Copy className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    const rect = event.currentTarget.getBoundingClientRect();
                                    const width = 208;
                                    const height = 196;
                                    const left = Math.min(
                                      Math.max(8, message.fromMe ? rect.right - width : rect.left),
                                      window.innerWidth - width - 8,
                                    );
                                    const top =
                                      rect.bottom + height + 12 > window.innerHeight
                                        ? Math.max(8, rect.top - height - 6)
                                        : rect.bottom + 6;
                                    setMenu(
                                      menu?.message?.id === message.id
                                        ? null
                                        : { message, left, top },
                                    );
                                  }}
                                  className="ml-0.5 rounded p-0.5 text-current opacity-50 transition hover:bg-slate-100 hover:opacity-100 sm:opacity-0 sm:group-hover:opacity-100"
                                  aria-label="Aksi pesan"
                                >
                                  <MoreHorizontal className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <EmptyState
                  icon={MessageSquare}
                  title="Belum ada pesan"
                  description="Kirim pesan pertama untuk memulai percakapan dengan kontak ini."
                  className="h-full py-16"
                />
              )}
            </div>

            <div className="border-t border-slate-200 bg-slate-50 p-2.5 sm:p-3">
              {replyTo && (
                <div className="mb-1.5 flex items-start gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5">
                  <Reply className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
                  <div className="min-w-0 flex-1">
                    <p className="text-[9px] font-semibold uppercase tracking-wide text-indigo-600/70">
                      Membalas {replyTo.fromMe ? 'pesan sendiri' : replyTo.senderName || chat.name}
                    </p>
                    <p className="truncate text-[11px] text-slate-500">{replyTo.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="rounded p-0.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Batalkan balasan"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              {attachment && (
                <div className="mb-1.5 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-1.5">
                  <img
                    src={attachment.previewUrl}
                    alt="Pratinjau gambar"
                    className="h-12 w-12 shrink-0 rounded-lg object-cover"
                  />
                  <p className="min-w-0 flex-1 truncate text-[11px] text-slate-600">
                    {attachment.file.name}
                  </p>
                  <button
                    type="button"
                    onClick={() => setAttachment(null)}
                    className="rounded p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
                    aria-label="Buang gambar"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <input
                ref={fileRef}
                type="file"
                accept={IMAGE_TYPES.join(',')}
                onChange={onPickFile}
                className="hidden"
              />
              <div
                className={cn(
                  'flex items-end gap-2 rounded-2xl border bg-white p-1.5 pl-1.5 transition',
                  connected
                    ? 'border-slate-200 focus-within:border-indigo-300 focus-within:ring-2 focus-within:ring-indigo-100'
                    : 'border-slate-200 opacity-60',
                )}
              >
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  disabled={!connected || sending}
                  title="Kirim gambar (JPEG, PNG, WebP)"
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Lampirkan gambar"
                >
                  <Paperclip className="h-4 w-4" />
                </button>
                <textarea
                  ref={textareaRef}
                  rows={1}
                  value={text}
                  disabled={!connected}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={onPasteImage}
                  placeholder={
                    connected
                      ? attachment
                        ? 'Tulis keterangan (opsional)…'
                        : 'Tulis balasan…'
                      : 'Hubungkan nomor untuk membalas pesan'
                  }
                  className="scroll-slim max-h-36 flex-1 resize-none bg-transparent py-2 pr-1.5 text-[12.5px] leading-relaxed text-slate-800 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed"
                />
                <button
                  type="button"
                  onClick={send}
                  disabled={!connected || (!text.trim() && !attachment) || sending}
                  className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-indigo-600 text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label={attachment ? 'Kirim gambar' : 'Kirim pesan'}
                >
                  {sending ? <Spinner className="h-4 w-4 text-white" /> : <Send className="h-4 w-4" />}
                </button>
              </div>
              <div className="mt-1.5 flex items-center justify-between px-1 text-[9px] text-slate-400">
                <span>Enter kirim · Shift + Enter baris baru · Tempel gambar langsung di sini</span>
                <span className="flex items-center gap-1">
                  {!chat.isGroup && effectiveMode === 'bot' ? (
                    <>
                      <Sparkles className="h-2.5 w-2.5 text-indigo-500/70" /> AI aktif
                    </>
                  ) : (
                    <>
                      <UserRound className="h-2.5 w-2.5" /> Balasan manual
                    </>
                  )}
                </span>
              </div>
            </div>
          </>
        )}
      </div>

      {menu &&
        createPortal(
          <div className="fixed inset-0 z-[60]" onClick={() => setMenu(null)}>
            <div
              className="fixed w-52 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-2xl"
              style={{ left: menu.left, top: menu.top }}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                disabled={menu.message.deleted}
                onClick={() => {
                  if (
                    menu.message.mediaUrl &&
                    (menu.message.mediaType === 'image' ||
                      menu.message.mediaType?.startsWith('image/') ||
                      menu.message.mediaType === 'sticker')
                  ) {
                    copyImage(menu.message.mediaUrl);
                  } else {
                    copyText(menu.message.text || menu.message.quotedText || '');
                  }
                  setMenu(null);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin pesan
              </button>
              <button
                type="button"
                disabled={menu.message.deleted}
                title={
                  menu.message.deleted
                    ? 'Pesan sudah dihapus'
                    : 'Balas pesan ini dengan kutipan'
                }
                onClick={() => {
                  setReplyTo(menu.message);
                  setMenu(null);
                  requestAnimationFrame(() => textareaRef.current?.focus());
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
              >
                <Reply className="h-3.5 w-3.5" />
                Balas pesan
              </button>
              <button
                type="button"
                disabled={!editState(menu.message).allowed}
                title={editState(menu.message).reason}
                onClick={() => {
                  setMenu(null);
                  setEditTarget(menu.message);
                  setEditDraft(menu.message.text);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
              >
                <PencilLine className="h-3.5 w-3.5" />
                Edit pesan
              </button>
              {isAdmin && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(null);
                      setConfirm({ message: menu.message, mode: 'hide' });
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Hapus dari dashboard
                  </button>
                  <button
                    type="button"
                    disabled={!menu.message.fromMe}
                    title={
                      menu.message.fromMe
                        ? 'Hapus pesan untuk semua peserta WhatsApp'
                        : 'Hanya pesan keluar yang bisa dihapus untuk semua'
                    }
                    onClick={() => {
                      setMenu(null);
                      setConfirm({ message: menu.message, mode: 'revoke' });
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
                  >
                    <Eraser className="h-3.5 w-3.5" />
                    Hapus untuk semua
                  </button>
                </>
              )}
            </div>
          </div>,
          document.body,
        )}

      {quickReply &&
        createPortal(
          <div
            className="fixed inset-0 z-[65]"
            onClick={() => !sendingQuickReply && setQuickReply(null)}
          >
            <div
              className="fixed w-[min(20rem,calc(100vw-1rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_24px_70px_-24px_rgba(15,23,42,0.45)]"
              style={{ left: quickReply.left, top: quickReply.top }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-center gap-2.5 border-b border-slate-100 px-3 py-2.5">
                <Avatar
                  name={quickReply.chat.name}
                  isGroup={quickReply.chat.isGroup}
                  size="sm"
                  className={cn('ring-2 ring-offset-2 ring-offset-white', quickReply.tone.avatar)}
                />
                <div className="min-w-0 flex-1">
                  <p className={cn('text-[9px] font-bold uppercase tracking-[0.12em]', quickReply.tone.accent)}>
                    Balas cepat
                  </p>
                  <p className="truncate text-xs font-bold text-slate-800">{quickReply.chat.name}</p>
                </div>
                <IconButton
                  label="Tutup balasan cepat"
                  className="h-7 w-7 rounded-lg"
                  disabled={sendingQuickReply}
                  onClick={() => setQuickReply(null)}
                >
                  <X className="h-3.5 w-3.5" />
                </IconButton>
              </div>
              <div className="px-3 pb-3 pt-2.5">
                <textarea
                  autoFocus
                  rows={3}
                  maxLength={4096}
                  value={quickReplyText}
                  disabled={sendingQuickReply}
                  onChange={(event) => setQuickReplyText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && !sendingQuickReply) setQuickReply(null);
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      sendQuickReply();
                    }
                  }}
                  placeholder="Tulis balasan…"
                  className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-700 outline-none transition placeholder:text-slate-400 focus:border-indigo-300 focus:bg-white focus:ring-2 focus:ring-indigo-100 disabled:opacity-60"
                />
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-[9px] text-slate-400">
                    {quickReplyConnected ? 'Enter untuk kirim' : 'Nomor belum terhubung'}
                  </span>
                  <Button
                    size="sm"
                    icon={Send}
                    loading={sendingQuickReply}
                    disabled={!quickReplyConnected || !quickReplyText.trim()}
                    onClick={sendQuickReply}
                    className={cn('ml-auto h-7 px-2.5 text-[10px] font-bold text-white shadow-none', quickReply.tone.button)}
                  >
                    Kirim
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {chatMenu && menuChat &&
        createPortal(
          <div
            className="fixed inset-0 z-[60]"
            onClick={() => !savingChatLabel && setChatMenu(null)}
          >
            <div
              className="fixed w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-2xl"
              style={{ left: chatMenu.left, top: chatMenu.top }}
              onClick={(event) => event.stopPropagation()}
            >
              <p className="px-2.5 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-slate-400">
                Label chat
              </p>
              <button
                type="button"
                aria-pressed={menuChat.label === 'follow_up'}
                disabled={savingChatLabel}
                onClick={() => changeChatLabel('follow_up')}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                  menuChat.label === 'follow_up'
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:bg-sky-50 hover:text-sky-700',
                )}
              >
                <Tag className="h-3.5 w-3.5" />
                Follow up
                {menuChat.label === 'follow_up' && <Check className="ml-auto h-3.5 w-3.5" />}
              </button>
              <button
                type="button"
                aria-pressed={menuChat.label === 'lost'}
                disabled={savingChatLabel}
                onClick={() => changeChatLabel('lost')}
                className={cn(
                  'flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-50',
                  menuChat.label === 'lost'
                    ? 'bg-red-50 text-red-700'
                    : 'text-slate-600 hover:bg-red-50 hover:text-red-700',
                )}
              >
                <CircleX className="h-3.5 w-3.5" />
                Lost
                {menuChat.label === 'lost' && <Check className="ml-auto h-3.5 w-3.5" />}
              </button>
              {menuChat.label && (
                <button
                  type="button"
                  disabled={savingChatLabel}
                  onClick={() => changeChatLabel(null)}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] font-medium text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <X className="h-3.5 w-3.5" />
                  Hapus label {CHAT_LABELS[menuChat.label].name}
                </button>
              )}
              <div className="my-1 h-px bg-slate-100" />
              <button
                type="button"
                disabled={savingChatLabel}
                onClick={() => startRename(menuChat)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <PencilLine className="h-3.5 w-3.5" />
                Ubah nama kontak
              </button>
              <div className="my-1 h-px bg-slate-100" />
              <button
                type="button"
                disabled={savingChatLabel}
                onClick={() => {
                  setChatMenu(null);
                  setChatDelete({ chat: menuChat, mode: 'hide' });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-slate-600 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus dari dashboard
              </button>
              <button
                type="button"
                disabled={!menuConnected || savingChatLabel}
                title={
                  menuConnected
                    ? 'Hapus chat beserta riwayatnya dari WhatsApp'
                    : 'Hubungkan nomor untuk menghapus dari WhatsApp'
                }
                onClick={() => {
                  setChatMenu(null);
                  setChatDelete({ chat: menuChat, mode: 'remote' });
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[11px] text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:text-slate-400 disabled:hover:bg-transparent"
              >
                <Eraser className="h-3.5 w-3.5" />
                Hapus dari WhatsApp
              </button>
            </div>
          </div>,
          document.body,
        )}

      <Modal
        open={!!renameChat}
        onClose={() => (savingRename ? null : setRenameChat(null))}
        title="Ubah nama kontak"
        description="Nama ini hanya tampil di dashboard. Kontak di WhatsApp pelanggan tidak berubah."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setRenameChat(null)} disabled={savingRename}>
              Batal
            </Button>
            <Button
              onClick={saveRename}
              loading={savingRename}
              disabled={!renameDraft.trim() || renameDraft.trim() === renameChat?.name}
            >
              Simpan
            </Button>
          </>
        }
      >
        <Field label="Nama kontak" hint="Maksimal 60 karakter. Berlaku untuk semua agen.">
          <Input
            value={renameDraft}
            maxLength={60}
            autoFocus
            onChange={(event) => setRenameDraft(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && saveRename()}
            placeholder="Contoh: Kaisi Muhammad"
          />
        </Field>
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={runDelete}
        loading={deleting}
        title={confirm?.mode === 'revoke' ? 'Hapus pesan untuk semua orang?' : 'Hapus pesan dari dashboard?'}
        description={
          confirm?.mode === 'revoke'
            ? 'Pesan akan ditarik dari WhatsApp semua peserta. Tindakan ini tidak dapat dibatalkan.'
            : 'Pesan akan disembunyikan dari dashboard ini. Riwayat di WhatsApp tidak berubah.'
        }
        confirmLabel={confirm?.mode === 'revoke' ? 'Hapus untuk semua' : 'Hapus pesan'}
      />

      <ConfirmDialog
        open={bulkDeleteOpen}
        onClose={() => setBulkDeleteOpen(false)}
        onConfirm={runBulkDelete}
        loading={bulkAction === 'delete'}
        title={`Hapus ${selectedCount} chat pilihan?`}
        description="Chat beserta riwayatnya akan dihapus dari dashboard ini. Riwayat di WhatsApp tidak berubah. Tindakan ini tidak dapat dibatalkan."
        confirmLabel="Hapus chat pilihan"
      />

      <ConfirmDialog
        open={!!chatDelete}
        onClose={() => setChatDelete(null)}
        onConfirm={runDeleteChat}
        loading={deletingChat}
        title={
          chatDelete?.mode === 'remote'
            ? 'Hapus chat dari WhatsApp?'
            : 'Hapus chat dari dashboard?'
        }
        description={
          chatDelete?.mode === 'remote'
            ? `Chat dengan ${chatDelete?.chat?.name} beserta seluruh riwayatnya akan dihapus dari WhatsApp di semua perangkat. Tindakan ini tidak dapat dibatalkan.`
            : `Chat dengan ${chatDelete?.chat?.name} beserta riwayatnya akan dihapus dari dashboard ini. Riwayat di WhatsApp tidak berubah.`
        }
        confirmLabel={chatDelete?.mode === 'remote' ? 'Hapus dari WhatsApp' : 'Hapus chat'}
      />

      {editTarget &&
        createPortal(
          <div
            className="fixed inset-0 z-[70] grid place-items-center bg-slate-900/40 p-4 backdrop-blur-sm"
            onClick={() => {
              if (!savingEdit) setEditTarget(null);
            }}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex items-start gap-2.5">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-indigo-200 bg-indigo-50 text-indigo-600">
                  <PencilLine className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">Edit pesan terkirim</h3>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    Pesan asli di WhatsApp akan diperbarui, bukan dikirim ulang. Berlaku maksimal 15 menit
                    setelah dikirim.
                  </p>
                </div>
              </div>
              <textarea
                autoFocus
                rows={4}
                maxLength={4096}
                value={editDraft}
                onChange={(event) => setEditDraft(event.target.value)}
                className="scroll-slim mt-4 w-full resize-none rounded-xl border border-slate-200 bg-slate-50 p-3 text-[12.5px] leading-relaxed text-slate-800 outline-none transition focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100"
              />
              <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                <span>Perubahan langsung dikirim ke WhatsApp.</span>
                <span>{editDraft.length}/4096</span>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button
                  variant="secondary"
                  disabled={savingEdit}
                  onClick={() => setEditTarget(null)}
                >
                  Batal
                </Button>
                <Button
                  icon={Save}
                  loading={savingEdit}
                  disabled={!editDraft.trim() || editDraft.trim() === editTarget.text}
                  onClick={saveEdit}
                >
                  Simpan edit
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {lightbox &&
        createPortal(
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm"
            onClick={() => setLightbox(null)}
          >
            <button
              type="button"
              onClick={() => setLightbox(null)}
              className="absolute right-4 top-4 grid h-9 w-9 place-items-center rounded-full border border-white/20 bg-white/15 text-white backdrop-blur transition hover:bg-white/25"
              aria-label="Tutup gambar"
            >
              <X className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => copyImage(lightbox)}
              className="absolute bottom-5 right-5 inline-flex items-center gap-2 rounded-full border border-white/20 bg-slate-950/70 px-3 py-2 text-[11px] font-semibold text-white shadow-xl backdrop-blur transition hover:bg-slate-950"
            >
              <Copy className="h-4 w-4" />
              Salin gambar
            </button>
            <img
              src={lightbox}
              alt="Media WhatsApp"
              onClick={(event) => event.stopPropagation()}
              className="max-h-[88vh] max-w-full rounded-xl object-contain shadow-2xl"
            />
          </div>,
          document.body,
        )}

    </div>
  );
}
