import React, { useState, useEffect, useMemo } from 'react';
import { fetchAllSubmissions, SubmissionScoreRecord } from '../services/supabaseService.ts';

interface AllScoresPanelProps {
  onBack: () => void;
}

const formatDuration = (seconds: number | null): string => {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) {
    return '-';
  }
  const total = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  if (hrs > 0) {
    return `${hrs} jam ${mins} mnt ${secs} dtk`;
  }
  if (mins > 0) {
    return `${mins} mnt ${secs} dtk`;
  }
  return `${secs} dtk`;
};

const formatDatePart = (ts: number): string => {
  if (!ts) return '-';
  return new Date(ts).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

const formatTimePart = (ts: number): string => {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
};

const AllScoresPanel: React.FC<AllScoresPanelProps> = ({ onBack }) => {
  const [records, setRecords] = useState<SubmissionScoreRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [tokenFilter, setTokenFilter] = useState('');
  const [sortBy, setSortBy] = useState<'timestamp_desc' | 'timestamp_asc' | 'score_desc' | 'name_asc'>('timestamp_desc');
  const [showFilters, setShowFilters] = useState(true);
  const [isBrowserFullscreen, setIsBrowserFullscreen] = useState<boolean>(() => Boolean(document.fullscreenElement));
  const [fullscreenNotice, setFullscreenNotice] = useState<string | null>(null);

  const loadData = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchAllSubmissions();
      setRecords(data);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memuat data nilai siswa dari Supabase.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsBrowserFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
    };
  }, []);

  const handleToggleFullscreen = async () => {
    setFullscreenNotice(null);
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      setFullscreenNotice('Browser membatasi mode layar penuh otomatis; tampilan sudah dimaksimalkan penuh.');
      setTimeout(() => setFullscreenNotice(null), 3500);
    }
  };

  const handleBack = () => {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
    onBack();
  };

  const availableTokens = useMemo(() => {
    const counts: Record<string, number> = {};
    records.forEach(r => {
      const t = r.token || '-';
      counts[t] = (counts[t] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([token, count]) => ({ token, count }))
      .sort((a, b) => a.token.localeCompare(b.token));
  }, [records]);

  const filteredRecords = useMemo(() => {
    const searchTerms = searchQuery
      .split(',')
      .map(term => term.trim().toLowerCase())
      .filter(Boolean);

    const filtered = records.filter(r => {
      const matchesToken = !tokenFilter || r.token === tokenFilter;
      if (!matchesToken) return false;
      if (searchTerms.length === 0) return true;

      const nameText = r.studentName.toLowerCase();
      const classText = r.className.toLowerCase();
      const fullClassText = r.className && r.className !== '-' ? `kelas ${classText}` : '';
      const tokenText = r.token.toLowerCase();
      const schoolText = (r.schoolOrigin || '').toLowerCase();

      return searchTerms.every(term =>
        nameText.includes(term) ||
        classText.includes(term) ||
        fullClassText.includes(term) ||
        tokenText.includes(term) ||
        schoolText.includes(term)
      );
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === 'timestamp_asc') return a.timestamp - b.timestamp;
      if (sortBy === 'score_desc') return b.score - a.score;
      if (sortBy === 'name_asc') return a.studentName.localeCompare(b.studentName);
      return b.timestamp - a.timestamp;
    });
  }, [records, searchQuery, tokenFilter, sortBy]);

  const averageScore = useMemo(() => {
    if (filteredRecords.length === 0) return 0;
    const sum = filteredRecords.reduce((acc, r) => acc + r.score, 0);
    return sum / filteredRecords.length;
  }, [filteredRecords]);

  return (
    <div className="fixed inset-0 z-40 bg-white w-screen h-screen flex flex-col overflow-hidden">
      {/* TOP BAR FULL WIDTH & COMPACT */}
      <div className="bg-slate-900 text-white px-3 py-2.5 sm:px-6 sm:py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0 border-b border-slate-800">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 font-black text-sm shrink-0">
            📋
          </span>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-lg font-black uppercase tracking-tight truncate">
              Rekap Nilai Siswa (Semua Token)
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] sm:text-xs font-bold text-slate-300">
              <span>Total: <strong className="text-white">{filteredRecords.length}</strong> siswa</span>
              <span>•</span>
              <span>Token: <strong className="text-blue-400">{availableTokens.length}</strong></span>
              <span>•</span>
              <span>Rata-rata: <strong className="text-emerald-400">{averageScore.toFixed(1)}</strong></span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowFilters(prev => !prev)}
            className={`px-2.5 py-2 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer border ${
              showFilters
                ? 'bg-blue-600/20 text-blue-300 border-blue-500/40'
                : 'bg-white/10 text-slate-300 border-white/10 hover:bg-white/20'
            }`}
            title="Sembunyikan/Tampilkan Filter"
          >
            {showFilters ? 'Tutup Filter' : 'Filter'}
          </button>

          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="px-2.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-lg text-[10px] uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer"
            title={isBrowserFullscreen ? 'Keluar Mode Layar Penuh' : 'Masuk Mode Layar Penuh'}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              {isBrowserFullscreen ? (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 9L4 4m0 0h4m-4 0v4m11 1l5-5m0 0h-4m4 0v4m-5 6l5 5m0 0h-4m4 0v-4M9 15l-5 5m0 0h4m-4 0v-4" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 8V4m0 0h4M4 4l5 5m11-5h-4m4 0v4m0-4l-5 5M4 16v4m0 0h4m-4 0l5-5m11 5l-5-5m5 5v-4m0 4h-4" />
              )}
            </svg>
            <span className="hidden sm:inline">{isBrowserFullscreen ? 'Normal' : 'Fullscreen'}</span>
          </button>

          <button
            type="button"
            onClick={loadData}
            disabled={isLoading}
            className="px-2.5 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black rounded-lg text-[10px] uppercase tracking-wider transition-all flex items-center gap-1 cursor-pointer"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
            </svg>
            <span className="hidden sm:inline">{isLoading ? 'Memuat...' : 'Refresh'}</span>
          </button>

          <button
            type="button"
            onClick={handleBack}
            className="px-2.5 sm:px-3.5 py-2 bg-white/10 hover:bg-white/20 text-white font-black rounded-lg text-[10px] uppercase tracking-wider transition-all cursor-pointer"
          >
            Kembali
          </button>
        </div>
      </div>

      {fullscreenNotice && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-1.5 text-[11px] font-bold text-amber-800 text-center shrink-0">
          {fullscreenNotice}
        </div>
      )}

      {/* COMPACT FILTER BAR */}
      {showFilters && (
        <div className="px-3 py-2.5 sm:px-6 sm:py-3 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-12 gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari (pisahkan koma): nama, kelas, npsn, token..."
              className="col-span-2 sm:col-span-5 w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-blue-600"
            />
            <select
              value={tokenFilter}
              onChange={(e) => setTokenFilter(e.target.value)}
              className="col-span-1 sm:col-span-4 w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-[11px] sm:text-xs font-black text-slate-700 outline-none focus:border-blue-600 uppercase"
            >
              <option value="">Semua Token ({records.length})</option>
              {availableTokens.map(({ token, count }) => (
                <option key={token} value={token}>
                  {token} ({count})
                </option>
              ))}
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as any)}
              className="col-span-1 sm:col-span-3 w-full px-2.5 py-2 bg-white border border-slate-200 rounded-xl text-[11px] sm:text-xs font-bold text-slate-700 outline-none focus:border-blue-600"
            >
              <option value="timestamp_desc">Terbaru</option>
              <option value="timestamp_asc">Terlama</option>
              <option value="score_desc">Skor Tertinggi</option>
              <option value="name_asc">Nama (A-Z)</option>
            </select>
          </div>
        </div>
      )}

      {/* FULL-SCREEN TABLE AREA */}
      <div className="flex-1 overflow-auto w-full bg-white">
        {isLoading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 p-8">
            <div className="w-10 h-10 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin"></div>
            <p className="text-xs font-black text-slate-400 uppercase tracking-widest">Mengambil Data Nilai dari Supabase...</p>
          </div>
        ) : errorMsg ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 p-8 text-center">
            <p className="text-sm font-bold text-red-600">{errorMsg}</p>
            <button
              type="button"
              onClick={loadData}
              className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-black uppercase cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : filteredRecords.length === 0 ? (
          <div className="h-full flex items-center justify-center p-8 text-slate-400 font-bold text-sm text-center">
            Belum ada data nilai siswa yang ditemukan.
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-800 text-white sticky top-0 z-10 shadow-sm">
              <tr className="text-[10px] sm:text-[11px] font-black uppercase tracking-wider">
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 w-10 text-center">No</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 whitespace-nowrap">Timestamp</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5">Nama</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 whitespace-nowrap">NPSN</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 whitespace-nowrap">Token</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 text-center whitespace-nowrap">Skor</th>
                <th className="px-2.5 py-2.5 sm:px-4 sm:py-3.5 whitespace-nowrap">Waktu Lama Mengerjakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-[11px] sm:text-xs">
              {filteredRecords.map((row, idx) => (
                <tr key={row.id} className="hover:bg-blue-50/50 transition-colors">
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-center font-bold text-slate-400">{idx + 1}</td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 font-mono text-[10px] sm:text-[11px] text-slate-600 whitespace-nowrap">
                    <span className="block sm:inline font-semibold text-slate-700">{formatDatePart(row.timestamp)}</span>
                    <span className="hidden sm:inline">, </span>
                    <span className="block sm:inline text-slate-500">{formatTimePart(row.timestamp)}</span>
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 min-w-[120px]">
                    <p className="font-black text-slate-800 uppercase leading-tight">{row.studentName}</p>
                    {(row.className && row.className !== '-') && (
                      <p className="text-[10px] font-bold text-slate-400">Kelas {row.className}</p>
                    )}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 font-mono font-bold text-slate-600 whitespace-nowrap">
                    {row.schoolOrigin || '-'}
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 whitespace-nowrap">
                    <span className="inline-block px-2 py-0.5 sm:px-2.5 sm:py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-md sm:rounded-lg font-black text-[10px] uppercase tracking-wider">
                      {row.token}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 text-center whitespace-nowrap">
                    <span className={`inline-block px-2.5 py-0.5 sm:px-3 sm:py-1 rounded-full font-black text-[11px] sm:text-xs ${
                      row.score >= 75
                        ? 'bg-emerald-100 text-emerald-700'
                        : row.score >= 50
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-red-100 text-red-700'
                    }`}>
                      {row.score.toFixed(1)}
                    </span>
                  </td>
                  <td className="px-2.5 py-2.5 sm:px-4 sm:py-3 font-bold text-slate-600 whitespace-nowrap">
                    {formatDuration(row.durationSeconds)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* COMPACT FOOTER */}
      <div className="px-3 py-2 sm:px-6 sm:py-2.5 bg-slate-50 border-t border-slate-200 flex justify-between items-center gap-2 shrink-0">
        <p className="text-[10px] sm:text-xs font-bold text-slate-500">
          Menampilkan {filteredRecords.length} dari {records.length} data
        </p>
        <button
          type="button"
          onClick={handleBack}
          className="px-4 py-1.5 sm:px-5 sm:py-2 bg-slate-900 hover:bg-black text-white font-black rounded-lg text-[10px] uppercase tracking-widest transition-all cursor-pointer"
        >
          Kembali ke Analisis
        </button>
      </div>
    </div>
  );
};

export default AllScoresPanel;
