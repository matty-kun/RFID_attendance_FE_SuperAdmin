/**
 * Formats an administrator's account email for display.
 * Students promoted to LSG Admin use synthetic `<digits>@ndmc.edu.ph` emails
 * internally for Supabase Auth; strip the domain and format as Student ID (XX-XXXX).
 */
export function formatAdminAccount(email: string | null | undefined): {
  label: string;
  display: string;
  isStudentId: boolean;
} {
  const raw = (email || '').trim();
  if (raw.toLowerCase().endsWith('@ndmc.edu.ph')) {
    const local = raw.slice(0, -'@ndmc.edu.ph'.length);
    const formatted = /^\d{6}$/.test(local) ? `${local.slice(0, 2)}-${local.slice(2)}` : local;
    return { label: 'Student ID', display: formatted, isStudentId: true };
  }
  return { label: 'Account', display: raw, isStudentId: false };
}
