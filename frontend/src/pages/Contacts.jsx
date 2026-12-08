import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Plus, RefreshCw, Search, Trash2, Upload, UserRound } from 'lucide-react';
import {
  Avatar,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  Input,
  Modal,
  Textarea,
} from '../components/ui.jsx';
import { api } from '../lib/api.js';

const EMPTY_FORM = { name: '', phone: '', email: '', notes: '', accountId: '', chatId: '' };

export default function Contacts({ state, refresh, pushToast }) {
  const [contacts, setContacts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [selectedContactIds, setSelectedContactIds] = useState(() => new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [deletingSelected, setDeletingSelected] = useState(false);
  const [importing, setImporting] = useState(false);
  const [syncChatNamesOnImport, setSyncChatNamesOnImport] = useState(false);
  const importInputRef = useRef(null);

  const load = async () => {
    setLoading(true);
    try {
      const data = await api.contacts({ q: search });
      setContacts(data.contacts || []);
      setSelectedContactIds(new Set());
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal memuat kontak', text: error.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const timer = setTimeout(load, 200);
    return () => clearTimeout(timer);
  }, [search]);

  const openCreate = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFormOpen(true);
  };

  const openEdit = (contact) => {
    setEditing(contact);
    setForm({
      name: contact.name,
      phone: contact.phone || '',
      email: contact.email || '',
      notes: contact.notes || '',
      accountId: contact.accountId || '',
      chatId: contact.chatId || '',
    });
    setFormOpen(true);
  };

  const save = async () => {
    if (!form.name.trim()) {
      pushToast({ type: 'warning', title: 'Nama wajib diisi', text: 'Masukkan nama kontak.' });
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await api.updateContact(editing.id, {
          name: form.name,
          phone: form.phone,
          email: form.email,
          notes: form.notes,
        });
      } else {
        await api.createContact(form);
      }
      await load();
      await refresh();
      setFormOpen(false);
      pushToast({
        type: 'success',
        title: editing ? 'Kontak diperbarui' : 'Kontak ditambahkan',
        text: form.name,
      });
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal menyimpan kontak', text: error.message });
    } finally {
      setSaving(false);
    }
  };

  const removeContact = async () => {
    if (!deleteTarget) return;
    try {
      await api.deleteContact(deleteTarget.id);
      setContacts((items) => items.filter((item) => item.id !== deleteTarget.id));
      await refresh();
      setDeleteTarget(null);
      pushToast({ type: 'success', title: 'Kontak dihapus', text: deleteTarget.name });
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal menghapus kontak', text: error.message });
    }
  };

  const selectedIds = contacts
    .filter((contact) => selectedContactIds.has(contact.id))
    .map((contact) => contact.id);
  const allVisibleSelected = contacts.length > 0 && selectedIds.length === contacts.length;

  const toggleContactSelection = (contactId) => {
    setSelectedContactIds((current) => {
      const next = new Set(current);
      if (next.has(contactId)) next.delete(contactId);
      else next.add(contactId);
      return next;
    });
  };

  const toggleAllVisible = () => {
    setSelectedContactIds(allVisibleSelected ? new Set() : new Set(contacts.map((contact) => contact.id)));
  };

  const removeSelectedContacts = async () => {
    if (!selectedIds.length) return;
    setDeletingSelected(true);
    try {
      const result = await api.bulkDeleteContacts(selectedIds);
      await load();
      await refresh();
      setBulkDeleteOpen(false);
      pushToast({
        type: 'success',
        title: 'Kontak dihapus',
        text: `${result.deleted} kontak terpilih dihapus dari aplikasi.`,
      });
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal menghapus kontak', text: error.message });
    } finally {
      setDeletingSelected(false);
    }
  };

  const exportContacts = async (format) => {
    try {
      await api.exportContacts(format);
      pushToast({ type: 'success', title: 'Kontak diekspor', text: `Format ${format.toUpperCase()}` });
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal mengekspor kontak', text: error.message });
    }
  };

  const syncContacts = async () => {
    setSyncing(true);
    try {
      const data = await api.syncContacts();
      await load();
      await refresh();
      pushToast({
        type: 'success',
        title: 'Kontak disinkronkan',
        text: `${data.created} ditambahkan, ${data.updated} diperbarui.`,
      });
    } catch (error) {
      pushToast({ type: 'error', title: 'Sinkronisasi gagal', text: error.message });
    } finally {
      setSyncing(false);
    }
  };

  const importCsv = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv')) {
      pushToast({ type: 'warning', title: 'File tidak valid', text: 'Pilih file berformat CSV.' });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      pushToast({ type: 'warning', title: 'File terlalu besar', text: 'Ukuran CSV maksimal 5 MB.' });
      return;
    }
    setImporting(true);
    try {
      const csv = await file.text();
      const result = await api.importContacts(csv, syncChatNamesOnImport);
      await load();
      await refresh();
      pushToast({
        type: 'success',
        title: 'CSV berhasil diimpor',
        text: `${result.created} ditambahkan, ${result.updated} diperbarui, ${result.skipped} dilewati.${syncChatNamesOnImport ? ` ${result.chatsUpdated} nama chat diperbarui.` : ''}`,
      });
    } catch (error) {
      pushToast({ type: 'error', title: 'Gagal mengimpor CSV', text: error.message });
    } finally {
      setImporting(false);
    }
  };

  const accountName = useMemo(
    () => Object.fromEntries((state.accounts || []).map((account) => [account.id, account.label])),
    [state.accounts],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={search}
            onChange={(event) => {
              setSelectedContactIds(new Set());
              setSearch(event.target.value);
            }}
            placeholder="Cari nama, nomor, atau email..."
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" icon={RefreshCw} onClick={syncContacts} loading={syncing}>Sinkronkan</Button>
          <Button
            variant="danger"
            icon={Trash2}
            disabled={!selectedIds.length}
            onClick={() => setBulkDeleteOpen(true)}
          >
            Hapus terpilih ({selectedIds.length})
          </Button>
          <input
            ref={importInputRef}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={importCsv}
            disabled={importing}
          />
          <label
            className="flex items-center gap-1.5 px-2 text-xs text-slate-600"
            title="Perbarui nama chat WhatsApp yang nomor teleponnya cocok dengan CSV."
          >
            <input
              type="checkbox"
              checked={syncChatNamesOnImport}
              onChange={(event) => setSyncChatNamesOnImport(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-indigo-600"
            />
            Sinkronkan nama chat
          </label>
          <Button
            variant="secondary"
            icon={Upload}
            loading={importing}
            onClick={() => importInputRef.current?.click()}
          >
            Impor CSV
          </Button>
          <Button variant="secondary" icon={Download} onClick={() => exportContacts('csv')}>Ekspor CSV</Button>
          <Button variant="secondary" icon={Download} onClick={() => exportContacts('vcf')}>Ekspor VCF</Button>
          <Button icon={Plus} onClick={openCreate}>Tambah</Button>
        </div>
      </div>

      <Card className="overflow-hidden p-0">
        {loading ? (
          <div className="py-16 text-center text-xs text-slate-500">Memuat kontak...</div>
        ) : !contacts.length ? (
          <EmptyState
            icon={UserRound}
            title="Belum ada kontak"
            description="Tambahkan kontak manual atau simpan langsung dari percakapan WhatsApp."
          />
        ) : (
          <div>
            <label className="flex items-center gap-2 border-b border-slate-100 px-4 py-3 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleAllVisible}
                aria-label="Pilih semua kontak yang ditampilkan"
                className="h-4 w-4 rounded border-slate-300 accent-red-600"
              />
              Pilih semua kontak yang ditampilkan
            </label>
            <div className="divide-y divide-slate-100">
              {contacts.map((contact) => (
                <div
                  key={contact.id}
                  className="flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50"
                >
                  <input
                    type="checkbox"
                    checked={selectedContactIds.has(contact.id)}
                    onChange={() => toggleContactSelection(contact.id)}
                    aria-label={`Pilih ${contact.name}`}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 accent-red-600"
                  />
                  <Avatar name={contact.name} size="sm" />
                  <button
                    type="button"
                    onClick={() => openEdit(contact)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-sm font-semibold text-slate-900">{contact.name}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
                      {contact.phone && <span>{contact.phone}</span>}
                      {contact.email && <span>{contact.email}</span>}
                      {contact.accountId && <span>{accountName[contact.accountId] || 'WhatsApp'}</span>}
                    </div>
                  </button>
                  <IconButton
                    label={`Hapus ${contact.name}`}
                    className="text-slate-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    onClick={() => setDeleteTarget(contact)}
                  >
                    <Trash2 className="h-4 w-4" />
                  </IconButton>
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={() => !saving && setFormOpen(false)}
        title={editing ? 'Edit kontak' : 'Tambah kontak'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setFormOpen(false)} disabled={saving}>Batal</Button>
            <Button onClick={save} disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan'}</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Nama" required>
            <Input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </Field>
          <Field label="Nomor telepon">
            <Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="628..." />
          </Field>
          <Field label="Email">
            <Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </Field>
          <Field label="Catatan">
            <Textarea value={form.notes} onChange={(event) => setForm({ ...form, notes: event.target.value })} rows={3} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteTarget}
        title="Hapus kontak?"
        description={deleteTarget ? `${deleteTarget.name} akan dihapus dari daftar kontak.` : ''}
        confirmLabel="Hapus"
        onConfirm={removeContact}
        onClose={() => setDeleteTarget(null)}
      />
      <ConfirmDialog
        open={bulkDeleteOpen}
        title="Hapus kontak terpilih?"
        description={`${selectedIds.length} kontak yang dipilih akan dihapus dari aplikasi. Chat dan kontak di WhatsApp tidak akan dihapus. Tindakan ini tidak dapat dibatalkan.`}
        confirmLabel="Hapus terpilih"
        loading={deletingSelected}
        onConfirm={removeSelectedContacts}
        onClose={() => !deletingSelected && setBulkDeleteOpen(false)}
      />
    </div>
  );
}
