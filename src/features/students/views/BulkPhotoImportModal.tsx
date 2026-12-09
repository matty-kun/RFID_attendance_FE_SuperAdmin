import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Camera,
  Loader2,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  UploadCloud,
  FolderOpen,
  HelpCircle,
  ExternalLink,
  Check,
} from 'lucide-react';
import { Modal } from '../../../components/common/Modal';
import { Button } from '../../../components/common/Button';
import { toast } from '../../../context';
import { studentService } from '../services/studentService';
import {
  compressAvatarBlob,
  parsePhotoFiles,
  parseZipArchive,
  type ParsedStudentPhoto,
  type MinimalStudentForMatching,
} from '../utils/bulkPhotoValidation';

export interface BulkPhotoImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  existingStudents?: MinimalStudentForMatching[];
}

type FilterTab = 'all' | 'ready' | 'overwrite' | 'unmatched';

async function readEntryFiles(entry: FileSystemEntry): Promise<File[]> {
  if (entry.isFile) {
    const fileEntry = entry as FileSystemFileEntry;
    return new Promise((resolve) => {
      fileEntry.file(
        (file) => resolve([file]),
        () => resolve([])
      );
    });
  }
  if (entry.isDirectory) {
    const dirEntry = entry as FileSystemDirectoryEntry;
    const reader = dirEntry.createReader();
    const allEntries: FileSystemEntry[] = [];
    // Chrome returns up to 100 entries per readEntries call; loop until empty
    while (true) {
      const batch = await new Promise<FileSystemEntry[]>((resolve) => {
        reader.readEntries(
          (entries) => resolve(entries),
          () => resolve([])
        );
      });
      if (!batch.length) break;
      allEntries.push(...batch);
    }
    const nested = await Promise.all(allEntries.map(readEntryFiles));
    return nested.flat();
  }
  return [];
}

async function extractFilesFromDataTransfer(dataTransfer: DataTransfer): Promise<File[]> {
  const items = Array.from(dataTransfer.items || []);
  const entries = items
    .map((item) => item.webkitGetAsEntry?.() ?? null)
    .filter((entry): entry is FileSystemEntry => entry !== null);

  if (entries.length > 0) {
    const collected = await Promise.all(entries.map(readEntryFiles));
    return collected.flat();
  }
  return Array.from(dataTransfer.files || []);
}

export const BulkPhotoImportModal: React.FC<BulkPhotoImportModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  existingStudents = [],
}) => {
  const [photos, setPhotos] = useState<ParsedStudentPhoto[]>([]);
  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [allowOverwrite, setAllowOverwrite] = useState(false);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [processingLabel, setProcessingLabel] = useState('Scanning and matching student photos…');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ current: number; total: number } | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [showDriveGuide, setShowDriveGuide] = useState(false);
  const [uploadSummary, setUploadSummary] = useState<{ success: number; failed: number } | null>(null);
  const [fallbackRoster, setFallbackRoster] = useState<MinimalStudentForMatching[]>([]);

  const effectiveStudents = existingStudents.length > 0 ? existingStudents : fallbackRoster;

  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const resetState = () => {
    // Revoke blob preview URLs to avoid memory leaks
    photos.forEach((p) => {
      try {
        URL.revokeObjectURL(p.previewUrl);
      } catch {
        // ignore
      }
    });
    setPhotos([]);
    setActiveTab('all');
    setAllowOverwrite(false);
    setIsProcessingFiles(false);
    setIsUploading(false);
    setUploadProgress(null);
    setIsDragging(false);
    setShowDriveGuide(false);
    setUploadSummary(null);
  };

  useEffect(() => {
    if (isOpen) {
      resetState();
      if (existingStudents.length === 0) {
        void studentService
          .getStudents(1, '', 'name', 'asc', 100, false, true)
          .then((res) => setFallbackRoster(res.students ?? []))
          .catch(() => {});
      }
    }
  }, [isOpen]);

  const handleProcessFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    if (!fileArray.length) return;

    setIsProcessingFiles(true);
    setProcessingLabel(`Scanning ${fileArray.length} file${fileArray.length === 1 ? '' : 's'} and matching students…`);
    setUploadSummary(null);

    try {
      let rosterToMatch = effectiveStudents;
      if (rosterToMatch.length === 0) {
        try {
          const res = await studentService.getStudents(1, '', 'name', 'asc', 100, false, true);
          rosterToMatch = res.students ?? [];
          setFallbackRoster(rosterToMatch);
        } catch {
          // keep empty and let UI show unmatched
        }
      }

      const isZip = fileArray.length === 1 && fileArray[0].name.toLowerCase().endsWith('.zip');

      if (isZip) {
        setProcessingLabel('Extracting ZIP archive and matching students…');
        const result = await parseZipArchive(fileArray[0], rosterToMatch);
        setPhotos(result.photos);
        if (result.photos.length === 0) {
          toast.error('No supported photos found inside the ZIP file (.jpg, .png, .webp).');
        } else {
          toast.success(`Found ${result.photos.length} photo(s) in ZIP archive.`);
        }
      } else {
        // Pass all files through parsePhotoFiles — it detects JPEG/PNG/WebP even when renamed without extensions
        const candidateFiles = fileArray.map((f) => ({ name: f.name, blob: f }));
        const result = await parsePhotoFiles(candidateFiles, rosterToMatch, (done, total) => {
          if (done === total || done % 10 === 0) {
            setProcessingLabel(`Scanning ${done} of ${total} files…`);
          }
        });
        if (!result.photos.length) {
          toast.error('No supported image files found (.jpg, .png, .webp).');
          setIsProcessingFiles(false);
          return;
        }
        setPhotos(result.photos);
        toast.success(`Loaded ${result.photos.length} photo(s).`);
      }
    } catch (err: any) {
      toast.error(err?.message || 'Failed to process files. Please try again.');
    } finally {
      setIsProcessingFiles(false);
    }
  };

  const matchedPhotos = useMemo(
    () => photos.filter((p) => p.status === 'matched'),
    [photos]
  );
  const overwritePhotos = useMemo(
    () => photos.filter((p) => p.status === 'overwrite'),
    [photos]
  );
  const unmatchedPhotos = useMemo(
    () => photos.filter((p) => p.status === 'unmatched'),
    [photos]
  );

  const importablePhotos = useMemo(() => {
    return photos.filter((p) => {
      if (p.status === 'matched') return true;
      if (p.status === 'overwrite' && allowOverwrite) return true;
      return false;
    });
  }, [photos, allowOverwrite]);

  const filteredPhotos = useMemo(() => {
    switch (activeTab) {
      case 'ready':
        return matchedPhotos;
      case 'overwrite':
        return overwritePhotos;
      case 'unmatched':
        return unmatchedPhotos;
      case 'all':
      default:
        return photos;
    }
  }, [activeTab, photos, matchedPhotos, overwritePhotos, unmatchedPhotos]);

  const handleStartUpload = async () => {
    if (!importablePhotos.length) return;

    setIsUploading(true);
    setUploadProgress({ current: 0, total: importablePhotos.length });

    let successCount = 0;
    let failCount = 0;

    // Process in batches of 3
    const BATCH_SIZE = 3;
    for (let i = 0; i < importablePhotos.length; i += BATCH_SIZE) {
      const batch = importablePhotos.slice(i, i + BATCH_SIZE);
      await Promise.all(
        batch.map(async (photo) => {
          if (!photo.matchedStudent?.id) {
            failCount++;
            return;
          }
          try {
            const payloadBase64 =
              photo.base64Data || (photo.rawBlob ? await compressAvatarBlob(photo.rawBlob) : '');
            if (!payloadBase64) {
              failCount++;
              return;
            }
            await studentService.uploadAvatar(photo.matchedStudent.id, payloadBase64);
            successCount++;
          } catch (uploadErr) {
            failCount++;
          } finally {
            setUploadProgress((prev) => ({
              current: Math.min(importablePhotos.length, (prev?.current ?? 0) + 1),
              total: importablePhotos.length,
            }));
          }
        })
      );
    }

    setIsUploading(false);
    setUploadSummary({ success: successCount, failed: failCount });

    if (successCount > 0) {
      toast.success(`Successfully updated ${successCount} student photo(s)!`);
      onSuccess();
    } else {
      toast.error('Failed to upload student photos. Check network connection.');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!isUploading) onClose();
      }}
      title="Bulk Import Student Photos"
      description="Upload student profile photos in bulk by Student ID or Student Name."
      maxWidth="3xl"
    >
      <div className="space-y-5 text-[#24133F]">
        {/* Upload summary banner when upload finishes */}
        {uploadSummary && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
              <span>
                Upload completed: <strong>{uploadSummary.success}</strong> photo(s) updated
                {uploadSummary.failed > 0 && `, ${uploadSummary.failed} failed`}.
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={onClose}>
              Done
            </Button>
          </div>
        )}

        {/* Upload Zone */}
        {photos.length === 0 && !uploadSummary && !isProcessingFiles && (
          <div className="space-y-3">
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              setIsProcessingFiles(true);
              setProcessingLabel('Reading dropped folder and scanning photos…');
              void (async () => {
                try {
                  const droppedFiles = await extractFilesFromDataTransfer(e.dataTransfer);
                  if (droppedFiles.length > 0) {
                    await handleProcessFiles(droppedFiles);
                  } else {
                    setIsProcessingFiles(false);
                  }
                } catch {
                  setIsProcessingFiles(false);
                  toast.error('Failed to read dropped files. Please try again.');
                }
              })();
            }}
            className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed p-8 text-center transition-all ${
              isDragging
                ? 'border-[#7026B7] bg-purple-50/60'
                : 'border-[#7026B7]/45 bg-white hover:border-[#7026B7] hover:bg-purple-50/20'
            }`}
          >
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl bg-purple-100 text-[#7026B7] mb-2.5">
              <UploadCloud className="h-5 w-5" />
            </div>

            <h3 className="text-sm font-bold text-[#24133F]">
              Drop a folder, ZIP, or photos here
            </h3>

            <p className="mt-1 text-xs text-[#756883] max-w-md">
              Accepts <span className="font-semibold text-[#24133F]">folders, .zip, .jpg, .png, .webp</span> · Pairs by Student Name or ID and skips existing photos by default
            </p>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => folderInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E5E0EB] px-4 py-2 text-xs font-semibold text-[#24133F] hover:bg-slate-50 transition-colors shadow-2xs active:scale-95 cursor-pointer"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Choose Folder
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E5E0EB] px-4 py-2 text-xs font-semibold text-[#7026B7] hover:bg-purple-50/50 transition-colors shadow-2xs active:scale-95 cursor-pointer"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                Choose Files or .ZIP
              </button>
              <button
                type="button"
                onClick={() => setShowDriveGuide((prev) => !prev)}
                aria-expanded={showDriveGuide}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white border border-[#E5E0EB] px-4 py-2 text-xs font-semibold text-[#756883] hover:text-[#24133F] transition-colors shadow-2xs active:scale-95 cursor-pointer"
              >
                <HelpCircle className="h-3.5 w-3.5" />
                {showDriveGuide ? 'Hide Drive guide' : 'Google Drive guide'}
              </button>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".zip,image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void handleProcessFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
              className="hidden"
              onChange={(e) => {
                if (e.target.files) {
                  void handleProcessFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
          </div>

          {showDriveGuide && (
              <div className="w-full rounded-2xl border border-[#E9DCFA] bg-[#FAF6FE] p-4 text-left text-xs text-[#24133F]">
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <p className="font-extrabold text-[#24133F]">
                    Sync Photos Directly from Google Drive (No Zipping Needed)
                  </p>
                  <a
                    href="https://www.google.com/drive/download/"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-[#7026B7] hover:underline shrink-0"
                  >
                    Download Drive
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <ol className="space-y-2 text-[11px] text-[#5B4D6B] list-decimal list-inside">
                  <li>
                    <strong className="text-[#24133F]">Install Google Drive for Desktop</strong> on your PC and sign in. Click <strong>Skip</strong> on the Documents/Desktop backup screen.
                  </li>
                  <li>
                    <strong className="text-[#24133F]">Add a shortcut to the shared folder:</strong> in Google Drive web, open <em>Shared with me</em> → right-click the photos folder → <strong>Organize → Add shortcut → My Drive</strong>.
                  </li>
                  <li>
                    <strong className="text-[#24133F]">Open in File Explorer:</strong> go to <code className="rounded bg-white px-1 py-0.5 font-mono text-[10px] text-[#7026B7] border border-[#E5E0EB]">G:\My Drive</code> — all newly uploaded student photos appear there automatically.
                  </li>
                  <li>
                    <strong className="text-[#24133F]">Drag &amp; drop the folder here:</strong> drag the folder straight into the box above. Students who already have photos are skipped automatically.
                  </li>
                </ol>
              </div>
          )}
          </div>
        )}

        {/* Processing Spinner */}
        {isProcessingFiles && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-col items-center justify-center rounded-2xl border border-[#E9DCFA] bg-[#FAF6FE] py-14 px-6 text-center"
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white shadow-xs border border-[#E9DCFA] mb-3">
              <Loader2 className="h-6 w-6 animate-spin text-[#7026B7]" />
            </div>
            <p className="text-sm font-bold text-[#24133F]">{processingLabel}</p>
            <p className="mt-1 text-xs text-[#756883]">
              Reading folders, checking image formats, and pairing students…
            </p>
          </div>
        )}

        {/* Preview & Match List */}
        {photos.length > 0 && !uploadSummary && (
          <div className="space-y-4">
            {/* Top Bar with counts & file change button */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E5E0EB] bg-[#FAF8FC] p-3.5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-100 text-[#7026B7]">
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-[#24133F]">
                    {photos.length} Photo{photos.length === 1 ? '' : 's'} Processed
                  </h4>
                  <p className="text-[11px] text-[#756883]">
                    {importablePhotos.length} ready to import · {unmatchedPhotos.length} skipped
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    resetState();
                    fileInputRef.current?.click();
                  }}
                  disabled={isUploading}
                >
                  Choose Different Files
                </Button>
              </div>
            </div>

            {/* Filter Tabs & Overwrite Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EBF5] pb-2 text-xs">
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveTab('all')}
                  className={`rounded-xl px-3 py-1.5 font-bold transition-all cursor-pointer ${
                    activeTab === 'all'
                      ? 'bg-[#7026B7] text-white shadow-2xs'
                      : 'text-[#756883] hover:bg-purple-50'
                  }`}
                >
                  All ({photos.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('ready')}
                  className={`rounded-xl px-3 py-1.5 font-bold transition-all cursor-pointer ${
                    activeTab === 'ready'
                      ? 'bg-emerald-600 text-white shadow-2xs'
                      : 'text-emerald-700 hover:bg-emerald-50'
                  }`}
                >
                  New ({matchedPhotos.length})
                </button>
                {overwritePhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('overwrite')}
                    className={`rounded-xl px-3 py-1.5 font-bold transition-all cursor-pointer ${
                      activeTab === 'overwrite'
                        ? 'bg-amber-600 text-white shadow-2xs'
                        : 'text-amber-700 hover:bg-amber-50'
                    }`}
                  >
                    Overwrite ({overwritePhotos.length})
                  </button>
                )}
                {unmatchedPhotos.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('unmatched')}
                    className={`rounded-xl px-3 py-1.5 font-bold transition-all cursor-pointer ${
                      activeTab === 'unmatched'
                        ? 'bg-rose-600 text-white shadow-2xs'
                        : 'text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    Unmatched ({unmatchedPhotos.length})
                  </button>
                )}
              </div>

              {overwritePhotos.length > 0 && (
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-[#756883] select-none">
                  <input
                    type="checkbox"
                    checked={allowOverwrite}
                    onChange={(e) => setAllowOverwrite(e.target.checked)}
                    disabled={isUploading}
                    className="h-4 w-4 rounded text-[#7026B7] focus:ring-purple-400"
                  />
                  <span>Allow replacing existing photos ({overwritePhotos.length})</span>
                </label>
              )}
            </div>

            {/* Photos Scrollable Grid */}
            <div className="max-h-[340px] overflow-y-auto space-y-2 pr-1">
              {filteredPhotos.map((photo) => {
                const isMatched = photo.status === 'matched';
                const isOverwrite = photo.status === 'overwrite';
                const isUnmatched = photo.status === 'unmatched';

                return (
                  <div
                    key={photo.id}
                    className={`flex items-center justify-between gap-3 rounded-2xl border p-2.5 transition-all ${
                      isMatched
                        ? 'border-emerald-200 bg-emerald-50/40'
                        : isOverwrite
                        ? 'border-amber-200 bg-amber-50/40'
                        : 'border-rose-200 bg-rose-50/30'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Photo Thumbnail */}
                      <img
                        src={photo.previewUrl}
                        alt={photo.fileName}
                        className="h-12 w-12 rounded-xl object-cover shrink-0 border border-slate-200 shadow-2xs bg-white"
                      />

                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-extrabold text-xs text-[#24133F]">
                            {photo.candidateStudentId}
                          </span>
                          <span className="text-[11px] text-[#A59AAB] truncate">
                            ({photo.fileName})
                          </span>
                        </div>

                        {photo.matchedStudent ? (
                          <p className="text-xs font-semibold text-[#5B1E96] truncate">
                            {photo.matchedStudent.name}
                            <span className="text-[11px] font-normal text-[#756883] ml-1.5">
                              · {photo.matchedStudent.course}
                            </span>
                          </p>
                        ) : (
                          <p className="text-xs font-medium text-rose-600">
                            {photo.errorReason || 'Student ID not found in database'}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-2">
                      {isMatched && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800">
                          <Check className="h-3 w-3" /> Ready
                        </span>
                      )}
                      {isOverwrite && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-800">
                          <AlertTriangle className="h-3 w-3" /> Overwrite
                        </span>
                      )}
                      {isUnmatched && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-rose-100 px-2 py-1 text-[11px] font-bold text-rose-800">
                          <AlertCircle className="h-3 w-3" /> Skipped
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {filteredPhotos.length === 0 && (
                <div className="py-8 text-center text-xs text-[#A59AAB]">
                  No photos in this category.
                </div>
              )}
            </div>

            {/* Live Upload Progress */}
            {isUploading && uploadProgress && (
              <div className="space-y-1.5 pt-2">
                <div className="flex items-center justify-between text-xs font-bold text-[#7026B7]">
                  <span>Uploading photos to student records…</span>
                  <span>
                    {uploadProgress.current} / {uploadProgress.total}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-purple-100">
                  <div
                    className="h-full bg-[#7026B7] transition-all duration-200"
                    style={{
                      width: `${Math.round((uploadProgress.current / uploadProgress.total) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Bottom Actions */}
            <div className="flex items-center justify-between pt-3 border-t border-[#F0EBF5]">
              <span className="text-xs text-[#756883]">
                {importablePhotos.length} photo{importablePhotos.length === 1 ? '' : 's'} will be uploaded.
              </span>

              <div className="flex gap-2">
                <Button variant="secondary" size="md" onClick={onClose} disabled={isUploading}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="md"
                  onClick={() => void handleStartUpload()}
                  disabled={isUploading || importablePhotos.length === 0}
                  isLoading={isUploading}
                >
                  Upload {importablePhotos.length} Photo{importablePhotos.length === 1 ? '' : 's'}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
