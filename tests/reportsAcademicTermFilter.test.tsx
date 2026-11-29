// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import React from 'react';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { ReportsPage } from '../src/pages/ReportsPage';
import * as AcademicTermContext from '../src/context/AcademicTermContext';
import { adminService } from '../src/services/adminService';
import { request } from '../src/services/apiClient';

describe('ReportsPage - Academic Term Filter Scoping', () => {
  const mockTerm1 = {
    id: 'term-sem1',
    school_year: '2026-2027',
    semester: '1st Sem',
    is_active: false,
    start_date: '2026-08-01T00:00:00Z',
    end_date: '2026-10-31T00:00:00Z',
    created_at: '2026-07-01T00:00:00Z',
    updated_at: '2026-07-01T00:00:00Z',
  };

  const mockTerm2 = {
    id: 'term-sem2',
    school_year: '2026-2027',
    semester: '2nd Sem',
    is_active: true,
    start_date: '2026-11-01T00:00:00Z',
    end_date: '2027-03-31T00:00:00Z',
    created_at: '2026-10-01T00:00:00Z',
    updated_at: '2026-10-01T00:00:00Z',
  };

  const mockEvents = [
    {
      id: 'ev-sem1-intrams',
      name: 'SIDLAK 2026: University Intramurals',
      start_date: '2026-10-25T00:00:00Z',
      end_date: '2026-10-30T00:00:00Z',
    },
    {
      id: 'ev-sem2-citefest',
      name: 'Cite Fest',
      start_date: '2026-11-04T00:00:00Z',
      end_date: '2026-11-05T00:00:00Z',
    },
    {
      id: 'ev-sem2-test',
      name: 'Test Fest 2nd Sem',
      start_date: '2026-12-01T00:00:00Z',
      end_date: '2026-12-02T00:00:00Z',
    },
  ];

  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();

    vi.spyOn(adminService, 'getEvents').mockResolvedValue(mockEvents as any);
    vi.spyOn(adminService, 'getSessions').mockResolvedValue([]);
    vi.spyOn(request, 'get').mockResolvedValue({
      summary: { studentsCheckedIn: 10, timeIns: 10, timeOuts: 5, totalScans: 15 },
      trend: [],
      sessions: [],
      checkpoints: [],
      courses: [],
      rows: [],
      rowTotal: 0,
      sessionsOptions: ['Morning Session', 'Afternoon Session'],
      courseOptions: ['BSCS', 'BSIT'],
      locationOptions: ['Gym Gate 1'],
    });
  });

  it('only shows events belonging to the active 2nd Sem and excludes 1st Sem events', async () => {
    vi.spyOn(AcademicTermContext, 'useAcademicTerm').mockReturnValue({
      activeTerm: mockTerm2,
      selectedTerm: mockTerm2,
      terms: [mockTerm1, mockTerm2],
      isLoading: false,
      error: null,
      setSelectedTerm: vi.fn(),
      activateTerm: vi.fn(),
      createTerm: vi.fn(),
      updateTerm: vi.fn(),
      refreshTerms: vi.fn(),
    });

    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

    // Wait for the Events dropdown button to render
    const eventDropdownButton = await screen.findByRole('button', { name: /all events/i });
    expect(eventDropdownButton).toBeTruthy();

    // Click to open the Event dropdown
    fireEvent.click(eventDropdownButton);

    // 2nd Sem events should be present in the dropdown options
    expect(await screen.findByRole('option', { name: 'Cite Fest' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Test Fest 2nd Sem' })).toBeTruthy();

    // 1st Sem event (SIDLAK 2026) MUST NOT be present in 2nd Sem
    expect(screen.queryByRole('option', { name: 'SIDLAK 2026: University Intramurals' })).toBeNull();
  });

  it('only shows 1st Sem events when viewing 1st Sem and excludes 2nd Sem events', async () => {
    vi.spyOn(AcademicTermContext, 'useAcademicTerm').mockReturnValue({
      activeTerm: mockTerm2,
      selectedTerm: mockTerm1,
      terms: [mockTerm1, mockTerm2],
      isLoading: false,
      error: null,
      setSelectedTerm: vi.fn(),
      activateTerm: vi.fn(),
      createTerm: vi.fn(),
      updateTerm: vi.fn(),
      refreshTerms: vi.fn(),
    });

    render(
      <BrowserRouter>
        <ReportsPage />
      </BrowserRouter>
    );

    const eventDropdownButton = await screen.findByRole('button', { name: /all events/i });
    expect(eventDropdownButton).toBeTruthy();

    fireEvent.click(eventDropdownButton);

    // 1st Sem event should be present
    expect(await screen.findByRole('option', { name: 'SIDLAK 2026: University Intramurals' })).toBeTruthy();

    // 2nd Sem events MUST NOT be present
    expect(screen.queryByRole('option', { name: 'Cite Fest' })).toBeNull();
    expect(screen.queryByRole('option', { name: 'Test Fest 2nd Sem' })).toBeNull();
  });
});
