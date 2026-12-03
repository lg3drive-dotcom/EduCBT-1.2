
import { createClient } from '@supabase/supabase-js';
import { Question, AppSettings, QuizResult } from '../types';

const SUPABASE_URL = 'https://vgtvyqnkmnjvsznygawf.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InZndHZ5cW5rbW5qdnN6bnlnYXdmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjkwNDk3MTYsImV4cCI6MjA4NDYyNTcxNn0._i60pnyk5-06U1IXtUUEjKKHEsd4duZGLwyKIK5e6z4';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const sanitizeData = (obj: any): any => {
  return JSON.parse(JSON.stringify(obj, (key, value) => 
    value === undefined ? null : value
  ));
};

export const fetchAllQuestions = async (): Promise<Question[]> => {
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('is_deleted', false)
    .order('quiz_token', { ascending: true })
    .order('order', { ascending: true });

  if (error) throw error;
  
  return (data || []).map(q => ({
    id: q.id,
    type: q.type,
    level: q.level,
    subject: q.subject,
    phase: q.phase || 'Fase C',
    material: q.material,
    topText: q.top_text || (q as any).topText || '',
    text: q.text,
    explanation: q.explanation,
    questionImage: q.question_image,
    bottomImage: q.bottom_image || (q as any).bottomImage || (q as any).questionImageBottom || null,
    bottomText: q.bottom_text || (q as any).bottomText || (q as any).subText || '',
    options: q.options,
    optionImages: q.option_images,
    correctAnswer: q.correct_answer,
    isDeleted: q.is_deleted,
    createdAt: q.created_at,
    order: q.order,
    quizToken: q.quiz_token,
    tfLabels: q.tf_labels
  }));
};

export const fetchQuestionsByToken = async (token: string): Promise<Question[]> => {
  const cleanToken = (token || '').trim().toUpperCase();
  const { data, error } = await supabase
    .from('questions')
    .select('*')
    .eq('quiz_token', cleanToken)
    .eq('is_deleted', false)
    .order('order', { ascending: true });

  if (error) throw error;
  
  return (data || []).map(q => ({
    id: q.id,
    type: q.type,
    level: q.level,
    subject: q.subject,
    phase: q.phase || 'Fase C',
    material: q.material,
    topText: q.top_text || (q as any).topText || '',
    text: q.text,
    explanation: q.explanation,
    questionImage: q.question_image,
    bottomImage: q.bottom_image || (q as any).bottomImage || (q as any).questionImageBottom || null,
    bottomText: q.bottom_text || (q as any).bottomText || (q as any).subText || '',
    options: q.options,
    optionImages: q.option_images,
    correctAnswer: q.correct_answer,
    isDeleted: q.is_deleted,
    createdAt: q.created_at,
    order: q.order,
    quizToken: q.quiz_token,
    tfLabels: q.tf_labels
  }));
};

export const pushQuestionsToCloud = async (questions: Question[]) => {
  if (!questions || questions.length === 0) return;

  const buildPayload = (includeTopText: boolean, includeBottomImage: boolean, includeBottomText: boolean) => questions.map(q => {
    const item: any = {
      id: q.id,
      type: q.type,
      level: q.level,
      subject: q.subject,
      phase: q.phase || 'Fase C',
      material: q.material || '',
      text: q.text || '',
      explanation: q.explanation || '',
      question_image: q.questionImage || null,
      options: q.options || [],
      option_images: q.optionImages || [],
      correct_answer: q.correctAnswer,
      is_deleted: q.isDeleted || false,
      created_at: q.createdAt || Date.now(),
      order: Number(q.order) || 0,
      quiz_token: (q.quizToken || 'UJI01').trim().toUpperCase(),
      tf_labels: q.tfLabels || { true: 'T', false: 'F' }
    };
    if (includeTopText) {
      item.top_text = q.topText || (q as any).top_text || null;
    }
    if (includeBottomImage) {
      item.bottom_image = q.bottomImage || (q as any).questionImageBottom || (q as any).bottom_image || null;
    }
    if (includeBottomText) {
      item.bottom_text = q.bottomText || (q as any).subText || (q as any).bottom_text || null;
    }
    return item;
  });

  try {
    const fullPayload = sanitizeData(buildPayload(true, true, true));
    const { error } = await supabase.from('questions').upsert(fullPayload, { onConflict: 'id' });
    if (error) {
      // Jika kolom top_text, bottom_text, atau bottom_image belum ada di Supabase, lakukan graceful fallback
      const errorStr = (error.message || '') + (error.details || '');
      const missingTopText = errorStr.includes('top_text');
      const missingBottomText = errorStr.includes('bottom_text') || error.code === 'PGRST204';
      const missingBottomImage = errorStr.includes('bottom_image');

      if (missingTopText || missingBottomText || missingBottomImage) {
        const fallbackPayload = sanitizeData(buildPayload(!missingTopText, !missingBottomImage, !missingBottomText));
        const { error: retryError } = await supabase.from('questions').upsert(fallbackPayload, { onConflict: 'id' });
        if (retryError) {
          // Retry paling aman tanpa ketiga kolom baru
          const safestPayload = sanitizeData(buildPayload(false, false, false));
          const { error: lastError } = await supabase.from('questions').upsert(safestPayload, { onConflict: 'id' });
          if (lastError) throw new Error(`Gagal Sinkron Soal: ${lastError.message}`);
        }
        return;
      }
      throw new Error(`Gagal Sinkron Soal: ${error.message}`);
    }
  } catch (err: any) {
    throw err;
  }
};

export const updateLiveSettings = async (settings: AppSettings) => {
  const mergedExternalLinks: any = {
    ...(settings.externalLinks || {}),
    showScoreOnResult: settings.showScoreOnResult !== undefined ? Boolean(settings.showScoreOnResult) : true,
    showPdfOnResult: Boolean(settings.showPdfOnResult ?? false)
  };

  const fullPayload: any = { 
    id: 1, 
    timer_minutes: Number(settings.timerMinutes) || 60,
    external_links: mergedExternalLinks
  };
  if (settings.adminPassword) fullPayload.admin_password = settings.adminPassword;

  const { error } = await supabase.from('active_settings').upsert(sanitizeData(fullPayload), { onConflict: 'id' });
  
  if (error && error.message.includes('external_links')) {
    const safePayload: any = { 
      id: 1, 
      timer_minutes: Number(settings.timerMinutes) || 60
    };
    if (settings.adminPassword) safePayload.admin_password = settings.adminPassword;
    
    const { error: retryError } = await supabase.from('active_settings').upsert(sanitizeData(safePayload), { onConflict: 'id' });
    if (retryError) throw new Error(`Gagal Update Settings (Retry): ${retryError.message}`);
    return;
  }

  if (error) throw new Error(`Gagal Update Settings: ${error.message}`);
};

export const getGlobalSettings = async () => {
  const { data, error } = await supabase.from('active_settings').select('*').eq('id', 1).maybeSingle();
  if (error) return null;
  const rawLinks = data?.external_links || {};
  return data ? { 
    timerMinutes: data.timer_minutes, 
    adminPassword: data.admin_password,
    externalLinks: rawLinks,
    showScoreOnResult: Boolean(data.show_score_on_result ?? rawLinks.showScoreOnResult ?? true),
    showPdfOnResult: Boolean(data.show_pdf_on_result ?? rawLinks.showPdfOnResult ?? false)
  } : null;
};

export const getLiveExamData = async (studentToken: string) => {
  try {
    const cleanToken = studentToken.trim().toUpperCase();
    const { data: questions, error: qErr } = await supabase
      .from('questions')
      .select('*')
      .eq('quiz_token', cleanToken)
      .eq('is_deleted', false)
      .order('order', { ascending: true });

    if (qErr) throw qErr;
    if (!questions || questions.length === 0) return null;

    const { data: set } = await supabase.from('active_settings').select('*').eq('id', 1).maybeSingle();
    const rawLinks = set?.external_links || {};

    return {
      settings: { 
        timerMinutes: set?.timer_minutes || 60, 
        activeSubject: questions[0].subject || 'Ujian Digital',
        externalLinks: rawLinks,
        showScoreOnResult: Boolean(set?.show_score_on_result ?? rawLinks.showScoreOnResult ?? true),
        showPdfOnResult: Boolean(set?.show_pdf_on_result ?? rawLinks.showPdfOnResult ?? false)
      },
      questions: questions.map(q => ({
        id: q.id, 
        type: q.type, 
        level: q.level, 
        subject: q.subject, 
        phase: q.phase || 'Fase C',
        material: q.material, 
        topText: q.top_text || (q as any).topText || '',
        text: q.text,
        explanation: q.explanation, 
        questionImage: q.question_image, 
        bottomImage: q.bottom_image || (q as any).bottomImage || (q as any).questionImageBottom || null,
        bottomText: q.bottom_text || (q as any).bottomText || (q as any).subText || '',
        options: q.options,
        optionImages: q.option_images, // Menambahkan kolom ini agar gambar opsi muncul di sisi siswa
        correctAnswer: q.correct_answer, 
        isDeleted: q.is_deleted, 
        order: q.order,
        quizToken: q.quiz_token, 
        tfLabels: q.tf_labels
      }))
    };
  } catch (err: any) { throw new Error(err.message); }
};

export interface SubmissionScoreRecord {
  id: string;
  studentName: string;
  className: string;
  schoolOrigin: string;
  token: string;
  score: number;
  timestamp: number;
  durationSeconds: number | null;
}

export const submitResultToCloud = async (result: QuizResult, subjectName?: string): Promise<{success: boolean, error?: string}> => {
  try {
    const cleanToken = (result.identity.token || '').trim().toUpperCase();
    const durationSeconds = Math.max(0, Math.round(Number(result.duration) || 0));

    const payload: any = {
      id: result.id, 
      student_name: result.identity.name, 
      class_name: result.identity.className,
      school_origin: result.identity.schoolOrigin || '-', 
      score: Number(result.score) || 0,
      answers: result.answers || {}, 
      timestamp: result.timestamp || Date.now(), 
      subject: cleanToken,
      subject_token: cleanToken,
      ai_scoring: {
        duration_seconds: durationSeconds,
        subject_name: subjectName || 'Ujian Digital'
      }
    };

    const cleanPayload = sanitizeData(payload);
    const { error } = await supabase.from('submissions').insert([cleanPayload]);
    
    // Fallback jika ada kolom opsional yang belum tersedia di skema Supabase
    if (error && (error.message.includes('subject_token') || error.message.includes('school_origin') || error.message.includes('ai_scoring'))) {
        console.warn("Mendeteksi ketidakcocokan kolom database. Mencoba mengirim ulang tanpa kolom tambahan...");
        if (error.message.includes('subject_token')) delete cleanPayload.subject_token;
        if (error.message.includes('school_origin')) delete cleanPayload.school_origin;
        if (error.message.includes('ai_scoring')) delete cleanPayload.ai_scoring;
        
        const { error: retryError } = await supabase.from('submissions').insert([cleanPayload]);
        if (retryError) return { success: false, error: `Retry Gagal: ${retryError.message}` };
        return { success: true };
    }

    return error ? { success: false, error: error.message } : { success: true };
  } catch (err: any) { return { success: false, error: err.message }; }
};

export const fetchSubmissionsByToken = async (token: string): Promise<any[]> => {
  const cleanToken = (token || '').trim().toUpperCase();
  if (!cleanToken) return [];

  const pageSize = 1000;
  let from = 0;
  const allRows: any[] = [];
  const safeFilterToken = cleanToken.replace(/[,()*%\\]/g, '');

  while (true) {
    let query = supabase
      .from('submissions')
      .select('*')
      .order('timestamp', { ascending: false })
      .range(from, from + pageSize - 1);

    if (safeFilterToken) {
      query = query.or(`subject.ilike.%${safeFilterToken}%,subject_token.ilike.%${safeFilterToken}%`);
    }

    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows
    .filter(row => {
      const sSubject = String(row.subject || '').trim().toUpperCase();
      const sToken = String(row.subject_token || '').trim().toUpperCase();
      return sSubject === cleanToken || sToken === cleanToken;
    })
    .sort((a, b) =>
      String(a.student_name || '').localeCompare(String(b.student_name || ''), 'id', { sensitivity: 'base' })
    );
};

export const fetchAllSubmissions = async (): Promise<SubmissionScoreRecord[]> => {
  const pageSize = 1000;
  let from = 0;
  const allRows: any[] = [];

  while (true) {
    const { data, error } = await supabase
      .from('submissions')
      .select('id, student_name, class_name, school_origin, score, timestamp, subject, subject_token, ai_scoring')
      .order('timestamp', { ascending: false })
      .range(from, from + pageSize - 1);

    if (error) throw error;
    if (!data || data.length === 0) break;

    allRows.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return allRows.map(row => {
    const tokenCandidate =
      row.subject_token && String(row.subject_token).trim() !== '-' && String(row.subject_token).trim() !== ''
        ? String(row.subject_token)
        : String(row.subject || '-');

    const rawDuration =
      row.duration ??
      row.duration_seconds ??
      row.ai_scoring?.duration_seconds ??
      row.ai_scoring?.durationSeconds ??
      null;

    const parsedDuration =
      typeof rawDuration === 'number' && Number.isFinite(rawDuration)
        ? rawDuration
        : typeof rawDuration === 'string' && rawDuration.trim() !== '' && !Number.isNaN(Number(rawDuration))
          ? Number(rawDuration)
          : null;

    return {
      id: String(row.id),
      studentName: String(row.student_name || '-'),
      className: String(row.class_name || '-'),
      schoolOrigin: String(row.school_origin || '-'),
      token: tokenCandidate.trim().toUpperCase() || '-',
      score: Number(row.score) || 0,
      timestamp: Number(row.timestamp) || 0,
      durationSeconds: parsedDuration
    };
  });
};

export const deleteQuestionsByTokenFromCloud = async (tokens: string[] | string): Promise<{ success: boolean; count?: number | null; error?: string }> => {
  try {
    const rawList = Array.isArray(tokens) ? tokens : [tokens];
    const tokenList = rawList
      .map(t => (t || '').trim())
      .filter(Boolean);

    if (tokenList.length === 0) return { success: true, count: 0 };

    // Include variants (exact, uppercase, lowercase) to guarantee matching in Supabase
    const variants = Array.from(new Set([
      ...tokenList,
      ...tokenList.map(t => t.toUpperCase()),
      ...tokenList.map(t => t.toLowerCase())
    ]));

    // 1. Attempt hard DELETE from Supabase
    let { data, error, count } = await supabase
      .from('questions')
      .delete({ count: 'exact' })
      .in('quiz_token', variants);

    // 2. If hard delete fails (e.g. RLS policy prevents DELETE on anon key), fallback to soft-delete
    if (error) {
      console.warn("Hard delete error, attempting soft delete fallback:", error.message);
      const softRes = await supabase
        .from('questions')
        .update({ is_deleted: true }, { count: 'exact' })
        .in('quiz_token', variants);

      if (softRes.error) {
        throw new Error(`Gagal menghapus di Supabase (${error.message}). Percobaan alternatif juga gagal (${softRes.error.message})`);
      }
      return { success: true, count: softRes.count ?? 0 };
    }

    return { success: true, count: count ?? 0 };
  } catch (err: any) {
    console.error("Error deleting questions by token from cloud:", err);
    return { success: false, error: err.message || 'Gagal menghapus soal di cloud Supabase' };
  }
};

export const updateQuestionTokenInCloud = async (
  oldToken: string, 
  newToken: string,
  updateSubmissions: boolean = true
): Promise<{ success: boolean; count?: number | null; submissionsCount?: number | null; error?: string }> => {
  try {
    const cleanOld = (oldToken || '').trim();
    const cleanNew = (newToken || '').trim().toUpperCase();

    if (!cleanOld || !cleanNew) {
      return { success: false, error: 'Token lama dan token baru wajib diisi.' };
    }
    if (cleanOld.toUpperCase() === cleanNew) {
      return { success: false, error: 'Token baru harus berbeda dengan token lama.' };
    }

    const variants = Array.from(new Set([
      cleanOld,
      cleanOld.toUpperCase(),
      cleanOld.toLowerCase()
    ]));

    // 1. Perbarui token butir soal di tabel questions
    const { error, count } = await supabase
      .from('questions')
      .update({ quiz_token: cleanNew }, { count: 'exact' })
      .in('quiz_token', variants);

    if (error) {
      throw new Error(`Gagal mengubah token soal di Supabase: ${error.message}`);
    }

    let submissionsCount = 0;
    // 2. Perbarui juga riwayat jawaban di tabel submissions (jika ada)
    if (updateSubmissions) {
      try {
        const subRes = await supabase
          .from('submissions')
          .update({ subject: cleanNew, subject_token: cleanNew }, { count: 'exact' })
          .in('subject', variants);
        submissionsCount = subRes.count ?? 0;
      } catch (subErr) {
        console.warn("Notice: update submissions optional warning:", subErr);
      }
    }

    return { success: true, count: count ?? 0, submissionsCount };
  } catch (err: any) {
    console.error("Error updating question token in cloud:", err);
    return { success: false, error: err.message || 'Gagal mengubah token soal di Supabase' };
  }
};

const RETENTION_STORAGE_KEY = 'epro_submission_retention_hours';
const LAST_CLEANUP_STORAGE_KEY = 'epro_last_submission_cleanup_at';

export const getSubmissionRetentionHours = (): 0 | 12 | 24 => {
  try {
    const val = localStorage.getItem(RETENTION_STORAGE_KEY);
    if (val === '12') return 12;
    if (val === '24') return 24;
    return 0;
  } catch {
    return 0;
  }
};

export const setSubmissionRetentionHours = (hours: 0 | 12 | 24) => {
  try {
    localStorage.setItem(RETENTION_STORAGE_KEY, String(hours));
  } catch {
    // ignore storage errors
  }
};

export const getSubmissionsStats = async (): Promise<{
  totalCount: number;
  olderThan12h: number;
  olderThan24h: number;
  error?: string;
}> => {
  try {
    const now = Date.now();
    const cutoff12h = now - 12 * 60 * 60 * 1000;
    const cutoff24h = now - 24 * 60 * 60 * 1000;

    const [totalRes, res12h, res24h] = await Promise.all([
      supabase.from('submissions').select('id', { count: 'exact', head: true }),
      supabase.from('submissions').select('id', { count: 'exact', head: true }).lt('timestamp', cutoff12h),
      supabase.from('submissions').select('id', { count: 'exact', head: true }).lt('timestamp', cutoff24h),
    ]);

    if (totalRes.error) throw totalRes.error;
    if (res12h.error) throw res12h.error;
    if (res24h.error) throw res24h.error;

    return {
      totalCount: totalRes.count ?? 0,
      olderThan12h: res12h.count ?? 0,
      olderThan24h: res24h.count ?? 0,
    };
  } catch (err: any) {
    return {
      totalCount: 0,
      olderThan12h: 0,
      olderThan24h: 0,
      error: err.message || 'Gagal membaca statistik submissions',
    };
  }
};

export const cleanupExpiredSubmissions = async (
  maxAgeHours: number
): Promise<{ success: boolean; deletedCount: number; error?: string }> => {
  try {
    let query = supabase.from('submissions').delete({ count: 'exact' });
    if (maxAgeHours > 0) {
      const cutoffMs = Date.now() - maxAgeHours * 60 * 60 * 1000;
      query = query.lt('timestamp', cutoffMs);
    } else {
      // Hapus seluruh data submissions
      query = query.gte('timestamp', 0);
    }

    const { error, count } = await query;
    if (error) throw error;

    try {
      localStorage.setItem(LAST_CLEANUP_STORAGE_KEY, String(Date.now()));
    } catch {
      // ignore
    }

    return { success: true, deletedCount: count ?? 0 };
  } catch (err: any) {
    console.error("Error cleaning up submissions:", err);
    return {
      success: false,
      deletedCount: 0,
      error: err.message || 'Gagal membersihkan data hasil siswa di Supabase',
    };
  }
};

export const autoCleanupSubmissionsIfDue = async (): Promise<{
  ran: boolean;
  deletedCount: number;
}> => {
  const retentionHours = getSubmissionRetentionHours();
  if (retentionHours !== 12 && retentionHours !== 24) {
    return { ran: false, deletedCount: 0 };
  }

  try {
    const lastCleanup = Number(localStorage.getItem(LAST_CLEANUP_STORAGE_KEY) || '0');
    const fifteenMinutesMs = 15 * 60 * 1000;
    if (Date.now() - lastCleanup < fifteenMinutesMs) {
      return { ran: false, deletedCount: 0 };
    }
  } catch {
    // proceed
  }

  const res = await cleanupExpiredSubmissions(retentionHours);
  return { ran: res.success, deletedCount: res.deletedCount };
};


