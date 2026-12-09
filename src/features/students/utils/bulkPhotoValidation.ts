import JSZip from 'jszip';
import { formatStudentName } from '../../../utils/formatters';

export type PhotoMatchStatus = 'matched' | 'overwrite' | 'unmatched';

export interface MinimalStudentForMatching {
  id: string;
  student_id?: string | null;
  name?: string | null;
  course?: string | null;
  avatar_url?: string | null;
  rfid_uid?: string | null;
}

export interface ParsedStudentPhoto {
  id: string; // unique key for list rendering
  fileName: string;
  candidateStudentId: string;
  mimeType: string;
  previewUrl: string;
  base64Data: string;
  rawBlob?: Blob;
  status: PhotoMatchStatus;
  matchedStudent?: MinimalStudentForMatching;
  errorReason?: string;
}

export interface BulkPhotoParseResult {
  photos: ParsedStudentPhoto[];
  matchedCount: number;
  overwriteCount: number;
  unmatchedCount: number;
  totalImages: number;
}

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp|jfif)$/i;
const KNOWN_NON_IMAGE_EXTENSIONS = /\.(pdf|docx?|xlsx?|pptx?|txt|csv|gdoc|gsheet|gslides|gform|mp4|mov|mp3|zip|rar|7z|exe|lnk|ini|ds_store)$/i;

/**
 * Detects JPEG, PNG, or WebP from the file's leading magic bytes so Google Drive
 * photos renamed without a file extension (e.g. "Barera, Nhoimei K") are still imported.
 */
export async function detectImageMimeFromBlob(blob: Blob): Promise<string | null> {
  try {
    const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
      return 'image/jpeg';
    }
    if (
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47 &&
      header[4] === 0x0d &&
      header[5] === 0x0a &&
      header[6] === 0x1a &&
      header[7] === 0x0a
    ) {
      return 'image/png';
    }
    if (
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
    ) {
      return 'image/webp';
    }
  } catch {
    // ignore read failures
  }
  return null;
}

export async function isSupportedImageFile(name: string, blob: Blob): Promise<{ supported: boolean; mimeType: string }> {
  const baseName = name.split(/[/\\]/).pop() || name;
  if (!baseName || baseName.startsWith('._') || baseName.toLowerCase() === '.ds_store') {
    return { supported: false, mimeType: '' };
  }
  if (SUPPORTED_EXTENSIONS.test(baseName)) {
    return { supported: true, mimeType: blob.type || getMimeTypeFromFilename(baseName) };
  }
  if (KNOWN_NON_IMAGE_EXTENSIONS.test(baseName)) {
    return { supported: false, mimeType: '' };
  }
  if (blob.type && /^image\/(jpe?g|png|webp)$/i.test(blob.type)) {
    return { supported: true, mimeType: blob.type };
  }
  const sniffed = await detectImageMimeFromBlob(blob);
  if (sniffed) {
    return { supported: true, mimeType: sniffed };
  }
  return { supported: false, mimeType: '' };
}

export function extractStudentIdFromFilename(rawName: string): string {
  // Strip any directory paths (from zip archives or folder drops) and surrounding whitespace
  const baseName = (rawName.split(/[/\\]/).pop() || rawName).trim();
  // Strip one or more trailing image extensions (e.g. ".jpg", ".jpg.jpg", ".JPG", ".jfif")
  const withoutImageExts = baseName.replace(/(?:\.(?:jpe?g|png|webp|jfif))+$/i, '');
  // Preserve extensionless names with dots like "Name. Jr" or "Name. Jatico"
  return withoutImageExts.trim();
}

export function getMimeTypeFromFilename(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'webp':
      return 'image/webp';
    case 'jpg':
    case 'jpeg':
    default:
      return 'image/jpeg';
  }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to convert image to base64.'));
        }
      };
      reader.onerror = () => reject(new Error('Failed reading image file.'));
      reader.readAsDataURL(blob);
    });
  }

  // Node.js / test environment fallback
  const arrayBuffer = await blob.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);
  const mimeType = blob.type || 'image/jpeg';
  return `data:${mimeType};base64,${buffer.toString('base64')}`;
}

/**
 * Resizes and compresses an image blob client-side (max 400x400, JPEG 0.82 -> ~25-50 KB)
 * so 700+ student avatars stay well under Supabase's 1 GB free storage tier and don't spike browser RAM.
 * Falls back to blobToBase64 in non-browser/test environments or if decoding fails.
 */
export async function compressAvatarBlob(
  blob: Blob,
  maxDimension = 400,
  quality = 0.82
): Promise<string> {
  if (typeof document === 'undefined') {
    return blobToBase64(blob);
  }

  try {
    let sourceWidth = 0;
    let sourceHeight = 0;
    let drawSource: CanvasImageSource | null = null;
    let cleanup: (() => void) | null = null;

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      sourceWidth = bitmap.width;
      sourceHeight = bitmap.height;
      drawSource = bitmap;
      cleanup = () => bitmap.close();
    } else if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objUrl;
      });
      sourceWidth = img.naturalWidth || img.width;
      sourceHeight = img.naturalHeight || img.height;
      drawSource = img;
      cleanup = () => URL.revokeObjectURL(objUrl);
    }

    if (!drawSource || sourceWidth <= 0 || sourceHeight <= 0) {
      cleanup?.();
      return blobToBase64(blob);
    }

    const scale = Math.min(1, maxDimension / Math.max(sourceWidth, sourceHeight));
    const targetWidth = Math.max(1, Math.round(sourceWidth * scale));
    const targetHeight = Math.max(1, Math.round(sourceHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cleanup?.();
      return blobToBase64(blob);
    }

    // White backdrop prevents transparent PNGs from turning black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetWidth, targetHeight);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(drawSource, 0, 0, targetWidth, targetHeight);
    cleanup?.();

    const compressed = canvas.toDataURL('image/jpeg', quality);
    if (compressed && compressed.startsWith('data:image/jpeg')) {
      return compressed;
    }
    return blobToBase64(blob);
  } catch {
    return blobToBase64(blob);
  }
}

// Exclude single-letter 'v' so middle initial "V." (Verano, Vargas, etc.) is never mistaken for Roman numeral V.
// Include 'lll' (three lowercase L's) commonly mistyped for Roman numeral III.
const NAME_SUFFIX_TOKENS = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'vi', 'lll']);

function normalizeSuffixToken(token: string | null): string | null {
  if (!token) return null;
  return token === 'lll' ? 'iii' : token;
}

function normalizeTextTokens(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function stripCopySuffix(raw: string): string {
  return raw
    .trim()
    .replace(/\s*\(\d+\)$/, '')
    .replace(/[-_\s]copy$/i, '')
    .trim();
}

function splitSuffix(tokens: string[]): { core: string[]; suffix: string | null } {
  if (tokens.length >= 2 && NAME_SUFFIX_TOKENS.has(tokens[tokens.length - 1])) {
    return { core: tokens.slice(0, -1), suffix: normalizeSuffixToken(tokens[tokens.length - 1]) };
  }
  return { core: tokens, suffix: null };
}

function startsWithTokens(haystack: string[], prefix: string[]): boolean {
  if (prefix.length === 0 || haystack.length < prefix.length) return false;
  return prefix.every((tok, idx) => haystack[idx] === tok);
}

function endsWithTokens(haystack: string[], suffix: string[]): boolean {
  if (suffix.length === 0 || haystack.length < suffix.length) return false;
  const offset = haystack.length - suffix.length;
  return suffix.every((tok, idx) => haystack[offset + idx] === tok);
}

function damerauLevenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1);
      }
      dp[i][j] = val;
    }
  }
  return dp[la][lb];
}

function tokenSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  const minLen = Math.min(a.length, b.length);
  if (minLen < 3) return 0;
  const dist = damerauLevenshteinDistance(a, b);
  if (maxLen <= 6 && dist <= 1) return 0.88;
  if (maxLen >= 7 && dist <= 2) return 1 - dist / maxLen;
  return 0;
}

function buildAdjacentCompacts(tokens: string[]): Set<string> {
  const compacts = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    let acc = tokens[i];
    compacts.add(acc);
    for (let j = i + 1; j < Math.min(tokens.length, i + 4); j++) {
      acc += tokens[j];
      compacts.add(acc);
    }
  }
  return compacts;
}

interface PreparedStudentName {
  student: MinimalStudentForMatching;
  fullKey: string;
  compactFull: string;
  coreTokens: string[];
  compactCore: string;
  adjacentCompacts: Set<string>;
  suffix: string | null;
}

/**
 * Matches a photo filename written as a student name against the student roster.
 * Case-insensitive, spacing-insensitive, and tolerant of minor typos, missing commas,
 * merged/split spaces (e.g. "De la Cruz" vs "DelaCruz"), and partial middle names.
 * Refuses ambiguous ties so photos are never paired to the wrong student.
 */
export function findStudentByName(
  rawCandidate: string,
  existingStudents: MinimalStudentForMatching[]
): MinimalStudentForMatching | undefined {
  if (!rawCandidate || existingStudents.length === 0) return undefined;
  const cleaned = stripCopySuffix(rawCandidate)
    .replace(/[-.\s]+(?:bsit|bscs|bsis|bscpe|bsece)(?:\s*[-–]?\s*[1-4])?$/i, '')
    .replace(/\.+$/, '')
    .trim();
  if (!cleaned || /^\d[\d\s-]*$/.test(cleaned)) return undefined;

  const preparedStudents: PreparedStudentName[] = existingStudents
    .filter((s) => Boolean(s.name && s.name.trim()))
    .map((student) => {
      const standardized = formatStudentName(student.name);
      const rawTokens = normalizeTextTokens(standardized);
      const { core, suffix } = splitSuffix(rawTokens);
      // Also preserve suffix inside core tokens in case suffix sits before last name
      // (e.g., "Jose Verano III Blancaflor" from "Blancaflor, Jose Verano Iii")
      const withoutInternalSuffix = core.filter((t) => !NAME_SUFFIX_TOKENS.has(t));
      const internalSuffix =
        suffix ?? rawTokens.find((t) => NAME_SUFFIX_TOKENS.has(t)) ?? null;
      return {
        student,
        fullKey: rawTokens.join(' '),
        compactFull: rawTokens.join(''),
        coreTokens: withoutInternalSuffix,
        compactCore: withoutInternalSuffix.join(''),
        adjacentCompacts: buildAdjacentCompacts(withoutInternalSuffix),
        suffix: internalSuffix,
      };
    });

  // Case 1: Comma-delimited "Last, First [Middle / Middle Initial] [Suffix]"
  const commaIdx = cleaned.indexOf(',');
  let candidateSuffix: string | null = null;
  let candidateCoreTokens: string[] = [];

  if (commaIdx > 0) {
    const rawLast = cleaned.slice(0, commaIdx).trim();
    const rawRest = cleaned.slice(commaIdx + 1).trim();
    const lastParsed = splitSuffix(normalizeTextTokens(rawLast));
    const restParsed = splitSuffix(normalizeTextTokens(rawRest));
    candidateSuffix = restParsed.suffix ?? lastParsed.suffix;
    const lastTokens = lastParsed.core.filter((t) => !NAME_SUFFIX_TOKENS.has(t));
    const restTokens = restParsed.core.filter((t) => !NAME_SUFFIX_TOKENS.has(t));
    candidateCoreTokens = [...restTokens, ...lastTokens];

    if (lastTokens.length > 0 && restTokens.length > 0) {
      let firstTokens = restTokens;
      let middleInitial: string | null = null;
      if (restTokens.length >= 2 && restTokens[restTokens.length - 1].length === 1) {
        middleInitial = restTokens[restTokens.length - 1];
        firstTokens = restTokens.slice(0, -1);
      }

      const lastCompact = lastTokens.join('');
      const restCompact = restTokens.join('');
      const firstCompact = firstTokens.join('');

      const exactMatches: MinimalStudentForMatching[] = [];
      const relaxedMatches: MinimalStudentForMatching[] = [];

      for (const entry of preparedStudents) {
        if (candidateSuffix && entry.suffix && candidateSuffix !== entry.suffix) continue;

        const tokenLastMatch = endsWithTokens(entry.coreTokens, lastTokens);
        const compactLastMatch = !tokenLastMatch && entry.compactCore.endsWith(lastCompact);
        if (!tokenLastMatch && !compactLastMatch) continue;

        if (tokenLastMatch) {
          const beforeLast = entry.coreTokens.slice(0, entry.coreTokens.length - lastTokens.length);
          if (beforeLast.length === 0) continue;
          const beforeLastCompact = beforeLast.join('');

          // Exact full first+middle match (e.g. "Corpuz, Hannah Mitz Barrientos")
          if (
            !middleInitial &&
            ((beforeLast.length === restTokens.length && startsWithTokens(beforeLast, restTokens)) ||
              beforeLastCompact === restCompact)
          ) {
            exactMatches.push(entry.student);
            continue;
          }

          // First name prefix match + optional middle initial check (e.g. "Corpuz, Hannah Mitz B.")
          if (startsWithTokens(beforeLast, firstTokens) || beforeLastCompact.startsWith(firstCompact)) {
            const middleTokens = startsWithTokens(beforeLast, firstTokens)
              ? beforeLast.slice(firstTokens.length)
              : [];
            const remainingCompact = beforeLastCompact.slice(firstCompact.length);
            if (middleInitial) {
              if (
                (middleTokens.length > 0 && middleTokens[0].startsWith(middleInitial)) ||
                remainingCompact.startsWith(middleInitial)
              ) {
                exactMatches.push(entry.student);
              } else if (middleTokens.length === 0 && remainingCompact.length === 0) {
                // Student record has no middle name stored; allow as relaxed unique fallback
                relaxedMatches.push(entry.student);
              }
            } else {
              relaxedMatches.push(entry.student);
            }
          }
        } else {
          // Spacing-insensitive surname match (e.g. "DelaCruz, Juan M." vs "De la Cruz, Juan Mendoza")
          const beforeLastCompact = entry.compactCore.slice(0, entry.compactCore.length - lastCompact.length);
          if (!beforeLastCompact) continue;

          if (!middleInitial && beforeLastCompact === restCompact) {
            exactMatches.push(entry.student);
          } else if (beforeLastCompact.startsWith(firstCompact)) {
            const remainingCompact = beforeLastCompact.slice(firstCompact.length);
            if (middleInitial) {
              if (remainingCompact.startsWith(middleInitial)) {
                exactMatches.push(entry.student);
              } else if (remainingCompact.length === 0) {
                relaxedMatches.push(entry.student);
              }
            } else {
              relaxedMatches.push(entry.student);
            }
          }
        }
      }

      if (exactMatches.length === 1) return exactMatches[0];
      if (exactMatches.length > 1) return undefined; // Ambiguous exact tie — never guess wrong
      if (relaxedMatches.length === 1) return relaxedMatches[0];
      if (relaxedMatches.length > 1) return undefined; // Ambiguous relaxed tie
    }
  } else {
    // Case 2: Non-comma "First [Middle / Middle Initial] Last" or "Last First [M.]"
    const candidateTokens = normalizeTextTokens(cleaned);
    if (candidateTokens.length === 0) return undefined;
    const candidateFullKey = candidateTokens.join(' ');
    const candidateCompactFull = candidateTokens.join('');

    const directExact = preparedStudents.filter(
      (e) => e.fullKey === candidateFullKey || e.compactFull === candidateCompactFull
    );
    if (directExact.length === 1) return directExact[0].student;
    if (directExact.length > 1) return undefined;

    const { core: candCore, suffix: candSuffix } = splitSuffix(candidateTokens);
    candidateSuffix = normalizeSuffixToken(
      candSuffix ?? candidateTokens.find((t) => NAME_SUFFIX_TOKENS.has(t)) ?? null
    );
    candidateCoreTokens = candCore.filter((t) => !NAME_SUFFIX_TOKENS.has(t));

    // Support "Hannah Mitz B. Corpuz" where single-letter token precedes last name
    if (candidateCoreTokens.length >= 2) {
      const singleIdx = candidateCoreTokens.findIndex(
        (t, idx) => idx > 0 && idx < candidateCoreTokens.length - 1 && t.length === 1
      );
      if (singleIdx > 0) {
        const firstPart = candidateCoreTokens.slice(0, singleIdx);
        const midInit = candidateCoreTokens[singleIdx];
        const lastPart = candidateCoreTokens.slice(singleIdx + 1);
        const matches = preparedStudents.filter((entry) => {
          if (candidateSuffix && entry.suffix && candidateSuffix !== entry.suffix) return false;
          if (!startsWithTokens(entry.coreTokens, firstPart) || !endsWithTokens(entry.coreTokens, lastPart)) {
            return false;
          }
          const mid = entry.coreTokens.slice(firstPart.length, entry.coreTokens.length - lastPart.length);
          return mid.length > 0 && mid[0].startsWith(midInit);
        });
        if (matches.length === 1) return matches[0].student;
        if (matches.length > 1) return undefined;
      }
    }
  }

  // Case 3: Fuzzy / spacing-insensitive "most of the name matches" fallback
  if (candidateCoreTokens.length === 0) return undefined;
  const candCompact = candidateCoreTokens.join('');
  const candAdjacentCompacts = buildAdjacentCompacts(candidateCoreTokens);
  const candMultiCharTokens = candidateCoreTokens.filter((t) => t.length >= 2);

  const scored: Array<{ student: MinimalStudentForMatching; score: number }> = [];

  for (const entry of preparedStudents) {
    if (candidateSuffix && entry.suffix && candidateSuffix !== entry.suffix) continue;
    if (entry.coreTokens.length === 0) continue;

    // 3a. Whole-string spacing-insensitive match (e.g. "hannahmitzcorpuz" vs "Hannah Mitz Corpuz")
    if (candCompact.length >= 6) {
      if (entry.compactCore === candCompact) {
        scored.push({ student: entry.student, score: 1 });
        continue;
      }
      // Reordered compact match for single-blob no-space filenames (e.g. "corpuzhannahmitz")
      if (candMultiCharTokens.length === 1 && entry.compactCore.length >= 6) {
        const dist = damerauLevenshteinDistance(candCompact, entry.compactCore);
        const maxLen = Math.max(candCompact.length, entry.compactCore.length);
        const compactSim = 1 - dist / maxLen;
        if (compactSim >= 0.82) {
          scored.push({ student: entry.student, score: compactSim });
          continue;
        }
        // Check if all student tokens appear inside the single spaceless filename
        const matchedLen = entry.coreTokens.reduce(
          (acc, tok) => (tok.length >= 2 && candCompact.includes(tok) ? acc + tok.length : acc),
          0
        );
        const coverage = matchedLen / Math.max(1, candCompact.length);
        const studentCov = matchedLen / Math.max(1, entry.compactCore.length);
        if (coverage >= 0.78 && studentCov >= 0.6) {
          scored.push({ student: entry.student, score: (coverage + studentCov) / 2 });
          continue;
        }
      }
    }

    // Need at least 2 multi-char tokens (or 1 merged token matching >=2 student tokens) to avoid single-word false positives
    if (candMultiCharTokens.length < 2) {
      const mergedMatch = candMultiCharTokens.length === 1 && entry.adjacentCompacts.has(candMultiCharTokens[0]);
      if (!mergedMatch) continue;
    }

    // 3b. Order-independent token + merged-space + typo-tolerant scoring
    const usedStudentIndices = new Set<number>();
    let matchedCandWeight = 0;
    let totalCandWeight = 0;
    let matchedMultiCharCount = 0;

    for (const ct of candidateCoreTokens) {
      const weight = ct.length === 1 ? 0.35 : 1;
      totalCandWeight += weight;

      // Exact token match
      const exactIdx = entry.coreTokens.findIndex((st, idx) => !usedStudentIndices.has(idx) && st === ct);
      if (exactIdx !== -1) {
        usedStudentIndices.add(exactIdx);
        matchedCandWeight += weight;
        if (ct.length >= 2) matchedMultiCharCount++;
        continue;
      }

      // Merged-space match: candidate "delacruz" matches student ["de", "la", "cruz"]
      if (ct.length >= 4 && entry.adjacentCompacts.has(ct)) {
        matchedCandWeight += weight;
        matchedMultiCharCount++;
        continue;
      }

      // Split-space match: candidate ["de", "la", "cruz"] matches student "delacruz"
      if (ct.length >= 2 && entry.coreTokens.some((st) => st.length >= 4 && candAdjacentCompacts.has(st) && st.includes(ct))) {
        matchedCandWeight += weight;
        matchedMultiCharCount++;
        continue;
      }

      // Single-letter middle initial matching an unused student token's first letter
      if (ct.length === 1) {
        const initIdx = entry.coreTokens.findIndex(
          (st, idx) => !usedStudentIndices.has(idx) && st.startsWith(ct)
        );
        if (initIdx !== -1) {
          usedStudentIndices.add(initIdx);
          matchedCandWeight += weight * 0.9;
        }
        continue;
      }

      // Fuzzy edit-distance match (1-2 typos on words length >= 3)
      let bestSim = 0;
      let bestIdx = -1;
      for (let idx = 0; idx < entry.coreTokens.length; idx++) {
        if (usedStudentIndices.has(idx)) continue;
        const sim = tokenSimilarity(ct, entry.coreTokens[idx]);
        if (sim > bestSim) {
          bestSim = sim;
          bestIdx = idx;
        }
      }
      if (bestIdx !== -1 && bestSim >= 0.72) {
        usedStudentIndices.add(bestIdx);
        matchedCandWeight += weight * bestSim;
        matchedMultiCharCount++;
      }
    }

    if (matchedMultiCharCount < 2) continue;

    const candidateCoverage = totalCandWeight > 0 ? matchedCandWeight / totalCandWeight : 0;
    if (candidateCoverage < 0.7) continue;

    const studentMultiCharCount = entry.coreTokens.filter((t) => t.length >= 2).length;
    const studentCoverage = Math.min(1, matchedMultiCharCount / Math.max(1, studentMultiCharCount));

    // Weighted harmonic-ish blend favoring high candidate coverage while still rewarding fuller student coverage
    const score = candidateCoverage * 0.72 + studentCoverage * 0.28;
    if (score >= 0.72) {
      scored.push({ student: entry.student, score });
    }
  }

  if (scored.length === 0) return undefined;
  scored.sort((a, b) => b.score - a.score);

  if (scored.length === 1) return scored[0].student;
  // Require a clear margin over the runner-up so ambiguous duplicates never pair to the wrong student
  if (scored[0].score - scored[1].score >= 0.08) {
    return scored[0].student;
  }

  return undefined;
}

/**
 * Attempt to find a student in lookup maps with fallback strategies:
 * 1. Exact match (case-insensitive) on student_id
 * 2. Exact match (case-insensitive) on rfid_uid
 * 3. Stripping OS copy suffixes: " (1)", " (2)", "_copy", "-copy"
 * 4. Stripping common "ID-" or "ID_" or "STUDENT-" prefixes
 * 5. Student name match ("Last, First M." / "First Middle Last")
 */
export function findStudentMatch(
  candidateId: string,
  studentIdMap: Map<string, MinimalStudentForMatching>,
  rfidMap: Map<string, MinimalStudentForMatching>,
  existingStudents?: MinimalStudentForMatching[]
): MinimalStudentForMatching | undefined {
  if (!candidateId) return undefined;
  const lower = candidateId.toLowerCase().trim();
  if (!lower) return undefined;

  // 1. Direct match on student_id
  const directStudent = studentIdMap.get(lower);
  if (directStudent) return directStudent;

  // 2. Direct match on rfid_uid
  const directRfid = rfidMap.get(lower);
  if (directRfid) return directRfid;

  // 3. Fallback: OS copy suffix e.g. "2026-00101 (1)" -> "2026-00101"
  const strippedCopy = lower.replace(/\s*\(\d+\)$/, '').replace(/[-_]copy$/i, '').trim();
  if (strippedCopy && strippedCopy !== lower) {
    const copyMatch = studentIdMap.get(strippedCopy) || rfidMap.get(strippedCopy);
    if (copyMatch) return copyMatch;
  }

  // 4. Fallback: Prefix like "ID-2026-00101", "ID_2026-00101", "student-2026-00101"
  const strippedPrefix = lower.replace(/^(id|student)[-_#\s]+/i, '').trim();
  if (strippedPrefix && strippedPrefix !== lower) {
    const prefixMatch = studentIdMap.get(strippedPrefix) || rfidMap.get(strippedPrefix);
    if (prefixMatch) return prefixMatch;
  }

  // 5. Fallback: Match by student name (e.g. "Corpuz, Hannah Mitz B." or "Hannah Mitz B. Corpuz")
  if (existingStudents && existingStudents.length > 0) {
    const nameMatch = findStudentByName(candidateId, existingStudents);
    if (nameMatch) return nameMatch;
  }

  return undefined;
}

/**
 * Process a list of File objects or extracted Zip entries and match with student records.
 */
export async function parsePhotoFiles(
  files: Array<{ name: string; blob: Blob }>,
  existingStudents: MinimalStudentForMatching[],
  onProgress?: (processed: number, total: number) => void
): Promise<BulkPhotoParseResult> {
  // Build lookup maps by lowercase student_id and rfid_uid
  const studentIdMap = new Map<string, MinimalStudentForMatching>();
  const rfidMap = new Map<string, MinimalStudentForMatching>();
  for (const s of existingStudents) {
    if (s.student_id && s.student_id.trim()) {
      studentIdMap.set(s.student_id.trim().toLowerCase(), s);
    }
    if (s.rfid_uid && s.rfid_uid.trim()) {
      rfidMap.set(s.rfid_uid.trim().toLowerCase(), s);
    }
  }

  // Process files in parallel batches so cloud-streamed Google Drive folders scan quickly.
  // Image compression is deferred to upload time so scanning 250+ photos finishes in seconds.
  const CONCURRENCY = 12;
  const results: Array<ParsedStudentPhoto | null> = new Array(files.length).fill(null);
  let processed = 0;

  for (let start = 0; start < files.length; start += CONCURRENCY) {
    const end = Math.min(files.length, start + CONCURRENCY);
    await Promise.all(
      files.slice(start, end).map(async ({ name, blob }, offset) => {
        const i = start + offset;
        const check = await isSupportedImageFile(name, blob);
        processed++;
        onProgress?.(processed, files.length);
        if (!check.supported) return;

        const typedBlob = blob.type ? blob : new Blob([blob], { type: check.mimeType });
        const candidateId = extractStudentIdFromFilename(name);
        const matched = findStudentMatch(candidateId, studentIdMap, rfidMap, existingStudents);
        const previewUrl = URL.createObjectURL(typedBlob);
        const mimeType = check.mimeType || getMimeTypeFromFilename(name);

        let status: PhotoMatchStatus = 'unmatched';
        let errorReason: string | undefined = undefined;

        if (matched) {
          status = matched.avatar_url ? 'overwrite' : 'matched';
        } else {
          status = 'unmatched';
          errorReason = candidateId
            ? /[a-zA-Z]/.test(candidateId) && !/^(?:id|student|bsit|cs)[-_#\s]/i.test(candidateId)
              ? `No student found matching "${candidateId}"`
              : `No student found with ID "${candidateId}"`
            : 'Filename does not contain a valid student ID';
        }

        results[i] = {
          id: `${candidateId || 'img'}-${i}-${Date.now()}`,
          fileName: name.split(/[/\\]/).pop() || name,
          candidateStudentId: candidateId,
          mimeType,
          previewUrl,
          base64Data: '',
          rawBlob: matched ? typedBlob : undefined,
          status,
          matchedStudent: matched,
          errorReason,
        };
      })
    );
  }

  const photos = results.filter((p): p is ParsedStudentPhoto => p !== null);

  const matchedCount = photos.filter((p) => p.status === 'matched').length;
  const overwriteCount = photos.filter((p) => p.status === 'overwrite').length;
  const unmatchedCount = photos.filter((p) => p.status === 'unmatched').length;

  return {
    photos,
    matchedCount,
    overwriteCount,
    unmatchedCount,
    totalImages: photos.length,
  };
}

/**
 * Unpacks a .zip archive and parses student photos.
 */
export async function parseZipArchive(
  zipFile: File,
  existingStudents: MinimalStudentForMatching[]
): Promise<BulkPhotoParseResult> {
  const zip = await JSZip.loadAsync(zipFile);
  const files: Array<{ name: string; blob: Blob }> = [];

  const entries: Array<{ name: string; file: JSZip.JSZipObject }> = [];
  zip.forEach((relativePath, zipEntry) => {
    // Ignore folders, macOS metadata, and known non-image files; allow extensionless files for magic-byte sniffing
    if (
      !zipEntry.dir &&
      !relativePath.startsWith('__MACOSX') &&
      !relativePath.includes('/.') &&
      !KNOWN_NON_IMAGE_EXTENSIONS.test(relativePath)
    ) {
      entries.push({ name: relativePath, file: zipEntry });
    }
  });

  for (const entry of entries) {
    const blob = await entry.file.async('blob');
    const mimeType = SUPPORTED_EXTENSIONS.test(entry.name) ? getMimeTypeFromFilename(entry.name) : '';
    const typedBlob = mimeType ? new Blob([blob], { type: mimeType }) : blob;
    files.push({ name: entry.name, blob: typedBlob });
  }

  return parsePhotoFiles(files, existingStudents);
}
