import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  LogOut,
  MessageCircle,
  MessagesSquare,
  PlugZap,
  Settings,
  Smartphone,
  Sparkles,
  Ticket,
  TriangleAlert,
  UserPlus,
} from 'lucide-react';
import {
  Avatar,
  Badge,
  Button,
  Card,
  EmptyState,
  ModeToggle,
  StatusDot,
  cn,
} from '../components/ui.jsx';
import {
  ACCOUNT_STATUS,
  PRIORITY,
  TICKET_STATUS,
  dayDivider,
  formatFullDate,
  formatNumber,
  formatPhone,
  shortDate,
  shortDay,
  timeAgo,
} from '../lib/format.js';

const STAT_TONES = {
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-600',
  sky: 'border-sky-200 bg-sky-50 text-sky-600',
  orange: 'border-orange-300 bg-orange-50 text-orange-600',
  violet: 'border-violet-200 bg-violet-50 text-violet-600',
};

const PRIORITY_CARD_STYLES = {
  low: 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100',
  normal: 'border-orange-300 bg-orange-50 hover:bg-orange-100',
  high: 'border-red-300 bg-red-50 hover:bg-red-100',
  urgent: 'border-red-400 bg-red-100 hover:bg-red-200',
};

function StatCard({ icon: Icon, label, value, hint, tone }) {
  return (
    <Card className="group relative overflow-hidden p-4 transition duration-200 hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-28px_rgba(15,23,42,0.4)] lg:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">{label}</p>
          <p className="mt-3 text-[28px] font-bold leading-none tracking-tight text-slate-900">{value}</p>
          <p className="mt-2 truncate text-[11px] text-slate-500">{hint}</p>
        </div>
        <div className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-xl border', STAT_TONES[tone])}>
          <Icon className="h-[18px] w-[18px]" />
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-0.5 bg-gradient-to-r from-transparent via-indigo-400/50 to-transparent opacity-0 transition group-hover:opacity-100" />
    </Card>
  );
}

function SectionHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div>
        <h2 className="text-sm font-bold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-1 text-[11px] text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

const ACTIVITY_STYLES = {
  bot: { icon: Sparkles, className: 'border-indigo-200 bg-indigo-50 text-indigo-600' },
  ticket: { icon: Ticket, className: 'border-orange-300 bg-orange-50 text-orange-600' },
  connect: { icon: PlugZap, className: 'border-sky-200 bg-sky-50 text-sky-600' },
  logout: { icon: LogOut, className: 'border-slate-200 bg-slate-100 text-slate-600' },
  error: { icon: TriangleAlert, className: 'border-red-300 bg-red-50 text-red-600' },
  settings: { icon: Settings, className: 'border-violet-200 bg-violet-50 text-violet-600' },
  message: { icon: MessageCircle, className: 'border-sky-200 bg-sky-50 text-sky-600' },
  user: { icon: UserPlus, className: 'border-emerald-300 bg-emerald-50 text-emerald-600' },
};

function greeting() {
  const hour = new Date().getHours();
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 19) return 'Selamat sore';
  return 'Selamat malam';
}

function MessageVolumeChart({ days, chartMax, chartTotal, todayCount }) {
  const chartPoints = days.map((day, index) => {
    const x = 42 + (index / Math.max(1, days.length - 1)) * 590;
    const y = 156 - (day.count / chartMax) * 122;
    return { x, y, day };
  });
  const pointString = chartPoints.map((point) => `${point.x},${point.y}`).join(' ');
  const areaPath = chartPoints.length
    ? `M ${chartPoints[0].x} 166 L ${chartPoints.map((point) => `${point.x} ${point.y}`).join(' L ')} L ${chartPoints[chartPoints.length - 1].x} 166 Z`
    : '';
  const lastPoint = chartPoints[chartPoints.length - 1];

  return (
    <Card className="flex flex-col overflow-hidden p-5 lg:p-6">
      <SectionHeader
        title="Volume percakapan"
        subtitle="Aktivitas pesan selama 14 hari terakhir"
        action={
          <div className="flex items-center gap-2 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-[10px] font-bold text-indigo-700">
            <span className="h-1.5 w-1.5 rounded-full bg-indigo-500" />
            {formatNumber(todayCount)} hari ini
          </div>
        }
      />
      <div className="mt-5 flex min-h-[214px] flex-1 gap-2">
        <div className="flex w-7 flex-col justify-between pb-6 pt-1 text-right text-[9px] font-medium text-slate-400">
          <span>{formatNumber(chartMax)}</span>
          <span>{chartMax > 1 ? formatNumber(Math.round(chartMax / 2)) : ''}</span>
          <span>0</span>
        </div>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <svg viewBox="0 0 660 184" preserveAspectRatio="none" className="min-h-[184px] w-full flex-1 overflow-visible" role="img" aria-label="Grafik volume pesan 14 hari terakhir">
            <defs>
              <linearGradient id="message-volume-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#6366f1" stopOpacity="0.25" />
                <stop offset="100%" stopColor="#6366f1" stopOpacity="0.01" />
              </linearGradient>
            </defs>
            {[34, 77, 120, 166].map((y) => (
              <line key={y} x1="42" y1={y} x2="632" y2={y} stroke="#e2e8f0" strokeWidth="1" strokeDasharray={y === 166 ? undefined : '4 5'} />
            ))}
            {areaPath && <path d={areaPath} fill="url(#message-volume-fill)" />}
            {pointString && (
              <polyline points={pointString} fill="none" stroke="#4f46e5" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            )}
            {chartPoints.map((point, index) => (
              <circle key={point.day.date} cx={point.x} cy={point.y} r={index === chartPoints.length - 1 ? 4 : 2.5} fill={index === chartPoints.length - 1 ? '#4f46e5' : '#fff'} stroke="#4f46e5" strokeWidth="1.5" vectorEffect="non-scaling-stroke">
                <title>{`${point.day.count} pesan · ${point.day.date}`}</title>
              </circle>
            ))}
            {lastPoint && (
              <g>
                <circle cx={lastPoint.x} cy={lastPoint.y} r="8" fill="#4f46e5" opacity="0.12" />
                <circle cx={lastPoint.x} cy={lastPoint.y} r="3.5" fill="#4f46e5" stroke="#fff" strokeWidth="2" />
              </g>
            )}
          </svg>
          <div className="mt-1 flex justify-between px-1 text-[9px] text-slate-400">
            {days.map((day, index) => (
              <span key={day.date} className="w-8 text-center">
                {(days.length - 1 - index) % 3 === 0 ? shortDay(day.date) : ''}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-4 text-[11px]">
        <span className="text-slate-500">
          Total <span className="font-bold text-slate-700">{formatNumber(chartTotal)}</span> pesan dalam 14 hari
        </span>
        <span className="flex items-center gap-1.5 font-medium text-slate-500">
          <span className="h-2 w-2 rounded-full bg-indigo-600" /> Semua pesan
        </span>
      </div>
    </Card>
  );
}

function ChannelHealth({ state, onNavigate, onConnect, onSetAccountMode, firstDisconnected }) {
  const { accounts, stats, settings } = state;
  const percentage = stats.accounts ? Math.round((stats.connected / stats.accounts) * 100) : 0;

  return (
    <Card className="flex flex-col p-5 lg:p-6">
      <SectionHeader
        title="Kesehatan kanal"
        subtitle="Status dan mode balasan WhatsApp"
        action={
          <button type="button" onClick={() => onNavigate('accounts')} className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600" aria-label="Kelola akun WhatsApp">
            <ArrowUpRight className="h-4 w-4" />
          </button>
        }
      />

      <div className="mt-4 flex items-center gap-5 rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
        <div className="relative h-[94px] w-[94px] shrink-0">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
            <circle cx="50" cy="50" r="41" fill="none" stroke="#e2e8f0" strokeWidth="8" />
            <circle cx="50" cy="50" r="41" fill="none" stroke="#4f46e5" strokeWidth="8" strokeLinecap="round" pathLength="100" strokeDasharray={`${percentage} ${100 - percentage}`} />
          </svg>
          <div className="absolute inset-0 grid place-content-center text-center">
            <p className="text-xl font-bold leading-none text-slate-900">{percentage}%</p>
            <p className="mt-1 text-[8px] font-bold uppercase tracking-wider text-slate-400">Kanal aktif</p>
          </div>
        </div>
        <div>
          <p className="text-[11px] font-medium text-slate-500">Nomor terhubung</p>
          <p className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            {stats.connected}<span className="text-base font-medium text-slate-400"> / {stats.accounts}</span>
          </p>
          <p className="mt-2 flex items-center gap-1.5 text-[10px] font-semibold text-emerald-700">
            <StatusDot status={stats.connected ? 'connected' : 'disconnected'} />
            {stats.connected ? 'Sesi WhatsApp aktif' : 'Belum ada sesi aktif'}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2.5">
        {accounts.map((account) => {
          const status = ACCOUNT_STATUS[account.status] || ACCOUNT_STATUS.disconnected;
          return (
            <div key={account.id} className="rounded-xl border border-slate-200 bg-white p-3 transition hover:border-indigo-200">
              <div className="flex items-center gap-2.5">
                <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600">
                  <Smartphone className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-slate-800">{account.label}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 truncate text-[10px] text-slate-500">
                    <StatusDot status={account.status} />
                    {account.status === 'connected' ? formatPhone(account.phone) : status.label}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => account.status === 'connected' ? onNavigate('inbox') : onConnect(account.id)}
                  className="rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:border-indigo-300 hover:text-indigo-700"
                >
                  {account.status === 'connected' ? 'Chat' : 'Tautkan'}
                </button>
              </div>
              <div className="mt-2.5">
                <ModeToggle mode={account.mode} size="sm" onChange={(mode) => onSetAccountMode(account.id, mode)} />
              </div>
            </div>
          );
        })}
      </div>

      {firstDisconnected ? (
        <Button variant="secondary" size="sm" icon={Smartphone} className="mt-4 w-full" onClick={() => onConnect(firstDisconnected.id)}>
          Hubungkan nomor berikutnya
        </Button>
      ) : (
        <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-center text-[10px] font-semibold text-emerald-700">
          Semua kanal dalam kondisi baik
        </p>
      )}

      {!settings.hasKey && (
        <button
          type="button"
          onClick={() => onNavigate('settings')}
          className="mt-3 flex w-full items-center gap-2 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2 text-left text-[10px] font-semibold leading-relaxed text-orange-700 transition hover:bg-orange-100"
        >
          <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
          API key Gemini belum diisi — bot belum bisa membalas.
          <ArrowRight className="ml-auto h-3 w-3 shrink-0" />
        </button>
      )}
    </Card>
  );
}

export default function Overview({
  state,
  me,
  onOpenChat,
  onConnect,
  onNavigate,
  onSetAccountMode,
  onOpenTicket,
  onNewTicket,
}) {
  const { accounts, chats, tickets, activity, stats, settings } = state;
  const accountById = Object.fromEntries(accounts.map((acc) => [acc.id, acc]));
  const firstDisconnected = accounts.find((acc) => acc.status !== 'connected');
  const activeTickets = tickets.filter((ticket) => ticket.status !== 'resolved');
  const pendingTickets = tickets.filter((ticket) => ticket.status === 'in_progress').length;
  const chartMax = Math.max(1, ...stats.daily.map((day) => day.count));
  const chartTotal = stats.daily.reduce((sum, day) => sum + day.count, 0);
  const todayCount = stats.daily[stats.daily.length - 1]?.count || 0;
  const firstName = me?.name?.trim().split(/\s+/)[0] || 'Admin';

  return (
    <div className="animate-fade-up space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-indigo-600">Pusat kendali</p>
          <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 sm:text-[30px]">
            {greeting()}, {firstName}
          </h1>
          <p className="mt-1.5 text-sm text-slate-500">
            {formatFullDate()} · Semua yang perlu ditindaklanjuti, dalam satu tampilan.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Ticket} onClick={() => onNewTicket(null)}>
            Buat tiket
          </Button>
          {firstDisconnected ? (
            <Button icon={Smartphone} onClick={() => onConnect(firstDisconnected.id)}>
              Hubungkan WhatsApp
            </Button>
          ) : (
            <Button icon={Smartphone} onClick={() => onNavigate('accounts')}>
              Kelola kanal
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={Smartphone}
          label="Akun terhubung"
          value={`${stats.connected}/${stats.accounts}`}
          hint={stats.connected ? 'Sesi WhatsApp aktif' : 'Belum ada nomor tertaut'}
          tone="indigo"
        />
        <StatCard
          icon={MessagesSquare}
          label="Percakapan"
          value={formatNumber(stats.chats)}
          hint={`${stats.unread} pesan belum dibaca`}
          tone="sky"
        />
        <StatCard
          icon={Ticket}
          label="Tiket aktif"
          value={formatNumber(stats.openTickets)}
          hint={`${pendingTickets} sedang diproses`}
          tone="orange"
        />
        <StatCard
          icon={Sparkles}
          label="Balasan AI hari ini"
          value={formatNumber(stats.aiToday)}
          hint={`${stats.messagesToday} pesan masuk & keluar`}
          tone="violet"
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(300px,1fr)]">
        <MessageVolumeChart days={stats.daily} chartMax={chartMax} chartTotal={chartTotal} todayCount={todayCount} />
        <ChannelHealth
          state={state}
          onNavigate={onNavigate}
          onConnect={onConnect}
          onSetAccountMode={onSetAccountMode}
          firstDisconnected={firstDisconnected}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <Card className="p-5 lg:p-6">
          <SectionHeader
            title="Percakapan terbaru"
            subtitle="Klik untuk membalas atau mengambil alih chat"
            action={
              <button type="button" onClick={() => onNavigate('inbox')} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 transition hover:text-indigo-700">
                Semua chat <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {chats.length ? (
            <div className="mt-3 divide-y divide-slate-100">
              {chats.slice(0, 5).map((chat) => (
                <button
                  key={chat.id}
                  type="button"
                  onClick={() => onOpenChat(chat.id)}
                  className="group flex w-full items-center gap-3 rounded-lg py-3 text-left transition hover:bg-slate-50"
                >
                  <Avatar name={chat.name} isGroup={chat.isGroup} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-xs font-semibold text-slate-800">{chat.name}</p>
                      <span className="shrink-0 text-[10px] text-slate-400">{timeAgo(chat.lastMessageAt)}</span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-slate-500">{chat.lastPreview || 'Belum ada pesan'}</p>
                  </div>
                  {chat.unread > 0 ? (
                    <span className="grid h-5 min-w-5 place-items-center rounded-full bg-indigo-600 px-1.5 text-[10px] font-bold text-white">
                      {chat.unread > 9 ? '9+' : chat.unread}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[9px] font-semibold uppercase tracking-wide text-slate-400">
                      {chat.effectiveMode === 'bot' ? <><Sparkles className="h-3 w-3 text-indigo-500" /> AI</> : 'Manual'}
                    </span>
                  )}
                </button>
              ))}
            </div>
          ) : (
            <EmptyState icon={MessagesSquare} title="Belum ada percakapan" description="Percakapan muncul otomatis setelah nomor terhubung dan pelanggan mengirim pesan." className="py-10" />
          )}
        </Card>

        <Card className="p-5 lg:p-6">
          <SectionHeader
            title="Tiket perlu ditindaklanjuti"
            subtitle={`${activeTickets.length} tiket aktif dalam workspace`}
            action={
              <button type="button" onClick={() => onNavigate('tickets')} className="flex items-center gap-1 text-[11px] font-semibold text-indigo-600 transition hover:text-indigo-700">
                Semua tiket <ChevronRight className="h-3 w-3" />
              </button>
            }
          />
          {activeTickets.length ? (
            <div className="mt-3 space-y-2">
              {activeTickets.slice(0, 4).map((ticket) => {
                const status = TICKET_STATUS[ticket.status] || TICKET_STATUS.open;
                const priority = PRIORITY[ticket.priority] || PRIORITY.normal;
                return (
                  <button
                    key={ticket.id}
                    type="button"
                    onClick={() => onOpenTicket(ticket.id)}
                    className={cn('group w-full rounded-xl border border-l-[3px] p-3 text-left transition', PRIORITY_CARD_STYLES[ticket.priority] || PRIORITY_CARD_STYLES.normal)}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] font-semibold text-slate-500">{ticket.code}</span>
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </div>
                      <Badge tone={priority.tone}>{priority.label}</Badge>
                    </div>
                    <p className="mt-2 truncate text-xs font-semibold text-slate-800">{ticket.subject}</p>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-500">
                      <span className="truncate">{ticket.contactName} · {accountById[ticket.accountId]?.label || 'WhatsApp'}</span>
                      <span className="flex shrink-0 items-center gap-1">
                        {timeAgo(ticket.updatedAt)}
                        <ArrowUpRight className="h-3 w-3 opacity-0 transition group-hover:opacity-100" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          ) : (
            <EmptyState icon={Ticket} title="Tidak ada tiket aktif" description="Semua permintaan pelanggan sudah tertangani." className="py-10" />
          )}
        </Card>
      </div>

      <Card className="p-5 lg:p-6">
        <SectionHeader
          title="Aktivitas workspace"
          subtitle="Balasan AI, koneksi, dan perubahan tiket"
          action={
            <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
              {dayDivider(Date.now())}
            </span>
          }
        />
        {activity.length ? (
          <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {activity.slice(0, 8).map((item) => {
              const style = ACTIVITY_STYLES[item.kind] || ACTIVITY_STYLES.message;
              const Icon = style.icon;
              return (
                <div key={item.id} className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3">
                  <div className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-lg border', style.className)}>
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-[11px] font-medium leading-relaxed text-slate-600">{item.text}</p>
                    <p className="mt-1 text-[9px] font-semibold uppercase tracking-wide text-slate-400">{timeAgo(item.at)}</p>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 text-xs text-slate-500">Belum ada aktivitas.</p>
        )}
      </Card>
    </div>
  );
}
