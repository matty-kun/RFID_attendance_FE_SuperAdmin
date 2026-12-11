// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ExcusedStudentsDrawer } from './ExcusedStudentsDrawer';

const mockGet = vi.fn();
const mockPost = vi.fn();
const mockDelete = vi.fn();
const mockGetStudents = vi.fn();

vi.mock('../../../services/apiClient', () => ({
  request: {
    get: (...args: any[]) => mockGet(...args),
    post: (...args: any[]) => mockPost(...args),
    delete: (...args: any[]) => mockDelete(...args),
  },
}));

vi.mock('../../students/services/studentService', () => ({
  studentService: {
    getStudents: (...args: any[]) => mockGetStudents(...args),
  },
}));

vi.mock('../../../context', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

const SESSIONS = [
  { id: 'sess-1', name: 'Morning Session', timeWindow: '08:00 AM - 12:00 PM' },
  { id: 'sess-2', name: 'Afternoon Session', timeWindow: '01:00 PM - 05:00 PM' },
];

const MOCK_STUDENTS = [
  {
    id: 'st-1',
    student_id: '25-1803',
    name: 'Raine P. Lim',
    course: 'BS Information Technology',
    year_level: 1,
    rfid_uid: null,
  },
  {
    id: 'st-2',
    student_id: '2024001',
    name: 'Corpuz, Hannah Mitz Barrientos',
    course: 'BS Computer Science',
    year_level: 2,
    rfid_uid: null,
  },
];

describe('ExcusedStudentsDrawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetStudents.mockResolvedValue({
      students: MOCK_STUDENTS,
      total: MOCK_STUDENTS.length,
      page: 1,
      limit: 500,
    });
    mockGet.mockResolvedValue({ excused: [] });
    mockPost.mockResolvedValue({
      excused_students_count: 2,
      records_created: 4,
      records_updated: 0,
    });
    mockDelete.mockResolvedValue({ records_removed: 4 });
  });

  it('fuzzy-matches pasted names/IDs and submits all selected day sessions to POST /attendance/excused', async () => {
    render(
      <ExcusedStudentsDrawer
        isOpen={true}
        onClose={vi.fn()}
        eventName="Sidlak 2026"
        dayLabel="Day 1"
        sessions={SESSIONS}
      />
    );

    // Wait for roster to load (Search Roster is default tab)
    await waitFor(() => expect(mockGetStudents).toHaveBeenCalled());

    // Switch to Paste / Upload List tab
    fireEvent.click(screen.getByRole('button', { name: /Paste \/ Upload List/i }));

    const textarea = screen.getByPlaceholderText(/Paste student names or IDs/i);
    fireEvent.change(textarea, {
      target: {
        value: '1. Corpuz, Hannah Mitz B.\n- 25-1803\nTotally Unknown Person',
      },
    });

    expect(await screen.findByText(/Matched: 2/i)).toBeTruthy();
    expect(screen.getByText(/Unmatched: 1/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Event Committee' }));
    fireEvent.click(screen.getByRole('button', { name: /Mark 2 Excused/i }));

    await waitFor(() =>
      expect(mockPost).toHaveBeenCalledWith('/attendance/excused', {
        session_ids: ['sess-1', 'sess-2'],
        student_ids: expect.arrayContaining(['st-1', 'st-2']),
        reason: 'Event Committee',
      })
    );
  });

  it('displays currently excused students and removes an excuse via DELETE /attendance/excused', async () => {
    mockGet.mockResolvedValueOnce({
      excused: [
        {
          student_id: 'st-1',
          student_number: '25-1803',
          student_name: 'Raine P. Lim',
          course: 'BS Information Technology',
          year_level: 1,
          excuse_reason: 'Sidlak Contestant',
          session_ids: ['sess-1', 'sess-2'],
          recorded_at: '2026-12-10T02:00:00Z',
          recorded_by_name: 'Super Admin',
        },
      ],
    });

    render(
      <ExcusedStudentsDrawer
        isOpen={true}
        onClose={vi.fn()}
        eventName="Sidlak 2026"
        dayLabel="Day 1"
        sessions={SESSIONS}
      />
    );

    expect(await screen.findByText('Sidlak Contestant')).toBeTruthy();
    expect(screen.getByText('2/2 sessions')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Remove/i }));

    await waitFor(() =>
      expect(mockDelete).toHaveBeenCalledWith('/attendance/excused', {
        data: {
          session_ids: ['sess-1', 'sess-2'],
          student_ids: ['st-1'],
        },
      })
    );
  });
});
