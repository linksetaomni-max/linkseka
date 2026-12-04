ALTER TABLE chats
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '';

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS sender_name text NOT NULL DEFAULT '';

UPDATE chats
SET phone = split_part(split_part(wa_jid, '@', 1), ':', 1)
WHERE phone = ''
  AND wa_jid ~ '^[0-9]+(:[0-9]+)?@(s\.whatsapp\.net|c\.us)$';
