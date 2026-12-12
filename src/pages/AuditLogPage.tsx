import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, AlertCircle, Download, Eye, EyeOff, Loader2, Search, Users } from 'lucide-react';
import { CalendarDatePicker } from '../components/common/CalendarDatePicker';
import { Dropdown } from '../components/common/Dropdown';
import { Button } from '../components/common/Button';
import { request } from '../services/apiClient';
import { EmptyState } from '../components/common/EmptyState';
import { adminService } from '../services/adminService';
import type { AdminRecord } from '../types';
import hawi from '../assets/illustrations/Hawi Finding.png';

interface AuditEvent {
  id: string;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string;
  actor_role?: 'super_admin' | 'admin' | 'student' | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
  description: string;
}
interface AuditPage { records: AuditEvent[]; total: number; page: number; limit: number }

const FRIENDLY_ACTION_LABELS: Record<string, string> = {
  'attendance.time_in': 'Time In Recorded',
  'attendance.time_out': 'Time Out Recorded',
  'card.claimed': 'Card Claimed',
  'card.unclaimed': 'Card Unclaimed',
  'card.issue': 'Card Assigned',
  'card.register': 'Card Registered',
  'card.return': 'Card Returned',
  'card.lost': 'Card Lost',
  'card.damaged': 'Card Damaged',
  'card.restore': 'Card Restored',
  'card.archive': 'Card Archived',
  'card.unarchive': 'Card Unarchived',
  'card.updated': 'Card Updated',
  'card.deleted': 'Card Deleted',
  'student.assigned_admin': 'Assigned Admin',
  'student.removed_admin': 'Removed Admin',
  'student.bulk_created': 'Students Imported',
  'session.excused_added': 'Marked Excused',
  'session.excused_removed': 'Excuse Removed',
  'authentication.login_success': 'Signed In',
  'authentication.login_failed': 'Sign-In Failed',
  'authentication.password_changed': 'Password Changed',
  'event.activated': 'Event Activated',
};

const labelForAction = (action: string) =>
  FRIENDLY_ACTION_LABELS[action] ||
  action.replaceAll('_', ' ').replace('.', ' · ').replace(/\b\w/g, (letter) => letter.toUpperCase());

function badgeClassForAction(action: string) {
  if (action === 'attendance.time_in' || action === 'card.claimed' || action === 'event.activated') {
    return 'bg-[#E4F7EB] text-[#16883F]';
  }
  if (
    action === 'attendance.time_out' ||
    action.endsWith('.deleted') ||
    action === 'card.lost' ||
    action === 'card.damaged' ||
    action === 'authentication.login_failed' ||
    action.endsWith('.denied')
  ) {
    return 'bg-[#FDE8EA] text-[#C52736]';
  }
  if (
    action === 'card.unclaimed' ||
    action === 'student.removed_admin' ||
    action.endsWith('.archived')
  ) {
    return 'bg-[#FEF3C7] text-[#B45309]';
  }
  if (action === 'authentication.login_success' || action === 'card.return') {
    return 'bg-slate-100 text-slate-600';
  }
  return 'bg-[#F1E9FC] text-[#7025BE]';
}

function roleBadgeInfo(role: 'super_admin' | 'admin' | 'student' | null | undefined) {
  if (role === 'super_admin') {
    return { label: 'Super Admin', className: 'bg-[#F1E9FC] text-[#7026B7] border-[#E4D4FA]' };
  }
  if (role === 'admin') {
    return { label: 'Admin', className: 'bg-indigo-50 text-indigo-700 border-indigo-200' };
  }
  if (role === 'student') {
    return { label: 'Student', className: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  return null;
}

function csvCell(value: string) {
  const safe = String(value ?? '').replace(/"/g, '""');
  return `"${safe}"`;
}

function formatTimestamp(timestamp: string) {
  const date = new Date(timestamp);
  const month = date.toLocaleDateString('en-US', { month: 'short', timeZone: 'Asia/Manila' });
  const day = date.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'Asia/Manila' });
  const time = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Manila',
  });
  return `${month} ${day} · ${time}`;
}

function getInitials(fullName: string) {
  return (
    fullName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'SA'
  );
}

export function AuditLogPage() {
  const [records, setRecords] = useState<AuditEvent[]>([]);
  const [knownActions, setKnownActions] = useState<string[]>([]);
  const [knownActors, setKnownActors] = useState<Map<string, string>>(new Map());
  const [admins, setAdmins] = useState<AdminRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [search, setSearch] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [actionFilter, setActionFilter] = useState('all');
  const [userFilter, setUserFilter] = useState('all');
  const [hideLogins, setHideLogins] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [page, setPage] = useState(1);
  const [totalServer, setTotalServer] = useState(0);
  const pageSize = 30;

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearchQuery(search.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [attendanceRes, adminsRes, archivedAdminsRes] = await Promise.all([
        request.get<AuditPage>('/audit', {
          params: {
            page,
            limit: pageSize,
            action: actionFilter,
            actor_id: userFilter,
            search: searchQuery,
            from: startDate,
            to: endDate,
            ...(hideLogins ? { hide_logins: 'true' } : {}),
          },
        }),
        adminService.getAdmins(1, '', 100).catch(() => ({ admins: [], total: 0, page: 1, limit: 100 })),
        adminService.getAdmins(1, '', 100, true).catch(() => ({ admins: [], total: 0, page: 1, limit: 100 })),
      ]);
      setRecords(attendanceRes.records);
      setTotalServer(attendanceRes.total);
      setAdmins([...adminsRes.admins, ...archivedAdminsRes.admins]);
      setKnownActions((prev) => {
        const next = new Set(prev);
        for (const record of attendanceRes.records) {
          if (record.action && !record.action.startsWith('attendance.')) {
            next.add(record.action);
          }
        }
        return Array.from(next);
      });
      setKnownActors((prev) => {
        const next = new Map(prev);
        for (const record of attendanceRes.records) {
          if (record.actor_id) {
            next.set(record.actor_id, record.actor_name);
          }
        }
        return next;
      });
    } catch (err: any) {
      setError(err?.response?.data?.error?.message || 'Could not load audit log records. Try again.');
    } finally {
      setLoading(false);
    }
  }, [page, actionFilter, userFilter, searchQuery, startDate, endDate, hideLogins]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const adminMap = useMemo(() => {
    const map = new Map<string, AdminRecord>();
    for (const admin of admins) {
      map.set(admin.id, admin);
    }
    return map;
  }, [admins]);

  const handleExportCsv = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const allRows: AuditEvent[] = [];
      const maxPages = 5; // Up to 500 matching rows
      for (let p = 1; p <= maxPages; p++) {
        const res = await request.get<AuditPage>('/audit', {
          params: {
            page: p,
            limit: 100,
            action: actionFilter,
            actor_id: userFilter,
            search: searchQuery,
            from: startDate,
            to: endDate,
            ...(hideLogins ? { hide_logins: 'true' } : {}),
          },
        });
        allRows.push(...res.records);
        if (allRows.length >= res.total || res.records.length < 100) break;
      }
      const header = ['Date / Time', 'User / Admin', 'Role', 'Action', 'Description'];
      const lines = [
        header.map(csvCell).join(','),
        ...allRows.map((rec) => {
          const admin = rec.actor_id ? adminMap.get(rec.actor_id) : undefined;
          const resolvedRole = rec.actor_role ?? (admin ? admin.role : null);
          const roleText = roleBadgeInfo(resolvedRole)?.label ?? '';
          return [
            formatTimestamp(rec.occurred_at),
            admin?.name || rec.actor_name,
            roleText,
            labelForAction(rec.action),
            rec.description,
          ]
            .map(csvCell)
            .join(',');
        }),
      ];
      const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const today = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `presnt-audit-log-${today}.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  // Historical scans and new management events share one append-only feed.
  const mappedEntries = useMemo(() => {
    return records.map((rec) => {
      const admin = rec.actor_id ? adminMap.get(rec.actor_id) : undefined;
      const adminName = admin?.name || rec.actor_name;
      const resolvedRole = rec.actor_role ?? (admin ? admin.role : null);
      const actionLabel = labelForAction(rec.action);
      const badgeClass = badgeClassForAction(rec.action);

      return {
        id: rec.id,
        timestamp: rec.occurred_at,
        user: {
          id: rec.actor_id,
          name: adminName,
          roleBadge: roleBadgeInfo(resolvedRole),
          initials: getInitials(adminName),
          avatarUrl: admin?.avatar_url,
        },
        action: rec.action,
        actionLabel,
        badgeClass,
        description: rec.description,
      };
    });
  }, [records, adminMap]);

  const uniqueUsers = useMemo(() => Array.from(new Map([
    ...admins.map((admin) => [admin.id, admin.name] as const),
    ...Array.from(knownActors.entries()),
  ]).entries()).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), [admins, knownActors]);

  const filtered = mappedEntries;
  const totalCount = totalServer;
  const pageCount = Math.max(1, Math.ceil(totalServer / pageSize));

  return (
    <section aria-labelledby="audit-log-heading" className="mx-auto w-full max-w-[1120px] pt-1 text-[#24133F]">
      {/* Title & Subtitle */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 id="audit-log-heading" className="text-[26px] font-extrabold leading-tight tracking-tight">
            Audit Log
          </h1>
          <p className="text-xs text-[#756883] mt-0.5">
            Read-only history of scans and management changes
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={loading || isExporting || totalCount === 0}
          onClick={() => void handleExportCsv()}
          leftIcon={isExporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        >
          {isExporting ? 'Exporting…' : 'Export CSV'}
        </Button>
      </div>

      {/* Filter Bar */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {/* Search Input */}
        <label className="flex h-10 min-w-[220px] flex-1 items-center gap-2 rounded-xl border border-[#E5E0EB] bg-white px-3 text-[#756883] transition-all focus-within:border-[#7026B7] focus-within:ring-4 focus-within:ring-purple-100 sm:max-w-[320px]">
          <Search className="h-4 w-4 shrink-0" />
          <span className="sr-only">Search Audit Log</span>
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            placeholder="Search user, action or record"
            className="w-full bg-transparent text-xs text-[#24133F] outline-none placeholder:text-[#A59AAB]"
          />
        </label>

        {/* Calendar Component */}
        <CalendarDatePicker
          startDate={startDate}
          endDate={endDate}
          onChange={(range) => {
            setStartDate(range.startDate);
            setEndDate(range.endDate);
            setPage(1);
          }}
        />

        {/* Action Dropdown Filter */}
        <Dropdown
          value={actionFilter}
          onChange={(val) => {
            setActionFilter(val);
            setPage(1);
          }}
          icon={<Activity className="h-4 w-4 text-[#756883]" />}
          options={[
            { value: 'all', label: 'All Actions' },
            { value: 'attendance.time_in', label: 'Time In Recorded' },
            { value: 'attendance.time_out', label: 'Time Out Recorded' },
            ...knownActions.map((action) => ({ value: action, label: labelForAction(action) })),
          ]}
        />

        {/* User Dropdown Filter */}
        <Dropdown
          value={userFilter}
          onChange={(val) => {
            setUserFilter(val);
            setPage(1);
          }}
          icon={<Users className="h-4 w-4 text-[#756883]" />}
          options={[
            { value: 'all', label: 'All Users' },
            ...uniqueUsers,
          ]}
        />

        {/* Show / Hide Logins Toggle */}
        <button
          type="button"
          onClick={() => {
            setHideLogins((prev) => !prev);
            setPage(1);
          }}
          aria-pressed={hideLogins}
          title={hideLogins ? 'Click to show login entries' : 'Click to hide login entries'}
          className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-all cursor-pointer ${
            hideLogins
              ? 'border-[#7026B7] bg-[#F4EEFB] text-[#7026B7]'
              : 'border-[#E5E0EB] bg-white text-[#756883] hover:border-[#C7B8D9] hover:text-[#24133F]'
          }`}
        >
          {hideLogins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          <span>{hideLogins ? 'Logins Hidden' : 'Logins Visible'}</span>
        </button>
      </div>

      {/* Audit Log Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2.5">
        {error && (
          <div role="alert" className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-700">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="h-4 w-4 shrink-0" />
              {error}
            </span>
            <button type="button" onClick={() => void loadData()} className="underline">
              Retry
            </button>
          </div>
        )}

        <table className="w-full min-w-[640px] text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
              <th scope="col" className="px-3.5 py-3">
                Date / Time
              </th>
              <th scope="col" className="px-3.5 py-3">
                User / Admin
              </th>
              <th scope="col" className="px-3.5 py-3">
                Action
              </th>
              <th scope="col" className="px-3.5 py-3">
                Description
              </th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={4} className="py-12 text-center text-xs text-[#756883]">
                  <div role="status" className="flex flex-col items-center gap-2"><img src={hawi} alt="" className="mx-auto h-24 w-24 object-contain"/><span>Hawi is checking activity…</span></div>
                </td>
              </tr>
            ) : error && filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="py-12 text-center text-xs text-rose-600">
                  Unable to load audit log records.{' '}
                  <button type="button" onClick={() => void loadData()} className="font-bold underline">
                    Retry
                  </button>
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={4} className="p-0">
                  <EmptyState
                    variant={search || startDate || endDate || actionFilter !== 'all' || userFilter !== 'all' || hideLogins ? 'no-search-results' : 'empty-list'}
                    title={search || startDate || endDate || actionFilter !== 'all' || userFilter !== 'all' || hideLogins ? 'No audit log entries found' : 'No audit activity yet'}
                    description={
                      search || startDate || endDate || actionFilter !== 'all' || userFilter !== 'all' || hideLogins
                        ? 'No events match the selected filters, keyword, or date range.'
                        : 'System events, scans, and administrative actions will be logged here.'
                    }
                    action={
                      search || startDate || endDate || actionFilter !== 'all' || userFilter !== 'all' || hideLogins
                        ? {
                            label: 'Reset Filters',
                            variant: 'secondary',
                            onClick: () => {
                              setSearch('');
                              setStartDate('');
                              setEndDate('');
                              setActionFilter('all');
                              setUserFilter('all');
                              setHideLogins(false);
                              setPage(1);
                            },
                          }
                        : undefined
                    }
                  />
                </td>
              </tr>
            ) : (
              filtered.map((entry) => (
                <tr
                  key={entry.id}
                  className="border-b border-[#EEF0F4] last:border-b-0 hover:bg-[#FAF8FC] transition-colors"
                >
                  {/* Date / Time */}
                  <td className="whitespace-nowrap px-3.5 py-3.5 text-[12px] text-[#756883] font-medium">
                    {formatTimestamp(entry.timestamp)}
                  </td>

                  {/* User / Admin */}
                  <td className="px-3.5 py-3.5">
                    <div className="flex items-center gap-2.5">
                      {entry.user.avatarUrl ? (
                        <img src={entry.user.avatarUrl} alt="" className="h-7 w-7 shrink-0 rounded-full object-cover" />
                      ) : (
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F1E9FC] text-[10px] font-extrabold text-[#7026B7]" aria-hidden="true">
                          {entry.user.initials}
                        </span>
                      )}
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        <span className="font-bold text-[13px] text-[#24133F]">
                          {entry.user.name}
                        </span>
                        {entry.user.roleBadge && (
                          <span
                            className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[9.5px] font-bold leading-none ${entry.user.roleBadge.className}`}
                          >
                            {entry.user.roleBadge.label}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Action Pill Badge */}
                  <td className="px-3.5 py-3.5">
                    <span
                      className={`inline-block px-3 py-1 rounded-full text-[11px] font-bold whitespace-nowrap ${entry.badgeClass}`}
                    >
                      {entry.actionLabel}
                    </span>
                  </td>

                  {/* Description */}
                  <td className="px-3.5 py-3.5 text-[12px] text-[#24133F] font-medium">
                    {entry.description}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>

        {/* Pagination Footer */}
        <div className="flex items-center justify-between border-t border-[#EEF0F4] px-3.5 pt-3 text-xs text-[#756883]">
          <span>
            {totalCount.toLocaleString()} log entries · Page {page} of {pageCount}
          </span>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={page >= pageCount || loading}
              onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      </div>
    </section>
  );
}

export default AuditLogPage;
