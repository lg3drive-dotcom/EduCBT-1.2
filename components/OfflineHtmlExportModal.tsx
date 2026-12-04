import React, { useState, useEffect, useMemo } from 'react';
import { Question, AppSettings } from '../types.ts';
import { fetchQuestionsByToken } from '../services/supabaseService.ts';
import {
  countUniqueImages,
  prepareOfflineQuestions,
  generateOfflineExamHtml,
  normalizeWhatsappNumber
} from '../services/offlineHtmlService.ts';

interface OfflineHtmlExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  questions: Question[];
  initialToken?: string;
  appSettings?: AppSettings;
}

const STORAGE_WA_KEY = 'epro_offline_guru_wa_v2';
const LEGACY_WA_KEY = 'epro_offline_guru_wa';

const OfflineHtmlExportModal: React.FC<OfflineHtmlExportModalProps> = ({
  isOpen,
  onClose,
  questions,
  initialToken,
  appSettings
}) => {
  const availableTokensWithCount = useMemo(() => {
    const map = new Map<string, number>();
    for (const q of questions) {
      if (!q.isDeleted && q.quizToken) {
        const t = q.quizToken.trim().toUpperCase();
        map.set(t, (map.get(t) || 0) + 1);
      }
    }
    return Array.from(map.entries())
      .map(([token, count]) => ({ token, count }))
      .sort((a, b) => a.token.localeCompare(b.token));
  }, [questions]);

  const [selectedToken, setSelectedToken] = useState('');
  const [manualCloudToken, setManualCloudToken] = useState('');
  const [cloudQuestions, setCloudQuestions] = useState<Question[] | null>(null);
  const [isFetchingCloud, setIsFetchingCloud] = useState(false);

  const [subjectName, setSubjectName] = useState('');
  const [timerMinutes, setTimerMinutes] = useState('60');
  const [whatsappNumber, setWhatsappNumber] = useState(() => {
    try {
      localStorage.removeItem(LEGACY_WA_KEY);
      return localStorage.getItem(STORAGE_WA_KEY) || '';
    } catch {
      return '';
    }
  });
  const [embedImages, setEmbedImages] = useState(true);
  const [showScoreOnResult, setShowScoreOnResult] = useState(true);
  const [includeKeyInRecap, setIncludeKeyInRecap] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStatusMsg(null);
    setProgress(null);
    setCloudQuestions(null);
    try {
      localStorage.removeItem(LEGACY_WA_KEY);
      setWhatsappNumber(localStorage.getItem(STORAGE_WA_KEY) || '');
    } catch {
      setWhatsappNumber('');
    }
    const cleanedInitial = (initialToken || '').trim().toUpperCase();
    if (cleanedInitial && availableTokensWithCount.some(t => t.token === cleanedInitial)) {
      setSelectedToken(cleanedInitial);
    } else if (cleanedInitial) {
      setManualCloudToken(cleanedInitial);
      setSelectedToken('__CLOUD__');
    } else if (availableTokensWithCount.length > 0) {
      setSelectedToken(prev =>
        prev && availableTokensWithCount.some(t => t.token === prev)
          ? prev
          : availableTokensWithCount[0].token
      );
    }
    setTimerMinutes(String(appSettings?.timerMinutes || 60));
    setShowScoreOnResult(appSettings?.showScoreOnResult !== undefined ? Boolean(appSettings.showScoreOnResult) : true);
    setIncludeKeyInRecap(Boolean(appSettings?.showPdfOnResult ?? false));
  }, [isOpen, initialToken, availableTokensWithCount, appSettings]);

  const activeQuestions = useMemo(() => {
    if (selectedToken === '__CLOUD__') {
      return (cloudQuestions || []).filter(q => !q.isDeleted).sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    if (cloudQuestions && cloudQuestions.length > 0) {
      return cloudQuestions.filter(q => !q.isDeleted).sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    return questions
      .filter(q => !q.isDeleted && (q.quizToken || '').trim().toUpperCase() === selectedToken)
      .sort((a, b) => (a.order || 0) - (b.order || 0));
  }, [selectedToken, cloudQuestions, questions]);

  const effectiveToken = useMemo(() => {
    return selectedToken === '__CLOUD__' ? manualCloudToken.trim().toUpperCase() : selectedToken;
  }, [selectedToken, manualCloudToken]);

  useEffect(() => {
    if (activeQuestions.length > 0) {
      setSubjectName(activeQuestions[0].subject || 'Ujian Digital');
    }
  }, [activeQuestions]);

  const totalUniqueImages = useMemo(() => countUniqueImages(activeQuestions), [activeQuestions]);

  const handlePullFromCloud = async () => {
    const tok = effectiveToken;
    if (!tok) {
      setStatusMsg({ type: 'error', text: 'Masukkan kode token terlebih dahulu.' });
      return;
    }
    setIsFetchingCloud(true);
    setStatusMsg(null);
    try {
      const qs = await fetchQuestionsByToken(tok);
      if (!qs || qs.length === 0) {
        setStatusMsg({ type: 'error', text: `Soal untuk token "${tok}" tidak ditemukan di Cloud Supabase.` });
      } else {
        setCloudQuestions(qs);
        setStatusMsg({ type: 'success', text: `Berhasil memuat ${qs.length} butir soal dari Cloud Supabase.` });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal mengambil soal dari server.' });
    } finally {
      setIsFetchingCloud(false);
    }
  };

  const handleDownloadOfflineHtml = async () => {
    if (activeQuestions.length === 0) {
      setStatusMsg({ type: 'error', text: 'Belum ada butir soal untuk token ini. Pilih token lain atau tarik dari Cloud.' });
      return;
    }
    const normalizedWa = normalizeWhatsappNumber(whatsappNumber);

    try {
      const cleanedWa = whatsappNumber.trim();
      if (cleanedWa) localStorage.setItem(STORAGE_WA_KEY, cleanedWa);
      else localStorage.removeItem(STORAGE_WA_KEY);
    } catch {
      // ignore
    }

    setIsGenerating(true);
    setStatusMsg(null);
    setProgress(embedImages && totalUniqueImages > 0 ? { done: 0, total: totalUniqueImages } : null);

    try {
      const prep = await prepareOfflineQuestions(activeQuestions, embedImages, (done, total) => {
        setProgress({ done, total });
      });

      const htmlString = generateOfflineExamHtml(prep.questions, {
        token: effectiveToken || 'OFFLINE',
        subjectName: subjectName.trim() || activeQuestions[0]?.subject || 'Ujian Digital',
        timerMinutes: Math.max(1, parseInt(timerMinutes, 10) || 60),
        whatsappNumber: normalizedWa,
        adminContactLabel: appSettings?.externalLinks?.adminEmailDisplay || 'E-Pro CBT Offline',
        embedImages,
        showScoreOnResult,
        includeKeyInRecap
      });

      const blob = new Blob([htmlString], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const safeMapel = (subjectName.trim() || 'Ujian').replace(/[^a-zA-Z0-9_-]/g, '_');
      const safeTok = (effectiveToken || 'OFFLINE').replace(/[^a-zA-Z0-9_-]/g, '_');
      a.href = url;
      a.download = `EProCBT_Offline_${safeTok}_${safeMapel}.html`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      }, 300);

      const imgNote =
        prep.totalImages > 0
          ? embedImages
            ? ` (${prep.embeddedCount}/${prep.totalImages} gambar berhasil disematkan offline).`
            : ` (mode tautan URL gambar).`
          : '.';
      setStatusMsg({
        type: 'success',
        text: `File HTML ujian offline berhasil diunduh untuk ${prep.questions.length} soal${imgNote}`
      });
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Gagal membuat file HTML offline.' });
    } finally {
      setIsGenerating(false);
      setProgress(null);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[250] flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-[2rem] sm:rounded-[2.5rem] w-full max-w-2xl max-h-[94vh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden">
        {/* HEADER */}
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center text-lg shrink-0">
              📦
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black uppercase tracking-tight truncate">
                Download Paket Soal Offline (.HTML)
              </h2>
              <p className="text-[11px] text-slate-400 font-medium truncate">
                Tampilan identik E-Pro CBT • Kirim hasil ke WhatsApp &amp; unduh rekap .HTML
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 text-white font-black flex items-center justify-center shrink-0 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* BODY */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {statusMsg && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold ${
                statusMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : statusMsg.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-700'
                    : 'bg-blue-50 border-blue-200 text-blue-800'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          {/* TOKEN SELECTOR */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider">
              1. Pilih Token Paket Soal
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <select
                value={selectedToken}
                onChange={(e) => {
                  setSelectedToken(e.target.value);
                  setCloudQuestions(null);
                  setStatusMsg(null);
                }}
                className="flex-1 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-800 uppercase outline-none focus:border-blue-600"
              >
                {availableTokensWithCount.map(({ token, count }) => (
                  <option key={token} value={token}>
                    {token} ({count} soal lokal)
                  </option>
                ))}
                <option value="__CLOUD__">+ Ketik Token Lain (Tarik dari Cloud)</option>
              </select>

              <button
                type="button"
                onClick={handlePullFromCloud}
                disabled={isFetchingCloud || !effectiveToken}
                className="px-4 py-2.5 bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-700 rounded-xl text-[10px] font-black uppercase tracking-wider disabled:opacity-40 shrink-0 cursor-pointer"
              >
                {isFetchingCloud ? 'Menarik...' : 'Tarik dari Cloud'}
              </button>
            </div>

            {selectedToken === '__CLOUD__' && (
              <input
                type="text"
                value={manualCloudToken}
                onChange={(e) => setManualCloudToken(e.target.value.toUpperCase())}
                placeholder="Ketik Kode Token Cloud (mis: IPASVI18) lalu klik Tarik dari Cloud..."
                className="w-full px-3.5 py-2.5 bg-white border border-blue-200 rounded-xl text-xs font-black uppercase tracking-widest outline-none focus:border-blue-600"
              />
            )}

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-bold text-slate-600 pt-1">
              <span>Jumlah Soal: <strong className="text-slate-900">{activeQuestions.length}</strong></span>
              <span>•</span>
              <span>Gambar Terdeteksi: <strong className="text-blue-700">{totalUniqueImages}</strong></span>
            </div>
          </div>

          {/* CONFIG FIELDS */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">
                Mata Pelajaran
              </label>
              <input
                type="text"
                value={subjectName}
                onChange={(e) => setSubjectName(e.target.value)}
                placeholder="Nama Mata Pelajaran"
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-blue-600"
              />
            </div>

            <div>
              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">
                Alokasi Waktu (Menit)
              </label>
              <input
                type="number"
                min={1}
                value={timerMinutes}
                onChange={(e) => setTimerMinutes(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-black text-slate-800 outline-none focus:border-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1.5">
                Nomor WhatsApp Guru (Opsional — Kosongkan untuk Pilih Kontak Sendiri)
              </label>
              <input
                type="text"
                value={whatsappNumber}
                onChange={(e) => setWhatsappNumber(e.target.value)}
                placeholder="Kosongkan agar siswa pilih kontak WhatsApp sendiri, atau isi mis: 087763999351"
                className="w-full px-3.5 py-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl text-xs font-black text-emerald-900 outline-none focus:border-emerald-600"
              />
              <p className="text-[10px] text-slate-400 font-medium mt-1">
                Jika diisi, otomatis mengarah ke <code>wa.me/62...</code>. Jika dikosongkan, siswa bebas memilih kontak atau grup langsung di WhatsApp.
              </p>
            </div>
          </div>

          {/* CHECKBOXES */}
          <div className="space-y-2.5">
            <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={embedImages}
                onChange={(e) => setEmbedImages(e.target.checked)}
                className="w-4 h-4 accent-blue-600 mt-0.5 shrink-0 cursor-pointer"
              />
              <div>
                <span className="text-xs font-black text-slate-800 block">
                  Sematkan Gambar Langsung ke File HTML (100% Offline)
                </span>
                <span className="text-[10px] text-slate-500 font-medium leading-relaxed block">
                  Gambar soal/opsi dikonversi ke Base64 agar tetap tampil saat HP siswa tidak ada sinyal internet.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={showScoreOnResult}
                onChange={(e) => setShowScoreOnResult(e.target.checked)}
                className="w-4 h-4 accent-blue-600 mt-0.5 shrink-0 cursor-pointer"
              />
              <div>
                <span className="text-xs font-black text-slate-800 block">
                  Tampilkan Skor Akhir di Layar Siswa
                </span>
                <span className="text-[10px] text-slate-500 font-medium leading-relaxed block">
                  Laporan lengkap &amp; skor tetap otomatis dikirim ke WhatsApp Guru saat siswa selesai.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
              <input
                type="checkbox"
                checked={includeKeyInRecap}
                onChange={(e) => setIncludeKeyInRecap(e.target.checked)}
                className="w-4 h-4 accent-blue-600 mt-0.5 shrink-0 cursor-pointer"
              />
              <div>
                <span className="text-xs font-black text-slate-800 block">
                  Sertakan Kunci Jawaban &amp; Pembahasan di File Rekap .HTML Siswa
                </span>
                <span className="text-[10px] text-slate-500 font-medium leading-relaxed block">
                  Nonaktifkan jika ujian masih berlangsung agar siswa tidak saling berbagi kunci jawaban.
                </span>
              </div>
            </label>
          </div>

          {progress && (
            <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-2xl space-y-1.5">
              <div className="flex justify-between text-[11px] font-black text-blue-800">
                <span>Mengemas gambar offline...</span>
                <span>{progress.done} / {progress.total}</span>
              </div>
              <div className="w-full h-2 bg-blue-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all"
                  style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }}
                />
              </div>
            </div>
          )}
        </div>

        {/* FOOTER */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-3 text-xs font-black text-slate-500 hover:text-slate-700 uppercase tracking-wider cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            onClick={handleDownloadOfflineHtml}
            disabled={isGenerating || activeQuestions.length === 0}
            className="px-6 py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white font-black rounded-2xl text-[11px] uppercase tracking-widest shadow-lg shadow-emerald-200 transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
          >
            <span>📦</span>
            <span>{isGenerating ? 'Menyiapkan File HTML...' : 'Download File Soal (.HTML)'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default OfflineHtmlExportModal;
