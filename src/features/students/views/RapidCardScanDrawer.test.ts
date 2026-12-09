import { describe, it, expect } from 'vitest';
import {
  sanitizePrintedCardSuffix,
  formatPrintedCardNumber,
  getLastNameSortKey,
} from './RapidCardScanDrawer';

describe('Rapid Card Scanner — Card Number Sanitization & Formatting', () => {
  it('strips redundant RFID prefix without creating double hyphens', () => {
    expect(sanitizePrintedCardSuffix('001')).toBe('001');
    expect(formatPrintedCardNumber('001')).toBe('RFID-001');

    // Leading hyphen typed by user behind RFID- label
    expect(sanitizePrintedCardSuffix('-001')).toBe('001');
    expect(formatPrintedCardNumber('-001')).toBe('RFID-001');

    // Multiple leading hyphens
    expect(sanitizePrintedCardSuffix('--001')).toBe('001');
    expect(formatPrintedCardNumber('--001')).toBe('RFID-001');

    // Pasting or typing full RFID-001
    expect(sanitizePrintedCardSuffix('RFID-001')).toBe('001');
    expect(formatPrintedCardNumber('RFID-001')).toBe('RFID-001');

    // Typing RFID--001
    expect(sanitizePrintedCardSuffix('RFID--001')).toBe('001');
    expect(formatPrintedCardNumber('RFID--001')).toBe('RFID-001');

    // Lowercase input
    expect(sanitizePrintedCardSuffix('rfid-abc')).toBe('ABC');
    expect(formatPrintedCardNumber('rfid-abc')).toBe('RFID-ABC');
  });

  it('handles empty input cleanly', () => {
    expect(sanitizePrintedCardSuffix('')).toBe('');
    expect(formatPrintedCardNumber('')).toBe('');
    expect(sanitizePrintedCardSuffix('   ')).toBe('');
    expect(formatPrintedCardNumber('   ')).toBe('');
  });

  it('sorts student names alphabetically by last name including suffixes and compound surnames', () => {
    const names = [
      'Michael Donald Nadela Denolan',
      'Aihron Gabriel Balleser',
      'Juan De la Cruz',
      'Jose Verano Blancaflor III',
      'Abad, Maria Clara',
    ];
    const sorted = [...names].sort((a, b) =>
      getLastNameSortKey(a).localeCompare(getLastNameSortKey(b), 'en', { sensitivity: 'base' })
    );
    expect(sorted).toEqual([
      'Abad, Maria Clara',
      'Aihron Gabriel Balleser',
      'Jose Verano Blancaflor III',
      'Juan De la Cruz',
      'Michael Donald Nadela Denolan',
    ]);
  });
});
