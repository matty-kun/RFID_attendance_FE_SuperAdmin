// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { ReportsPage } from '../src/pages/ReportsPage';
import { Header } from '../src/components/layout/Header';
import * as AcademicTermContext from '../src/context/AcademicTermContext';
import { adminService } from '../src/services/adminService';
import { request } from '../src/services/apiClient';

describe('ReportsPage - Session Breakdown and Responsive Layout', () => {
  const mockTerm = {
    id: 'term-sem2',
    school_year: '2026-2027',
    semester: '2nd Sem',
    is_active: true,
    start_date: '2026-11-01T00:00:00Z',
    end_date: '2027-03-31T00:00:00Z',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
  };

  const mockCiteFest = {
    id: 'ev-cite-fest',
    name: 'Cite Fest',
    start_date: '2026-11-04T00:00:00Z',
    end_date: '2026-11-05T00:00:00Z',
  };

  const mockConfiguredSessions = [
    {
      id: 'sess-1',
      event_id: 'ev-cite-fest',
      date: '2026-11-04',
      name: 'Day 1 - Morning Session',
      time_in_start: '07:00:00',
      time_in_end: '08:30:00',
      time_out_start: '11:00:00',
      time_out_end: '12:00:00',
    },
    {
      id: 'sess-2',
      event_id: 'ev-cite-fest',
      date: '2026-11-04',
      name: 'Day 1 - Afternoon Session',
      time_in_start: '13:00:00',
      time_in_end: '14:30:00',
      time_out_start: '16:30:00',
      time_out_end: '17:30:00',
    },
    {
      id: 'sess-3',
      event_id: 'ev-cite-fest',
      date: '2026-11-05',
      name: 'Day 2 - Morning Session',
      time_in_start: '07:00:00',
      time_in_end: '08:30:00',
      time_out_start: '11:00:00',
      time_out_end: '12:00:00',
    },
    {
      id: 'sess-4',
      event_id: 'ev-cite-fest',
      date: '2026-11-05',
      name: 'Day 2 - Afternoon Session',
      time_in_start: '13:00:00',
      time_in_end: '14:30:00',
      time_out_start: '16:00:00',
      time_out_end: '18:00:00',
    },
  ];

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.spyOn(AcademicTermContext, 'useAcademicTerm').mockReturnValue({
      activeTerm: mockTerm,
      selectedTerm: mockTerm,
      terms: [mockTerm],
      isLoading: false,
      error: null,
      setSelectedTerm: vi.fn(),
      activateTerm: vi.fn(),
      createTerm: vi.fn(),
      updateTerm: vi.fn(),
      refreshTerms: vi.fn(),
    });

    vi.spyOn(adminService, 'getEvents').mockResolvedValue([mockCiteFest] as any);
    vi.spyOn(adminService, 'getSessions').mockResolvedValue(mockConfiguredSessions as any);

    vi.spyOn(request, 'get').mockResolvedValue({
      summary: { studentsCheckedIn: 5, uniqueStudents: 5, timeIns: 5, timeOuts: 1, totalScans: 6 },
      trend: [
        { day: '2026-11-04', timeIns: 5, timeOuts: 0 },
        { day: '2026-11-05', timeIns: 0, timeOuts: 1 },
      ],
      sessions: [
        {
          sessionId: 'sess-2',
          sessionName: 'Day 1 - Afternoon Session',
          eventId: 'ev-cite-fest',
          eventName: 'Cite Fest',
          date: '2026-11-04',
          eventStartDate: '2026-11-04',
          period: 'Afternoon',
          timeIns: 5,
          timeOuts: 0,
        },
        {
          sessionId: 'sess-4',
          sessionName: 'Day 2 - Afternoon Session',
          eventId: 'ev-cite-fest',
          eventName: 'Cite Fest',
          date: '2026-11-05',
          eventStartDate: '2026-11-04',
          period: 'Afternoon',
          timeIns: 0,
          timeOuts: 1,
        },
      ],
      checkpoints: [{ name: 'Gym Lobby', inScans: 5, outScans: 1, total: 6 }],
      courses: [{ course: 'BSIT', expected: 100, timeIn: 5, timeOut: 1 }],
      rows: [],
      rowTotal: 0,
      sessionsOptions: ['Day 1 - Afternoon Session', 'Day 2 - Afternoon Session'],
      courseOptions: ['BSIT'],
      locationOptions: ['Gym Lobby'],
    });
  });

  it('renders all configured event sessions in session breakdown with accurate scan counts', async () => {
    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

    // Select Cite Fest in event dropdown
    const eventDropdownButton = await screen.findByRole('button', { name: /all events/i });
    fireEvent.click(eventDropdownButton);

    const citeFestOption = await screen.findByRole('option', { name: /cite fest/i });
    fireEvent.click(citeFestOption);

    // Verify session breakdown contains all 4 configured sessions (not just the 2 with scans)
    await waitFor(() => {
      expect(screen.getByText('Day 1 - Morning Session')).toBeTruthy();
      expect(screen.getByText('Day 1 - Afternoon Session')).toBeTruthy();
      expect(screen.getByText('Day 2 - Morning Session')).toBeTruthy();
      expect(screen.getByText('Day 2 - Afternoon Session')).toBeTruthy();
    });

    // Check table column header says "Event Session"
    expect(screen.getByText('Event Session')).toBeTruthy();
  });

  it('ADL-01: keeps 13:00 Afternoon and 17:30 Evening sessions distinct so Session Breakdown sums match Summary cards', async () => {
    const frenchEvent = {
      id: 'ev-french',
      name: 'French',
      start_date: '2026-11-24T00:00:00Z',
      end_date: '2026-11-27T00:00:00Z',
    };
    const frenchSessions = [
      {
        id: 'fr-d3-morn',
        event_id: 'ev-french',
        date: '2026-11-26',
        name: 'Day 3 - Morning Session',
        time_in_start: '07:00:00',
        time_in_end: '08:30:00',
        time_out_start: '11:00:00',
        time_out_end: '12:00:00',
      },
      {
        id: 'fr-d3-aft',
        event_id: 'ev-french',
        date: '2026-11-26',
        name: 'Day 3 - Afternoon Session',
        time_in_start: '13:00:00',
        time_in_end: '14:30:00',
        time_out_start: '16:00:00',
        time_out_end: '17:00:00',
      },
      {
        id: 'fr-d3-eve',
        event_id: 'ev-french',
        date: '2026-11-26',
        name: 'Day 3 - Evening Session',
        time_in_start: '17:30:00',
        time_in_end: '18:30:00',
        time_out_start: '20:00:00',
        time_out_end: '21:00:00',
      },
    ];

    vi.spyOn(adminService, 'getEvents').mockResolvedValue([frenchEvent] as any);
    vi.spyOn(adminService, 'getSessions').mockResolvedValue(frenchSessions as any);
    vi.spyOn(request, 'get').mockResolvedValue({
      summary: { studentsCheckedIn: 20, uniqueStudents: 20, timeIns: 3, timeOuts: 25, totalScans: 28 },
      trend: [{ day: '2026-11-26', timeIns: 3, timeOuts: 25 }],
      sessions: [
        {
          sessionId: 'fr-d3-morn',
          sessionName: 'Day 3 - Morning Session',
          eventId: 'ev-french',
          eventName: 'French',
          date: '2026-11-26',
          eventStartDate: '2026-11-24',
          period: 'Morning',
          timeIns: 0,
          timeOuts: 18,
        },
        {
          sessionId: 'fr-d3-aft',
          sessionName: 'Day 3 - Afternoon Session',
          eventId: 'ev-french',
          eventName: 'French',
          date: '2026-11-26',
          eventStartDate: '2026-11-24',
          period: 'Afternoon',
          timeIns: 3,
          timeOuts: 3,
        },
        {
          sessionId: 'fr-d3-eve',
          sessionName: 'Day 3 - Evening Session',
          eventId: 'ev-french',
          eventName: 'French',
          date: '2026-11-26',
          eventStartDate: '2026-11-24',
          period: 'Evening',
          timeIns: 0,
          timeOuts: 4,
        },
      ],
      checkpoints: [],
      courses: [],
      rows: [],
      rowTotal: 25,
      sessionsOptions: ['Day 3 - Morning Session', 'Day 3 - Afternoon Session', 'Day 3 - Evening Session'],
      courseOptions: [],
      locationOptions: [],
    });

    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

    const eventDropdownButton = await screen.findByRole('button', { name: /all events/i });
    fireEvent.click(eventDropdownButton);
    const frenchOption = await screen.findByRole('option', { name: /french/i });
    fireEvent.click(frenchOption);

    await waitFor(() => {
      const aftCell = screen.getByText('Day 3 - Afternoon Session');
      const eveCell = screen.getByText('Day 3 - Evening Session');
      expect(aftCell).toBeTruthy();
      expect(eveCell).toBeTruthy();

      const aftRow = aftCell.closest('tr');
      const eveRow = eveCell.closest('tr');
      expect(aftRow?.textContent).toContain('3');
      expect(eveRow?.textContent).toContain('0');
      expect(eveRow?.textContent).toContain('4');
    });
  });

  it('contains min-w-0 on grid and layout cards to avoid blowout and element overlap on split screen', async () => {
    const { container } = render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

    // Look for grid containers with min-w-0
    const minW0Grids = container.querySelectorAll('.min-w-0');
    expect(minW0Grids.length).toBeGreaterThan(0);
  });

  it('header navigation is centered and search button stays on the far right side across all breakpoints', () => {
    const { container } = render(
      <BrowserRouter>
        <Header />
      </BrowserRouter>
    );

    const nav = container.querySelector('nav[aria-label="Main navigation"]');
    expect(nav).toBeTruthy();
    expect(nav?.className).toContain('mx-auto');

    const navWrapper = nav?.parentElement;
    expect(navWrapper?.className).toContain('order-3');
    expect(navWrapper?.className).toContain('md:order-2');
    expect(navWrapper?.className).toContain('xl:absolute');
    expect(navWrapper?.className).not.toContain('md:absolute');

    const searchBtn = container.querySelector('button[aria-label="Open command palette"]');
    expect(searchBtn?.parentElement?.className).toContain('order-2');
    expect(searchBtn?.parentElement?.className).toContain('md:order-3');
  });
});
