import { Question, QuestionType } from '../types';
import { normalizeImageUrl } from '../utils.ts';

export interface OfflineExamConfig {
  token: string;
  subjectName: string;
  timerMinutes: number;
  whatsappNumber: string;
  adminContactLabel: string;
  embedImages: boolean;
  showScoreOnResult: boolean;
  includeKeyInRecap: boolean;
}

export const normalizeWhatsappNumber = (raw: string): string => {
  const digits = (raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
};

const fetchImageAsDataUrl = async (rawUrl: string): Promise<string> => {
  const normalized = normalizeImageUrl(rawUrl);
  if (!normalized || normalized.startsWith('data:')) return normalized;

  // Attempt 1: direct fetch -> Blob -> DataURL
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    const res = await fetch(normalized, { mode: 'cors', signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.type.startsWith('image/') || blob.size > 0) {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : normalized);
          reader.onerror = () => reject(new Error('FileReader error'));
          reader.readAsDataURL(blob);
        });
        return dataUrl;
      }
    }
  } catch {
    // Fallback to canvas below
  }

  // Attempt 2: Image + canvas
  try {
    const dataUrl = await new Promise<string>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.referrerPolicy = 'no-referrer';
      const timeoutId = setTimeout(() => resolve(normalized), 6000);
      img.onload = () => {
        clearTimeout(timeoutId);
        try {
          const canvas = document.createElement('canvas');
          const maxDim = 1400;
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (w > maxDim || h > maxDim) {
            const ratio = Math.min(maxDim / w, maxDim / h);
            w = Math.round(w * ratio);
            h = Math.round(h * ratio);
          }
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (!ctx) return resolve(normalized);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', 0.86));
        } catch {
          resolve(normalized);
        }
      };
      img.onerror = () => {
        clearTimeout(timeoutId);
        resolve(normalized);
      };
      img.src = normalized;
    });
    return dataUrl;
  } catch {
    return normalized;
  }
};

export const countUniqueImages = (questions: Question[]): number => {
  const set = new Set<string>();
  questions.forEach(q => {
    if (q.questionImage) set.add(normalizeImageUrl(q.questionImage));
    if (q.bottomImage) set.add(normalizeImageUrl(q.bottomImage));
    (q.optionImages || []).forEach(img => {
      if (img) set.add(normalizeImageUrl(img));
    });
  });
  return Array.from(set).filter(Boolean).length;
};

export const prepareOfflineQuestions = async (
  questions: Question[],
  embedImages: boolean,
  onProgress?: (done: number, total: number) => void
): Promise<{ questions: Question[]; embeddedCount: number; totalImages: number }> => {
  const uniqueUrls = new Set<string>();
  questions.forEach(q => {
    if (q.questionImage) uniqueUrls.add(normalizeImageUrl(q.questionImage));
    if (q.bottomImage) uniqueUrls.add(normalizeImageUrl(q.bottomImage));
    (q.optionImages || []).forEach(img => {
      if (img) uniqueUrls.add(normalizeImageUrl(img));
    });
  });

  const urlList = Array.from(uniqueUrls).filter(Boolean);
  const urlMap = new Map<string, string>();
  let embeddedCount = 0;

  if (embedImages && urlList.length > 0) {
    let done = 0;
    onProgress?.(0, urlList.length);
    const concurrency = 3;
    let idx = 0;
    const worker = async () => {
      while (idx < urlList.length) {
        const current = urlList[idx++];
        const resolved = await fetchImageAsDataUrl(current);
        urlMap.set(current, resolved);
        if (resolved.startsWith('data:')) embeddedCount++;
        done++;
        onProgress?.(done, urlList.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, urlList.length) }, () => worker()));
  } else {
    urlList.forEach(u => urlMap.set(u, u));
  }

  const resolveImg = (raw?: string | null): string | undefined => {
    if (!raw) return undefined;
    const norm = normalizeImageUrl(raw);
    return urlMap.get(norm) || norm || undefined;
  };

  const prepared = questions.map((q, index) => ({
    ...q,
    order: q.order || index + 1,
    questionImage: resolveImg(q.questionImage),
    bottomImage: resolveImg(q.bottomImage),
    optionImages: (q.optionImages || []).map(img => resolveImg(img))
  }));

  return { questions: prepared, embeddedCount, totalImages: urlList.length };
};

const safeJsonForScript = (data: unknown): string => {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
};

const escapeHtmlTitle = (str: string): string =>
  (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export const generateOfflineExamHtml = (
  questions: Question[],
  config: OfflineExamConfig
): string => {
  const cleanToken = (config.token || 'OFFLINE').trim().toUpperCase();
  const payload = {
    token: cleanToken,
    subjectName: config.subjectName || questions[0]?.subject || 'Ujian Digital',
    timerMinutes: Math.max(1, Number(config.timerMinutes) || 60),
    whatsappNumber: normalizeWhatsappNumber(config.whatsappNumber),
    whatsappRaw: config.whatsappNumber || '',
    adminContactLabel: config.adminContactLabel || 'E-Pro CBT Offline',
    showScoreOnResult: config.showScoreOnResult,
    includeKeyInRecap: config.includeKeyInRecap,
    generatedAt: new Date().toISOString(),
    questionTypes: {
      SINGLE: QuestionType.SINGLE,
      MULTIPLE: QuestionType.MULTIPLE,
      TRUE_FALSE: QuestionType.TRUE_FALSE,
      MATCH: QuestionType.MATCH
    },
    questions: questions.map((q, idx) => ({
      id: q.id,
      order: q.order || idx + 1,
      type: q.type,
      level: q.level || 'C1',
      subject: q.subject || config.subjectName || 'Ujian Digital',
      topText: q.topText || '',
      text: q.text || '',
      bottomText: q.bottomText || '',
      questionImage: q.questionImage || '',
      bottomImage: q.bottomImage || '',
      options: q.options || [],
      optionImages: q.optionImages || [],
      correctAnswer: q.correctAnswer,
      explanation: q.explanation || '',
      tfLabels: q.tfLabels || { true: 'Benar', false: 'Salah' }
    }))
  };

  const safeTitle = escapeHtmlTitle(`E-Pro CBT Offline - ${payload.subjectName} (${cleanToken})`);

  return `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background: #f8fafc; color: #1e293b; -webkit-font-smoothing: antialiased; }
  button, input, select, textarea { font-family: inherit; }
  button { cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  .hidden { display: none !important; }

  /* LOGIN VIEW */
  .login-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; background: #f8fafc; }
  .login-card { background: #ffffff; border-radius: 48px; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.25); width: 100%; max-width: 1024px; overflow: hidden; display: flex; flex-direction: column-reverse; border: 1px solid #e2e8f0; }
  @media (min-width: 768px) { .login-card { flex-direction: row; } }
  .login-side { background: #0f172a; color: #ffffff; padding: 40px 36px; display: flex; flex-direction: column; justify-content: space-between; gap: 32px; }
  @media (min-width: 768px) { .login-side { width: 41.6667%; padding: 48px; } }
  .brand-row { display: flex; align-items: center; gap: 12px; margin-bottom: 36px; }
  .brand-badge { width: 40px; height: 40px; background: #2563eb; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 20px; color: #fff; shrink: 0; }
  .brand-title { font-weight: 900; font-size: 24px; letter-spacing: -0.02em; }
  .side-heading { font-size: 36px; font-weight: 900; line-height: 1.15; margin: 0 0 18px 0; }
  .offline-pill { display: inline-flex; align-items: center; gap: 8px; background: rgba(16, 185, 129, 0.14); border: 1px solid rgba(52, 211, 153, 0.35); color: #6ee7b7; padding: 8px 14px; border-radius: 14px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.08em; }
  .offline-dot { width: 8px; height: 8px; border-radius: 999px; background: #10b981; }
  .side-info-box { background: rgba(255,255,255,0.06); border: 1px solid rgba(255,255,255,0.1); border-radius: 18px; padding: 16px; space-y: 6px; }
  .side-info-label { font-size: 10px; font-weight: 800; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.12em; margin: 0 0 4px 0; }
  .side-info-val { font-size: 14px; font-weight: 900; color: #ffffff; margin: 0; }
  .side-footer-email { font-size: 10px; text-align: center; font-weight: 800; color: #64748b; text-transform: uppercase; letter-spacing: 0.08em; margin: 14px 0 0 0; }

  .login-form-col { padding: 32px 24px; background: #ffffff; display: flex; flex-direction: column; justify-content: center; flex: 1; }
  @media (min-width: 768px) { .login-form-col { width: 58.3333%; padding: 48px; } }
  .form-title { font-size: 30px; font-weight: 900; color: #1e293b; margin: 0 0 8px 0; }
  .form-sub { color: #94a3b8; font-weight: 500; font-style: italic; margin: 0 0 32px 0; font-size: 15px; }
  .form-stack { display: flex; flex-direction: column; gap: 18px; }
  .grid-2 { display: grid; grid-template-columns: 1fr; gap: 14px; }
  @media (min-width: 480px) { .grid-2 { grid-template-columns: 1fr 1fr; } }
  .cbt-input, .cbt-select { width: 100%; padding: 16px; background: #f8fafc; border: 2px solid #f1f5f9; border-radius: 16px; outline: none; font-weight: 700; font-size: 15px; color: #1e293b; transition: border-color 0.2s; }
  .cbt-input:focus, .cbt-select:focus { border-color: #2563eb; background: #ffffff; }
  .date-wrap { position: relative; }
  .date-badge { position: absolute; left: 16px; top: -10px; padding: 0 8px; background: #ffffff; font-size: 10px; font-weight: 900; color: #2563eb; text-transform: uppercase; letter-spacing: 0.1em; border: 1px solid #f1f5f9; border-radius: 999px; z-index: 2; }
  .token-input { width: 100%; padding: 18px; background: #eff6ff; border: 2px solid #bfdbfe; border-radius: 16px; font-weight: 900; font-size: 18px; color: #1d4ed8; text-align: center; text-transform: uppercase; letter-spacing: 0.3em; outline: none; }
  .btn-primary-big { width: 100%; font-weight: 900; padding: 16px; border-radius: 32px; font-size: 18px; background: #2563eb; color: #ffffff; border: none; box-shadow: 0 15px 30px -8px rgba(37, 99, 235, 0.4); transition: background 0.2s, transform 0.1s; }
  .btn-primary-big:hover { background: #1d4ed8; }
  .btn-primary-big:active { transform: scale(0.99); }
  .err-banner { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; padding: 12px 16px; border-radius: 14px; font-size: 12px; font-weight: 700; }

  /* CONFIRM DATA VIEW */
  .confirm-wrap { min-height: 100vh; background: #f1f5f9; display: flex; align-items: center; justify-content: center; padding: 16px; }
  .confirm-card { background: #ffffff; border-radius: 48px; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.2); width: 100%; max-width: 672px; overflow: hidden; border: 1px solid #e2e8f0; }
  .confirm-head { background: #0f172a; padding: 32px; color: #ffffff; text-align: center; }
  .confirm-head h2 { margin: 0; font-size: 24px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; }
  .confirm-head p { margin: 8px 0 0 0; color: #94a3b8; font-size: 12px; font-weight: 700; font-style: italic; }
  .confirm-body { padding: 32px; display: flex; flex-direction: column; gap: 24px; }
  .confirm-grid { display: grid; grid-template-columns: 1fr; gap: 14px; }
  @media (min-width: 640px) { .confirm-grid { grid-template-columns: 1fr 1fr; } }
  .info-tile { padding: 18px 20px; background: #f8fafc; border-radius: 24px; border: 1px solid #f1f5f9; }
  .info-tile.blue { background: #eff6ff; border-color: #dbeafe; }
  .info-tile.orange { background: #fff7ed; border-color: #ffedd5; }
  .tile-lbl { font-size: 9px; font-weight: 900; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.12em; margin: 0 0 4px 0; }
  .info-tile.blue .tile-lbl { color: #60a5fa; }
  .info-tile.orange .tile-lbl { color: #fb923c; }
  .tile-val { font-size: 18px; font-weight: 900; color: #1e293b; margin: 0; word-break: break-word; }
  .info-tile.blue .tile-val { color: #1d4ed8; }
  .info-tile.orange .tile-val { color: #c2410c; }
  .notice-amber { background: #fffbeb; padding: 20px; border-radius: 24px; border: 1px solid #fef3c7; display: flex; gap: 14px; align-items: flex-start; }
  .notice-amber p { margin: 0; font-size: 12px; color: #b45309; font-weight: 600; line-height: 1.5; }
  .confirm-actions { display: flex; gap: 16px; padding-top: 8px; }
  .btn-cancel { flex: 1; padding: 16px; background: transparent; border: none; font-weight: 900; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.12em; font-size: 11px; }
  .btn-start { flex: 2; padding: 16px; background: #2563eb; color: #ffffff; border: none; border-radius: 16px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.12em; font-size: 11px; box-shadow: 0 12px 24px -6px rgba(37,99,235,0.4); transition: transform 0.1s, background 0.15s; }
  .btn-start:active { transform: scale(0.98); background: #1d4ed8; }

  /* GATE FULLSCREEN VIEW */
  .gate-wrap { min-height: 100vh; background: #0f172a; display: flex; align-items: center; justify-content: center; padding: 24px; text-align: center; }
  .gate-card { background: #ffffff; border-radius: 32px; padding: 40px; max-width: 480px; width: 100%; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.45); position: relative; z-index: 2; }
  .gate-icon { width: 80px; height: 80px; background: #dbeafe; color: #2563eb; border-radius: 999px; display: flex; align-items: center; justify-content: center; margin: 0 auto 24px auto; font-size: 32px; }
  .gate-title { font-size: 24px; font-weight: 900; color: #1e293b; margin: 0 0 8px 0; }
  .gate-desc { color: #64748b; font-size: 14px; font-weight: 500; line-height: 1.6; margin: 0 0 28px 0; }
  .gate-btn { width: 100%; background: #2563eb; color: #ffffff; border: none; font-weight: 900; padding: 16px; border-radius: 16px; text-transform: uppercase; letter-spacing: 0.12em; font-size: 13px; box-shadow: 0 12px 24px -6px rgba(37,99,235,0.4); position: relative; z-index: 5; transition: transform 0.1s, background 0.15s; }
  .gate-btn:hover { background: #1d4ed8; }
  .gate-btn:active { transform: scale(0.98); background: #1e40af; }

  /* QUIZ INTERFACE */
  .quiz-shell { min-height: 100vh; background: #e2e8f0; display: flex; flex-direction: column; user-select: none; }
  @media (min-width: 1024px) { .quiz-shell { height: 100vh; overflow: hidden; } }
  .quiz-header { background: #ffffff; border-bottom: 4px solid #2563eb; padding: 14px 18px; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.08); display: flex; justify-content: space-between; align-items: center; shrink: 0; gap: 12px; }
  .quiz-brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
  .quiz-logo { background: #2563eb; color: #ffffff; width: 46px; height: 46px; border-radius: 12px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 24px; flex-shrink: 0; }
  .quiz-title { font-weight: 900; color: #1e293b; text-transform: uppercase; font-size: 18px; line-height: 1.1; margin: 0; }
  .quiz-sub { color: #94a3b8; font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; margin: 2px 0 0 0; }
  .timer-box { display: flex; flex-direction: column; align-items: center; padding-left: 20px; border-left: 2px solid #e2e8f0; color: #1d4ed8; flex-shrink: 0; }
  .timer-box.low { color: #dc2626; animation: pulse 1s infinite; }
  @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.55; } }
  .timer-lbl { font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; margin: 0 0 2px 0; }
  .timer-val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 26px; font-weight: 900; line-height: 1; margin: 0; }

  .quiz-body { flex: 1; display: flex; flex-direction: column; overflow-y: auto; }
  @media (min-width: 1024px) { .quiz-body { flex-direction: row; overflow: hidden; } }
  .quiz-main { flex: 1; overflow-y: auto; padding: 16px; }
  @media (min-width: 1024px) { .quiz-main { padding: 32px; } }
  .q-container { max-width: 896px; margin: 0 auto; display: flex; flex-direction: column; gap: 22px; }
  .q-card { background: #ffffff; border-radius: 32px; box-shadow: 0 20px 25px -5px rgba(0,0,0,0.08); border: 1px solid #e2e8f0; padding: 24px; position: relative; }
  @media (min-width: 640px) { .q-card { padding: 40px; } }
  .font-controls { position: absolute; top: 18px; right: 18px; display: flex; gap: 8px; }
  .font-btn { width: 32px; height: 32px; background: #f1f5f9; border: none; border-radius: 8px; font-size: 12px; font-weight: 900; color: #334155; }
  .q-head { display: flex; align-items: center; gap: 12px; margin-bottom: 24px; padding-bottom: 18px; border-bottom: 1px solid #f1f5f9; padding-right: 76px; }
  .q-num-badge { background: #2563eb; color: #ffffff; width: 52px; height: 52px; border-radius: 16px; display: flex; align-items: center; justify-content: center; font-weight: 900; font-size: 24px; box-shadow: 0 10px 15px -3px rgba(37,99,235,0.3); flex-shrink: 0; }
  .q-type-lbl { font-size: 13px; font-weight: 900; color: #1e293b; text-transform: uppercase; letter-spacing: -0.02em; margin: 0; }
  .q-content { display: flex; flex-direction: column; gap: 18px; line-height: 1.65; color: #1e293b; font-weight: 500; }
  .q-img-wrap { display: flex; flex-direction: column; align-items: center; gap: 6px; margin: 6px 0; }
  .q-img { max-width: 100%; max-height: 380px; border-radius: 20px; border: 4px solid #ffffff; box-shadow: 0 10px 25px -5px rgba(0,0,0,0.15); cursor: zoom-in; object-fit: contain; background: #fff; }
  .zoom-hint { font-size: 10px; color: #94a3b8; font-weight: 700; }

  /* OPTIONS */
  .opt-list { display: flex; flex-direction: column; gap: 14px; padding-top: 8px; }
  .multi-hint { display: flex; align-items: center; gap: 8px; background: #eff6ff; padding: 12px 14px; border-radius: 12px; border: 1px solid #dbeafe; color: #1d4ed8; font-weight: 800; font-size: 12px; text-transform: uppercase; }
  .opt-row { width: 100%; display: flex; align-items: flex-start; padding: 16px; border: 2px solid #e2e8f0; border-radius: 14px; transition: all 0.15s; background: #ffffff; cursor: pointer; }
  .opt-row:hover { background: #f8fafc; }
  .opt-row.selected { border-color: #2563eb; background: #eff6ff; box-shadow: inset 0 2px 4px rgba(37,99,235,0.08); }
  .opt-marker { width: 40px; height: 40px; display: flex; align-items: center; justify-content: center; margin-right: 16px; flex-shrink: 0; border-radius: 999px; background: #f1f5f9; color: #94a3b8; font-weight: 900; font-size: 13px; }
  .opt-marker.square { border-radius: 10px; }
  .opt-row.selected .opt-marker { background: #2563eb; color: #ffffff; box-shadow: 0 8px 14px -4px rgba(37,99,235,0.35); }
  .opt-text-col { flex: 1; min-width: 0; font-weight: 700; color: #334155; }
  .opt-row.selected .opt-text-col { color: #1e40af; }
  .opt-img { max-height: 160px; margin-top: 10px; border-radius: 12px; border: 1px solid #e2e8f0; cursor: zoom-in; object-fit: contain; background: #fff; }

  /* TF / MATCH TABLE */
  .tf-box { background: #ffffff; border: 2px solid #e2e8f0; border-radius: 16px; overflow: hidden; }
  .tf-table { width: 100%; border-collapse: collapse; text-align: left; }
  .tf-table thead { background: #1e293b; color: #ffffff; }
  .tf-table th { padding: 12px 14px; font-size: 10px; font-weight: 900; text-transform: uppercase; letter-spacing: 0.1em; }
  .tf-table td { padding: 12px 14px; border-top: 1px solid #e2e8f0; font-weight: 700; color: #334155; vertical-align: middle; }
  .tf-btn-group { display: flex; flex-direction: column; background: #f1f5f9; padding: 4px; border-radius: 12px; gap: 4px; }
  @media (min-width: 640px) { .tf-btn-group { flex-direction: row; } }
  .tf-btn { flex: 1; padding: 8px 10px; border: none; border-radius: 8px; font-size: 10px; font-weight: 900; background: transparent; color: #94a3b8; }
  .tf-btn.active-true { background: #2563eb; color: #ffffff; box-shadow: 0 4px 10px rgba(37,99,235,0.25); }
  .tf-btn.active-false { background: #dc2626; color: #ffffff; box-shadow: 0 4px 10px rgba(220,38,38,0.25); }

  /* BOTTOM NAV BAR */
  .q-nav-bar { display: flex; flex-direction: column; justify-content: space-between; align-items: center; background: #ffffff; padding: 16px; border-radius: 24px; border: 2px solid #cbd5e1; box-shadow: 0 4px 6px rgba(0,0,0,0.06); gap: 12px; }
  @media (min-width: 640px) { .q-nav-bar { flex-direction: row; } }
  .btn-prev { width: 100%; padding: 14px 28px; background: #f1f5f9; color: #64748b; font-weight: 900; border: none; border-bottom: 4px solid #cbd5e1; border-radius: 16px; text-transform: uppercase; font-size: 12px; }
  .btn-prev:disabled { opacity: 0.35; cursor: not-allowed; }
  .doubt-lbl { display: flex; align-items: center; gap: 10px; padding: 12px 22px; background: #fff7ed; border: 2px solid #fed7aa; border-radius: 16px; font-weight: 900; color: #ea580c; text-transform: uppercase; font-size: 12px; cursor: pointer; }
  .doubt-lbl input { width: 20px; height: 20px; accent-color: #f97316; }
  .btn-next { width: 100%; padding: 14px 40px; background: #2563eb; color: #ffffff; font-weight: 900; border: none; border-bottom: 4px solid #1e40af; border-radius: 16px; text-transform: uppercase; font-size: 12px; }
  .btn-finish { width: 100%; padding: 14px 40px; background: #16a34a; color: #ffffff; font-weight: 900; border: none; border-bottom: 4px solid #166534; border-radius: 16px; text-transform: uppercase; font-size: 12px; }
  @media (min-width: 640px) { .btn-prev, .btn-next, .btn-finish { width: auto; } }

  /* RIGHT SIDEBAR */
  .quiz-aside { width: 100%; background: #ffffff; border-top: 4px solid #cbd5e1; padding: 22px; display: flex; flex-direction: column; flex-shrink: 0; }
  @media (min-width: 1024px) { .quiz-aside { width: 320px; border-top: none; border-left: 4px solid #cbd5e1; height: 100%; overflow-y: auto; } }
  .aside-lbl { font-size: 10px; font-weight: 900; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.12em; margin: 0 0 14px 0; }
  .nav-grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; margin-bottom: 28px; }
  .nav-cell { height: 46px; width: 100%; display: flex; align-items: center; justify-content: center; border-radius: 12px; font-weight: 900; font-size: 14px; border: 1px solid #e2e8f0; border-bottom: 4px solid #e2e8f0; background: #ffffff; color: #94a3b8; }
  .nav-cell.answered { background: #2563eb; color: #ffffff; border-color: #1e40af; }
  .nav-cell.doubt { background: #f97316; color: #ffffff; border-color: #c2410c; }
  .nav-cell.current { transform: scale(1.06); box-shadow: 0 0 0 4px #dbeafe; z-index: 2; }
  .aside-student { margin-top: auto; border-top: 2px solid #f1f5f9; padding-top: 20px; }
  .student-box { background: #f8fafc; padding: 18px; border-radius: 28px; border: 1px solid #e2e8f0; }
  .student-row { display: flex; align-items: center; gap: 12px; }
  .student-avatar { width: 40px; height: 40px; border-radius: 999px; background: #dbeafe; color: #2563eb; display: flex; align-items: center; justify-content: center; font-weight: 900; flex-shrink: 0; }
  .student-name { font-size: 12px; font-weight: 900; color: #1e293b; text-transform: uppercase; margin: 0; word-break: break-word; }
  .status-line { display: flex; align-items: center; justify-content: center; gap: 8px; margin-top: 14px; font-size: 9px; font-weight: 900; color: #16a34a; text-transform: uppercase; letter-spacing: 0.1em; }
  .status-dot { width: 7px; height: 7px; border-radius: 999px; background: #22c55e; }

  /* RESULT VIEW */
  .result-wrap { min-height: 100vh; background: #f8fafc; display: flex; align-items: center; justify-content: center; padding: 16px; }
  .result-card { background: #ffffff; padding: 36px 28px; border-radius: 44px; box-shadow: 0 25px 50px -12px rgba(15, 23, 42, 0.2); max-width: 520px; width: 100%; border: 1px solid #e2e8f0; text-align: center; }
  @media (min-width: 640px) { .result-card { padding: 44px; } }
  .check-circle { width: 76px; height: 76px; background: #22c55e; border-radius: 999px; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px auto; color: #ffffff; font-size: 32px; font-weight: 900; }
  .score-box { background: #2563eb; padding: 28px; border-radius: 36px; margin: 18px 0 24px 0; box-shadow: 0 20px 30px -10px rgba(37, 99, 235, 0.45); }
  .score-box p.lbl { font-size: 10px; font-weight: 900; color: #bfdbfe; text-transform: uppercase; letter-spacing: 0.15em; margin: 0 0 6px 0; }
  .score-box p.num { font-size: 64px; font-weight: 900; color: #ffffff; line-height: 1; margin: 0; }
  .score-box p.sub { font-size: 12px; font-weight: 700; color: #dbeafe; margin: 8px 0 0 0; }
  .hidden-score-box { background: #f8fafc; border: 1px solid #e2e8f0; padding: 20px; border-radius: 28px; margin: 18px 0 24px 0; }
  .meta-summary { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 20px; padding: 14px 16px; text-align: left; font-size: 12px; margin-bottom: 20px; display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
  .meta-summary div span { display: block; font-size: 9px; font-weight: 900; color: #94a3b8; text-transform: uppercase; }
  .meta-summary div strong { font-weight: 800; color: #1e293b; }
  .result-actions { display: flex; flex-direction: column; gap: 12px; }
  .btn-wa { width: 100%; background: #16a34a; color: #ffffff; border: none; font-weight: 900; padding: 16px; border-radius: 18px; text-transform: uppercase; font-size: 11px; letter-spacing: 0.12em; box-shadow: 0 12px 24px -6px rgba(22,163,74,0.4); display: flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; }
  .btn-wa:hover { background: #15803d; }
  .btn-copy { width: 100%; background: #ecfdf5; color: #047857; border: 2px solid #a7f3d0; font-weight: 900; padding: 13px; border-radius: 16px; text-transform: uppercase; font-size: 10px; letter-spacing: 0.12em; }
  .btn-html { width: 100%; background: #eff6ff; color: #2563eb; border: 2px solid #bfdbfe; font-weight: 900; padding: 15px; border-radius: 16px; text-transform: uppercase; font-size: 10px; letter-spacing: 0.12em; }
  .btn-back-login { width: 100%; background: #0f172a; color: #ffffff; border: none; font-weight: 900; padding: 15px; border-radius: 16px; text-transform: uppercase; font-size: 10px; letter-spacing: 0.12em; }

  /* MODALS */
  .modal-backdrop { position: fixed; inset: 0; z-index: 999; background: rgba(15, 23, 42, 0.85); display: flex; align-items: center; justify-content: center; padding: 20px; }
  .confirm-modal-card { background: #ffffff; border-radius: 28px; padding: 28px; max-width: 400px; width: 100%; text-align: center; box-shadow: 0 25px 50px rgba(0,0,0,0.4); }
  .zoom-img { max-width: 100%; max-height: 85vh; border-radius: 20px; border: 4px solid rgba(255,255,255,0.25); object-fit: contain; }
  .zoom-close { position: fixed; top: 20px; right: 20px; width: 44px; height: 44px; border-radius: 999px; background: rgba(255,255,255,0.2); color: #fff; border: none; font-size: 18px; font-weight: 900; }

  /* MATH / TABLE FORMATTING */
  .cbt-table-wrap { overflow-x: auto; margin: 12px 0; }
  .cbt-table { min-width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1; font-size: 14px; }
  .cbt-table th, .cbt-table td { border: 1px solid #cbd5e1; padding: 8px 10px; }
  .cbt-table thead { background: #f1f5f9; font-weight: 900; }
  .frac { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; margin: 0 3px; font-size: 0.88em; line-height: 1.15; text-align: center; }
  .frac-num { border-bottom: 1.5px solid currentColor; padding: 0 4px 1px 4px; width: 100%; }
  .frac-den { padding: 1px 4px 0 4px; width: 100%; }
  .math-tex { font-family: 'Times New Roman', Georgia, serif; }
  .math-tex .tex-text { font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; font-style: normal; }
</style>
</head>
<body>
<div id="app"></div>

<script>
(function() {
  var EXAM = ${safeJsonForScript(payload)};
  var STORAGE_PREFIX = 'epro_offline_' + EXAM.token + '_';
  var state = {
    view: 'login',
    identity: { name: '', className: '', schoolOrigin: '', birthDate: '', token: EXAM.token },
    isManualClass: false,
    loginError: '',
    currentIdx: 0,
    answers: {},
    doubtfuls: {},
    timeLeft: EXAM.timerMinutes * 60,
    fontSize: 18,
    startTimeMs: Date.now(),
    zoomUrl: '',
    showFinishConfirm: false,
    lastResult: null,
    copyNotice: '',
    customWaNumber: EXAM.whatsappNumber || ''
  };
  var timerHandle = null;

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  var LATEX_SYMBOLS = {
    times: '&times;',
    div: '&divide;',
    cdot: '&middot;',
    pm: '&plusmn;',
    leq: '&le;',
    le: '&le;',
    geq: '&ge;',
    ge: '&ge;',
    neq: '&ne;',
    ne: '&ne;',
    approx: '&approx;',
    equiv: '&equiv;',
    degree: '&deg;',
    circ: '&deg;',
    angle: '&ang;',
    triangle: '&#9651;',
    rightarrow: '&rarr;',
    to: '&rarr;',
    leftarrow: '&larr;',
    Rightarrow: '&rArr;',
    leftrightarrow: '&harr;',
    infty: '&infin;',
    pi: '&pi;',
    alpha: '&alpha;',
    beta: '&beta;',
    gamma: '&gamma;',
    theta: '&theta;',
    quad: '&nbsp;&nbsp;',
    qquad: '&nbsp;&nbsp;&nbsp;&nbsp;',
    perp: '&perp;',
    parallel: '&#8741;',
    sim: '&sim;',
    cong: '&cong;'
  };

  function readLatexGroup(str, idx) {
    while (idx < str.length && (str.charAt(idx) === ' ' || str.charAt(idx) === '\\t' || str.charAt(idx) === '\\n' || str.charAt(idx) === '\\r')) {
      idx++;
    }
    if (idx >= str.length) return { content: '', next: idx };
    var ch = str.charAt(idx);
    if (ch === '{') {
      var depth = 0;
      var start = idx + 1;
      for (var i = idx; i < str.length; i++) {
        var c = str.charAt(i);
        if (c === '\\\\' && i + 1 < str.length) {
          i++;
          continue;
        }
        if (c === '{') depth++;
        else if (c === '}') {
          depth--;
          if (depth === 0) return { content: str.slice(start, i), next: i + 1 };
        }
      }
      return { content: str.slice(start), next: str.length };
    }
    if (ch === '\\\\') {
      var j = idx + 1;
      if (j < str.length && /[a-zA-Z]/.test(str.charAt(j))) {
        while (j < str.length && /[a-zA-Z]/.test(str.charAt(j))) j++;
        return { content: str.slice(idx, j), next: j };
      }
      return { content: str.slice(idx, Math.min(str.length, idx + 2)), next: Math.min(str.length, idx + 2) };
    }
    return { content: ch, next: idx + 1 };
  }

  function parseLatexExpr(str, depth) {
    if (!str) return '';
    if ((depth || 0) > 15) return esc(str);
    var d = depth || 0;
    var out = '';
    var i = 0;
    while (i < str.length) {
      var ch = str.charAt(i);
      if (ch === '\\\\') {
        if (i + 1 >= str.length) { i++; continue; }
        var nxt = str.charAt(i + 1);
        if (!/[a-zA-Z]/.test(nxt)) {
          if (nxt === '%' || nxt === '$' || nxt === '{' || nxt === '}' || nxt === '&' || nxt === '#') out += esc(nxt);
          else if (nxt === ',' || nxt === ';' || nxt === ':') out += '&thinsp;';
          else if (nxt === ' ') out += '&nbsp;';
          else if (nxt === '\\\\') out += '<br/>';
          else out += esc(nxt);
          i += 2;
          continue;
        }
        var j = i + 1;
        while (j < str.length && /[a-zA-Z]/.test(str.charAt(j))) j++;
        var cmd = str.slice(i + 1, j);
        i = j;
        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
          var g1 = readLatexGroup(str, i);
          var g2 = readLatexGroup(str, g1.next);
          i = g2.next;
          out += '<span class="frac"><span class="frac-num">' + parseLatexExpr(g1.content, d + 1) + '</span><span class="frac-den">' + parseLatexExpr(g2.content, d + 1) + '</span></span>';
        } else if (cmd === 'sqrt') {
          var rootIdx = '';
          var k = i;
          while (k < str.length && str.charAt(k) === ' ') k++;
          if (k < str.length && str.charAt(k) === '[') {
            var closeBr = str.indexOf(']', k + 1);
            if (closeBr !== -1) {
              rootIdx = str.slice(k + 1, closeBr);
              i = closeBr + 1;
            }
          }
          var gs = readLatexGroup(str, i);
          i = gs.next;
          out += (rootIdx ? '<sup style="font-size:0.7em;">' + parseLatexExpr(rootIdx, d + 1) + '</sup>' : '') +
            '&radic;<span style="border-top:1.5px solid currentColor;padding:0 2px;display:inline-block;">' + parseLatexExpr(gs.content, d + 1) + '</span>';
        } else if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mbox') {
          var gt = readLatexGroup(str, i);
          i = gt.next;
          out += '<span class="tex-text">' + esc(gt.content) + '</span>';
        } else if (cmd === 'textbf' || cmd === 'mathbf') {
          var gb = readLatexGroup(str, i);
          i = gb.next;
          out += '<b>' + parseLatexExpr(gb.content, d + 1) + '</b>';
        } else if (cmd === 'textit' || cmd === 'mathit') {
          var gi = readLatexGroup(str, i);
          i = gi.next;
          out += '<i>' + parseLatexExpr(gi.content, d + 1) + '</i>';
        } else if (cmd === 'overline' || cmd === 'bar') {
          var go = readLatexGroup(str, i);
          i = go.next;
          out += '<span style="border-top:1.5px solid currentColor;padding:0 1px;">' + parseLatexExpr(go.content, d + 1) + '</span>';
        } else if (cmd === 'left' || cmd === 'right') {
          while (i < str.length && str.charAt(i) === ' ') i++;
          if (i < str.length && str.charAt(i) === '.') i++;
        } else if (Object.prototype.hasOwnProperty.call(LATEX_SYMBOLS, cmd)) {
          out += LATEX_SYMBOLS[cmd];
        } else {
          out += esc('\\\\' + cmd);
        }
      } else if (ch === '^') {
        var gSup = readLatexGroup(str, i + 1);
        i = gSup.next;
        var supTrim = (gSup.content || '').trim();
        if (supTrim === '\\\\circ' || supTrim === '\\\\degree') out += '&deg;';
        else out += '<sup>' + parseLatexExpr(gSup.content, d + 1) + '</sup>';
      } else if (ch === '_') {
        var gSub = readLatexGroup(str, i + 1);
        i = gSub.next;
        out += '<sub>' + parseLatexExpr(gSub.content, d + 1) + '</sub>';
      } else if (ch === '{' || ch === '}') {
        i++;
      } else {
        out += esc(ch);
        i++;
      }
    }
    return out;
  }

  function renderMathFragment(latex) {
    return '<span class="math-tex">' + parseLatexExpr(String(latex || ''), 0) + '</span>';
  }

  function formatInlineMd(line) {
    var safe = esc(line);
    safe = safe.replace(/&lt;(\\/?(?:b|strong|i|em|u|sub|sup|br)\\s*\\/?)&gt;/gi, '<$1>');
    safe = safe.replace(/\\*\\*(.*?)\\*\\*/g, '<b>$1</b>');
    safe = safe.replace(/__(.*?)__/g, '<u>$1</u>');
    safe = safe.replace(/\\*(.*?)\\*/g, '<i>$1</i>');
    if (safe.indexOf('\\\\') !== -1 || safe.indexOf('^') !== -1) {
      safe = safe.replace(/\\\\text\\{([^}]*)\\}/g, '$1');
      safe = safe.replace(/\\\\frac\\{([^}]*)\\}\\{([^}]*)\\}/g, '<span class="frac"><span class="frac-num">$1</span><span class="frac-den">$2</span></span>');
      safe = safe.replace(/\\\\times/g, '&times;').replace(/\\\\div/g, '&divide;').replace(/\\\\cdot/g, '&middot;');
      safe = safe.replace(/\\\\degree|\\\\circ/g, '&deg;').replace(/\\\\angle/g, '&ang;').replace(/\\\\triangle/g, '&#9651;').replace(/\\\\rightarrow/g, '&rarr;');
      safe = safe.replace(/\\^\\{([^}]*)\\}/g, '<sup>$1</sup>').replace(/\\^([0-9]+)/g, '<sup>$1</sup>');
      safe = safe.replace(/_\\{([^}]*)\\}/g, '<sub>$1</sub>');
    }
    return safe;
  }

  function renderRichText(raw) {
    if (!raw) return '';
    var parts = String(raw).split(/(\\$\\$[\\s\\S]*?\\$\\$|\\$.*?\\$)/g);
    var out = '';
    for (var p = 0; p < parts.length; p++) {
      var part = parts[p];
      if (!part) continue;
      if (part.indexOf('$$') === 0 && part.lastIndexOf('$$') === part.length - 2 && part.length > 4) {
        out += '<span style="display:block;margin:10px 0;text-align:center;font-weight:700;">' + renderMathFragment(part.slice(2, -2)) + '</span>';
      } else if (part.indexOf('$') === 0 && part.lastIndexOf('$') === part.length - 1 && part.length > 2) {
        out += '<span>' + renderMathFragment(part.slice(1, -1)) + '</span>';
      } else {
        var lines = part.split(/\\r?\\n/);
        var inTable = false;
        var tableLines = [];
        for (var i = 0; i < lines.length; i++) {
          var trim = lines[i].trim();
          if (trim.charAt(0) === '|' && trim.charAt(trim.length - 1) === '|') {
            inTable = true;
            tableLines.push(trim);
          } else {
            if (inTable) {
              out += buildTableHtml(tableLines);
              inTable = false;
              tableLines = [];
            }
            out += formatInlineMd(lines[i]);
            if (i < lines.length - 1) out += '<br/>';
          }
        }
        if (inTable) out += buildTableHtml(tableLines);
      }
    }
    return out;
  }

  function buildTableHtml(lines) {
    if (lines.length < 2) return lines.map(formatInlineMd).join('<br/>');
    var h = '<div class="cbt-table-wrap"><table class="cbt-table">';
    for (var i = 0; i < lines.length; i++) {
      if (lines[i].indexOf('---') !== -1 && lines[i].indexOf('|') !== -1) continue;
      var cells = lines[i].split('|').slice(1, -1);
      if (i === 0) {
        h += '<thead><tr>';
        for (var c = 0; c < cells.length; c++) h += '<th>' + formatInlineMd(cells[c].trim()) + '</th>';
        h += '</tr></thead><tbody>';
      } else {
        h += '<tr>';
        for (var c2 = 0; c2 < cells.length; c2++) h += '<td>' + formatInlineMd(cells[c2].trim()) + '</td>';
        h += '</tr>';
      }
    }
    h += '</tbody></table></div>';
    return h;
  }

  function getSessionKey() {
    var clean = function(v) { return (v || '').toLowerCase().replace(/[^a-z0-9]/g, ''); };
    return STORAGE_PREFIX + clean(state.identity.name) + '_' + clean(state.identity.className);
  }

  function saveSession() {
    try {
      localStorage.setItem(getSessionKey(), JSON.stringify({
        answers: state.answers,
        doubtfuls: state.doubtfuls,
        timeLeft: state.timeLeft,
        startTimeMs: state.startTimeMs
      }));
    } catch (e) {}
  }

  function loadSession() {
    try {
      var raw = localStorage.getItem(getSessionKey());
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }

  function formatDuration(sec) {
    var t = Math.max(0, Math.round(sec || 0));
    var h = Math.floor(t / 3600);
    var m = Math.floor((t % 3600) / 60);
    var s = t % 60;
    if (h > 0) return h + ' jam ' + m + ' mnt ' + s + ' dtk';
    if (m > 0) return m + ' mnt ' + s + ' dtk';
    return s + ' dtk';
  }

  function checkQuestionCorrect(q, ans) {
    if (ans === undefined || ans === null) return false;
    if (q.type === EXAM.questionTypes.SINGLE) return ans === q.correctAnswer;
    if (q.type === EXAM.questionTypes.MULTIPLE) {
      if (!Array.isArray(q.correctAnswer) || !Array.isArray(ans)) return false;
      var cSet = {};
      var sSet = {};
      var cLen = 0, sLen = 0;
      for (var i = 0; i < q.correctAnswer.length; i++) {
        if (!cSet[q.correctAnswer[i]]) { cSet[q.correctAnswer[i]] = true; cLen++; }
      }
      for (var j = 0; j < ans.length; j++) {
        if (!sSet[ans[j]]) { sSet[ans[j]] = true; sLen++; }
      }
      if (cLen !== sLen) return false;
      for (var k in cSet) { if (!sSet[k]) return false; }
      return true;
    }
    if (q.type === EXAM.questionTypes.TRUE_FALSE || q.type === EXAM.questionTypes.MATCH) {
      if (!Array.isArray(q.correctAnswer) || !Array.isArray(ans) || q.correctAnswer.length === 0) return false;
      if (q.correctAnswer.length !== ans.length) return false;
      for (var x = 0; x < q.correctAnswer.length; x++) {
        if (q.correctAnswer[x] !== ans[x]) return false;
      }
      return true;
    }
    return false;
  }

  function formatStudentAnswerText(q, ans) {
    if (ans === undefined || ans === null) return 'KOSONG';
    if (q.type === EXAM.questionTypes.SINGLE) {
      return typeof ans === 'number' ? String.fromCharCode(65 + ans) : String(ans);
    }
    if (q.type === EXAM.questionTypes.MULTIPLE) {
      if (!Array.isArray(ans) || ans.length === 0) return 'KOSONG';
      return ans.slice().sort(function(a,b){return a-b;}).map(function(i){ return String.fromCharCode(65 + i); }).join(', ');
    }
    if (q.type === EXAM.questionTypes.TRUE_FALSE || q.type === EXAM.questionTypes.MATCH) {
      if (!Array.isArray(ans)) return 'KOSONG';
      var lbl = q.tfLabels || { true: 'Benar', false: 'Salah' };
      return ans.map(function(v) { return v === true ? lbl.true : (v === false ? lbl.false : '-'); }).join(', ');
    }
    return String(ans);
  }

  function formatCorrectAnswerText(q) {
    if (q.type === EXAM.questionTypes.SINGLE) {
      return typeof q.correctAnswer === 'number' ? String.fromCharCode(65 + q.correctAnswer) : '-';
    }
    if (q.type === EXAM.questionTypes.MULTIPLE) {
      if (!Array.isArray(q.correctAnswer)) return '-';
      return q.correctAnswer.slice().sort(function(a,b){return a-b;}).map(function(i){ return String.fromCharCode(65 + i); }).join(', ');
    }
    if (q.type === EXAM.questionTypes.TRUE_FALSE || q.type === EXAM.questionTypes.MATCH) {
      if (!Array.isArray(q.correctAnswer)) return '-';
      var lbl = q.tfLabels || { true: 'Benar', false: 'Salah' };
      return q.correctAnswer.map(function(v) { return v === true ? lbl.true : lbl.false; }).join(', ');
    }
    return String(q.correctAnswer || '-');
  }

  function buildWhatsappReport(res) {
    var lines = [];
    lines.push('*LAPORAN HASIL UJIAN OFFLINE (E-PRO CBT)*');
    lines.push('========================');
    lines.push('Nama: ' + res.identity.name);
    lines.push('Kelas: ' + res.identity.className);
    lines.push('NPSN: ' + (res.identity.schoolOrigin || '-'));
    lines.push('Tgl Lahir: ' + (res.identity.birthDate || '-'));
    lines.push('Mapel: ' + EXAM.subjectName);
    lines.push('Token: ' + EXAM.token);
    lines.push('Selesai: ' + new Date(res.timestamp).toLocaleString('id-ID'));
    lines.push('Lama Mengerjakan: ' + formatDuration(res.duration));
    lines.push('========================');
    lines.push('*SKOR AKHIR: ' + res.score.toFixed(1) + '*');
    lines.push('Benar: ' + res.correctCount + ' dari ' + res.totalQuestions + ' soal');
    lines.push('========================');
    lines.push('*RINCIAN JAWABAN:*');
    for (var i = 0; i < EXAM.questions.length; i++) {
      var q = EXAM.questions[i];
      var ans = res.answers[q.id];
      var ok = checkQuestionCorrect(q, ans);
      lines.push((i + 1) + '. ' + formatStudentAnswerText(q, ans) + (ok ? ' (Benar)' : ' (Salah)'));
    }
    return lines.join('\\n');
  }

  function downloadRecapHtml(res) {
    var rowsHtml = '';
    for (var i = 0; i < EXAM.questions.length; i++) {
      var q = EXAM.questions[i];
      var ans = res.answers[q.id];
      var ok = checkQuestionCorrect(q, ans);
      var qSummaryRaw = q.text || q.topText || q.bottomText || '-';
      var explRaw = q.explanation || '-';
      rowsHtml += '<tr>' +
        '<td style="text-align:center;font-weight:700;width:40px;">' + (i + 1) + '</td>' +
        '<td class="col-soal">' + renderRichText(qSummaryRaw) + '</td>' +
        '<td style="font-weight:700;">' + esc(formatStudentAnswerText(q, ans)) + '</td>' +
        (EXAM.includeKeyInRecap ? '<td style="font-weight:700;color:#1d4ed8;">' + esc(formatCorrectAnswerText(q)) + '</td>' : '') +
        '<td style="text-align:center;font-weight:900;color:' + (ok ? '#15803d' : '#b91c1c') + ';">' + (ok ? 'BENAR' : 'SALAH') + '</td>' +
        (EXAM.includeKeyInRecap ? '<td class="col-pemb">' + renderRichText(explRaw) + '</td>' : '') +
      '</tr>';
    }

    var doc = '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>Rekap Hasil - ' + esc(res.identity.name) + ' (' + esc(EXAM.token) + ')</title>' +
      '<style>*,*::before,*::after{box-sizing:border-box;}' +
      'body{font-family:Arial,Helvetica,sans-serif;background:#f8fafc;color:#1e293b;margin:0;padding:24px;}' +
      '.wrap{max-width:980px;margin:0 auto;background:#fff;border-radius:20px;padding:28px;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.08);overflow:hidden;}' +
      '.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #2563eb;padding-bottom:14px;margin-bottom:20px;flex-wrap:wrap;gap:12px;}' +
      '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:20px;}' +
      '.tile{background:#f8fafc;border:1px solid #e2e8f0;padding:10px 14px;border-radius:12px;}' +
      '.tile small{display:block;font-size:10px;color:#64748b;text-transform:uppercase;font-weight:700;}' +
      '.tile strong{font-size:14px;color:#0f172a;}' +
      '.score-banner{background:#2563eb;color:#fff;padding:18px;border-radius:16px;text-align:center;margin-bottom:22px;}' +
      '.table-scroll{width:100%;overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid #cbd5e1;border-radius:12px;}' +
      'table{width:100%;border-collapse:collapse;font-size:13px;min-width:660px;}' +
      'th,td{border:1px solid #cbd5e1;padding:10px 12px;text-align:left;vertical-align:top;line-height:1.55;}' +
      'th{background:#0f172a;color:#fff;font-size:11px;text-transform:uppercase;white-space:nowrap;}' +
      'tr:nth-child(even){background:#f8fafc;}' +
      '.col-soal{min-width:210px;}' +
      '.col-pemb{min-width:260px;font-size:12.5px;color:#334155;}' +
      '.frac{display:inline-flex;flex-direction:column;align-items:center;vertical-align:middle;margin:0 3px;font-size:0.88em;line-height:1.15;text-align:center;}' +
      '.frac-num{border-bottom:1.5px solid currentColor;padding:0 4px 1px 4px;width:100%;}' +
      '.frac-den{padding:1px 4px 0 4px;width:100%;}' +
      '.math-tex{font-family:"Times New Roman",Georgia,serif;}' +
      '.math-tex .tex-text{font-family:Arial,Helvetica,sans-serif;font-style:normal;}' +
      '.cbt-table-wrap{overflow-x:auto;margin:8px 0;}' +
      '.cbt-table{min-width:100%;border-collapse:collapse;border:1px solid #cbd5e1;font-size:12px;}' +
      '.cbt-table th,.cbt-table td{border:1px solid #cbd5e1;padding:6px 8px;}' +
      '.cbt-table thead{background:#f1f5f9;font-weight:700;color:#0f172a;}' +
      '@media (max-width:640px){body{padding:10px;}.wrap{padding:14px;border-radius:14px;}}' +
      '@media print{body{background:#fff;padding:0;}.wrap{box-shadow:none;border:none;overflow:visible;}.table-scroll{overflow:visible;border:none;}.no-print{display:none;}}' +
      '</style></head><body><div class="wrap">' +
      '<div class="head"><div><h2 style="margin:0;font-size:20px;">REKAP HASIL UJIAN OFFLINE (E-PRO CBT)</h2>' +
      '<p style="margin:4px 0 0 0;font-size:12px;color:#64748b;">' + esc(EXAM.subjectName) + ' &bull; Token: <strong>' + esc(EXAM.token) + '</strong></p></div>' +
      '<button class="no-print" onclick="window.print()" style="padding:10px 16px;background:#0f172a;color:#fff;border:none;border-radius:10px;font-weight:700;cursor:pointer;">Cetak / Simpan PDF</button></div>' +
      '<div class="grid">' +
      '<div class="tile"><small>Nama Peserta</small><strong>' + esc(res.identity.name) + '</strong></div>' +
      '<div class="tile"><small>Kelas / Rombel</small><strong>' + esc(res.identity.className) + '</strong></div>' +
      '<div class="tile"><small>NPSN</small><strong>' + esc(res.identity.schoolOrigin || '-') + '</strong></div>' +
      '<div class="tile"><small>Tanggal Lahir</small><strong>' + esc(res.identity.birthDate || '-') + '</strong></div>' +
      '<div class="tile"><small>Waktu Selesai</small><strong>' + esc(new Date(res.timestamp).toLocaleString('id-ID')) + '</strong></div>' +
      '<div class="tile"><small>Lama Mengerjakan</small><strong>' + esc(formatDuration(res.duration)) + '</strong></div>' +
      '</div>' +
      (EXAM.showScoreOnResult
        ? '<div class="score-banner"><div style="font-size:11px;text-transform:uppercase;opacity:0.85;font-weight:700;">Skor Akhir</div>' +
          '<div style="font-size:44px;font-weight:900;line-height:1.1;">' + res.score.toFixed(1) + '</div>' +
          '<div style="font-size:13px;margin-top:4px;">Benar ' + res.correctCount + ' dari ' + res.totalQuestions + ' soal</div></div>'
        : '<div class="tile" style="margin-bottom:20px;text-align:center;"><strong>Jawaban Ujian Tersimpan Offline</strong></div>') +
      '<div class="table-scroll"><table><thead><tr><th style="width:42px;text-align:center;">No</th><th>Ringkasan Soal</th><th>Jawaban Anda</th>' +
      (EXAM.includeKeyInRecap ? '<th>Kunci</th>' : '') +
      '<th style="text-align:center;">Status</th>' +
      (EXAM.includeKeyInRecap ? '<th>Pembahasan</th>' : '') +
      '</tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' +
      '</div></body></html>';

    var blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    var safeName = (res.identity.name || 'Siswa').replace(/[^a-zA-Z0-9_-]/g, '_');
    a.href = url;
    a.download = 'Rekap_Hasil_' + safeName + '_' + EXAM.token + '.html';
    document.body.appendChild(a);
    a.click();
    setTimeout(function() {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 300);
  }

  function pad2(n) {
    var v = Math.max(0, Math.floor(n || 0));
    return (v < 10 ? '0' : '') + String(v);
  }

  function cloneObj(src) {
    var out = {};
    if (src && typeof src === 'object') {
      for (var k in src) {
        if (Object.prototype.hasOwnProperty.call(src, k)) out[k] = src[k];
      }
    }
    return out;
  }

  function tryRequestFullscreen() {
    try {
      var el = document.documentElement;
      if (!el) return;
      var fn = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
      if (typeof fn === 'function') {
        var res = fn.call(el);
        if (res && typeof res.catch === 'function') {
          res.catch(function(){});
        }
      }
    } catch (e) {}
  }

  function enterQuizMode() {
    if (!loadSession()) state.startTimeMs = Date.now();
    state.view = 'quiz';
    startTimer();
    render();
    tryRequestFullscreen();
  }

  function startTimer() {
    stopTimer();
    timerHandle = setInterval(function() {
      if (state.view !== 'quiz') return;
      state.timeLeft--;
      saveSession();
      var tv = document.getElementById('timer-val');
      var tb = document.getElementById('timer-box');
      if (tv) {
        var mins = Math.floor(Math.max(0, state.timeLeft) / 60);
        var secs = Math.max(0, state.timeLeft) % 60;
        tv.textContent = mins + ':' + pad2(secs);
      }
      if (tb) {
        if (state.timeLeft < 300) tb.classList.add('low');
        else tb.classList.remove('low');
      }
      if (state.timeLeft <= 0) {
        stopTimer();
        finishExam();
      }
    }, 1000);
  }

  function stopTimer() {
    if (timerHandle) { clearInterval(timerHandle); timerHandle = null; }
  }

  function finishExam() {
    stopTimer();
    try { localStorage.removeItem(getSessionKey()); } catch (e) {}
    if (document.fullscreenElement && document.exitFullscreen) {
      try {
        var ex = document.exitFullscreen();
        if (ex && typeof ex.catch === 'function') ex.catch(function(){});
      } catch (e) {}
    }

    var correctCount = 0;
    for (var i = 0; i < EXAM.questions.length; i++) {
      var q = EXAM.questions[i];
      if (checkQuestionCorrect(q, state.answers[q.id])) correctCount++;
    }
    var score = EXAM.questions.length > 0 ? (correctCount / EXAM.questions.length) * 100 : 0;
    var elapsedByTimer = Math.max(0, EXAM.timerMinutes * 60 - state.timeLeft);
    var elapsedByWall = Math.max(1, Math.round((Date.now() - state.startTimeMs) / 1000));
    var duration = elapsedByTimer > 0 ? elapsedByTimer : elapsedByWall;

    state.lastResult = {
      id: String(Date.now()),
      identity: cloneObj(state.identity),
      score: score,
      correctCount: correctCount,
      totalQuestions: EXAM.questions.length,
      answers: cloneObj(state.answers),
      timestamp: Date.now(),
      duration: duration
    };
    state.showFinishConfirm = false;
    state.view = 'result';
    render();
  }

  function render() {
    var app = document.getElementById('app');
    if (!app) return;
    if (!app.__eproDelegated && typeof app.addEventListener === 'function') {
      app.__eproDelegated = true;
      app.addEventListener('click', function(ev) {
        var target = ev.target;
        while (target && target !== app) {
          if (target.id === 'btn-enter-quiz' && state.view === 'gate') {
            ev.preventDefault();
            enterQuizMode();
            return;
          }
          target = target.parentNode;
        }
      });
    }
    try {
      renderInternal(app);
    } catch (err) {
      app.innerHTML =
        '<div class="gate-wrap"><div class="gate-card">' +
          '<h2 class="gate-title" style="color:#dc2626;">Terjadi Kendala Tampilan</h2>' +
          '<p class="gate-desc">' + esc((err && err.message) ? err.message : String(err)) + '</p>' +
          '<button type="button" id="btn-err-reset" class="gate-btn">KEMBALI KE LOGIN</button>' +
        '</div></div>';
      var bReset = document.getElementById('btn-err-reset');
      if (bReset) bReset.onclick = function() { state.view = 'login'; render(); };
    }
  }

  function renderInternal(app) {

    if (state.view === 'login') {
      var grades = ['1A','1B','2A','2B','3A','3B','4A','4B','5A','5B','6A','6B','Lainnya'];
      var gradeOpts = '<option value="" disabled ' + (!state.identity.className ? 'selected' : '') + '>Pilih Kelas</option>';
      for (var g = 0; g < grades.length; g++) {
        gradeOpts += '<option value="' + grades[g] + '" ' + (state.identity.className === grades[g] ? 'selected' : '') + '>' + grades[g] + '</option>';
      }
      app.innerHTML =
        '<div class="login-wrap"><div class="login-card">' +
          '<div class="login-side">' +
            '<div>' +
              '<div class="brand-row"><div class="brand-badge">C</div><div class="brand-title">E-Pro CBT</div></div>' +
              '<h1 class="side-heading">Computer Based Test</h1>' +
              '<div class="offline-pill"><span class="offline-dot"></span> Mode Offline Siap Pakai</div>' +
            '</div>' +
            '<div>' +
              '<div class="side-info-box">' +
                '<p class="side-info-label">Paket Soal Aktif</p>' +
                '<p class="side-info-val">' + esc(EXAM.subjectName) + ' &bull; ' + EXAM.questions.length + ' Soal</p>' +
                '<p class="side-info-label" style="margin-top:10px;">Token Ujian</p>' +
                '<p class="side-info-val" style="color:#60a5fa;letter-spacing:0.15em;">' + esc(EXAM.token) + '</p>' +
              '</div>' +
              '<p class="side-footer-email">' + esc(EXAM.adminContactLabel) + '</p>' +
            '</div>' +
          '</div>' +
          '<div class="login-form-col">' +
            '<h2 class="form-title">Login Peserta</h2>' +
            '<p class="form-sub">Lengkapi identitas untuk memulai pengerjaan offline.</p>' +
            '<form id="login-form" class="form-stack">' +
              (state.loginError ? '<div class="err-banner">' + esc(state.loginError) + '</div>' : '') +
              '<div class="grid-2">' +
                '<input id="inp-name" required type="text" placeholder="Nama Peserta" class="cbt-input" value="' + esc(state.identity.name) + '" autocomplete="off" />' +
                (!state.isManualClass
                  ? '<select id="inp-class-sel" required class="cbt-select">' + gradeOpts + '</select>'
                  : '<div style="display:flex;gap:6px;"><input id="inp-class-txt" required type="text" placeholder="Kelas (e.g. 6C)" class="cbt-input" style="background:#eff6ff;border-color:#bfdbfe;" value="' + esc(state.identity.className) + '" /><button type="button" id="btn-back-class" class="font-btn" style="height:auto;width:44px;color:#dc2626;">&times;</button></div>') +
              '</div>' +
              '<input id="inp-npsn" required type="text" inputmode="numeric" maxlength="8" placeholder="NPSN (8 Digit Angka)" class="cbt-input" value="' + esc(state.identity.schoolOrigin) + '" />' +
              '<div class="date-wrap"><span class="date-badge">Tanggal Lahir</span>' +
              '<input id="inp-dob" required type="date" class="cbt-input" style="min-height:58px;" value="' + esc(state.identity.birthDate) + '" /></div>' +
              '<input id="inp-token" required type="text" placeholder="KODE TOKEN" class="token-input" value="' + esc(state.identity.token) + '" />' +
              '<button type="submit" class="btn-primary-big">MASUK KE UJIAN</button>' +
            '</form>' +
          '</div>' +
        '</div></div>';

      document.getElementById('inp-name').oninput = function(e) { state.identity.name = e.target.value; };
      var sel = document.getElementById('inp-class-sel');
      if (sel) {
        sel.onchange = function(e) {
          if (e.target.value === 'Lainnya') { state.isManualClass = true; state.identity.className = ''; render(); }
          else state.identity.className = e.target.value;
        };
      }
      var txtC = document.getElementById('inp-class-txt');
      if (txtC) txtC.oninput = function(e) { state.identity.className = e.target.value; };
      var bBackC = document.getElementById('btn-back-class');
      if (bBackC) bBackC.onclick = function() { state.isManualClass = false; state.identity.className = ''; render(); };
      document.getElementById('inp-npsn').oninput = function(e) { state.identity.schoolOrigin = e.target.value; };
      document.getElementById('inp-dob').onchange = function(e) { state.identity.birthDate = e.target.value; };
      document.getElementById('inp-token').oninput = function(e) { state.identity.token = e.target.value; };

      document.getElementById('login-form').onsubmit = function(e) {
        e.preventDefault();
        var name = state.identity.name.trim();
        var cls = state.identity.className.trim();
        var npsn = state.identity.schoolOrigin.trim();
        var dob = state.identity.birthDate.trim();
        var tok = state.identity.token.trim().toUpperCase();
        if (!name) { state.loginError = 'Masukkan Nama Peserta.'; render(); return; }
        if (!cls) { state.loginError = 'Pilih atau ketik Kelas.'; render(); return; }
        if (!/^\\d{8}$/.test(npsn)) { state.loginError = 'NPSN harus diisi dengan angka berjumlah tepat 8 karakter.'; render(); return; }
        if (!dob) { state.loginError = 'Isi Tanggal Lahir terlebih dahulu.'; render(); return; }
        if (tok !== EXAM.token) { state.loginError = 'Kode Token salah. Token paket soal offline ini adalah: ' + EXAM.token; render(); return; }
        state.identity.name = name;
        state.identity.className = cls;
        state.identity.schoolOrigin = npsn;
        state.identity.token = tok;
        state.loginError = '';
        state.view = 'confirm';
        render();
      };
      return;
    }

    if (state.view === 'confirm') {
      app.innerHTML =
        '<div class="confirm-wrap"><div class="confirm-card">' +
          '<div class="confirm-head"><h2>Konfirmasi Data Peserta</h2><p>Periksa kembali data diri Anda sebelum memulai ujian</p></div>' +
          '<div class="confirm-body">' +
            '<div class="confirm-grid">' +
              '<div class="info-tile"><p class="tile-lbl">Nama Lengkap</p><p class="tile-val">' + esc(state.identity.name) + '</p></div>' +
              '<div class="info-tile"><p class="tile-lbl">Kelas / Rombel</p><p class="tile-val">' + esc(state.identity.className) + '</p></div>' +
              '<div class="info-tile"><p class="tile-lbl">NPSN</p><p class="tile-val">' + esc(state.identity.schoolOrigin) + '</p></div>' +
              '<div class="info-tile"><p class="tile-lbl">Tanggal Lahir</p><p class="tile-val">' + esc(state.identity.birthDate) + '</p></div>' +
              '<div class="info-tile blue"><p class="tile-lbl">Mapel</p><p class="tile-val">' + esc(EXAM.subjectName) + '</p></div>' +
              '<div class="info-tile orange"><p class="tile-lbl">Alokasi Waktu</p><p class="tile-val">' + EXAM.timerMinutes + ' Menit</p></div>' +
            '</div>' +
            '<div class="notice-amber"><p>Ujian berjalan dalam <b>Mode Offline</b>. Setelah selesai mengerjakan, hasil nilai dapat dikirim ke WhatsApp Guru dan diunduh dalam format file <b>.HTML</b>.</p></div>' +
            '<div class="confirm-actions">' +
              '<button type="button" id="btn-confirm-cancel" class="btn-cancel">Batal</button>' +
              '<button type="button" id="btn-confirm-go" class="btn-start">Mulai Ujian</button>' +
            '</div>' +
          '</div>' +
        '</div></div>';

      document.getElementById('btn-confirm-cancel').onclick = function() { state.view = 'login'; render(); };
      document.getElementById('btn-confirm-go').onclick = function() {
        var saved = loadSession();
        if (saved) {
          state.answers = saved.answers || {};
          state.doubtfuls = saved.doubtfuls || {};
          state.timeLeft = typeof saved.timeLeft === 'number' ? saved.timeLeft : EXAM.timerMinutes * 60;
          state.startTimeMs = saved.startTimeMs || Date.now();
        } else {
          state.answers = {};
          state.doubtfuls = {};
          state.timeLeft = EXAM.timerMinutes * 60;
          state.startTimeMs = Date.now();
        }
        state.view = 'gate';
        render();
      };
      return;
    }

    if (state.view === 'gate') {
      var hasSaved = loadSession() !== null;
      app.innerHTML =
        '<div class="gate-wrap"><div class="gate-card">' +
          '<div class="gate-icon">&#128274;</div>' +
          '<h2 class="gate-title">' + (hasSaved ? 'Lanjutkan Ujian?' : 'Siap Memulai Ujian?') + '</h2>' +
          '<p class="gate-desc">' + (hasSaved ? 'Sesi ujian sebelumnya ditemukan di perangkat ini. Sistem akan memulihkan jawaban dan sisa waktu Anda.' : 'Tekan tombol di bawah untuk memulai ujian dalam Mode Layar Penuh.') + '</p>' +
          '<button type="button" id="btn-enter-quiz" class="gate-btn">' + (hasSaved ? 'PULIHKAN & LANJUTKAN' : 'MASUK MODE UJIAN') + '</button>' +
        '</div></div>';

      var btnEnter = document.getElementById('btn-enter-quiz');
      if (btnEnter) {
        btnEnter.onclick = function(ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (ev && ev.stopPropagation) ev.stopPropagation();
          enterQuizMode();
        };
      }
      return;
    }

    if (state.view === 'quiz') {
      if (!EXAM.questions || !EXAM.questions.length) {
        app.innerHTML =
          '<div class="gate-wrap"><div class="gate-card">' +
            '<h2 class="gate-title">Soal Kosong</h2>' +
            '<p class="gate-desc">Paket soal offline ini tidak memiliki butir soal.</p>' +
            '<button type="button" id="btn-empty-back" class="gate-btn">KEMBALI KE LOGIN</button>' +
          '</div></div>';
        var bBackEmpty = document.getElementById('btn-empty-back');
        if (bBackEmpty) bBackEmpty.onclick = function() { state.view = 'login'; render(); };
        return;
      }
      if (state.currentIdx < 0 || state.currentIdx >= EXAM.questions.length) state.currentIdx = 0;
      var q = EXAM.questions[state.currentIdx];
      var qOpts = Array.isArray(q.options) ? q.options : [];
      var qOptImgs = Array.isArray(q.optionImages) ? q.optionImages : [];
      var mins = Math.floor(Math.max(0, state.timeLeft) / 60);
      var secs = Math.max(0, state.timeLeft) % 60;
      var curAns = state.answers[q.id];
      var isDoubt = !!state.doubtfuls[q.id];

      var inputHtml = '';
      if (q.type === EXAM.questionTypes.TRUE_FALSE || q.type === EXAM.questionTypes.MATCH) {
        var lbl = q.tfLabels || { true: 'Benar', false: 'Salah' };
        var resArr = Array.isArray(curAns) ? curAns : qOpts.map(function(){ return null; });
        inputHtml += '<div class="tf-box"><table class="tf-table"><thead><tr><th>Pernyataan Analisis</th><th style="width:180px;text-align:center;">Pilihan</th></tr></thead><tbody>';
        for (var r = 0; r < qOpts.length; r++) {
          var oImg = qOptImgs[r];
          var val = resArr[r];
          inputHtml += '<tr><td>' +
            (qOpts[r] ? '<div style="font-size:' + (state.fontSize - 3) + 'px;">' + renderRichText(qOpts[r]) + '</div>' : '') +
            (oImg ? '<img src="' + esc(oImg) + '" data-zoom="' + esc(oImg) + '" class="opt-img" alt="Pernyataan" />' : '') +
            '</td><td><div class="tf-btn-group">' +
            '<button type="button" data-tf-idx="' + r + '" data-tf-val="true" class="tf-btn ' + (val === true ? 'active-true' : '') + '">' + esc(lbl.true) + '</button>' +
            '<button type="button" data-tf-idx="' + r + '" data-tf-val="false" class="tf-btn ' + (val === false ? 'active-false' : '') + '">' + esc(lbl.false) + '</button>' +
            '</div></td></tr>';
        }
        inputHtml += '</tbody></table></div>';
      } else {
        var isMulti = q.type === EXAM.questionTypes.MULTIPLE;
        inputHtml += '<div class="opt-list">';
        if (isMulti) {
          inputHtml += '<div class="multi-hint">&#9745; Pilih lebih dari satu jawaban yang benar</div>';
        }
        for (var o = 0; o < qOpts.length; o++) {
          var selOpt = isMulti ? (Array.isArray(curAns) && curAns.indexOf(o) !== -1) : curAns === o;
          var optImg = qOptImgs[o];
          inputHtml += '<div class="opt-row ' + (selOpt ? 'selected' : '') + '" data-opt-idx="' + o + '">' +
            '<div class="opt-marker ' + (isMulti ? 'square' : '') + '">' +
              (isMulti ? (selOpt ? '&#10003;' : '') : String.fromCharCode(65 + o)) +
            '</div>' +
            '<div class="opt-text-col" style="font-size:' + (state.fontSize - 2) + 'px;">' +
              '<div>' + renderRichText(qOpts[o]) + '</div>' +
              (optImg ? '<img src="' + esc(optImg) + '" data-zoom="' + esc(optImg) + '" class="opt-img" alt="Opsi" />' : '') +
            '</div>' +
          '</div>';
        }
        inputHtml += '</div>';
      }

      var navGridHtml = '';
      for (var n = 0; n < EXAM.questions.length; n++) {
        var item = EXAM.questions[n];
        var hasA = state.answers[item.id] !== undefined && state.answers[item.id] !== null;
        var hasD = !!state.doubtfuls[item.id];
        navGridHtml += '<button type="button" data-nav-idx="' + n + '" class="nav-cell ' +
          (n === state.currentIdx ? 'current ' : '') +
          (hasD ? 'doubt' : (hasA ? 'answered' : '')) + '">' + (n + 1) + '</button>';
      }

      app.innerHTML =
        '<div class="quiz-shell">' +
          '<header class="quiz-header">' +
            '<div class="quiz-brand"><div class="quiz-logo">C</div><div><h1 class="quiz-title">E-Pro CBT</h1><p class="quiz-sub">' + esc(EXAM.subjectName) + ' &bull; OFFLINE</p></div></div>' +
            '<div id="timer-box" class="timer-box ' + (state.timeLeft < 300 ? 'low' : '') + '"><p class="timer-lbl">Sisa Waktu</p><p id="timer-val" class="timer-val">' + mins + ':' + pad2(secs) + '</p></div>' +
          '</header>' +
          '<div class="quiz-body">' +
            '<main class="quiz-main"><div class="q-container">' +
              '<div class="q-card">' +
                '<div class="font-controls"><button type="button" id="btn-font-up" class="font-btn">A+</button><button type="button" id="btn-font-down" class="font-btn">A-</button></div>' +
                '<div class="q-head"><span class="q-num-badge">' + (state.currentIdx + 1) + '</span><p class="q-type-lbl">' + esc(q.type) + '</p></div>' +
                '<div class="q-content" style="font-size:' + state.fontSize + 'px;">' +
                  (q.topText ? '<div>' + renderRichText(q.topText) + '</div>' : '') +
                  (q.questionImage ? '<div class="q-img-wrap"><img src="' + esc(q.questionImage) + '" data-zoom="' + esc(q.questionImage) + '" class="q-img" alt="Gambar Soal" /><span class="zoom-hint">&#128269; Klik gambar untuk memperbesar</span></div>' : '') +
                  (q.text ? '<div>' + renderRichText(q.text) + '</div>' : '') +
                  (q.bottomImage ? '<div class="q-img-wrap"><img src="' + esc(q.bottomImage) + '" data-zoom="' + esc(q.bottomImage) + '" class="q-img" alt="Gambar Lanjutan" /><span class="zoom-hint">&#128269; Klik gambar untuk memperbesar</span></div>' : '') +
                  (q.bottomText ? '<div>' + renderRichText(q.bottomText) + '</div>' : '') +
                  inputHtml +
                '</div>' +
              '</div>' +
              '<div class="q-nav-bar">' +
                '<button type="button" id="btn-prev" class="btn-prev" ' + (state.currentIdx === 0 ? 'disabled' : '') + '>Sebelumnya</button>' +
                '<label class="doubt-lbl"><input type="checkbox" id="chk-doubt" ' + (isDoubt ? 'checked' : '') + ' /><span>Ragu-Ragu</span></label>' +
                (state.currentIdx === EXAM.questions.length - 1
                  ? '<button type="button" id="btn-finish" class="btn-finish">Selesai</button>'
                  : '<button type="button" id="btn-next" class="btn-next">Berikutnya</button>') +
              '</div>' +
            '</div></main>' +
            '<aside class="quiz-aside">' +
              '<div style="flex:1;"><p class="aside-lbl">Navigasi Soal</p><div class="nav-grid">' + navGridHtml + '</div></div>' +
              '<div class="aside-student"><p class="aside-lbl">Identitas Peserta</p>' +
                '<div class="student-box"><div class="student-row"><div class="student-avatar">&#128100;</div><div><p class="aside-lbl" style="margin:0 0 2px 0;">Nama Peserta</p><p class="student-name">' + esc(state.identity.name) + '</p></div></div>' +
                '<div class="status-line"><span class="status-dot"></span><span>Status: Mode Offline</span></div></div>' +
              '</div>' +
            '</aside>' +
          '</div>' +
          (state.showFinishConfirm
            ? '<div class="modal-backdrop"><div class="confirm-modal-card">' +
                '<h3 style="margin:0 0 8px 0;font-size:20px;font-weight:900;">Akhiri Ujian?</h3>' +
                '<p style="margin:0 0 22px 0;font-size:13px;color:#64748b;line-height:1.5;">Pastikan seluruh soal sudah diperiksa. Setelah selesai, Anda dapat mengirim hasil ke WhatsApp dan mengunduh rekap HTML.</p>' +
                '<div style="display:flex;gap:10px;"><button type="button" id="btn-cancel-end" style="flex:1;padding:12px;border-radius:12px;border:1px solid #cbd5e1;background:#fff;font-weight:800;">Batal</button>' +
                '<button type="button" id="btn-confirm-end" style="flex:1;padding:12px;border-radius:12px;border:none;background:#16a34a;color:#fff;font-weight:900;">Ya, Selesai</button></div>' +
              '</div></div>'
            : '') +
          (state.zoomUrl
            ? '<div id="zoom-overlay" class="modal-backdrop"><button type="button" id="btn-zoom-close" class="zoom-close">&times;</button><img src="' + esc(state.zoomUrl) + '" class="zoom-img" alt="Zoom" /></div>'
            : '') +
        '</div>';

      document.getElementById('btn-font-up').onclick = function() { state.fontSize = Math.min(30, state.fontSize + 2); render(); };
      document.getElementById('btn-font-down').onclick = function() { state.fontSize = Math.max(12, state.fontSize - 2); render(); };
      document.getElementById('btn-prev').onclick = function() { if (state.currentIdx > 0) { state.currentIdx--; render(); } };
      var btnNext = document.getElementById('btn-next');
      if (btnNext) btnNext.onclick = function() { if (state.currentIdx < EXAM.questions.length - 1) { state.currentIdx++; render(); } };
      var btnFinish = document.getElementById('btn-finish');
      if (btnFinish) btnFinish.onclick = function() { state.showFinishConfirm = true; render(); };
      document.getElementById('chk-doubt').onchange = function(e) { state.doubtfuls[q.id] = e.target.checked; saveSession(); render(); };

      var optRows = app.querySelectorAll('[data-opt-idx]');
      for (var oi = 0; oi < optRows.length; oi++) {
        optRows[oi].onclick = function(ev) {
          if (ev.target && ev.target.getAttribute && ev.target.getAttribute('data-zoom')) return;
          var idx = parseInt(this.getAttribute('data-opt-idx'), 10);
          if (q.type === EXAM.questionTypes.MULTIPLE) {
            var arr = Array.isArray(state.answers[q.id]) ? state.answers[q.id].slice() : [];
            var pos = arr.indexOf(idx);
            if (pos !== -1) arr.splice(pos, 1); else arr.push(idx);
            state.answers[q.id] = arr;
          } else {
            state.answers[q.id] = idx;
          }
          saveSession();
          render();
        };
      }

      var tfBtns = app.querySelectorAll('[data-tf-idx]');
      for (var ti = 0; ti < tfBtns.length; ti++) {
        tfBtns[ti].onclick = function() {
          var rowIdx = parseInt(this.getAttribute('data-tf-idx'), 10);
          var val = this.getAttribute('data-tf-val') === 'true';
          var nextArr = Array.isArray(state.answers[q.id])
            ? state.answers[q.id].slice()
            : (q.options || []).map(function(){ return null; });
          nextArr[rowIdx] = val;
          state.answers[q.id] = nextArr;
          saveSession();
          render();
        };
      }

      var navCells = app.querySelectorAll('[data-nav-idx]');
      for (var ni = 0; ni < navCells.length; ni++) {
        navCells[ni].onclick = function() {
          state.currentIdx = parseInt(this.getAttribute('data-nav-idx'), 10);
          render();
        };
      }

      var zoomables = app.querySelectorAll('[data-zoom]');
      for (var zi = 0; zi < zoomables.length; zi++) {
        zoomables[zi].onclick = function(ev) {
          ev.stopPropagation();
          state.zoomUrl = this.getAttribute('data-zoom');
          render();
        };
      }

      var bCancelEnd = document.getElementById('btn-cancel-end');
      if (bCancelEnd) bCancelEnd.onclick = function() { state.showFinishConfirm = false; render(); };
      var bConfirmEnd = document.getElementById('btn-confirm-end');
      if (bConfirmEnd) bConfirmEnd.onclick = finishExam;

      var zOverlay = document.getElementById('zoom-overlay');
      if (zOverlay) zOverlay.onclick = function() { state.zoomUrl = ''; render(); };
      var zClose = document.getElementById('btn-zoom-close');
      if (zClose) zClose.onclick = function() { state.zoomUrl = ''; render(); };
      return;
    }

    if (state.view === 'result' && state.lastResult) {
      var res = state.lastResult;
      var reportText = buildWhatsappReport(res);
      var buildWaHref = function(rawNum) {
        var d = (rawNum || '').replace(/\\D/g, '');
        if (d.indexOf('0') === 0) d = '62' + d.slice(1);
        else if (d.indexOf('8') === 0) d = '62' + d;
        return d
          ? ('https://wa.me/' + d + '?text=' + encodeURIComponent(reportText))
          : ('https://wa.me/?text=' + encodeURIComponent(reportText));
      };
      var waNum = (state.customWaNumber || '').replace(/\\D/g, '');
      var waUrl = buildWaHref(state.customWaNumber);

      app.innerHTML =
        '<div class="result-wrap"><div class="result-card">' +
          '<div class="check-circle">&#10003;</div>' +
          '<h2 style="font-size:28px;font-weight:900;margin:0 0 6px 0;color:#1e293b;">Ujian Selesai</h2>' +
          '<p style="margin:0;font-size:12px;color:#64748b;font-weight:600;">Silakan kirim hasil laporan ke WhatsApp Guru dan unduh rekap HTML.</p>' +
          (EXAM.showScoreOnResult
            ? '<div class="score-box"><p class="lbl">Skor Anda</p><p class="num">' + res.score.toFixed(1) + '</p><p class="sub">Benar ' + res.correctCount + ' dari ' + res.totalQuestions + ' soal</p></div>'
            : '<div class="hidden-score-box"><p style="margin:0;font-size:13px;font-weight:700;color:#334155;">Terima kasih, <b>' + esc(res.identity.name) + '</b>. Jawaban Anda telah direkap dan siap dikirim ke WhatsApp Guru.</p></div>') +
          '<div class="meta-summary">' +
            '<div><span>Nama</span><strong>' + esc(res.identity.name) + '</strong></div>' +
            '<div><span>Kelas &bull; NPSN</span><strong>' + esc(res.identity.className) + ' &bull; ' + esc(res.identity.schoolOrigin) + '</strong></div>' +
            '<div><span>Mapel &bull; Token</span><strong>' + esc(EXAM.subjectName) + ' (' + esc(EXAM.token) + ')</strong></div>' +
            '<div><span>Lama Mengerjakan</span><strong>' + esc(formatDuration(res.duration)) + '</strong></div>' +
          '</div>' +
          '<div style="text-align:left;margin-bottom:14px;">' +
            '<label style="display:block;font-size:10px;font-weight:900;color:#64748b;text-transform:uppercase;margin-bottom:4px;">Nomor WhatsApp Tujuan (Opsional — Kosongkan untuk Pilih Kontak):</label>' +
            '<input id="inp-wa-dest" type="text" value="' + esc(state.customWaNumber) + '" placeholder="Kosongkan untuk pilih kontak di WhatsApp, atau isi 08xx" class="cbt-input" style="padding:10px 14px;font-size:13px;" />' +
          '</div>' +
          '<div class="result-actions">' +
            '<a id="btn-send-wa" href="' + waUrl + '" target="_blank" rel="noopener noreferrer" class="btn-wa">&#128242; ' + (waNum ? 'KIRIM LAPORAN KE WHATSAPP' : 'KIRIM KE WHATSAPP (PILIH KONTAK)') + '</a>' +
            '<button type="button" id="btn-copy-wa" class="btn-copy">' + (state.copyNotice || 'SALIN TEKS LAPORAN WHATSAPP') + '</button>' +
            '<button type="button" id="btn-dl-recap" class="btn-html">&#128196; UNDUH REKAP HASIL (.HTML)</button>' +
            '<button type="button" id="btn-restart" class="btn-back-login">KEMBALI KE LOGIN</button>' +
          '</div>' +
        '</div></div>';

      document.getElementById('inp-wa-dest').oninput = function(e) {
        state.customWaNumber = e.target.value;
        var digits = (state.customWaNumber || '').replace(/\\D/g, '');
        var a = document.getElementById('btn-send-wa');
        if (a) {
          a.setAttribute('href', buildWaHref(state.customWaNumber));
          a.innerHTML = '&#128242; ' + (digits ? 'KIRIM LAPORAN KE WHATSAPP' : 'KIRIM KE WHATSAPP (PILIH KONTAK)');
        }
      };

      document.getElementById('btn-copy-wa').onclick = function() {
        var doneCopy = function() {
          state.copyNotice = 'TEKS LAPORAN TERSALIN! TEMPEL DI WHATSAPP';
          render();
          setTimeout(function(){ state.copyNotice = ''; render(); }, 3000);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(reportText).then(doneCopy).catch(function() {
            var ta = document.createElement('textarea');
            ta.value = reportText;
            document.body.appendChild(ta);
            ta.select();
            try { document.execCommand('copy'); } catch (e) {}
            document.body.removeChild(ta);
            doneCopy();
          });
        } else {
          var ta2 = document.createElement('textarea');
          ta2.value = reportText;
          document.body.appendChild(ta2);
          ta2.select();
          try { document.execCommand('copy'); } catch (e) {}
          document.body.removeChild(ta2);
          doneCopy();
        }
      };

      document.getElementById('btn-dl-recap').onclick = function() {
        downloadRecapHtml(res);
      };

      document.getElementById('btn-restart').onclick = function() {
        state.view = 'login';
        state.currentIdx = 0;
        state.answers = {};
        state.doubtfuls = {};
        state.lastResult = null;
        render();
      };
    }
  }

  render();
})();
</script>
</body>
</html>`;
};
