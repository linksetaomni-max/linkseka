/**
 * @typedef {Object} InboxAccount
 * @property {string} id
 * @property {string} label
 * @property {string} status
 * @property {'bot' | 'manual'} [mode]
 */

/**
 * @typedef {Object} InboxChat
 * @property {string} id
 * @property {string} accountId
 * @property {string} name
 * @property {string} waJid
 * @property {boolean} isGroup
 * @property {string} lastPreview
 * @property {string} [lastPreview]
 * @property {number} [lastMessageAt]
 * @property {number} unread
 * @property {'inherit' | 'bot' | 'manual'} [modeOverride]
 * @property {'bot' | 'manual'} effectiveMode
 * @property {'follow_up' | 'lost' | null} [label]
 */

/**
 * @typedef {Object} InboxTicket
 * @property {string} id
 * @property {string} code
 * @property {string} chatId
 * @property {'open' | 'pending' | 'resolved'} status
 */

/**
 * @typedef {Object} DashboardState
 * @property {InboxAccount[]} accounts
 * @property {InboxChat[]} chats
 * @property {Record<string, { cursor: string | null, hasMore: boolean }>} [chatPages]
 * @property {string} [stateVersion]
 * @property {InboxTicket[]} tickets
 * @property {{
 *   unread: number,
 *   unreadByAccount?: Record<string, number>,
 *   accounts: number,
 *   connected: number,
 *   chats: number,
 *   openTickets: number,
 *   messagesToday: number,
 *   aiToday: number,
 *   daily: Array<{ date: string, count: number }>
 * }} stats
 * @property {{ hasKey: boolean, [key: string]: unknown }} settings
 */

/**
 * @typedef {Object} InboxMessage
 * @property {string} id
 * @property {string | null} chatId
 * @property {boolean} fromMe
 * @property {string} text
 * @property {number} createdAt
 * @property {boolean} [deleted]
 * @property {boolean} [revoked]
 * @property {boolean} [hasWaId]
 * @property {boolean} [aiGenerated]
 * @property {string | null} [quotedText]
 * @property {string | null} [quotedFrom]
 * @property {number} [ack]
 * @property {string | null} [mediaUrl]
 * @property {string | null} [mediaType]
 */

/**
 * @typedef {Object} MessagePage
 * @property {InboxChat} chat
 * @property {{ id: string, label: string, status: string, mode: string } | null} account
 * @property {InboxMessage[]} messages
 * @property {boolean} hasMore
 * @property {boolean} [hasMoreNewer]
 * @property {boolean} [hasMoreOlder]
 * @property {boolean} [resetRequired]
 */

/**
 * @typedef {Object} TemplateInsert
 * @property {string} text
 * @property {number} nonce
 */

/**
 * @typedef {Object} InboxToast
 * @property {'info' | 'success' | 'warning' | 'error'} [type]
 * @property {string} [title]
 * @property {string} [text]
 */

/**
 * @typedef {Object} InboxProps
 * @property {DashboardState} state
 * @property {boolean} isAdmin
 * @property {string | null} activeChatId
 * @property {(chatId: string | null) => void} onSelectChat
 * @property {string} inboxAccountId
 * @property {(accountId: string) => void} setInboxAccountId
 * @property {number} syncTick
 * @property {Object | null} [syncEvent]
 * @property {TemplateInsert | null} templateInsert
 * @property {() => void} [onTemplateHandled]
 * @property {(options?: { poll?: boolean, throwOnError?: boolean }) => Promise<unknown>} refresh
 * @property {(toast: InboxToast) => void} pushToast
 * @property {(chatId: string) => void} onNewTicket
 * @property {(ticketId: string) => void} onOpenTicket
 * @property {(accountId: string) => Promise<void>} onConnectAccount
 * @property {() => void} onOpenSettings
 * @property {() => void} onNewChat
 * @property {'default' | 'granted' | 'denied' | 'unsupported'} notificationPermission
 * @property {() => void} onRequestNotifications
 */

export {};
