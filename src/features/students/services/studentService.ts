import { request } from '../../../services/apiClient';
import { formatStudentName } from '../../../utils/formatters';
import type { StudentRecord, StudentPage, StudentRosterStats, RegisterStudentPayload, UpdateStudentPayload } from '../models';

const normalizeStudent = (student: StudentRecord): StudentRecord => ({
  ...student,
  name: formatStudentName(student.name),
});

export const studentService = {
  getStudents: (page = 1, q = '', sort = 'created_at', direction = 'desc', limit = 25, archived = false, all = false, term_id?: string) =>
    request.get<StudentPage>('/students', {
      params: {
        page,
        limit,
        sort,
        direction,
        archived,
        ...(q ? { q } : {}),
        ...(all ? { all: 'true' } : {}),
        ...(term_id ? { term_id } : {}),
      },
    }).then((res) => ({
      ...res,
      students: (res.students ?? []).map(normalizeStudent),
    })),
  getRosterStats: (term_id?: string) =>
    request.get<StudentRosterStats>('/students/stats', {
      params: term_id ? { term_id } : undefined,
    }),
  registerStudent: (payload: RegisterStudentPayload) =>
    request.post<StudentRecord>('/students', {
      ...payload,
      name: formatStudentName(payload.name),
    }).then(normalizeStudent),
  bulkRegisterStudents: (students: RegisterStudentPayload[]) =>
    request.post<{
      created: StudentRecord[];
      failed: Array<{ index: number; student_id: string; name: string; error: string }>;
      summary: { total: number; created_count: number; failed_count: number };
    }>('/students/bulk', {
      students: students.map((s) => ({ ...s, name: formatStudentName(s.name) })),
    }).then((res) => ({
      ...res,
      created: (res.created ?? []).map(normalizeStudent),
      failed: (res.failed ?? []).map((f) => ({ ...f, name: formatStudentName(f.name) })),
    })),
  updateStudent: (id: string, payload: UpdateStudentPayload) =>
    request.patch<StudentRecord>(`/students/${id}`, {
      ...payload,
      ...(payload.name ? { name: formatStudentName(payload.name) } : {}),
    }).then(normalizeStudent),
  resetPassword: (id: string, password: string) =>
    request.patch<StudentRecord>(`/students/${id}`, { password }).then(normalizeStudent),
  archiveStudent: (id: string) => request.post<StudentRecord>(`/students/${id}/archive`, {}).then(normalizeStudent),
  restoreStudent: (id: string) => request.post<StudentRecord>(`/students/${id}/restore`, {}).then(normalizeStudent),
  assignAsAdmin: (id: string) =>
    request.post<{ student_id: string; linked_admin_id: string; is_lsg_admin: boolean }>(`/students/${id}/assign-admin`, {}),
  removeAsAdmin: (id: string) =>
    request.delete<{ student_id: string; linked_admin_id: null; is_lsg_admin: boolean }>(`/students/${id}/assign-admin`),
  uploadAvatar: (id: string, imageBase64: string) =>
    request.post<{ avatar_url: string }>(`/students/${id}/avatar`, { image: imageBase64 }),
  removeAvatar: (id: string) => request.delete<{ avatar_url: null }>(`/students/${id}/avatar`),
  deleteStudent: (id: string) =>
    request.delete<{ deleted_student_id: string; deleted_student_name: string; unlinked_rfid_uid: string | null }>(`/students/${id}`),
};
