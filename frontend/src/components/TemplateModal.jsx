import { useEffect, useMemo, useState } from 'react';
import { MessageSquareText, Plus, Save, Send } from 'lucide-react';
import { Button, EmptyState, Field, IconButton, Modal, Textarea, cn } from './ui.jsx';

const STORAGE_KEY = 'linksenka:message-templates';
const LEGACY_STORAGE_KEY = 'nexadesk:message-templates';

const DEFAULT_TEMPLATES = [
  {
    id: 'template-order-received',
    title: 'Pesanan diterima',
    content:
      'Halo, pesanan Anda sudah kami terima. Kami akan segera memproses dan mengirimkan informasi pembaruan berikutnya. Terima kasih sudah berbelanja bersama kami.',
  },
  {
    id: 'template-payment-confirmed',
    title: 'Pembayaran terkonfirmasi',
    content:
      'Halo, pembayaran Anda sudah kami konfirmasi. Pesanan akan segera kami siapkan untuk dikirim. Terima kasih atas kesabaran dan kepercayaan Anda.',
  },
  {
    id: 'template-human-agent',
    title: 'Bantuan agen manusia',
    content:
      'Maaf atas kendala yang Anda alami. Permintaan Anda sudah kami teruskan kepada tim kami dan akan segera ditindaklanjuti. Terima kasih.',
  },
];

function loadTemplates() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY) || 'null');
    if (Array.isArray(stored)) {
      return stored.filter(
        (item) => item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.content === 'string',
      );
    }
  } catch {
    // Penyimpanan lokal tidak tersedia — gunakan template bawaan.
  }
  return DEFAULT_TEMPLATES;
}

export default function TemplateModal({ open, onClose, onUse, canUse, pushToast }) {
  const [templates, setTemplates] = useState(loadTemplates);
  const [selectedId, setSelectedId] = useState(() => loadTemplates()[0]?.id || 'new');
  const [title, setTitle] = useState(() => loadTemplates()[0]?.title || '');
  const [content, setContent] = useState(() => loadTemplates()[0]?.content || '');
  const [error, setError] = useState('');

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === selectedId) || null,
    [templates, selectedId],
  );

  useEffect(() => {
    if (!open) return;
    setError('');
  }, [open]);

  const choose = (template) => {
    setSelectedId(template.id);
    setTitle(template.title);
    setContent(template.content);
    setError('');
  };

  const createNew = () => {
    setSelectedId('new');
    setTitle('');
    setContent('');
    setError('');
  };

  const persist = (next) => {
    setTemplates(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      pushToast?.({
        type: 'warning',
        title: 'Template hanya tersimpan sementara',
        text: 'Browser tidak mengizinkan penyimpanan lokal.',
      });
    }
  };

  const save = () => {
    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle) {
      setError('Nama template wajib diisi.');
      return;
    }
    if (!cleanContent) {
      setError('Isi template wajib diisi.');
      return;
    }
    const id = selectedTemplate?.id || `template-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const template = { id, title: cleanTitle, content: cleanContent };
    const next = selectedTemplate
      ? templates.map((item) => (item.id === id ? template : item))
      : [...templates, template];
    persist(next);
    setSelectedId(id);
    setTitle(cleanTitle);
    setContent(cleanContent);
    setError('');
    pushToast?.({
      type: 'success',
      title: selectedTemplate ? 'Template diperbarui' : 'Template ditambahkan',
      text: cleanTitle,
    });
  };

  const useTemplate = () => {
    if (!content.trim()) {
      setError('Isi template masih kosong.');
      return;
    }
    onUse?.(content.trim());
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Template pesan"
      description="Buat dan edit balasan siap pakai, lalu masukkan langsung ke kolom pesan."
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Tutup
          </Button>
          <Button variant="secondary" icon={Save} onClick={save}>
            Simpan template
          </Button>
          <Button icon={Send} onClick={useTemplate} disabled={!canUse}>
            Gunakan
          </Button>
        </>
      }
    >
      {!canUse && (
        <div className="mb-3 rounded-xl border border-orange-300 bg-orange-100 px-3 py-2 text-[11px] font-medium text-orange-800">
          Pilih percakapan terlebih dahulu untuk menggunakan template.
        </div>
      )}
      <div className="grid gap-4 md:grid-cols-[220px_minmax(0,1fr)]">
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-2">
          <div className="mb-2 flex items-center justify-between px-1">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">Daftar template</p>
            <IconButton label="Template baru" onClick={createNew} className="h-7 w-7 rounded-lg">
              <Plus className="h-3.5 w-3.5" />
            </IconButton>
          </div>
          <div className="scroll-slim max-h-72 space-y-1 overflow-y-auto pr-1">
            {templates.map((template) => (
              <button
                key={template.id}
                type="button"
                onClick={() => choose(template)}
                className={cn(
                  'w-full rounded-xl px-2.5 py-2 text-left transition',
                  selectedId === template.id
                    ? 'bg-indigo-100 ring-1 ring-indigo-300'
                    : 'hover:bg-white',
                )}
              >
                <span className="block truncate text-xs font-semibold text-slate-800">{template.title}</span>
                <span className="mt-0.5 block truncate text-[10px] text-slate-500">{template.content}</span>
              </button>
            ))}
            {!templates.length && (
              <EmptyState
                icon={MessageSquareText}
                title="Belum ada template"
                description="Klik tombol plus untuk membuat template pertama."
                className="px-2 py-8"
              />
            )}
          </div>
        </div>

        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900">
                {selectedTemplate ? 'Edit template' : 'Template baru'}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">Perubahan disimpan di browser ini.</p>
            </div>
            {!selectedTemplate && (
              <Button size="sm" variant="secondary" icon={Plus} onClick={createNew}>
                Baru
              </Button>
            )}
          </div>
          <Field label="Nama template">
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={80}
              placeholder="Contoh: Konfirmasi pengiriman"
              className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-200"
            />
          </Field>
          <Field label="Isi template" hint="Teks ini akan dimasukkan ke kolom pesan dan tetap bisa diedit sebelum dikirim.">
            <Textarea
              rows={10}
              value={content}
              onChange={(event) => setContent(event.target.value)}
              maxLength={4000}
              placeholder="Tulis balasan yang sering digunakan…"
            />
          </Field>
          {error && <p className="text-[11px] font-semibold text-red-700">{error}</p>}
        </div>
      </div>
    </Modal>
  );
}
