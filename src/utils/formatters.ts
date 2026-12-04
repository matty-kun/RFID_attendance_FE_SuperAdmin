/**
 * Formats a numeric student year level into an ordinal year string.
 * Example: 1 -> '1st Year', 2 -> '2nd Year', 3 -> '3rd Year', 4 -> '4th Year'
 */
export function formatYearLevel(year?: number | null): string {
  if (!year) return '—';
  const suffix = year === 1 ? 'st' : year === 2 ? 'nd' : year === 3 ? 'rd' : 'th';
  return `${year}${suffix} Year`;
}

const ROMAN_SUFFIX_REGEX = /^(?:I|II|III|IV|V|VI|VII|VIII|IX|X)$/i;

function normalizeNameWord(word: string): string {
  if (!word) return word;
  if (ROMAN_SUFFIX_REGEX.test(word)) return word.toUpperCase();
  if (/^(?:JR\.?|SR\.?)$/i.test(word)) {
    return `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}`;
  }
  return word;
}

/**
 * Standardizes student names across all views and exports into a consistent "First [Middle] Last" format.
 * Safely converts comma-delimited "Last, First Middle" entries without guessing multi-word surnames.
 * Example: "Bainco, Kenneth Joseph Sebanes" -> "Kenneth Joseph Sebanes Bainco"
 *          "Jan Matthew Vargas" -> "Jan Matthew Vargas"
 */
export function formatStudentName(rawName?: string | null): string {
  if (!rawName) return '';
  const cleaned = rawName.trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';

  const commaIdx = cleaned.indexOf(',');
  if (commaIdx > 0) {
    const lastPart = cleaned.slice(0, commaIdx).trim();
    const firstPart = cleaned.slice(commaIdx + 1).trim();
    if (lastPart && firstPart) {
      return `${firstPart} ${lastPart}`
        .split(' ')
        .map(normalizeNameWord)
        .join(' ');
    }
  }

  return cleaned.split(' ').map(normalizeNameWord).join(' ');
}
