import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  CheckCircle2,
  ClipboardList,
  FileSpreadsheet,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  AlertCircle,
  X,
} from 'lucide-react';
import { Drawer } from '../../../components/common/Drawer';
import { Button } from '../../../components/common/Button';
import { Checkbox } from '../../../components/common/Checkbox';
import { request } from '../../../services/apiClient';
import { studentService } from '../../students/services/studentService';
import {
  findStudentMatch,
  type MinimalStudentForMatching,
} from '../../students/utils/bulkPhotoValidation';
import { formatStudentName, formatYearLevel } from '../../../utils/formatters';
import { getCourseAbbreviation } from '../../../utils/courseUtils';
import { toast } from '../../../context';

export interface ExcusedDaySession {
  id: string;
  name: string;
  timeWindow: string;
}

export interface ExcusedStudentEntry {
  student_id: string;
  student_number: string;
  student_name: string;
  course: string | null;
  year_level: number | null;
  excuse_reason: string;
  session_ids: string[];
  recorded_at: string;
  recorded_by_name: string | null;
}

export interface ExcusedStudentsDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  eventName: string;
  dayLabel: string;
  sessions: ExcusedDaySession[];
  termId?: string | null;
  onUpdated?: () => void;
}

const REASON_PRESETS = ['Contestant', 'Event Committee', 'Official Business'];

/**
 * Cleans a pasted or spreadsheet line (strips leading numbering like "1. ", bullets "- ", "• ")
 * so names/IDs copied from Messenger, Docs, or Sheets match cleanly.
 */
function cleanListLine(raw: string): string {
  return raw
    .replace(/^[\s•\-*–—]+/, '')
    .replace(/^\d+[.)\]]\s*/, '')
    .trim();
}

export const ExcusedStudentsDrawer: React.FC<ExcusedStudentsDrawerProps> = ({
  isOpen,
  onClose,
  eventName,
  dayLabel,
  sessions,
  termId,
  onUpdated,
}) => {
  const activeSessions = useMemo(
    () => sessions.filter((s) => !s.name.startsWith('[CANCELLED]')),
    [sessions]
  );

  const [selectedSessionIds, setSelectedSessionIds] = useState<string[]>([]);
  const [reason, setReason] = useState('Contestant');
  const [inputMode, setInputMode] = useState<'search' | 'paste'>('search');
  const [pastedText, setPastedText] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [manualSelectedIds, setManualSelectedIds] = useState<string[]>([]);

  const [roster, setRoster] = useState<
    Array<MinimalStudentForMatching & { year_level?: number | null }>
  >([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  const [excusedList, setExcusedList] = useState<ExcusedStudentEntry[]>([]);
  const [loadingExcused, setLoadingExcused] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Initialize selected sessions to all active sessions on open
  useEffect(() => {
    if (!isOpen) return;
    setSelectedSessionIds(activeSessions.map((s) => s.id));
    setPastedText('');
    setSearchQuery('');
    setManualSelectedIds([]);
  }, [isOpen, activeSessions]);

  // Load active student roster for matching & searching
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setLoadingRoster(true);
    studentService
      .getStudents(1, undefined, 'name', 'asc', 500, false, true, termId || undefined)
      .then((res) => {
        if (!active) return;
        setRoster(
          (res.students ?? []).map((s) => ({
            id: s.id,
            student_id: s.student_id,
            name: formatStudentName(s.name),
            course: s.course,
            year_level: s.year_level,
            rfid_uid: s.rfid_uid,
          }))
        );
      })
      .catch(() => {
        if (active) setRoster([]);
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, termId]);

  const loadExcused = async () => {
    if (activeSessions.length === 0) {
      setExcusedList([]);
      return;
    }
    setLoadingExcused(true);
    try {
      const idsParam = activeSessions.map((s) => s.id).join(',');
      const res = await request.get<{ excused: ExcusedStudentEntry[] }>(
        `/attendance/excused?sessionIds=${encodeURIComponent(idsParam)}`
      );
      setExcusedList(res.excused ?? []);
    } catch {
      setExcusedList([]);
    } finally {
      setLoadingExcused(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      void loadExcused();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeSessions.map((s) => s.id).join(',')]);

  const { studentIdMap, rfidMap } = useMemo(() => {
    const idMap = new Map<string, MinimalStudentForMatching>();
    const rMap = new Map<string, MinimalStudentForMatching>();
    for (const s of roster) {
      if (s.student_id) idMap.set(s.student_id.trim().toLowerCase(), s);
      if (s.rfid_uid) rMap.set(s.rfid_uid.trim().toLowerCase(), s);
    }
    return { studentIdMap: idMap, rfidMap: rMap };
  }, [roster]);

  // Parse pasted lines & match against roster using fuzzy name + Student ID matcher
  const parsedPaste = useMemo(() => {
    const lines = pastedText
      .split(/\r?\n/)
      .map(cleanListLine)
      .filter(Boolean);

    const matchedMap = new Map<string, MinimalStudentForMatching>();
    const unmatched: string[] = [];

    for (const line of lines) {
      const match = findStudentMatch(line, studentIdMap, rfidMap, roster);
      if (match) {
        matchedMap.set(match.id, match);
      } else {
        unmatched.push(line);
      }
    }

    return {
      matched: Array.from(matchedMap.values()),
      unmatched,
    };
  }, [pastedText, studentIdMap, rfidMap, roster]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = q
      ? roster.filter(
          (s) =>
            (s.name || '').toLowerCase().includes(q) ||
            (s.student_id || '').toLowerCase().includes(q) ||
            (s.course || '').toLowerCase().includes(q)
        )
      : roster;
    return list.slice(0, 40);
  }, [roster, searchQuery]);

  const targetStudentIds = useMemo(() => {
    const set = new Set<string>(manualSelectedIds);
    for (const s of parsedPaste.matched) {
      set.add(s.id);
    }
    return Array.from(set);
  }, [manualSelectedIds, parsedPaste.matched]);

  const handleUploadListFile = async (file: File) => {
    try {
      const ext = file.name.split('.').pop()?.toLowerCase();
      if (ext === 'txt' || ext === 'csv') {
        const text = await file.text();
        const lines = text
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        setPastedText((prev) => (prev ? `${prev}\n${lines.join('\n')}` : lines.join('\n')));
        return;
      }

      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json<any[]>(sheet, { header: 1, defval: '' });
      const extracted: string[] = [];

      for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const cells = row
          .map((c) => String(c ?? '').trim())
          .filter(Boolean);
        if (cells.length === 0) continue;
        // Skip obvious header rows
        const joined = cells.join(' ').toLowerCase();
        if (/^(no\.?|#|student\s*id|id\s*number|name|full\s*name|course|year)/.test(joined)) {
          continue;
        }
        // Prefer Student ID cell if present, otherwise longest text cell (student name)
        const idCell = cells.find((c) => /^\d{2,4}[-]?\d{3,6}$/.test(c));
        const nameCell = cells
          .filter((c) => /[a-zA-Z]{2,}/.test(c) && !/^(bsit|bscs|bsis|bscpe|bsece|\d+)$/i.test(c))
          .sort((a, b) => b.length - a.length)[0];
        if (idCell) extracted.push(idCell);
        else if (nameCell) extracted.push(nameCell);
      }

      if (extracted.length === 0) {
        toast.info('No student names or IDs found in that file.');
        return;
      }
      setPastedText((prev) => (prev ? `${prev}\n${extracted.join('\n')}` : extracted.join('\n')));
      toast.success(`Loaded ${extracted.length} entries from ${file.name}`);
    } catch {
      toast.error('Could not read that file. Try .xlsx, .csv, or paste the list directly.');
    }
  };

  const handleSaveExcused = async () => {
    if (selectedSessionIds.length === 0) {
      toast.error('Select at least one session.');
      return;
    }
    if (targetStudentIds.length === 0) {
      toast.error('Select or paste at least one matched student.');
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      toast.error('Enter a reason for excusing these students.');
      return;
    }

    setSaving(true);
    try {
      const res = await request.post<{
        excused_students_count: number;
        records_created: number;
      }>('/attendance/excused', {
        session_ids: selectedSessionIds,
        student_ids: targetStudentIds,
        reason: cleanReason,
      });
      toast.success(
        `Marked ${res.excused_students_count} student${res.excused_students_count === 1 ? '' : 's'} as Excused (Present).`
      );
      setPastedText('');
      setManualSelectedIds([]);
      await loadExcused();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to save excused students.');
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveExcused = async (entry: ExcusedStudentEntry) => {
    setRemovingId(entry.student_id);
    try {
      await request.delete('/attendance/excused', {
        data: {
          session_ids: entry.session_ids,
          student_ids: [entry.student_id],
        },
      });
      toast.success(`Removed excuse for ${formatStudentName(entry.student_name)}.`);
      await loadExcused();
      onUpdated?.();
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || 'Failed to remove excuse.');
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={`Excused Students · ${dayLabel}`}
      description={`${eventName} — Excused students are automatically marked Present for selected sessions.`}
      maxWidth="lg"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[#756883]">
            {targetStudentIds.length} student{targetStudentIds.length === 1 ? '' : 's'} ready to excuse
          </span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={saving}>
              Close
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => void handleSaveExcused()}
              disabled={saving || targetStudentIds.length === 0 || selectedSessionIds.length === 0 || !reason.trim()}
            >
              {saving ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Saving…
                </span>
              ) : (
                `Mark ${targetStudentIds.length || ''} Excused`
              )}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-5">
        {/* 1. Target Sessions for this Day */}
        <div className="rounded-2xl border border-[#E5E0EB] bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#24133F]">Sessions covered</span>
            <button
              type="button"
              onClick={() =>
                setSelectedSessionIds(
                  selectedSessionIds.length === activeSessions.length
                    ? []
                    : activeSessions.map((s) => s.id)
                )
              }
              className="text-[11px] font-bold text-[#7026B7] hover:underline cursor-pointer"
            >
              {selectedSessionIds.length === activeSessions.length ? 'Unselect all' : 'Select whole day'}
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            {activeSessions.map((sess) => {
              const checked = selectedSessionIds.includes(sess.id);
              return (
                <Checkbox
                  key={sess.id}
                  checked={checked}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedSessionIds((prev) => [...prev, sess.id]);
                    } else {
                      setSelectedSessionIds((prev) => prev.filter((id) => id !== sess.id));
                    }
                  }}
                  label={sess.name}
                  className="font-semibold"
                />
              );
            })}
          </div>
        </div>

        {/* 2. Reason + Quick Presets */}
        <div className="space-y-2">
          <label className="block text-xs font-bold text-[#24133F]">
            Excuse Reason
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Sidlak Contestant, Event Committee"
            maxLength={160}
            className="w-full rounded-xl border border-[#E5E0EB] bg-white px-3.5 py-2.5 text-xs font-semibold text-[#24133F] placeholder:text-[#A59AAB] focus:border-[#7026B7] focus:outline-none"
          />
          <div className="flex flex-wrap gap-1.5">
            {REASON_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setReason(preset)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                  reason === preset
                    ? 'bg-[#7026B7] text-white'
                    : 'bg-[#F4EFFB] text-[#7026B7] hover:bg-purple-100'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 3. Add Students: Paste / Import List OR Search & Select */}
        <div className="rounded-2xl border border-[#E5E0EB] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#F1EEF4] bg-[#FAF8FC] px-3 py-2">
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setInputMode('search')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  inputMode === 'search'
                    ? 'bg-[#7026B7] text-white'
                    : 'text-[#756883] hover:bg-purple-50'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
                Search Roster
                {manualSelectedIds.length > 0 && ` (${manualSelectedIds.length})`}
              </button>
              <button
                type="button"
                onClick={() => setInputMode('paste')}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  inputMode === 'paste'
                    ? 'bg-[#7026B7] text-white'
                    : 'text-[#756883] hover:bg-purple-50'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                Paste / Upload List
              </button>
            </div>

            {inputMode === 'paste' && (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5E0EB] bg-white px-2.5 py-1 text-[11px] font-bold text-[#7026B7] hover:bg-purple-50 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel / CSV
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv,.txt"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleUploadListFile(f);
                    e.target.value = '';
                  }}
                />
              </>
            )}
          </div>

          <div className="p-3.5 space-y-3">
            {inputMode === 'paste' ? (
              <>
                <textarea
                  rows={5}
                  value={pastedText}
                  onChange={(e) => setPastedText(e.target.value)}
                  placeholder={'Paste student names or IDs (one per line), e.g.\nCorpuz, Hannah Mitz B.\n25-1803\nJuan Dela Cruz'}
                  className="w-full rounded-xl border border-[#E5E0EB] bg-[#FAF8FC] px-3 py-2.5 text-xs text-[#24133F] placeholder:text-[#A59AAB] focus:border-[#7026B7] focus:bg-white focus:outline-none resize-y"
                />

                {loadingRoster && (
                  <p className="text-[11px] text-[#756883] flex items-center gap-1.5">
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading student roster for matching…
                  </p>
                )}

                {pastedText.trim() && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-3 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1 text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Matched: {parsedPaste.matched.length}
                      </span>
                      {parsedPaste.unmatched.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-rose-600">
                          <AlertCircle className="h-3.5 w-3.5" />
                          Unmatched: {parsedPaste.unmatched.length}
                        </span>
                      )}
                    </div>

                    {parsedPaste.matched.length > 0 && (
                      <div className="max-h-28 overflow-y-auto flex flex-wrap gap-1.5">
                        {parsedPaste.matched.map((s) => (
                          <span
                            key={s.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-semibold text-emerald-800"
                          >
                            {s.name}
                            <span className="font-mono text-[10px] text-emerald-600">
                              ({s.student_id})
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {parsedPaste.unmatched.length > 0 && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-[11px] text-rose-700 space-y-1">
                        <p className="font-bold">Could not match:</p>
                        <p className="text-rose-600">{parsedPaste.unmatched.join(', ')}</p>
                      </div>
                    )}
                  </div>
                )}
              </>
            ) : (
              <>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#A59AAB]" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search student by name or ID..."
                    className="w-full rounded-xl border border-[#E5E0EB] bg-[#FAF8FC] pl-8 pr-8 py-2 text-xs text-[#24133F] placeholder:text-[#A59AAB] focus:border-[#7026B7] focus:bg-white focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A59AAB] hover:text-[#24133F]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="max-h-48 overflow-y-auto divide-y divide-[#F6F3FA] rounded-xl border border-[#F1EEF4]">
                  {loadingRoster ? (
                    <div className="py-6 text-center text-xs text-[#756883]">Loading students…</div>
                  ) : filteredRoster.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[#756883]">No students found.</div>
                  ) : (
                    filteredRoster.map((st) => {
                      const checked = manualSelectedIds.includes(st.id);
                      return (
                        <div
                          key={st.id}
                          onClick={() =>
                            setManualSelectedIds((prev) =>
                              checked ? prev.filter((id) => id !== st.id) : [...prev, st.id]
                            )
                          }
                          className="flex items-center justify-between gap-3 px-3 py-2 text-xs hover:bg-[#FAF6FE] cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Checkbox
                              checked={checked}
                              onChange={() => {}}
                              aria-label={`Select ${st.name}`}
                            />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#24133F] truncate">{st.name}</p>
                              <p className="text-[11px] text-[#8E7E9F]">
                                {getCourseAbbreviation(st.course || '')} · {formatYearLevel(st.year_level)}
                              </p>
                            </div>
                          </div>
                          <span className="font-mono text-[11px] text-[#A59AAB] shrink-0">
                            {st.student_id}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* 4. Currently Excused Students for this Day */}
        <div className="rounded-2xl border border-[#E5E0EB] bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#F1EEF4] bg-[#FAF8FC] px-4 py-2.5">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#24133F]">
              <ShieldCheck className="h-4 w-4 text-[#7026B7]" />
              Excused for {dayLabel} ({excusedList.length})
            </span>
          </div>

          {loadingExcused ? (
            <div className="py-6 text-center text-xs text-[#756883]">Loading excused list…</div>
          ) : excusedList.length === 0 ? (
            <div className="py-6 text-center text-xs text-[#756883]">
              No excused students for this day yet.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto divide-y divide-[#F6F3FA]">
              {excusedList.map((entry) => (
                <div
                  key={entry.student_id}
                  className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-[#24133F] truncate">
                      {formatStudentName(entry.student_name)}
                      <span className="ml-1.5 font-mono text-[11px] font-normal text-[#A59AAB]">
                        {entry.student_number}
                      </span>
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-purple-50 border border-purple-200 px-1.5 py-0.5 text-[10px] font-bold text-[#7026B7]">
                        {entry.excuse_reason}
                      </span>
                      <span className="text-[11px] text-[#8E7E9F]">
                        {entry.session_ids.length}/{activeSessions.length} session
                        {activeSessions.length === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleRemoveExcused(entry)}
                    disabled={removingId === entry.student_id}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-40 shrink-0"
                    title="Remove excuse"
                  >
                    {removingId === entry.student_id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    Remove
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};

export default ExcusedStudentsDrawer;
