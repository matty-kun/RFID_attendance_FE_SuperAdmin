import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { Dropdown } from '../../../components/common/Dropdown';
import { Checkbox } from '../../../components/common/Checkbox';
import { request } from '../../../services/apiClient';
import { toast } from '../../../context';
import type { EventRecord, SessionRecord } from '../../../types';

export interface ExcuseTargetStudent {
  id: string;
  name: string;
  student_id: string;
}

export interface ExcuseStudentsModalProps {
  isOpen: boolean;
  onClose: () => void;
  students: ExcuseTargetStudent[];
  onSuccess?: () => void;
}

interface DayGroup {
  date: string;
  dayLabel: string;
  sessions: SessionRecord[];
}

// Module-level cache so opening Mark Excused is instant (stale-while-revalidate)
const CACHE_TTL_MS = 120_000;
let cachedEvents: { data: EventRecord[]; ts: number } | null = null;
const cachedSessionsByEvent = new Map<string, { data: SessionRecord[]; ts: number }>();

function pickPreferredEventId(list: EventRecord[]): string {
  if (list.length === 0) return '';
  const today = new Date().toISOString().slice(0, 10);
  const preferred =
    list.find((e: any) => e.is_active) ||
    list.find((e) => e.end_date >= today) ||
    list[0];
  return preferred.id;
}

function formatDateShort(dateStr: string): string {
  if (!dateStr) return '';
  const d = new Date(`${dateStr.slice(0, 10)}T00:00:00+08:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' });
}

export const ExcuseStudentsModal: React.FC<ExcuseStudentsModalProps> = ({
  isOpen,
  onClose,
  students,
  onSuccess,
}) => {
  const [events, setEvents] = useState<EventRecord[]>(() => cachedEvents?.data ?? []);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState(() =>
    cachedEvents ? pickPreferredEventId(cachedEvents.data) : ''
  );

  const [sessions, setSessions] = useState<SessionRecord[]>(() => {
    const initEventId = cachedEvents ? pickPreferredEventId(cachedEvents.data) : '';
    return (initEventId && cachedSessionsByEvent.get(initEventId)?.data) || [];
  });
  const [loadingSessions, setLoadingSessions] = useState(false);
  const [selectedDate, setSelectedDate] = useState('');
  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  // For single-student mode: check if this student is already excused on the selected day
  const [existingExcuse, setExistingExcuse] = useState<{
    excuse_reason: string;
    session_ids: string[];
  } | null>(null);

  const isSingle = students.length === 1;
  const singleStudent = isSingle ? students[0] : null;

  // Load events on open (instant from cache, silent background refresh if stale)
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const now = Date.now();

    if (cachedEvents && cachedEvents.data.length > 0) {
      setEvents(cachedEvents.data);
      const preferredId = pickPreferredEventId(cachedEvents.data);
      setSelectedEventId((prev) => prev || preferredId);
      setLoadingEvents(false);
      if (now - cachedEvents.ts < CACHE_TTL_MS) {
        return () => {
          active = false;
        };
      }
    } else {
      setLoadingEvents(true);
    }

    request
      .get<EventRecord[] | { events?: EventRecord[] }>('/events')
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res?.events ?? [];
        cachedEvents = { data: list, ts: Date.now() };
        setEvents(list);
        if (list.length > 0) {
          const preferredId = pickPreferredEventId(list);
          setSelectedEventId((prev) => (prev && list.some((e) => e.id === prev) ? prev : preferredId));
        } else {
          setSelectedEventId('');
        }
      })
      .catch(() => {
        if (active && !cachedEvents) setEvents([]);
      })
      .finally(() => {
        if (active) setLoadingEvents(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Load sessions for selected event (instant from cache, silent background refresh if stale)
  useEffect(() => {
    if (!isOpen || !selectedEventId) {
      if (!selectedEventId) setSessions([]);
      return;
    }
    let active = true;
    const now = Date.now();
    const cached = cachedSessionsByEvent.get(selectedEventId);

    if (cached) {
      setSessions(cached.data);
      setLoadingSessions(false);
      if (now - cached.ts < CACHE_TTL_MS) {
        return () => {
          active = false;
        };
      }
    } else {
      setLoadingSessions(true);
    }

    request
      .get<SessionRecord[] | { sessions?: SessionRecord[] }>(`/events/${selectedEventId}/sessions`)
      .then((res) => {
        if (!active) return;
        const list = (Array.isArray(res) ? res : res?.sessions ?? []).filter(
          (s) => !s.name.startsWith('[CANCELLED]')
        );
        cachedSessionsByEvent.set(selectedEventId, { data: list, ts: Date.now() });
        setSessions(list);
      })
      .catch(() => {
        if (active && !cached) setSessions([]);
      })
      .finally(() => {
        if (active) setLoadingSessions(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, selectedEventId]);

  // Group sessions by date into Day 1, Day 2, ...
  const dayGroups = useMemo<DayGroup[]>(() => {
    const map = new Map<string, SessionRecord[]>();
    for (const s of sessions) {
      const dateKey = String(s.date || '').slice(0, 10);
      if (!dateKey) continue;
      const arr = map.get(dateKey) ?? [];
      arr.push(s);
      map.set(dateKey, arr);
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, daySessions], idx) => ({
        date,
        dayLabel: `Day ${idx + 1} · ${formatDateShort(date)}`,
        sessions: daySessions.sort((a, b) =>
          (a.time_in_start || '').localeCompare(b.time_in_start || '')
        ),
      }));
  }, [sessions]);

  // Auto-select first day (or today if present) when dayGroups change
  useEffect(() => {
    if (dayGroups.length === 0) {
      setSelectedDate('');
      setSelectedSessionIds([]);
      return;
    }
    const todayYmd = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
    const match = dayGroups.find((d) => d.date === todayYmd) ?? dayGroups[0];
    setSelectedDate(match.date);
    setSelectedSessionIds(match.sessions.map((s) => s.id));
  }, [dayGroups]);

  const currentDay = useMemo(
    () => dayGroups.find((d) => d.date === selectedDate) ?? null,
    [dayGroups, selectedDate]
  );

  // When switching day, select all sessions for that day by default
  const handleSelectDay = (date: string) => {
    setSelectedDate(date);
    const day = dayGroups.find((d) => d.date === date);
    setSelectedSessionIds(day ? day.sessions.map((s) => s.id) : []);
  };

  // Check existing excuse for single student on current day
  useEffect(() => {
    if (!isOpen || !singleStudent || !currentDay || currentDay.sessions.length === 0) {
      setExistingExcuse(null);
      return;
    }
    let active = true;
    const ids = currentDay.sessions.map((s) => s.id).join(',');
    request
      .get<{ excused: Array<{ student_id: string; excuse_reason: string; session_ids: string[] }> }>(
        `/attendance/excused?sessionIds=${encodeURIComponent(ids)}`
      )
      .then((res) => {
        if (!active) return;
        const found = (res.excused ?? []).find((e) => e.student_id === singleStudent.id);
        setExistingExcuse(
          found ? { excuse_reason: found.excuse_reason, session_ids: found.session_ids } : null
        );
      })
      .catch(() => {
        if (active) setExistingExcuse(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, singleStudent, currentDay]);

  const handleConfirm = async () => {
    if (selectedSessionIds.length === 0 || students.length === 0) return;
    setSaving(true);
    try {
      const res = await request.post<{ excused_students_count: number }>('/attendance/excused', {
        session_ids: selectedSessionIds,
        student_ids: students.map((s) => s.id),
        reason: 'Excused',
      });
      toast.success(
        isSingle
          ? `${singleStudent?.name} marked Excused (Present) for ${currentDay?.dayLabel || 'selected day'}.`
          : `Marked ${res.excused_students_count} students as Excused (Present).`
      );
      onSuccess?.();
      onClose();
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to mark student as excused.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveExisting = async () => {
    if (!singleStudent || !existingExcuse) return;
    setRemoving(true);
    try {
      await request.delete('/attendance/excused', {
        data: {
          session_ids: existingExcuse.session_ids,
          student_ids: [singleStudent.id],
        },
      });
      toast.success(`Removed excuse for ${singleStudent.name}.`);
      setExistingExcuse(null);
      onSuccess?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to remove excuse.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={saving ? () => {} : onClose}
      title={isSingle ? `Mark Excused · ${singleStudent?.name}` : `Mark ${students.length} Students Excused`}
      maxWidth="md"
    >
      <div className="space-y-4 pt-1">
        {/* 1. Event Selector */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-[#24133F]">Event</label>
          {loadingEvents ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E5E0EB] bg-[#FAF8FC] px-3 py-2.5 text-xs text-[#756883]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading events…
            </div>
          ) : events.length === 0 ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
              No events found yet. Create an event with sessions first.
            </div>
          ) : (
            <Dropdown
              value={selectedEventId}
              onChange={setSelectedEventId}
              icon={<Calendar className="h-4 w-4" />}
              className="w-full"
              buttonClassName="w-full justify-between"
              options={events.map((ev) => ({
                value: ev.id,
                label: ev.name,
              }))}
            />
          )}
        </div>

        {/* 2. Event Day & Sessions */}
        {selectedEventId && (
          <div className="space-y-2">
            <label className="block text-xs font-bold text-[#24133F]">Event Day &amp; Sessions</label>
            {loadingSessions ? (
              <div className="flex items-center gap-2 text-xs text-[#756883]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading schedule…
              </div>
            ) : dayGroups.length === 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                This event has no sessions configured yet.
              </div>
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  {dayGroups.map((day) => (
                    <button
                      key={day.date}
                      type="button"
                      onClick={() => handleSelectDay(day.date)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                        selectedDate === day.date
                          ? 'bg-[#7026B7] text-white'
                          : 'border border-[#E5E0EB] bg-white text-[#756883] hover:bg-purple-50 hover:text-[#24133F]'
                      }`}
                    >
                      {day.dayLabel}
                    </button>
                  ))}
                </div>

                {currentDay && (
                  <div className="rounded-xl border border-[#E5E0EB] bg-[#FAF8FC] p-3 flex flex-wrap gap-3">
                    {currentDay.sessions.map((sess) => {
                      const checked = selectedSessionIds.includes(sess.id);
                      return (
                        <Checkbox
                          key={sess.id}
                          checked={checked}
                          onChange={(e) =>
                            setSelectedSessionIds((prev) =>
                              e.target.checked
                                ? [...prev, sess.id]
                                : prev.filter((id) => id !== sess.id)
                            )
                          }
                          label={sess.name}
                          className="font-semibold"
                        />
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Existing Excuse Banner (Single Student) */}
        {existingExcuse && singleStudent && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2.5 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-emerald-900">Already excused on this day</p>
                <p className="text-[11px] text-emerald-700 truncate">
                  {existingExcuse.session_ids.length} session
                  {existingExcuse.session_ids.length === 1 ? '' : 's'} covered
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRemoveExisting()}
              disabled={removing}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer shrink-0 disabled:opacity-40"
            >
              {removing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
              Remove
            </button>
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F1EEF4]">
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleConfirm()}
            disabled={saving || selectedSessionIds.length === 0 || students.length === 0}
            leftIcon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
          >
            {saving ? 'Saving…' : existingExcuse ? 'Update Excuse' : 'Mark Excused'}
          </Button>
        </div>
      </div>
    </Modal>
  );
};

export default ExcuseStudentsModal;
