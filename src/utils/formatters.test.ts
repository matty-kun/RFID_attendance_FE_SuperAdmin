import { describe, expect, it } from 'vitest';
import { formatStudentName } from './formatters';

describe('formatStudentName (ADL-08)', () => {
  it('converts Last, First Middle names into First Middle Last format', () => {
    expect(formatStudentName('Bainco, Kenneth Joseph Sebanes')).toBe('Kenneth Joseph Sebanes Bainco');
    expect(formatStudentName('Blancaflor, Jose Verano Iii')).toBe('Jose Verano III Blancaflor');
    expect(formatStudentName('De la Cruz, Juan Jr.')).toBe('Juan Jr. De la Cruz');
  });

  it('preserves already standardized First Last names and trims extra whitespace', () => {
    expect(formatStudentName('Jan Matthew Vargas')).toBe('Jan Matthew Vargas');
    expect(formatStudentName('  Xyrah   Luzylle  Daquipil  ')).toBe('Xyrah Luzylle Daquipil');
    expect(formatStudentName('')).toBe('');
    expect(formatStudentName(null)).toBe('');
  });
});
