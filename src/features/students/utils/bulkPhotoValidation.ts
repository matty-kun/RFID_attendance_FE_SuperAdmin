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

const SUPPORTED_EXTENSIONS = /\.(jpe?g|png|webp)$/i;

export function extractStudentIdFromFilename(rawName: string): string {
  // Strip any directory paths (from zip archives or folder drops)
  const baseName = rawName.split(/[/\\]/).pop() || rawName;
  // Strip file extension
  const withoutExt = baseName.replace(/\.[^/.]+$/, '');
  return withoutExt.trim();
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

const NAME_SUFFIX_TOKENS = new Set(['jr', 'sr', 'ii', 'iii', 'iv', 'v', 'vi']);

function normalizeTextTokens(raw: string): string[] {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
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
    return { core: tokens.slice(0, -1), suffix: tokens[tokens.length - 1] };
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

/**
 * Matches a photo filename written as a student name against the student roster.
 * Supports:
 * - "Last, First Middle Initial." (e.g. "Corpuz, Hannah Mitz B.")
 * - "Last, First Middle" (e.g. "Corpuz, Hannah Mitz Barrientos")
 * - "Last, First" (e.g. "Corpuz, Hannah Mitz")
 * - "First [Middle / Middle Initial] Last" (e.g. "Hannah Mitz B. Corpuz" or "Jan Matthew Vargas")
 */
export function findStudentByName(
  rawCandidate: string,
  existingStudents: MinimalStudentForMatching[]
): MinimalStudentForMatching | undefined {
  if (!rawCandidate || existingStudents.length === 0) return undefined;
  const cleaned = stripCopySuffix(rawCandidate).replace(/\.+$/, '').trim();
  if (!cleaned || /^\d[\d\s-]*$/.test(cleaned)) return undefined;

  const preparedStudents = existingStudents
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
        coreTokens: withoutInternalSuffix,
        suffix: internalSuffix,
      };
    });

  // Case 1: Comma-delimited "Last, First [Middle / Middle Initial] [Suffix]"
  const commaIdx = cleaned.indexOf(',');
  if (commaIdx > 0) {
    const rawLast = cleaned.slice(0, commaIdx).trim();
    const rawRest = cleaned.slice(commaIdx + 1).trim();
    const lastParsed = splitSuffix(normalizeTextTokens(rawLast));
    const restParsed = splitSuffix(normalizeTextTokens(rawRest));
    const candidateSuffix = restParsed.suffix ?? lastParsed.suffix;
    const lastTokens = lastParsed.core;
    const restTokens = restParsed.core;

    if (lastTokens.length === 0 || restTokens.length === 0) return undefined;

    let firstTokens = restTokens;
    let middleInitial: string | null = null;
    if (restTokens.length >= 2 && restTokens[restTokens.length - 1].length === 1) {
      middleInitial = restTokens[restTokens.length - 1];
      firstTokens = restTokens.slice(0, -1);
    }

    const exactMatches: MinimalStudentForMatching[] = [];
    const relaxedMatches: MinimalStudentForMatching[] = [];

    for (const entry of preparedStudents) {
      if (candidateSuffix && entry.suffix && candidateSuffix !== entry.suffix) continue;
      if (!endsWithTokens(entry.coreTokens, lastTokens)) continue;

      const beforeLast = entry.coreTokens.slice(0, entry.coreTokens.length - lastTokens.length);
      if (beforeLast.length === 0) continue;

      // Exact full first+middle match (e.g. "Corpuz, Hannah Mitz Barrientos")
      if (
        !middleInitial &&
        beforeLast.length === restTokens.length &&
        startsWithTokens(beforeLast, restTokens)
      ) {
        exactMatches.push(entry.student);
        continue;
      }

      // First name prefix match + optional middle initial check (e.g. "Corpuz, Hannah Mitz B.")
      if (startsWithTokens(beforeLast, firstTokens)) {
        const middleTokens = beforeLast.slice(firstTokens.length);
        if (middleInitial) {
          if (middleTokens.length > 0 && middleTokens[0].startsWith(middleInitial)) {
            exactMatches.push(entry.student);
          } else if (middleTokens.length === 0) {
            // Student record has no middle name stored; allow as relaxed unique fallback
            relaxedMatches.push(entry.student);
          }
        } else {
          relaxedMatches.push(entry.student);
        }
      }
    }

    if (exactMatches.length === 1) return exactMatches[0];
    if (exactMatches.length === 0 && relaxedMatches.length === 1) return relaxedMatches[0];
    return undefined;
  }

  // Case 2: Non-comma "First [Middle / Middle Initial] Last"
  const candidateTokens = normalizeTextTokens(cleaned);
  if (candidateTokens.length < 2) return undefined;
  const candidateFullKey = candidateTokens.join(' ');

  const directExact = preparedStudents.filter((e) => e.fullKey === candidateFullKey);
  if (directExact.length === 1) return directExact[0].student;

  // Support "Hannah Mitz B. Corpuz" where single-letter token precedes last name
  const { core: candCore, suffix: candSuffix } = splitSuffix(candidateTokens);
  const candCoreNoSuffix = candCore.filter((t) => !NAME_SUFFIX_TOKENS.has(t));
  if (candCoreNoSuffix.length >= 2) {
    const singleIdx = candCoreNoSuffix.findIndex((t, idx) => idx > 0 && idx < candCoreNoSuffix.length - 1 && t.length === 1);
    if (singleIdx > 0) {
      const firstPart = candCoreNoSuffix.slice(0, singleIdx);
      const midInit = candCoreNoSuffix[singleIdx];
      const lastPart = candCoreNoSuffix.slice(singleIdx + 1);
      const matches = preparedStudents.filter((entry) => {
        if (candSuffix && entry.suffix && candSuffix !== entry.suffix) return false;
        if (!startsWithTokens(entry.coreTokens, firstPart) || !endsWithTokens(entry.coreTokens, lastPart)) {
          return false;
        }
        const mid = entry.coreTokens.slice(firstPart.length, entry.coreTokens.length - lastPart.length);
        return mid.length > 0 && mid[0].startsWith(midInit);
      });
      if (matches.length === 1) return matches[0].student;
    }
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
  existingStudents: MinimalStudentForMatching[]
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

  const photos: ParsedStudentPhoto[] = [];

  for (let i = 0; i < files.length; i++) {
    const { name, blob } = files[i];
    if (!SUPPORTED_EXTENSIONS.test(name)) continue;

    const candidateId = extractStudentIdFromFilename(name);
    const matched = findStudentMatch(candidateId, studentIdMap, rfidMap, existingStudents);
    const base64Data = matched ? await compressAvatarBlob(blob) : '';
    const previewUrl = URL.createObjectURL(blob);
    const mimeType = matched && base64Data.startsWith('data:image/jpeg')
      ? 'image/jpeg'
      : blob.type || getMimeTypeFromFilename(name);

    let status: PhotoMatchStatus = 'unmatched';
    let errorReason: string | undefined = undefined;

    if (matched) {
      if (matched.avatar_url) {
        status = 'overwrite';
      } else {
        status = 'matched';
      }
    } else {
      status = 'unmatched';
      errorReason = candidateId
        ? /[a-zA-Z]/.test(candidateId) && !/^(?:id|student|bsit|cs)[-_#\s]/i.test(candidateId)
          ? `No student found matching "${candidateId}"`
          : `No student found with ID "${candidateId}"`
        : 'Filename does not contain a valid student ID';
    }

    photos.push({
      id: `${candidateId || 'img'}-${i}-${Date.now()}`,
      fileName: name.split(/[/\\]/).pop() || name,
      candidateStudentId: candidateId,
      mimeType,
      previewUrl,
      base64Data,
      status,
      matchedStudent: matched,
      errorReason,
    });
  }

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
    // Ignore folders and macOS metadata files
    if (
      !zipEntry.dir &&
      !relativePath.startsWith('__MACOSX') &&
      !relativePath.includes('/.') &&
      SUPPORTED_EXTENSIONS.test(relativePath)
    ) {
      entries.push({ name: relativePath, file: zipEntry });
    }
  });

  for (const entry of entries) {
    const mimeType = getMimeTypeFromFilename(entry.name);
    const blob = await entry.file.async('blob');
    const typedBlob = new Blob([blob], { type: mimeType });
    files.push({ name: entry.name, blob: typedBlob });
  }

  return parsePhotoFiles(files, existingStudents);
}
