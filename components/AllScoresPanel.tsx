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

const formatTimestamp = (ts: number): string => {
  if (!ts) return '-';
  return new Date(ts).toLocaleString('id-ID', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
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
    const q = searchQuery.trim().toLowerCase();
    const filtered = records.filter(r => {
      const matchesToken = !tokenFilter || r.token === tokenFilter;
      const matchesSearch =
        !q ||
        r.studentName.toLowerCase().includes(q) ||
        r.token.toLowerCase().includes(q) ||
        r.className.toLowerCase().includes(q);
      return matchesToken && matchesSearch;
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
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white rounded-[2rem] sm:rounded-[3rem] w-full max-w-6xl shadow-2xl overflow-hidden flex flex-col max-h-[94vh] border border-slate-200">
        {/* HEADER */}
        <div className="bg-slate-900 text-white p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shrink-0 border-b border-slate-800">
          <div>
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-400 font-black text-base">
                📋
              </span>
              <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight">
                Rekap Nilai Siswa (Semua Token)
              </h2>
            </div>
            <p className="text-slate-400 text-xs font-medium mt-1.5">
              Data live langsung dari database Supabase untuk seluruh token soal yang tersedia.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadData}
              disabled={isLoading}
              className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-black rounded-xl text-[10px] uppercase tracking-widest transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <svg xmlns="http://www.w3.org/2000/svg" className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
              </svg>
              <span>{isLoading ? 'Memuat...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 bg-white/10 hover:bg-white/20 text-white font-black rounded-xl text-[10px] uppercase tracking-widest transition-all cursor-pointer"
            >
              Kembali
            </button>
          </div>
        </div>

        {/* FILTER & STATS BAR */}
        <div className="p-4 sm:p-6 bg-slate-50 border-b border-slate-200 space-y-4 shrink-0">
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 text-center">
              <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Total Siswa</p>
              <p className="text-lg sm:text-2xl font-black text-slate-800 mt-0.5">{filteredRecords.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 text-center">
              <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Jumlah Token</p>
              <p className="text-lg sm:text-2xl font-black text-blue-600 mt-0.5">{availableTokens.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 text-center">
              <p className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Rata-Rata Skor</p>
              <p className="text-lg sm:text-2xl font-black text-emerald-600 mt-0.5">{averageScore.toFixed(1)}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama siswa atau token..."
              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:border-blue-600"
            />
            <select
              value={tokenFilter}
              onChange={(e) => setTokenFilter(e.target.value)}
              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-black text-slate-700 outline-none focus:border-blue-600 uppercase"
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
              className="w-full px-4 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-600"
            >
              <option value="timestamp_desc">Urutkan: Terbaru</option>
              <option value="timestamp_asc">Urutkan: Terlama</option>
              <option value="score_desc">Urutkan: Skor Tertinggi</option>
              <option value="name_asc">Urutkan: Nama (A-Z)</option>
            </select>
          </div>
        </div>

        {/* TABLE AREA */}
        <div className="flex-1 overflow-auto custom-scrollbar">
          {isLoading ? (
            <div className="py-20 text-center space-y-3">
              <div className="w-10 h-10 border-4 border-slate-200 border-t-blue-600 rounded-full animate-spin mx-auto"></div>
              <p className="text-xs font-black text-slate-400 uppercase tracking-widest">Mengambil Data Nilai dari Supabase...</p>
            </div>
          ) : errorMsg ? (
            <div className="p-8 text-center space-y-4">
              <p className="text-sm font-bold text-red-600">{errorMsg}</p>
              <button
                type="button"
                onClick={loadData}
                className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-black uppercase"
              >
                Coba Lagi
              </button>
            </div>
          ) : filteredRecords.length === 0 ? (
            <div className="py-20 text-center text-slate-400 font-bold text-sm">
              Belum ada data nilai siswa yang ditemukan.
            </div>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-800 text-white sticky top-0 z-10">
                <tr className="text-[10px] font-black uppercase tracking-wider">
                  <th className="p-3.5 sm:p-4 w-12 text-center">No</th>
                  <th className="p-3.5 sm:p-4 whitespace-nowrap">Timestamp</th>
                  <th className="p-3.5 sm:p-4">Nama</th>
                  <th className="p-3.5 sm:p-4 whitespace-nowrap">Token</th>
                  <th className="p-3.5 sm:p-4 text-center whitespace-nowrap">Skor</th>
                  <th className="p-3.5 sm:p-4 whitespace-nowrap">Waktu Lama Mengerjakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredRecords.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-blue-50/40 transition-colors">
                    <td className="p-3.5 sm:p-4 text-center font-bold text-slate-400">{idx + 1}</td>
                    <td className="p-3.5 sm:p-4 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                      {formatTimestamp(row.timestamp)}
                    </td>
                    <td className="p-3.5 sm:p-4">
                      <p className="font-black text-slate-800 uppercase">{row.studentName}</p>
                      {(row.className && row.className !== '-') && (
                        <p className="text-[10px] font-bold text-slate-400">Kelas {row.className}</p>
                      )}
                    </td>
                    <td className="p-3.5 sm:p-4 whitespace-nowrap">
                      <span className="inline-block px-2.5 py-1 bg-blue-50 text-blue-700 border border-blue-200 rounded-lg font-black text-[10px] uppercase tracking-wider">
                        {row.token}
                      </span>
                    </td>
                    <td className="p-3.5 sm:p-4 text-center whitespace-nowrap">
                      <span className={`inline-block px-3 py-1 rounded-full font-black text-xs ${
                        row.score >= 75
                          ? 'bg-emerald-100 text-emerald-700'
                          : row.score >= 50
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-red-100 text-red-700'
                      }`}>
                        {row.score.toFixed(1)}
                      </span>
                    </td>
                    <td className="p-3.5 sm:p-4 font-bold text-slate-600 whitespace-nowrap">
                      {formatDuration(row.durationSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* FOOTER */}
        <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex justify-between items-center shrink-0">
          <p className="text-[10px] font-bold text-slate-400">
            Menampilkan {filteredRecords.length} dari {records.length} data hasil ujian
          </p>
          <button
            type="button"
            onClick={onBack}
            className="px-6 py-2.5 bg-slate-900 hover:bg-black text-white font-black rounded-xl text-[10px] uppercase tracking-widest transition-all cursor-pointer"
          >
            Kembali ke Login
          </button>
        </div>
      </div>
    </div>
  );
};

export default AllScoresPanel;
