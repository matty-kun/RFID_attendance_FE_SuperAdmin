import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Drawer } from '../../../components/common/Drawer';
import { Button } from '../../../components/common/Button';
import { Dropdown } from '../../../components/common/Dropdown';
import { Modal } from '../../../components/common/Modal';
import { ImageCropModal } from '../../../components/common/ImageCropModal';
import { EmptyState } from '../../../components/common/EmptyState';
import { LoadingState } from '../../../components/common/LoadingState';
import { toast } from '../../../context';
import {
  Copy,
  Check,
  CheckCircle2,
  ChevronDown,
  Unlink,
  X,
  Clock,
  Calendar,
  User,
  Pencil,
  Archive,
  ArchiveRestore,
  ShieldCheck,
  UserCheck,
  UserMinus,
  CreditCard,
  Radio,
  Loader2,
  Camera,
  Crop,
  Zap,
  Trash2,
  KeyRound,
  Plus,
  Search,
} from 'lucide-react';
import { ResetPasswordModal } from '../../../components/common/ResetPasswordModal';
import { DeleteStudentConfirmationModal } from './DeleteStudentConfirmationModal';
import { ExcuseStudentsModal } from './ExcuseStudentsModal';
import { studentService } from '../services/studentService';
import hawiWavingImg from '../../../assets/illustrations/Hawi Waving.png';
import hawiBoxImg from '../../../assets/illustrations/Hawi Box.png';
import type { StudentRecord } from '../models';
import type { SessionRecord } from '../../../types';
import { formatYearLevel } from '../../../utils/formatters';
import { request } from '../../../services/apiClient';
import { adminService } from '../../../services/adminService';
import { toStudentScan, type RecordedScan, type StudentScanItem } from './studentScan';
import {
  getAllKnownCourses,
  saveCustomCourse,
  getCourseAbbreviation,
  areCoursesEqual,
  normalizeCourse,
} from '../../../utils/courseUtils';

export interface StudentProfileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  student: StudentRecord | null;
  onUnlinkCard: (studentId: string, reason?: 'lost' | 'returned') => void;
  onQuickPair: (studentId: string, cardUid: string, cardNumber?: string) => Promise<{ success: boolean; message: string }> | any;
  onOpenRapidScan: () => void;
  onUpdateStudent?: (studentId: string, payload: { name: string; course: string; year_level: number }) => Promise<any>;
  onResetPassword?: (studentId: string, password: string) => Promise<boolean | void>;
  isArchived?: boolean;
  onArchiveStudent?: (studentId: string) => Promise<boolean>;
  onRestoreStudent?: (studentId: string) => void;
  onUploadAvatar?: (studentId: string, imageBase64: string) => Promise<string>;
  onRemoveAvatar?: (studentId: string) => Promise<void>;
  onDeleteStudent?: (studentId: string) => Promise<boolean>;
  onAdminRoleChanged?: () => void;
  availableCourses?: string[];
  initialEventId?: string;
}

const YEAR_OPTIONS = [
  { value: 1, label: '1st Year' },
  { value: 2, label: '2nd Year' },
  { value: 3, label: '3rd Year' },
  { value: 4, label: '4th Year' },
  { value: 5, label: '5th Year' },
];

export const StudentProfileDrawer: React.FC<StudentProfileDrawerProps> = ({
  isOpen,
  onClose,
  student,
  onUnlinkCard,
  onQuickPair,
  onOpenRapidScan,
  onUpdateStudent,
  isArchived = false,
  onArchiveStudent,
  onRestoreStudent,
  onUploadAvatar,
  onRemoveAvatar,
  onDeleteStudent,
  onResetPassword,
  onAdminRoleChanged,
  availableCourses = [],
  initialEventId,
}) => {
  const [selectedEventId, setSelectedEventId] = useState<string>(initialEventId || 'all');
  const [filterType, setFilterType] = useState<'all' | 'time_in' | 'time_out'>('all');
  const [copiedUid, setCopiedUid] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);
  const [isArchiveConfirmOpen, setIsArchiveConfirmOpen] = useState(false);
  const [isArchiving, setIsArchiving] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isExcuseModalOpen, setIsExcuseModalOpen] = useState(false);
  const [isAdminRoleModalOpen, setIsAdminRoleModalOpen] = useState(false);
  const [isUpdatingAdminRole, setIsUpdatingAdminRole] = useState(false);
  const [isResetPasswordOpen, setIsResetPasswordOpen] = useState(false);

  // Photo Upload & Centering/Crop State
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [rawImageForCrop, setRawImageForCrop] = useState<string | null>(null);
  const [isCropModalOpen, setIsCropModalOpen] = useState(false);

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !currentStudent) return;

    const isImage = file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (!isImage) {
      toast.error('Invalid file format. Please upload an image file (PNG, JPG, or WEBP).');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size exceeds 10MB limit.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result as string;
      if (!base64) return;

      const testImg = new Image();
      testImg.onload = () => {
        setRawImageForCrop(base64);
        setIsCropModalOpen(true);
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      testImg.onerror = () => {
        toast.error('The selected file is not a valid image.');
        if (fileInputRef.current) fileInputRef.current.value = '';
      };
      testImg.src = base64;
    };
    reader.onerror = () => {
      toast.error('Failed to read the selected file.');
      if (fileInputRef.current) fileInputRef.current.value = '';
    };
    reader.readAsDataURL(file);
  };

  const [isLoadingExistingForCrop, setIsLoadingExistingForCrop] = useState(false);

  const handleRecropExistingPhoto = async () => {
    if (!currentStudent?.avatar_url || isUploadingPhoto || isLoadingExistingForCrop || isArchived) return;
    setIsLoadingExistingForCrop(true);
    try {
      const response = await fetch(currentStudent.avatar_url, { mode: 'cors' });
      if (!response.ok) throw new Error('Could not load current photo.');
      const blob = await response.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Failed to read image data.'));
        };
        reader.onerror = () => reject(new Error('Failed to read image data.'));
        reader.readAsDataURL(blob);
      });
      setRawImageForCrop(dataUrl);
      setIsCropModalOpen(true);
    } catch {
      toast.error('Could not open photo for cropping. Try uploading a new photo.');
    } finally {
      setIsLoadingExistingForCrop(false);
    }
  };

  const handleConfirmCrop = async (croppedBase64: string) => {
    if (!onUploadAvatar || !currentStudent) return;
    setIsUploadingPhoto(true);
    try {
      const newUrl = await onUploadAvatar(currentStudent.id, croppedBase64);
      setLocalStudent((prev) => (prev ? { ...prev, avatar_url: newUrl } : prev));
      activeStudentRef.current = {
        ...currentStudent,
        avatar_url: newUrl,
      };
      setIsCropModalOpen(false);
      setRawImageForCrop(null);
    } catch {
      // error toast handled by viewmodel
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!onRemoveAvatar || !currentStudent || isUploadingPhoto) return;
    setIsUploadingPhoto(true);
    try {
      await onRemoveAvatar(currentStudent.id);
      activeStudentRef.current = { ...currentStudent, avatar_url: null };
    } catch { /* The viewmodel shows the error toast. */ }
    finally { setIsUploadingPhoto(false); }
  };

  // Click to edit printed card number
  const [isEditingCardNum, setIsEditingCardNum] = useState(false);
  const [editCardNumInput, setEditCardNumInput] = useState('');
  const [isSavingCardNum, setIsSavingCardNum] = useState(false);
  const [isTogglingClaim, setIsTogglingClaim] = useState(false);

  const handleToggleStudentCardClaim = async () => {
    if (!currentStudent?.rfid_uid || isTogglingClaim) return;
    setIsTogglingClaim(true);
    try {
      let cardId = currentStudent.card_id ?? null;
      if (!cardId) {
        const lookup = await request.get<{ card: { id: string; claimed_at?: string | null } | null }>(
          `/cards/lookup/${encodeURIComponent(currentStudent.rfid_uid)}`
        );
        cardId = lookup?.card?.id ?? null;
      }
      if (!cardId) {
        toast.error('Card record not found in inventory.');
        return;
      }
      const nextClaimed = !currentStudent.card_claimed_at;
      const res = await request.patch<{ claimed: boolean; claimed_at: string | null }>(
        `/cards/${cardId}/claim`,
        { claimed: nextClaimed }
      );
      setLocalStudent((prev) =>
        prev ? { ...prev, card_id: cardId, card_claimed_at: res.claimed_at } : null
      );
      toast.success(
        nextClaimed
          ? `Marked ${currentStudent.card_number || 'RFID card'} as claimed by student!`
          : 'Marked RFID card as unclaimed.'
      );
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || err?.message || 'Failed to update claim status.');
    } finally {
      setIsTogglingClaim(false);
    }
  };

  const handleSaveStudentCardNumber = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = editCardNumInput.trim().toUpperCase();
    if (!clean || !currentStudent?.rfid_uid) return;
    setIsSavingCardNum(true);
    try {
      const lookup = await request.get<{ card: { id: string; card_number: string } | null }>(
        `/cards/lookup/${encodeURIComponent(currentStudent.rfid_uid)}`
      );
      if (lookup?.card?.id) {
        await request.patch(`/cards/${lookup.card.id}`, { card_number: clean });
        setLocalStudent((prev) => (prev ? { ...prev, card_number: clean } : null));
        setIsEditingCardNum(false);
        toast.success(`Printed card number updated to ${clean}!`);
      } else {
        toast.error('Card record not found in inventory.');
      }
    } catch (err: any) {
      toast.error(err?.response?.data?.error?.message || err?.message || 'Failed to update card number.');
    } finally {
      setIsSavingCardNum(false);
    }
  };

  // Inline RFID Card Scanning & Pairing with Auto-Enter
  const [isScanningCard, setIsScanningCard] = useState(false);
  const [inlineCardUid, setInlineCardUid] = useState('');
  const [inlineCardNumber, setInlineCardNumber] = useState('');
  const [isPairingCard, setIsPairingCard] = useState(false);
  const cardInputRef = useRef<HTMLInputElement>(null);
  const autoSubmitTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const submitCardUid = async (uidToSubmit: string, cardNumberToSubmit?: string) => {
    const cleanUid = uidToSubmit.trim().toUpperCase();
    const cleanCardNum = (cardNumberToSubmit ?? inlineCardNumber).trim().toUpperCase();
    if (!cleanUid || !currentStudent || isPairingCard) return;

    if (autoSubmitTimeoutRef.current) {
      clearTimeout(autoSubmitTimeoutRef.current);
      autoSubmitTimeoutRef.current = null;
    }

    setIsPairingCard(true);
    try {
      const res = await onQuickPair(currentStudent.id, cleanUid, cleanCardNum || undefined);
      if (res?.success) {
        setLocalStudent((prev) => prev ? { ...prev, rfid_uid: cleanUid, card_number: cleanCardNum || prev.card_number } : prev);
        activeStudentRef.current = {
          ...currentStudent,
          rfid_uid: cleanUid,
          card_number: cleanCardNum || (currentStudent as any).card_number,
        };
        setIsScanningCard(false);
        setInlineCardUid('');
        setInlineCardNumber('');
      } else {
        // Clear input so user can instantly tap next card without manual deletion
        setInlineCardUid('');
        setTimeout(() => cardInputRef.current?.focus(), 50);
      }
    } catch {
      setInlineCardUid('');
      setTimeout(() => cardInputRef.current?.focus(), 50);
    } finally {
      setIsPairingCard(false);
    }
  };

  const handleInlineCardSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (autoSubmitTimeoutRef.current) {
      clearTimeout(autoSubmitTimeoutRef.current);
      autoSubmitTimeoutRef.current = null;
    }
    await submitCardUid(inlineCardUid, inlineCardNumber);
  };

  const handleCardInputChange = (val: string) => {
    setInlineCardUid(val);
    if (autoSubmitTimeoutRef.current) {
      clearTimeout(autoSubmitTimeoutRef.current);
    }
    const clean = val.trim();
    // Auto-enter: automatically submit when reader finishes burst input (250ms debounce)
    if (clean.length >= 8 && /^\d+$/.test(clean)) {
      autoSubmitTimeoutRef.current = setTimeout(() => {
        void submitCardUid(clean);
      }, 250);
    }
  };

  // Cache student reference so the drawer can animate out smoothly when closing
  const activeStudentRef = useRef<StudentRecord | null>(student);
  if (student) {
    activeStudentRef.current = student;
  }
  const [localStudent, setLocalStudent] = useState<StudentRecord | null>(student);
  useEffect(() => {
    setLocalStudent(student);
  }, [student]);

  const currentStudent = localStudent || student || activeStudentRef.current;

  // Seamless Inline Name Editing
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameVal, setNameVal] = useState('');
  const [isSavingName, setIsSavingName] = useState(false);

  // Floating Dropdowns for Course & Year
  const [isCourseMenuOpen, setIsCourseMenuOpen] = useState(false);
  const [isYearMenuOpen, setIsYearMenuOpen] = useState(false);
  const [courseSearch, setCourseSearch] = useState('');
  const courseSearchInputRef = useRef<HTMLInputElement>(null);

  const courseDropdownRef = useRef<HTMLDivElement>(null);
  const yearDropdownRef = useRef<HTMLDivElement>(null);

  const allDrawerCourses = useMemo(() => {
    const list = [
      ...(currentStudent?.course ? [currentStudent.course] : []),
      ...availableCourses,
    ];
    return getAllKnownCourses(list);
  }, [availableCourses, currentStudent?.course, isCourseMenuOpen]);

  const filteredDrawerCourses = useMemo(() => {
    const q = courseSearch.trim().toLowerCase();
    if (!q) return allDrawerCourses;
    return allDrawerCourses.filter((c) => {
      const abbr = getCourseAbbreviation(c).toLowerCase();
      const full = c.toLowerCase();
      return full.includes(q) || abbr.includes(q);
    });
  }, [allDrawerCourses, courseSearch]);

  const hasExactCourseMatch = useMemo(() => {
    const q = courseSearch.trim();
    if (!q) return true;
    return allDrawerCourses.some((c) => areCoursesEqual(c, q));
  }, [allDrawerCourses, courseSearch]);

  useEffect(() => {
    if (isCourseMenuOpen) {
      setCourseSearch('');
      setTimeout(() => {
        courseSearchInputRef.current?.focus();
      }, 50);
    }
  }, [isCourseMenuOpen]);

  // Close floating menus on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (courseDropdownRef.current && !courseDropdownRef.current.contains(e.target as Node)) {
        setIsCourseMenuOpen(false);
      }
      if (yearDropdownRef.current && !yearDropdownRef.current.contains(e.target as Node)) {
        setIsYearMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Sync state when student changes
  useEffect(() => {
    if (currentStudent) {
      setNameVal(currentStudent.name);
      setIsEditingName(false);
      setIsCourseMenuOpen(false);
      setIsYearMenuOpen(false);
      setIsScanningCard(false);
      setInlineCardUid('');
      setIsUnlinking(false);
      setSelectedEventId('all');
      setFilterType('all');
    }
  }, [currentStudent?.id]);

  // Handle Name Autosave
  const handleSaveName = async () => {
    if (!currentStudent) return;
    const trimmed = nameVal.trim();
    if (!trimmed || trimmed === currentStudent.name) {
      setNameVal(currentStudent.name);
      setIsEditingName(false);
      return;
    }

    setIsSavingName(true);
    try {
      if (onUpdateStudent) {
        await onUpdateStudent(currentStudent.id, {
          name: trimmed,
          course: currentStudent.course || 'BS Information Technology',
          year_level: currentStudent.year_level || 1,
        });
      }
      activeStudentRef.current = {
        ...currentStudent,
        name: trimmed,
      };
      setIsEditingName(false);
    } catch {
      setNameVal(currentStudent.name);
      setIsEditingName(false);
    } finally {
      setIsSavingName(false);
    }
  };

  // Handle Course Update
  const handleSelectCourse = async (courseName: string) => {
    setIsCourseMenuOpen(false);
    const normalized = normalizeCourse(courseName) || courseName.trim();
    if (!normalized) return;
    saveCustomCourse(normalized);
    if (!currentStudent || normalized === currentStudent.course) return;

    try {
      if (onUpdateStudent) {
        await onUpdateStudent(currentStudent.id, {
          name: currentStudent.name,
          course: normalized,
          year_level: currentStudent.year_level || 1,
        });
      }
      activeStudentRef.current = {
        ...currentStudent,
        course: normalized,
      };
    } catch {
      // toast shown by viewmodel
    }
  };

  // Handle Year Level Update
  const handleSelectYear = async (yearNum: number) => {
    setIsYearMenuOpen(false);
    if (!currentStudent || yearNum === currentStudent.year_level) return;

    try {
      if (onUpdateStudent) {
        await onUpdateStudent(currentStudent.id, {
          name: currentStudent.name,
          course: currentStudent.course || 'BS Information Technology',
          year_level: yearNum,
        });
      }
      activeStudentRef.current = {
        ...currentStudent,
        year_level: yearNum,
      };
    } catch {
      // toast shown by viewmodel
    }
  };

  const [scans, setScans] = useState<StudentScanItem[]>([]);
  const [rawScans, setRawScans] = useState<RecordedScan[]>([]);
  const [eventSessions, setEventSessions] = useState<SessionRecord[]>([]);
  const [loadingScans, setLoadingScans] = useState(false);
  const [scanError, setScanError] = useState(false);

  useEffect(() => {
    if (isOpen && initialEventId) {
      setSelectedEventId(initialEventId);
    }
  }, [isOpen, initialEventId]);

  useEffect(() => {
    if (!isOpen || !currentStudent?.id) return;
    let cancelled = false;
    setScans([]);
    setRawScans([]);
    setEventSessions([]);
    setLoadingScans(true);
    setScanError(false);

    void (async () => {
      try {
        const result = await request.get<{ scans: RecordedScan[] }>(
          `/students/${currentStudent.id}/scans`
        );
        if (cancelled) return;
        const list = result.scans || [];

        const eventIdSet = new Set<string>(
          list
            .map((s) => s.session?.event_id)
            .filter((id): id is string => Boolean(id))
        );
        if (initialEventId && initialEventId !== 'all') {
          eventIdSet.add(initialEventId);
        }
        if (selectedEventId && selectedEventId !== 'all') {
          eventIdSet.add(selectedEventId);
        }

        const eventIds = Array.from(eventIdSet);
        const uniqueSessionsMap = new Map<string, SessionRecord>();

        if (eventIds.length > 0) {
          const sessionResults = await Promise.all(
            eventIds.map((id) =>
              Promise.resolve(adminService.getSessions(id)).catch(() => [] as SessionRecord[])
            )
          );
          for (const sess of sessionResults.flat()) {
            if (sess?.id && !uniqueSessionsMap.has(sess.id)) {
              uniqueSessionsMap.set(sess.id, sess);
            }
          }
        }

        if (!cancelled) {
          setEventSessions(Array.from(uniqueSessionsMap.values()));
          setRawScans(list);
          setScans(list.map(toStudentScan));
        }
      } catch {
        if (!cancelled) {
          setScanError(true);
          toast.error('Could not load student scan history.');
        }
      } finally {
        if (!cancelled) {
          setLoadingScans(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, currentStudent?.id]);

  // If the user switches selectedEventId to an event not yet in eventSessions, fetch and merge its sessions
  useEffect(() => {
    if (!isOpen || !selectedEventId || selectedEventId === 'all' || loadingScans) return;
    const alreadyHasEvent = eventSessions.some((s) => s.event_id === selectedEventId);
    if (alreadyHasEvent) return;

    let isMounted = true;
    Promise.resolve(adminService.getSessions(selectedEventId))
      .then((sessions) => {
        if (!isMounted || !sessions?.length) return;
        setEventSessions((prev) => {
          const map = new Map(prev.map((s) => [s.id, s]));
          for (const sess of sessions) {
            if (sess?.id && !map.has(sess.id)) {
              map.set(sess.id, sess);
            }
          }
          return Array.from(map.values());
        });
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [isOpen, selectedEventId, loadingScans, eventSessions]);

  const attendanceMetrics = useMemo(() => {
    const targetSessions =
      eventSessions.length > 0
        ? (selectedEventId === 'all'
            ? eventSessions
            : eventSessions.filter((s) => s.event_id === selectedEventId || !s.event_id))
        : Array.from(
            new Map(
              rawScans
                .filter(
                  (s) =>
                    s.session?.id &&
                    (selectedEventId === 'all' || s.session?.event_id === selectedEventId)
                )
                .map((s) => [s.session!.id, s.session!])
            ).values()
          );

    const relevantScans = rawScans.filter((s) => {
      if (selectedEventId !== 'all') {
        return s.session?.event_id === selectedEventId;
      }
      return true;
    });

    const sessionAttendanceMap = new Map<string, { hasIn: boolean; hasOut: boolean }>();
    for (const s of relevantScans) {
      if (!s.session?.id) continue;
      const existing = sessionAttendanceMap.get(s.session.id) || { hasIn: false, hasOut: false };
      if (s.type === 'time_in') existing.hasIn = true;
      if (s.type === 'time_out') existing.hasOut = true;
      sessionAttendanceMap.set(s.session.id, existing);
    }

    let completed = 0;
    let partial = 0;
    for (const status of sessionAttendanceMap.values()) {
      if (status.hasIn && status.hasOut) {
        completed += 1;
      } else if (status.hasIn || status.hasOut) {
        partial += 1;
      }
    }

    const attended = completed + partial;
    const total = Math.max(attended, targetSessions.length);
    const missed = Math.max(0, total - attended);
    const rate = total > 0 ? Math.round((attended / total) * 100) : 0;

    let standing = {
      label: 'Good Standing',
      bg: 'bg-emerald-50',
      text: 'text-emerald-700',
      border: 'border-emerald-200',
    };
    if (rate < 50) {
      standing = {
        label: 'At Risk',
        bg: 'bg-rose-50',
        text: 'text-rose-700',
        border: 'border-rose-200',
      };
    } else if (rate < 75) {
      standing = {
        label: 'Needs Attention',
        bg: 'bg-amber-50',
        text: 'text-amber-700',
        border: 'border-amber-200',
      };
    }

    return { total, attended, completed, partial, missed, rate, standing };
  }, [rawScans, eventSessions, selectedEventId]);

  // Dynamic list of unique events from scans
  const eventOptions = useMemo(() => {
    const map = new Map<string, string>();
    scans.forEach((s) => {
      if (!map.has(s.eventId)) {
        map.set(s.eventId, s.eventName);
      }
    });
    if (initialEventId && initialEventId !== 'all' && !map.has(initialEventId)) {
      map.set(initialEventId, 'Selected Event');
    }
    return [
      { value: 'all', label: `All Events (${map.size})` },
      ...Array.from(map.entries()).map(([id, name]) => ({
        value: id,
        label: name,
      })),
    ];
  }, [scans, initialEventId]);

  // Filter by selected event
  const eventFilteredScans = useMemo(() => {
    if (selectedEventId === 'all') return scans;
    return scans.filter((s) => s.eventId === selectedEventId);
  }, [scans, selectedEventId]);

  // Filter by scan type (all / time_in / time_out)
  const filteredScans = useMemo(() => {
    if (filterType === 'all') return eventFilteredScans;
    return eventFilteredScans.filter((s) => s.type === filterType);
  }, [eventFilteredScans, filterType]);

  // Group scans by event day
  const groupedScans = useMemo(() => {
    const groups: { [key: string]: { label: string; date: string; event: string; items: StudentScanItem[] } } = {};
    filteredScans.forEach((scan) => {
      const key = `${scan.eventName}-${scan.dateStr}`;
      if (!groups[key]) {
        groups[key] = {
          label: scan.dayLabel,
          date: scan.dateStr,
          event: scan.eventName,
          items: [],
        };
      }
      groups[key].items.push(scan);
    });
    return Object.values(groups);
  }, [filteredScans]);

  const handleCopyUid = () => {
    if (!currentStudent?.rfid_uid) return;
    navigator.clipboard.writeText(currentStudent.rfid_uid);
    setCopiedUid(true);
    toast.success('Card UID copied to clipboard');
    setTimeout(() => setCopiedUid(false), 2000);
  };

  const yearLabel = formatYearLevel;

  if (!currentStudent) return null;

  return (
    <Drawer
      isOpen={isOpen}
      onClose={() => {
        setIsEditingName(false);
        setIsCourseMenuOpen(false);
        setIsYearMenuOpen(false);
        onClose();
      }}
      maxWidth="2xl"
      hideHeader
      noPadding
    >
      <div className="flex flex-col min-h-full bg-white select-none">
        {/* Luminous Brand Violet Hero Header with Extended Downward Dissolve */}
        <div className="relative bg-gradient-to-b from-[#9333EA] via-[#A855F7] via-[#C084FC]/80 via-[#F3E8FF] to-white px-6 pt-5 pb-10 flex flex-col justify-between">
          {/* Top Bar inside banner */}
          <div className="flex items-center justify-between z-20 gap-3">
            {/* Seamless In-Place Name Editor */}
            {!isEditingName ? (
              <div
                role="button"
                tabIndex={isArchived ? -1 : 0}
                onClick={() => {
                  if (!isArchived) {
                    setNameVal(currentStudent.name);
                    setIsEditingName(true);
                  }
                }}
                className={`group flex items-center gap-2 rounded-xl py-0.5 px-1 -ml-1 transition-all ${
                  isArchived ? 'cursor-default' : 'hover:bg-white/20 cursor-pointer'
                }`}
                title={isArchived ? undefined : 'Click to rename student'}
              >
                <h2 className="text-2xl font-black text-white tracking-tight truncate max-w-[340px] drop-shadow-sm">
                  {currentStudent.name}
                </h2>
                {!isArchived && (
                  <Pencil className="h-4 w-4 text-white/70 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2 flex-1 max-w-[340px]">
                <input
                  type="text"
                  value={nameVal}
                  onChange={(e) => setNameVal(e.target.value)}
                  onBlur={() => void handleSaveName()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void handleSaveName();
                    if (e.key === 'Escape') {
                      setNameVal(currentStudent.name);
                      setIsEditingName(false);
                    }
                  }}
                  disabled={isSavingName}
                  autoFocus
                  placeholder="Student Full Name"
                  className="text-2xl font-black text-white tracking-tight bg-transparent border-b-2 border-white outline-none px-0 py-0 w-full placeholder:text-white/60"
                />
                {isSavingName && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white shrink-0">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-white" />
                    Saving…
                  </span>
                )}
              </div>
            )}

            {/* Top Right Actions: Archive + Close */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setIsResetPasswordOpen(true)}
                disabled={Boolean(isArchived)}
                title={isArchived ? 'Restore student before resetting password' : 'Reset Student Password'}
                aria-label="Reset Password"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 hover:bg-white/30 text-white border border-white/25 backdrop-blur-md shadow-xs active:scale-95 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
              >
                <KeyRound className="h-4 w-4" />
              </button>
              {!isArchived ? (
                <button
                  type="button"
                  onClick={() => setIsArchiveConfirmOpen(true)}
                  title="Archive Student"
                  aria-label="Archive Student"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 hover:bg-white/30 text-white hover:text-rose-200 border border-white/25 backdrop-blur-md shadow-xs active:scale-95 transition-all cursor-pointer"
                >
                  <Archive className="h-4 w-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onRestoreStudent?.(currentStudent.id)}
                  title="Restore Student to Active Roster"
                  aria-label="Restore Student to Active Roster"
                  className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 hover:bg-white/30 text-emerald-200 border border-white/25 backdrop-blur-md shadow-xs active:scale-95 transition-all cursor-pointer"
                >
                  <ArchiveRestore className="h-4 w-4" />
                </button>
              )}

              {(() => {
                const hasCard = Boolean(currentStudent.rfid_uid);
                const hasAttendance = scans.length > 0;
                const cannotDelete = hasCard || hasAttendance || loadingScans;
                const tooltip = loadingScans
                  ? 'Checking attendance records...'
                  : hasCard
                  ? 'Return or unlink student’s RFID card before deleting.'
                  : hasAttendance
                  ? 'Students with attendance logs cannot be deleted to preserve the audit trail. Use Archive instead.'
                  : 'Delete Student Permanently';

                return (
                  <button
                    type="button"
                    disabled={cannotDelete}
                    onClick={() => setIsDeleteModalOpen(true)}
                    title={tooltip}
                    aria-label={tooltip}
                    className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 hover:bg-rose-600 text-white border border-white/25 backdrop-blur-md shadow-xs active:scale-95 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white/20"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                );
              })()}

              <button
                type="button"
                onClick={() => {
                  setIsEditingName(false);
                  setIsCourseMenuOpen(false);
                  setIsYearMenuOpen(false);
                  onClose();
                }}
                aria-label="Close drawer"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20 hover:bg-white/30 text-white border border-white/25 backdrop-blur-md shadow-xs active:scale-95 transition-all cursor-pointer"
              >
                <X className="h-5 w-5 stroke-[2.5] text-white" />
              </button>
            </div>
          </div>

          {/* Character or Student Photo in center of banner */}
          <div className="flex flex-col items-center justify-center mt-3 mb-2 z-20 relative">
            <input
              type="file"
              ref={fileInputRef}
              accept="image/png,image/jpeg,image/webp,image/jpg"
              onChange={handlePhotoSelect}
              className="hidden"
            />

            {currentStudent.avatar_url ? (
              <div className="flex flex-col items-center">
                <div className="relative group/avatar">
                  <button
                    type="button"
                    onClick={() => void handleRecropExistingPhoto()}
                    disabled={isUploadingPhoto || isLoadingExistingForCrop || isArchived}
                    title={isArchived ? undefined : 'Click to crop or align photo'}
                    className={`relative block h-32 w-32 rounded-full overflow-hidden border-4 border-white shadow-[0_12px_28px_rgba(147,51,234,0.3)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                      isArchived ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <img
                      src={currentStudent.avatar_url}
                      alt={currentStudent.name}
                      className="h-full w-full object-cover select-none transition-transform duration-200 group-hover/avatar:scale-105"
                    />
                    {!isArchived && (
                      <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 bg-slate-950/45 text-white opacity-0 transition-opacity duration-150 group-hover/avatar:opacity-100">
                        {isLoadingExistingForCrop ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <>
                            <Crop className="h-5 w-5" />
                            <span className="text-[11px] font-bold tracking-wide">Crop / Align</span>
                          </>
                        )}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                    disabled={isUploadingPhoto || isArchived}
                    title="Upload a new profile picture"
                    className="absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#7C27BD] hover:bg-purple-50 shadow-md border border-purple-200/80 transition-all hover:scale-105 active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    {isUploadingPhoto ? (
                      <Loader2 className="h-4 w-4 animate-spin text-[#7C27BD]" />
                    ) : (
                      <Camera className="h-4 w-4 text-[#7C27BD]" />
                    )}
                  </button>
                </div>
                <button type="button" onClick={() => void handleRemovePhoto()} disabled={isUploadingPhoto || isArchived} className="mt-3 rounded-full bg-white px-3 py-1.5 text-xs font-bold text-rose-700 shadow-sm transition-colors hover:bg-rose-50 disabled:opacity-50">Remove photo</button>
              </div>
            ) : (
              <div className="relative flex flex-col items-center">
                <img
                  src={hawiWavingImg}
                  alt="Student Character"
                  className="h-32 w-auto object-contain drop-shadow-md pointer-events-none select-none"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploadingPhoto || isArchived}
                  title="Upload profile picture"
                  className="mt-2 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white hover:bg-purple-50 text-xs font-bold text-[#7C27BD] shadow-md border border-purple-200/80 transition-all hover:scale-105 active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  {isUploadingPhoto ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7C27BD]" />
                  ) : (
                    <Camera className="h-3.5 w-3.5 text-[#7C27BD]" />
                  )}
                  <span>{isUploadingPhoto ? 'Uploading…' : 'Upload Photo'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Content Area Below Banner */}
        <div className="flex-1 p-5 pt-1 pb-8 space-y-4 relative z-20 bg-white">
          {/* Subheading Handle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <p className="text-xs font-extrabold text-[#756883] tracking-wider">
                @{currentStudent.student_id}
              </p>
              {currentStudent.is_lsg_admin && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2 py-0.5 text-[10px] font-bold text-[#7026B7]">
                  <UserCheck className="h-3 w-3" />
                  LSG Admin
                </span>
              )}
            </div>
            {isArchived ? (
              <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-lg border border-amber-200">
                Archived Record
              </span>
            ) : (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsAdminRoleModalOpen(true)}
                  leftIcon={
                    currentStudent.is_lsg_admin ? (
                      <UserMinus className="h-3.5 w-3.5 text-rose-600" />
                    ) : (
                      <UserCheck className="h-3.5 w-3.5 text-[#7026B7]" />
                    )
                  }
                  title={
                    currentStudent.is_lsg_admin
                      ? 'Remove LSG Admin (Officer) role from this student'
                      : 'Assign this student as an LSG Admin (Officer Scanner access)'
                  }
                >
                  {currentStudent.is_lsg_admin ? 'Remove Admin' : 'Assign as Admin'}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setIsExcuseModalOpen(true)}
                  leftIcon={<ShieldCheck className="h-3.5 w-3.5 text-[#7026B7]" />}
                  title="Mark this student excused (auto-present) for an event day"
                >
                  Mark Excused
                </Button>
              </div>
            )}
          </div>


          {/* Archived Banner / Quick Restore Bar */}
          {isArchived ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-amber-900">Student is Archived</p>
                <p className="text-[11px] text-amber-700/90 mt-0.5">
                  Historical attendance logs remain intact. Click Restore in the top bar to re-pair cards or add to active events.
                </p>
              </div>
            </div>
          ) : currentStudent.rfid_uid ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#7026B7]">
                    <CreditCard className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      {isEditingCardNum ? (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={editCardNumInput}
                            onChange={(e) => setEditCardNumInput(e.target.value.toUpperCase())}
                            onBlur={() => void handleSaveStudentCardNumber()}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') void handleSaveStudentCardNumber();
                              if (e.key === 'Escape') {
                                setEditCardNumInput((currentStudent as any).card_number || '');
                                setIsEditingCardNum(false);
                              }
                            }}
                            disabled={isSavingCardNum}
                            placeholder="e.g. RFID-001"
                            className="text-sm font-black uppercase text-[#24133F] tracking-tight bg-transparent border-b-2 border-[#7026B7] outline-none px-0 py-0 font-mono w-32"
                          />
                          {isSavingCardNum && (
                            <Loader2 className="w-3 h-3 animate-spin text-[#7026B7] shrink-0" />
                          )}
                        </div>
                      ) : (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setIsEditingCardNum(true);
                            setEditCardNumInput((currentStudent as any).card_number || '');
                          }}
                          className="group inline-flex items-center gap-1.5 rounded-lg py-0.5 px-1.5 -ml-1.5 transition-all hover:bg-purple-100/70 cursor-pointer"
                          title="Click to edit printed card number"
                        >
                          <p className="text-sm font-black whitespace-nowrap text-[#24133F] group-hover:text-[#7026B7] transition-colors font-mono">
                            {(currentStudent as any).card_number ? (currentStudent as any).card_number : 'Card Assigned'}
                          </p>
                          <Pencil className="h-3 w-3 text-purple-600 opacity-0 group-hover:opacity-100 transition-opacity shrink-0" />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="mt-0.5 inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                      title="Click to copy UID"
                    >
                      <span>UID: {currentStudent.rfid_uid}</span>
                      {copiedUid ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3 text-slate-400" />}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5 shrink-0 pt-0.5">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                    Active
                  </span>
                  {currentStudent.card_claimed_at ? (
                    <span
                      className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700"
                      title={`Claimed on ${new Date(currentStudent.card_claimed_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' })}`}
                    >
                      <Check className="h-3 w-3" /> Claimed
                    </span>
                  ) : (
                    <span className="rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-[11px] font-bold text-amber-700">
                      Unclaimed
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-slate-200/80 pt-3 [&>button]:flex-1 [&>button]:justify-center [&>button]:whitespace-nowrap">
                <Button
                  variant={currentStudent.card_claimed_at ? 'secondary' : 'success'}
                  size="sm"
                  isLoading={isTogglingClaim}
                  onClick={() => void handleToggleStudentCardClaim()}
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  title={currentStudent.card_claimed_at ? 'Click to mark card as unclaimed' : 'Mark physical card as claimed by student'}
                >
                  {currentStudent.card_claimed_at ? 'Mark Unclaimed' : 'Mark Claimed'}
                </Button>

                {!isScanningCard && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      setIsScanningCard(true);
                      setTimeout(() => cardInputRef.current?.focus(), 80);
                    }}
                    leftIcon={<Radio className="h-3.5 w-3.5" />}
                    title="Change / Update RFID Card"
                  >
                    Change Card
                  </Button>
                )}

                <Button
                  variant="danger"
                  size="sm"
                  onClick={() => setIsUnlinking(true)}
                  leftIcon={<Unlink className="h-3.5 w-3.5" />}
                  title="Return RFID Card"
                >
                  Return card
                </Button>
              </div>

              {/* Inline RFID Card Scanner / Manual Input to Update / Replace Card */}
              {isScanningCard && (
                <form
                  onSubmit={handleInlineCardSubmit}
                  className="pt-3 border-t border-slate-200 flex flex-col gap-2.5 animate-in fade-in duration-150"
                >
                  <p className="text-[11px] font-bold text-[#7026B7]">
                    Tap replacement RFID card and confirm printed Card Number:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Card UID *
                      </label>
                      <input
                        ref={cardInputRef}
                        type="text"
                        value={inlineCardUid}
                        onChange={(e) => handleCardInputChange(e.target.value)}
                        placeholder="Tap card or enter UID..."
                        className="w-full rounded-xl border border-brand-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-brand-500"
                        autoFocus
                      />
                    </div>
                    <div className="relative">
                      <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                        Printed Card No. (optional)
                      </label>
                      <input
                        type="text"
                        value={inlineCardNumber}
                        onChange={(e) => setInlineCardNumber(e.target.value.toUpperCase())}
                        placeholder="e.g. 001 or RFID-001"
                        className="w-full rounded-xl border border-brand-300 bg-white px-3 py-1.5 text-xs font-mono font-bold uppercase text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 justify-end pt-1">
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={!inlineCardUid.trim() || isPairingCard}
                      isLoading={isPairingCard}
                    >
                      Update Card
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (autoSubmitTimeoutRef.current) {
                          clearTimeout(autoSubmitTimeoutRef.current);
                        }
                        setIsScanningCard(false);
                        setInlineCardUid('');
                        setInlineCardNumber('');
                      }}
                    >
                      Cancel
                    </Button>
                  </div>
                </form>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-3.5 transition-all">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-200/80 text-slate-500">
                    <CreditCard className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800">No RFID Card Assigned</p>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      Link a card to track automated event attendance
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isScanningCard ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => {
                        setIsScanningCard(true);
                        setTimeout(() => cardInputRef.current?.focus(), 80);
                      }}
                      leftIcon={<Radio className="h-3.5 w-3.5" />}
                    >
                      Scan / Link Card
                    </Button>
                  ) : null}
                </div>
              </div>

              {/* Inline RFID Card Scanner / Manual Input */}
              {isScanningCard && (
                <form
                  onSubmit={handleInlineCardSubmit}
                  className="mt-3 pt-3 border-t border-slate-200/80 flex flex-col gap-2 animate-in fade-in duration-150"
                >
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <div className="relative flex-1">
                      <input
                        ref={cardInputRef}
                        type="text"
                        value={inlineCardUid}
                        onChange={(e) => handleCardInputChange(e.target.value)}
                        placeholder="Tap RFID card on reader or enter UID..."
                        className="w-full rounded-xl border border-brand-300 bg-white px-3 py-1.5 text-xs font-mono font-bold text-slate-900 placeholder:text-slate-400 placeholder:font-sans focus:outline-none focus:ring-2 focus:ring-brand-500"
                        autoFocus
                      />
                    </div>
                    <div className="flex items-center gap-1.5 justify-end">
                      <Button
                        type="submit"
                        variant="primary"
                        size="sm"
                        disabled={!inlineCardUid.trim() || isPairingCard}
                        isLoading={isPairingCard}
                      >
                        Link Card
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          if (autoSubmitTimeoutRef.current) {
                            clearTimeout(autoSubmitTimeoutRef.current);
                          }
                          setIsScanningCard(false);
                          setInlineCardUid('');
                        }}
                      >
                        Cancel
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 px-0.5">
                    <span>Auto-pairs on card tap</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (autoSubmitTimeoutRef.current) {
                          clearTimeout(autoSubmitTimeoutRef.current);
                        }
                        onClose();
                        onOpenRapidScan();
                      }}
                      className="inline-flex items-center gap-1.5 text-brand-700 hover:text-brand-800 font-bold hover:underline cursor-pointer"
                    >
                      <Zap className="h-3.5 w-3.5 fill-amber-400 text-amber-500 shrink-0" />
                      <span>Open Rapid Scanner &rarr;</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* OVERVIEW SECTION: Single-layer Clean Cards with Floating Dropdown */}
          <div className="pt-1">
            <p className="text-[11px] font-black tracking-wider text-[#A59AAB] uppercase">
              Overview
            </p>

            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              {/* Program / Course Card */}
              <div ref={courseDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (!isArchived) {
                      setIsCourseMenuOpen(!isCourseMenuOpen);
                      setIsYearMenuOpen(false);
                    }
                  }}
                  className={`w-full text-left rounded-2xl border bg-white p-3 shadow-2xs transition-all group flex items-start justify-between ${
                    isArchived
                      ? 'border-slate-200 cursor-default'
                      : isCourseMenuOpen
                      ? 'border-brand-700 ring-2 ring-brand-100 cursor-pointer'
                      : 'border-slate-200 hover:border-brand-700 hover:shadow-xs cursor-pointer'
                  }`}
                  title={isArchived ? undefined : 'Click to change course'}
                >
                  <div className="min-w-0 pr-1">
                    <p className="text-[10px] font-bold text-slate-500 uppercase">Program / Course</p>
                    <p className="font-bold text-slate-900 mt-0.5 truncate">{currentStudent.course || '—'}</p>
                  </div>
                  {!isArchived && (
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform shrink-0 mt-0.5 group-hover:text-brand-700 ${
                        isCourseMenuOpen ? 'rotate-180 text-brand-700' : ''
                      }`}
                    />
                  )}
                </button>

                {/* Floating Course Menu (No layout shifts) */}
                {isCourseMenuOpen && (
                  <div className="absolute top-full left-0 mt-1.5 w-72 bg-white rounded-2xl border border-slate-200 shadow-2xl z-50 p-2 space-y-1.5 animate-in fade-in zoom-in-95 duration-100">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-[10px] font-black text-slate-400 uppercase">
                        Select or Add Course
                      </p>
                      <button
                        type="button"
                        onClick={() => setIsCourseMenuOpen(false)}
                        className="text-slate-400 hover:text-slate-600 p-0.5"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Search / Add Input */}
                    <div className="relative">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                      <input
                        ref={courseSearchInputRef}
                        type="text"
                        value={courseSearch}
                        onChange={(e) => setCourseSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            if (!hasExactCourseMatch && courseSearch.trim()) {
                              void handleSelectCourse(courseSearch.trim());
                            } else if (filteredDrawerCourses.length > 0) {
                              void handleSelectCourse(filteredDrawerCourses[0]);
                            }
                          }
                        }}
                        placeholder="Search or type new course..."
                        className="w-full h-8 pl-8 pr-7 text-xs rounded-lg border border-slate-200 bg-slate-50 text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-brand-700 focus:outline-none focus:ring-1 focus:ring-brand-700"
                      />
                      {courseSearch && (
                        <button
                          type="button"
                          onClick={() => setCourseSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>

                    {/* Quick Create Custom Option if search term doesn't match */}
                    {!hasExactCourseMatch && courseSearch.trim() && (
                      <button
                        type="button"
                        onClick={() => void handleSelectCourse(courseSearch.trim())}
                        className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-brand-700 bg-brand-50 hover:bg-brand-100 transition-colors border border-brand-200"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate flex-1 text-left">
                          Add <strong>"{courseSearch.trim()}"</strong>
                        </span>
                        <span className="text-[10px] uppercase font-bold text-brand-600 bg-white px-1.5 py-0.5 rounded border border-brand-200 shrink-0">
                          New
                        </span>
                      </button>
                    )}

                    {/* Courses List */}
                    <div className="max-h-56 overflow-y-auto space-y-0.5 pr-0.5">
                      {filteredDrawerCourses.length === 0 && hasExactCourseMatch ? (
                        <p className="py-4 text-center text-xs text-slate-400">No matching courses</p>
                      ) : (
                        filteredDrawerCourses.map((c) => {
                          const isSelected = areCoursesEqual(c, currentStudent.course);
                          const abbr = getCourseAbbreviation(c);
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => void handleSelectCourse(c)}
                              className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                                isSelected
                                  ? 'bg-brand-50 text-brand-700 font-bold'
                                  : 'text-slate-900 hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                <span className="truncate">{c}</span>
                                {abbr && abbr !== c && (
                                  <span
                                    className={`shrink-0 text-[10px] px-1 py-0.2 rounded font-mono ${
                                      isSelected
                                        ? 'bg-brand-200 text-brand-900 font-bold'
                                        : 'bg-slate-100 text-slate-500'
                                    }`}
                                  >
                                    {abbr}
                                  </span>
                                )}
                              </div>
                              {isSelected && <Check className="h-3.5 w-3.5 text-brand-700 shrink-0 ml-1" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Year Level Card */}
              <div ref={yearDropdownRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    if (!isArchived) {
                      setIsYearMenuOpen(!isYearMenuOpen);
                      setIsCourseMenuOpen(false);
                    }
                  }}
                  className={`w-full text-left rounded-2xl border bg-white p-3 shadow-2xs transition-all group flex items-start justify-between ${
                    isArchived
                      ? 'border-slate-200 cursor-default'
                      : isYearMenuOpen
                      ? 'border-brand-700 ring-2 ring-brand-100 cursor-pointer'
                      : 'border-slate-200 hover:border-brand-700 hover:shadow-xs cursor-pointer'
                  }`}
                  title={isArchived ? undefined : 'Click to change year level'}
                >
                  <div className="min-w-0 pr-1">
                    <p className="text-[10px] font-bold text-slate-500 uppercase">Year Level</p>
                    <p className="font-bold text-slate-900 mt-0.5">{yearLabel(currentStudent.year_level)}</p>
                  </div>
                  {!isArchived && (
                    <ChevronDown
                      className={`h-4 w-4 text-slate-400 transition-transform shrink-0 mt-0.5 group-hover:text-brand-700 ${
                        isYearMenuOpen ? 'rotate-180 text-brand-700' : ''
                      }`}
                    />
                  )}
                </button>

                {/* Floating Year Menu (No layout shifts) */}
                {isYearMenuOpen && (
                  <div className="absolute top-full right-0 mt-1.5 w-48 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 p-1.5 space-y-0.5 animate-in fade-in zoom-in-95 duration-100">
                    <p className="text-[10px] font-black text-slate-400 uppercase px-2.5 py-1">
                      Select Year Level
                    </p>
                    {YEAR_OPTIONS.map((y) => {
                      const isSelected = y.value === currentStudent.year_level;
                      return (
                        <button
                          key={y.value}
                          type="button"
                          onClick={() => void handleSelectYear(y.value)}
                          className={`w-full text-left px-2.5 py-2 rounded-xl text-xs font-semibold flex items-center justify-between transition-colors cursor-pointer ${
                            isSelected
                              ? 'bg-brand-50 text-brand-700 font-bold'
                              : 'text-slate-900 hover:bg-slate-50'
                          }`}
                        >
                          <span>{y.label}</span>
                          {isSelected && <Check className="h-3.5 w-3.5 text-brand-700 shrink-0 ml-1" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ATTENDANCE COMPLIANCE SECTION: Dean's Requirement */}
          <div className="pt-2">
            <p className="text-[11px] font-black tracking-wider text-[#A59AAB] uppercase">
              Attendance Compliance
            </p>

            <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              {/* 1. Attendance Ratio: X / Y Sessions */}
              <div className="rounded-2xl border border-[#E5E0EB] bg-white p-3 shadow-2xs">
                <p className="text-[10px] font-bold text-[#A59AAB] uppercase">Attendance Ratio</p>
                <div className="mt-1 flex items-baseline gap-1">
                  {loadingScans ? (
                    <span className="text-xl font-black text-slate-300 animate-pulse">—</span>
                  ) : (
                    <>
                      <span className="text-xl font-black text-[#24133F]">{attendanceMetrics.attended}</span>
                      <span className="text-xs font-bold text-[#A59AAB]">/ {attendanceMetrics.total}</span>
                    </>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] font-medium text-[#756883]">Sessions attended</p>
              </div>

              {/* 2. Attendance Rate */}
              <div className="rounded-2xl border border-[#E5E0EB] bg-white p-3 shadow-2xs">
                <p className="text-[10px] font-bold text-[#A59AAB] uppercase">Compliance Rate</p>
                <div className="mt-1 flex items-baseline gap-1">
                  {loadingScans ? (
                    <span className="text-xl font-black text-slate-300 animate-pulse">—</span>
                  ) : (
                    <span
                      className={`text-xl font-black ${
                        attendanceMetrics.rate >= 75
                          ? 'text-emerald-700'
                          : attendanceMetrics.rate >= 50
                          ? 'text-amber-600'
                          : 'text-rose-600'
                      }`}
                    >
                      {attendanceMetrics.rate}%
                    </span>
                  )}
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      loadingScans
                        ? 'bg-slate-200 animate-pulse'
                        : attendanceMetrics.rate >= 75
                        ? 'bg-emerald-500'
                        : attendanceMetrics.rate >= 50
                        ? 'bg-amber-500'
                        : 'bg-rose-500'
                    }`}
                    style={{ width: loadingScans ? '35%' : `${Math.min(100, attendanceMetrics.rate)}%` }}
                  />
                </div>
              </div>

              {/* 3. Completed Sessions */}
              <div className="rounded-2xl border border-[#E5E0EB] bg-white p-3 shadow-2xs">
                <p className="text-[10px] font-bold text-[#A59AAB] uppercase">Completed</p>
                <div className="mt-1 flex items-baseline gap-1">
                  {loadingScans ? (
                    <span className="text-xl font-black text-slate-300 animate-pulse">—</span>
                  ) : (
                    <span className="text-xl font-black text-emerald-700">{attendanceMetrics.completed}</span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] font-medium text-[#756883]">Both In &amp; Out</p>
              </div>

              {/* 4. Missed Sessions (Absences) */}
              <div className="rounded-2xl border border-[#E5E0EB] bg-white p-3 shadow-2xs">
                <p className="text-[10px] font-bold text-[#A59AAB] uppercase">Missed Sessions</p>
                <div className="mt-1 flex items-baseline gap-1">
                  {loadingScans ? (
                    <span className="text-xl font-black text-slate-300 animate-pulse">—</span>
                  ) : (
                    <span
                      className={`text-xl font-black ${
                        attendanceMetrics.missed > 0 ? 'text-rose-600' : 'text-slate-400'
                      }`}
                    >
                      {attendanceMetrics.missed}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-[10px] font-medium text-[#756883]">
                  {loadingScans
                    ? 'Calculating…'
                    : attendanceMetrics.missed === 0
                    ? 'Zero absences'
                    : 'Absent / unrecorded'}
                </p>
              </div>
            </div>
          </div>

          {/* SCAN HISTORY SECTION */}
          <div className="pt-2 space-y-2.5 relative">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div className="flex items-center gap-2.5 flex-wrap">
                <p className="text-[11px] font-black tracking-wider text-[#A59AAB] uppercase shrink-0">
                  Scan History
                </p>
                {scans.length > 0 && (
                  <Dropdown
                    value={selectedEventId}
                    onChange={setSelectedEventId}
                    options={eventOptions}
                    icon={<Calendar className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                    className="w-48 sm:w-52"
                    buttonClassName="h-7 py-0.5 px-2.5 text-xs rounded-xl bg-white border border-[#E5E0EB] hover:border-brand-500 font-bold text-slate-700 shadow-2xs"
                    menuClassName="w-60 z-50 rounded-xl shadow-xl border border-slate-200 py-1"
                  />
                )}
              </div>

              {/* Segmented Filter Pills */}
              {scans.length > 0 && (
                <div className="inline-flex rounded-xl bg-[#FAF8FC] border border-[#E5E0EB] p-1 text-xs self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setFilterType('all')}
                    className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                      filterType === 'all'
                        ? 'bg-white text-brand-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    All ({eventFilteredScans.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('time_in')}
                    className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                      filterType === 'time_in'
                        ? 'bg-white text-brand-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Time-In
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilterType('time_out')}
                    className={`px-3 py-1 rounded-lg font-bold text-xs transition-all cursor-pointer ${
                      filterType === 'time_out'
                        ? 'bg-white text-brand-700 shadow-xs'
                        : 'text-slate-500 hover:text-slate-900'
                    }`}
                  >
                    Time-Out
                  </button>
                </div>
              )}
            </div>

            {/* Timeline */}
            <div>
              {groupedScans.length > 0 ? (
                <div className="rounded-2xl border border-[#E5E0EB] bg-white overflow-hidden shadow-xs divide-y divide-[#E5E0EB]">
                  {groupedScans.map((group) => (
                    <div key={`${group.event}-${group.date}`}>
                      {/* Date Header */}
                      <div className="flex items-center justify-between bg-[#FAF8FC] px-4 py-2 text-xs border-b border-[#F0E8FC]">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900">{group.event}</span>
                          <span className="text-slate-400">·</span>
                          <span className="font-medium text-brand-700">{group.label}</span>
                        </div>
                        <span className="text-[11px] text-[#756883]">{group.date}</span>
                      </div>

                      {/* Scans in this Day */}
                      <div className="divide-y divide-[#F0E8FC]">
                        {group.items.map((scan) => (
                          <div
                            key={scan.id}
                            className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#FAF8FC]/50 transition-colors"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs font-semibold text-[#24133F]">
                                  {scan.sessionName}
                                </span>
                              </div>

                              <div className="flex items-center gap-3 text-[11px] text-[#756883] mt-1">
                                <span className="flex items-center gap-1">
                                  <Clock className="h-3 w-3 text-[#A59CAC] shrink-0" />
                                  <span>{scan.timeWindow}</span>
                                </span>
                                <span className="flex items-center gap-1" title={scan.adminName ? `Scanned by ${scan.adminName}` : 'Admin'}>
                                  <User className="h-3 w-3 text-[#A59CAC] shrink-0" />
                                  <span>{scan.adminName}</span>
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-[#756883]">Card used: <span className="font-semibold text-[#24133F]">{scan.cardNumber ?? 'Card not recorded'}</span></p>
                            </div>

                            <div className="text-right shrink-0 flex flex-col items-end">
                              {scan.timestamp ? (
                                <>
                                  <p className="font-mono text-xs font-bold text-[#24133F] tabular-nums">
                                    {scan.timestamp}
                                  </p>
                                  <span
                                    className={`mt-1 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      scan.type === 'time_in'
                                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/60'
                                        : 'bg-rose-50 text-rose-700 border border-rose-200/60'
                                    }`}
                                  >
                                    {scan.type === 'time_in' ? 'Time-In' : 'Time-Out'}
                                  </span>
                                </>
                              ) : (
                                <span className="text-xs text-[#A59AAB] italic">
                                  No scan
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : loadingScans ? (
                <div className="rounded-2xl border border-[#E5E0EB] bg-white">
                  <LoadingState
                    title="Loading scan history…"
                    description="Fetching attendance scans for this student."
                    compact
                  />
                </div>
              ) : (
                <div className="rounded-2xl border border-[#E5E0EB] bg-white">
                  <EmptyState
                    hideIllustration
                    icon={<Clock className="h-5 w-5 text-[#7026B7]" />}
                    variant={selectedEventId !== 'all' || filterType !== 'all' ? 'no-search-results' : scanError ? 'error' : 'empty-list'}
                    title={scanError ? 'Scan history unavailable' : selectedEventId !== 'all' || filterType !== 'all' ? 'No matching scan logs' : 'No attendance scans recorded'}
                    description={
                      scanError
                        ? 'Scan history is unavailable right now. Check backend connection.'
                        : selectedEventId !== 'all' || filterType !== 'all'
                        ? 'No attendance records match the selected event or filter.'
                        : currentStudent.rfid_uid
                        ? 'This student has not checked into any event sessions yet.'
                        : 'No attendance scans recorded for this student.'
                    }
                    action={
                      (selectedEventId !== 'all' || filterType !== 'all')
                        ? {
                            label: 'Reset Filters',
                            variant: 'secondary',
                            onClick: () => {
                              setSelectedEventId('all');
                              setFilterType('all');
                            },
                          }
                        : undefined
                    }
                    compact
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Archive Student Confirmation Modal */}
      <Modal
        isOpen={isArchiveConfirmOpen}
        onClose={() => { if (!isArchiving) setIsArchiveConfirmOpen(false); }}
        title="Archive Student"
        maxWidth="md"
      >
        <div className="space-y-4 pt-1">
          <img src={hawiBoxImg} alt="Hawi with an archive box" className="mx-auto h-24 w-24 object-contain" />
          <p className="text-sm text-[#24133F] leading-relaxed">
            Are you sure you want to archive <span className="font-extrabold text-[#7026B7]">{currentStudent.name}</span> (<span className="font-extrabold text-[#24133F]">{currentStudent.student_id}</span>)?
          </p>

          <div className="space-y-2.5 text-xs text-[#756883] pt-1">
            <div className="flex items-start gap-2.5">
              <span className="text-amber-500 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                Moves <span className="font-bold text-[#24133F]">{currentStudent.name}</span> to the <strong className="text-[#24133F]">Archived roster</strong> (hidden from active attendance sessions).
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="text-rose-500 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                Any linked RFID card {currentStudent.rfid_uid ? (<>(<span className="font-mono font-bold text-[#24133F]">{currentStudent.rfid_uid}</span>)</>) : ''} will be <strong className="text-[#24133F]">unassigned</strong> immediately.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="text-emerald-600 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                All historical event attendance records remain <strong className="text-[#24133F]">permanently preserved</strong>.
              </span>
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              size="md"
              disabled={isArchiving}
              onClick={() => setIsArchiveConfirmOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              disabled={isArchiving}
              onClick={() => {
                if (!onArchiveStudent || isArchiving) return;
                setIsArchiving(true);
                void onArchiveStudent(currentStudent.id).then((success) => {
                  if (success) { setIsArchiveConfirmOpen(false); onClose(); }
                }).finally(() => setIsArchiving(false));
              }}
              leftIcon={isArchiving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Archive className="h-4 w-4" />}
            >
              Archive Student
            </Button>
          </div>
        </div>
      </Modal>

      {/* Unlink RFID Card Confirmation Modal */}
      <Modal
        isOpen={isUnlinking}
        onClose={() => setIsUnlinking(false)}
        title="Return RFID Card"
        maxWidth="md"
      >
        <div className="space-y-4 pt-1">
          <p className="text-sm text-[#24133F] leading-relaxed">
            Confirm you received card <span className="font-mono font-extrabold text-[#7026B7] bg-purple-50 px-2 py-0.5 rounded-lg border border-purple-200">{currentStudent.card_number || currentStudent.rfid_uid}</span> from <span className="font-extrabold text-[#7026B7]">{currentStudent.name}</span> (<span className="font-extrabold text-[#24133F]">{currentStudent.student_id}</span>).
          </p>

          <div className="space-y-2.5 text-xs text-[#756883] pt-1">
            <div className="flex items-start gap-2.5">
              <span className="text-rose-500 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                Detaches this card from <span className="font-bold text-[#24133F]">{currentStudent.name}</span> immediately. Tapping it will no longer record attendance for this student.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="text-amber-500 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                The card UID becomes available to pair with any other student.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="text-emerald-600 font-bold leading-relaxed">•</span>
              <span className="leading-relaxed">
                All existing attendance logs and event check-ins remain <strong className="text-[#24133F]">safely preserved</strong>.
              </span>
            </div>
          </div>

          <div className="pt-3 flex items-center justify-end gap-3">
            <Button
              type="button"
              variant="secondary"
              size="md"
              onClick={() => setIsUnlinking(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="danger"
              size="md"
              onClick={() => {
                setIsUnlinking(false);
                onUnlinkCard(currentStudent.id);
              }}
              leftIcon={<Unlink className="h-4 w-4" />}
            >
              Confirm return
            </Button>
          </div>
        </div>
      </Modal>

      {/* Profile Photo Centering & Crop Modal */}
      <ImageCropModal
        isOpen={isCropModalOpen}
        onClose={() => {
          if (!isUploadingPhoto) {
            setIsCropModalOpen(false);
            setRawImageForCrop(null);
          }
        }}
        imageSrc={rawImageForCrop}
        onConfirmCrop={handleConfirmCrop}
        isSaving={isUploadingPhoto}
      />

      {/* Delete Student Confirmation Modal */}
      <DeleteStudentConfirmationModal
        isOpen={isDeleteModalOpen}
        onClose={() => setIsDeleteModalOpen(false)}
        student={currentStudent}
        attendanceCount={scans.length}
        onArchiveInstead={onArchiveStudent ? async (id) => {
          setIsDeleteModalOpen(false);
          const ok = await onArchiveStudent(id);
          if (ok) onClose();
          return ok;
        } : undefined}
        onConfirmDelete={async (id) => {
          if (!onDeleteStudent) return false;
          const ok = await onDeleteStudent(id);
          if (ok) {
            setIsDeleteModalOpen(false);
            onClose();
          }
          return ok;
        }}
      />
      <ResetPasswordModal
        isOpen={isResetPasswordOpen && Boolean(currentStudent)}
        onClose={() => setIsResetPasswordOpen(false)}
        account={currentStudent ? {
          id: currentStudent.id,
          name: currentStudent.name,
          email: currentStudent.email || undefined,
          identifier: currentStudent.student_id,
          type: 'Student',
          avatarUrl: currentStudent.avatar_url,
        } : null}
        onReset={async (id, password) => {
          if (onResetPassword) {
            return await onResetPassword(id, password);
          }
        }}
      />
      <ExcuseStudentsModal
        isOpen={isExcuseModalOpen && Boolean(currentStudent)}
        onClose={() => setIsExcuseModalOpen(false)}
        students={
          currentStudent
            ? [{ id: currentStudent.id, name: currentStudent.name, student_id: currentStudent.student_id }]
            : []
        }
      />

      {/* Assign / Remove LSG Admin Confirmation Modal */}
      <Modal
        isOpen={isAdminRoleModalOpen && Boolean(currentStudent)}
        onClose={() => {
          if (!isUpdatingAdminRole) setIsAdminRoleModalOpen(false);
        }}
        title={currentStudent?.is_lsg_admin ? 'Remove LSG Admin Role' : 'Assign as LSG Admin'}
        maxWidth="md"
      >
        <div className="space-y-4 pt-1">
          {currentStudent?.is_lsg_admin ? (
            <p className="text-xs text-[#5B4D6B] leading-relaxed">
              Remove <strong className="text-[#24133F]">{currentStudent.name}</strong> as an LSG Admin?
              Their Admin access in the <strong className="text-[#24133F]">Presnt App</strong> will be revoked immediately and logging in with{' '}
              <span className="font-mono font-bold text-[#24133F]">{currentStudent.student_id}</span> will
              return them to student access.
            </p>
          ) : (
            <p className="text-xs text-[#5B4D6B] leading-relaxed">
              Assign <strong className="text-[#24133F]">{currentStudent?.name}</strong> as an LSG Admin?
              They will be able to log in to the <strong className="text-[#24133F]">Presnt App</strong>{' '}
              <strong className="text-[#24133F]">as Admin</strong> using their
              Student ID (<span className="font-mono font-bold text-[#24133F]">{currentStudent?.student_id}</span>)
              and existing password. You can remove this role anytime.
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#F1EEF4]">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isUpdatingAdminRole}
              onClick={() => setIsAdminRoleModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant={currentStudent?.is_lsg_admin ? 'danger' : 'primary'}
              size="sm"
              disabled={isUpdatingAdminRole}
              leftIcon={
                isUpdatingAdminRole ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : currentStudent?.is_lsg_admin ? (
                  <UserMinus className="h-3.5 w-3.5" />
                ) : (
                  <UserCheck className="h-3.5 w-3.5" />
                )
              }
              onClick={async () => {
                if (!currentStudent || isUpdatingAdminRole) return;
                setIsUpdatingAdminRole(true);
                try {
                  if (currentStudent.is_lsg_admin) {
                    await studentService.removeAsAdmin(currentStudent.id);
                    setLocalStudent((prev) =>
                      prev ? { ...prev, is_lsg_admin: false, linked_admin_id: null } : prev
                    );
                    toast.success(`Removed LSG Admin role from ${currentStudent.name}.`);
                  } else {
                    const res = await studentService.assignAsAdmin(currentStudent.id);
                    setLocalStudent((prev) =>
                      prev
                        ? { ...prev, is_lsg_admin: true, linked_admin_id: res.linked_admin_id }
                        : prev
                    );
                    toast.success(`${currentStudent.name} is now assigned as LSG Admin.`);
                  }
                  setIsAdminRoleModalOpen(false);
                  onAdminRoleChanged?.();
                } catch (err: any) {
                  toast.error(
                    err?.response?.data?.error?.message || 'Failed to update LSG Admin role.'
                  );
                } finally {
                  setIsUpdatingAdminRole(false);
                }
              }}
            >
              {isUpdatingAdminRole
                ? 'Updating…'
                : currentStudent?.is_lsg_admin
                ? 'Remove Admin'
                : 'Assign as Admin'}
            </Button>
          </div>
        </div>
      </Modal>
    </Drawer>
  );
};
