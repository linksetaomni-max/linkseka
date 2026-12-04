CREATE INDEX IF NOT EXISTS chats_account_archived_sort_idx
  ON chats (account_id, archived_at, last_message_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS messages_chat_created_id_idx
  ON messages (chat_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS tickets_chat_id_idx
  ON tickets (chat_id);

CREATE INDEX IF NOT EXISTS tickets_status_updated_idx
  ON tickets (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS user_accounts_account_id_idx
  ON user_accounts (account_id);

CREATE INDEX IF NOT EXISTS activity_created_at_idx
  ON activity (created_at DESC);
