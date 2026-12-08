/**
 * @template T
 * @param {Response} res
 * @param {{ authPath?: boolean }} [options]
 * @returns {Promise<T>}
 */
async function parse(res, { authPath = false } = {}) {
  if (res.status === 304) {
    return {
      notModified: true,
      stateVersion: res.headers.get('x-state-version') || '',
    };
  }
  let data;
  try {
    data = await res.json();
  } catch {
    throw new Error('Respons API tidak valid. Pastikan backend LINKSENKA berjalan.');
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('Respons API tidak valid. Pastikan backend LINKSENKA berjalan.');
  }
  if (!res.ok) {
    const error = new Error(data?.error || `Permintaan gagal (${res.status})`);
    error.status = res.status;
    if (res.status === 401 && !authPath) {
      window.dispatchEvent(new Event('nexadesk:unauthorized'));
    }
    throw error;
  }
  return data;
}

/**
 * @template T
 * @param {string} path
 * @param {{ method?: string, body?: unknown }} [options]
 * @returns {Promise<T>}
 */
async function request(path, { method = 'GET', body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return parse(res, { authPath: path.startsWith('/auth/') });
}

// File gambar dikirim apa adanya sebagai body mentah supaya tidak perlu dikoding base64.
/**
 * @template T
 * @param {string} path
 * @param {File} file
 * @param {string} mimetype
 * @returns {Promise<T>}
 */
async function upload(path, file, mimetype) {
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': mimetype },
    body: file,
  });
  return parse(res);
}

const id = (value) => encodeURIComponent(value);

export const api = {
  authStatus: () => request('/auth/status'),
  setupAdmin: (payload) => request('/auth/setup', { method: 'POST', body: payload }),
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password } }),
  signOut: () => request('/auth/logout', { method: 'POST', body: {} }),
  changePassword: (currentPassword, newPassword) =>
    request('/auth/password', { method: 'POST', body: { currentPassword, newPassword } }),
  users: () => request('/users'),
  createUser: (payload) => request('/users', { method: 'POST', body: payload }),
  updateUser: (userId, patch) => request(`/users/${id(userId)}`, { method: 'PATCH', body: patch }),
  resetUserPassword: (userId, password) =>
    request(`/users/${id(userId)}/password`, { method: 'POST', body: { password } }),
  state: ({ since } = {}) => {
    const params = new URLSearchParams();
    if (since) params.set('since', since);
    const query = params.toString();
    return request(`/state${query ? `?${query}` : ''}`);
  },
  chats: ({ accountId, q, cursor, limit } = {}) => {
    const params = new URLSearchParams();
    if (accountId) params.set('accountId', accountId);
    if (q) params.set('q', q);
    if (cursor) params.set('cursor', cursor);
    if (limit) params.set('limit', String(limit));
    const query = params.toString();
    return request(`/chats${query ? `?${query}` : ''}`);
  },
  /**
   * @param {string} chatId
   * @param {{ before?: string, after?: string, limit?: number }} [options]
   * @returns {Promise<import('./types.js').MessagePage>}
   */
  messages: (chatId, { before, after, limit } = {}) => {
    const params = new URLSearchParams();
    if (before) params.set('before', before);
    if (after) params.set('after', after);
    if (limit) params.set('limit', String(limit));
    const query = params.toString();
    return request(`/chats/${id(chatId)}/messages${query ? `?${query}` : ''}`);
  },
  send: (chatId, text, replyTo) =>
    request(`/chats/${id(chatId)}/send`, {
      method: 'POST',
      body: replyTo ? { text, replyTo } : { text },
    }),
  startChat: ({ accountId, phone, text = '', name = '' }) =>
    request('/chats/start', { method: 'POST', body: { accountId, phone, text, name } }),
  sendImage: (chatId, file, { caption = '', replyTo } = {}) => {
    const params = new URLSearchParams();
    if (caption) params.set('caption', caption);
    if (replyTo) params.set('replyTo', replyTo);
    const query = params.toString();
    return upload(
      `/chats/${id(chatId)}/media${query ? `?${query}` : ''}`,
      file,
      file.type || 'image/jpeg',
    );
  },
  chatMode: (chatId, mode) =>
    request(`/chats/${id(chatId)}/mode`, { method: 'POST', body: { mode } }),
  updateChat: (chatId, patch) =>
    request(`/chats/${id(chatId)}`, { method: 'PATCH', body: patch }),
  read: (chatId) => request(`/chats/${id(chatId)}/read`, { method: 'POST', body: {} }),
  deleteChat: (chatId, remote = false) =>
    request(`/chats/${id(chatId)}`, { method: 'DELETE', body: { remote } }),
  bulkDeleteChats: (ids, remote = false) =>
    request('/chats/bulk-delete', { method: 'POST', body: { ids, remote } }),
  bulkLabelChats: (ids, label) =>
    request('/chats/bulk-label', { method: 'POST', body: { ids, label } }),
  contacts: ({ q } = {}) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    const query = params.toString();
    return request(`/contacts${query ? `?${query}` : ''}`);
  },
  syncContacts: () => request('/contacts/sync', { method: 'POST', body: {} }),
  importContacts: (csv, syncChatNames = false) =>
    request('/contacts/import', { method: 'POST', body: { csv, syncChatNames } }),
  createContact: (payload) => request('/contacts', { method: 'POST', body: payload }),
  saveContactFromChat: (chatId, payload = {}) =>
    request(`/contacts/from-chat/${id(chatId)}`, { method: 'POST', body: payload }),
  updateContact: (contactId, payload) =>
    request(`/contacts/${id(contactId)}`, { method: 'PATCH', body: payload }),
  deleteContact: (contactId) =>
    request(`/contacts/${id(contactId)}`, { method: 'DELETE' }),
  bulkDeleteContacts: (ids) =>
    request('/contacts/bulk-delete', { method: 'DELETE', body: { ids } }),
  exportContacts: async (format = 'csv') => {
    const res = await fetch(`/api/contacts/export?format=${encodeURIComponent(format)}`, {
      credentials: 'same-origin',
    });
    if (!res.ok) {
      let message = 'Gagal mengekspor kontak.';
      try {
        message = (await res.json())?.error || message;
      } catch {}
      throw new Error(message);
    }
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = `linksenka-kontak-${new Date().toISOString().slice(0, 10)}.${format === 'vcf' ? 'vcf' : 'csv'}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(objectUrl);
  },
  hideMessage: (messageId) => request(`/messages/${id(messageId)}`, { method: 'DELETE' }),
  editMessage: (messageId, text) =>
    request(`/messages/${id(messageId)}`, { method: 'PATCH', body: { text } }),
  revokeMessage: (messageId) =>
    request(`/messages/${id(messageId)}/revoke`, { method: 'POST', body: {} }),
  connect: (accountId) => request(`/accounts/${id(accountId)}/connect`, { method: 'POST', body: {} }),
  logout: (accountId) => request(`/accounts/${id(accountId)}/logout`, { method: 'POST', body: {} }),
  updateAccount: (accountId, patch) =>
    request(`/accounts/${id(accountId)}`, { method: 'PATCH', body: patch }),
  createTicket: (ticket) => request('/tickets', { method: 'POST', body: ticket }),
  updateTicket: (ticketId, patch) =>
    request(`/tickets/${id(ticketId)}`, { method: 'PATCH', body: patch }),
  deleteTicket: (ticketId) => request(`/tickets/${id(ticketId)}`, { method: 'DELETE' }),
  updateSettings: (patch) => request('/settings', { method: 'PATCH', body: patch }),
  testGemini: () => request('/settings/test', { method: 'POST', body: {} }),
};
