
import React, { useState, useRef, useMemo, useEffect } from 'react';
import { Question, Subject, QuestionType, CognitiveLevel, AppSettings } from '../types.ts';
import { SUBJECT_LIST, BLOOM_LEVELS, PUSPENDIK_LEVELS, COGNITIVE_LEVELS } from '../constants.ts';
import { generateQuestionBankPDF } from '../services/pdfService.ts';
import { downloadImportTemplate, importQuestionsFromExcel, exportQuestionsToExcel } from '../services/excelService.ts';
import MathText from './MathText.tsx';
import { GEMINI_QUESTION_PROMPT_TEMPLATE } from '../constants/aiPrompt.ts';
import { copyToClipboard, normalizeImageUrl } from '../utils.ts';
import ExamPrintModal from './ExamPrintModal.tsx';
import OfflineHtmlExportModal from './OfflineHtmlExportModal.tsx';
import SafeImage from './SafeImage.tsx';

interface QuestionManagerProps {
  questions: Question[];
  activeToken: string;
  appSettings?: AppSettings;
  onAdd: (q: any) => void;
  onUpdate: (q: Question) => void;
  onSoftDelete: (id: string) => void;
  onPermanentDelete: (id: string) => void;
  onRestore: (id: string) => void;
  onImportQuestions: (newQuestions: Question[], mode?: 'append' | 'replace') => void;
}

const QuestionManager: React.FC<QuestionManagerProps> = ({ 
  questions, activeToken, appSettings, onAdd, onUpdate, onSoftDelete, onPermanentDelete, onRestore, onImportQuestions
}) => {
  const [activeTab, setActiveTab] = useState<'active' | 'trash'>('active');
  const [subjectFilter, setSubjectFilter] = useState<string>('');
  const [tokenFilter, setTokenFilter] = useState<string>('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewQuestion, setPreviewQuestion] = useState<Question | null>(null);
  const [zoomImage, setZoomImage] = useState<string | null>(null);
  
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [pasteContent, setPasteContent] = useState('');
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isOfflineHtmlOpen, setIsOfflineHtmlOpen] = useState(false);

  // States for Prompt AI (Gemini)
  const [isPromptModalOpen, setIsPromptModalOpen] = useState(false);
  const [copyFeedback, setCopyFeedback] = useState(false);

  // States for Copy JSON by Token & Selected Numbers
  const [isCopyJsonModalOpen, setIsCopyJsonModalOpen] = useState(false);
  const [copyModalToken, setCopyModalToken] = useState<string>('');
  const [copyModalSelectedIds, setCopyModalSelectedIds] = useState<string[]>([]);
  const [copyModalRangeText, setCopyModalRangeText] = useState<string>('');
  const [copyJsonFeedback, setCopyJsonFeedback] = useState(false);
  const [copyJsonCount, setCopyJsonCount] = useState(0);
  const [copyModalFeedback, setCopyModalFeedback] = useState(false);
  const [selectedQuestionIds, setSelectedQuestionIds] = useState<string[]>([]);
  const [selectedCopyFeedback, setSelectedCopyFeedback] = useState(false);

  const handleCopyPrompt = async () => {
    const success = await copyToClipboard(GEMINI_QUESTION_PROMPT_TEMPLATE);
    if (success) {
      setCopyFeedback(true);
      setTimeout(() => setCopyFeedback(false), 3000);
    } else {
      setIsPromptModalOpen(true);
    }
  };

  const [formData, setFormData] = useState<{
    topText: string;
    text: string;
    bottomText: string;
    material: string;
    explanation: string;
    questionImage: string;
    bottomImage: string;
    type: QuestionType;
    level: string;
    options: string[];
    optionImages: (string | undefined)[];
    correctAnswer: any;
    subject: string;
    phase: string;
    order: number;
    quizToken: string;
    tfLabels: { true: string, false: string };
  }>({
    topText: '', text: '', bottomText: '', material: '', explanation: '', questionImage: '', bottomImage: '', type: QuestionType.SINGLE,
    level: CognitiveLevel.C1, options: ['', '', '', ''],
    optionImages: [undefined, undefined, undefined, undefined],
    correctAnswer: 0, subject: Subject.PANCASILA, phase: 'Fase C', order: 1,
    quizToken: activeToken, tfLabels: { true: 'T', false: 'F' }
  });

  useEffect(() => {
    if (!editingId && formData.quizToken) {
      const sameToken = questions.filter(q => q.quizToken === formData.quizToken.toUpperCase() && !q.isDeleted);
      const nextOrder = sameToken.length > 0 ? Math.max(...sameToken.map(i => i.order)) + 1 : 1;
      setFormData(prev => ({ ...prev, order: nextOrder }));
    }
  }, [formData.quizToken, editingId, questions]);

  const closeForm = () => {
    setShowForm(false);
    setEditingId(null);
    setFormData({ 
      topText: '', text: '', bottomText: '', material: '', explanation: '', questionImage: '', bottomImage: '', type: QuestionType.SINGLE, 
      level: CognitiveLevel.C1, options: ['', '', '', ''], 
      optionImages: [undefined, undefined, undefined, undefined], 
      correctAnswer: 0, subject: Subject.PANCASILA, phase: 'Fase C', order: 1,
      quizToken: activeToken, tfLabels: { true: 'T', false: 'F' }
    });
  };

  const handleEdit = (q: Question) => {
    setEditingId(q.id);
    setFormData({
      topText: q.topText || (q as any).top_text || '',
      text: q.text || '',
      bottomText: q.bottomText || (q as any).bottom_text || (q as any).subText || '',
      material: q.material || '', 
      explanation: q.explanation || '',
      questionImage: q.questionImage || '',
      bottomImage: q.bottomImage || '',
      type: q.type, level: q.level,
      options: q.options || ['', '', '', ''],
      optionImages: q.optionImages || (q.options ? q.options.map(() => undefined) : [undefined, undefined, undefined, undefined]),
      correctAnswer: q.correctAnswer, subject: q.subject, phase: q.phase || 'Fase C',
      order: q.order || 1, quizToken: q.quizToken || activeToken,
      tfLabels: q.tfLabels || { true: 'T', false: 'F' }
    });
    setShowForm(true);
  };

  const processedQuestions = useMemo(() => {
    let filtered = questions.filter(q => activeTab === 'active' ? !q.isDeleted : q.isDeleted);
    if (activeTab === 'active') {
      if (subjectFilter.trim()) filtered = filtered.filter(q => q.subject.toLowerCase().includes(subjectFilter.toLowerCase()));
      if (tokenFilter.trim()) filtered = filtered.filter(q => q.quizToken?.toUpperCase().includes(tokenFilter.toUpperCase()));
    }
    const tokenActivityMap: { [key: string]: number } = {};
    filtered.forEach(q => {
      const t = (q.quizToken || 'UMUM').toUpperCase();
      if (!tokenActivityMap[t] || q.createdAt > tokenActivityMap[t]) tokenActivityMap[t] = q.createdAt;
    });
    return filtered.sort((a, b) => {
      const tokenA = (a.quizToken || 'UMUM').toUpperCase();
      const tokenB = (b.quizToken || 'UMUM').toUpperCase();
      if (tokenA !== tokenB) return (tokenActivityMap[tokenB] || 0) - (tokenActivityMap[tokenA] || 0);
      return (a.order || 0) - (b.order || 0);
    });
  }, [questions, activeTab, subjectFilter, tokenFilter]);

  const availableTokensWithCount = useMemo(() => {
    const map: Record<string, number> = {};
    questions
      .filter(q => (activeTab === 'active' ? !q.isDeleted : q.isDeleted))
      .forEach(q => {
        const t = (q.quizToken || 'UMUM').toUpperCase();
        map[t] = (map[t] || 0) + 1;
      });
    return Object.entries(map)
      .map(([token, count]) => ({ token, count }))
      .sort((a, b) => a.token.localeCompare(b.token));
  }, [questions, activeTab]);

  const handleSave = () => {
    if (
      !formData.text.trim() &&
      !formData.topText.trim() &&
      !formData.bottomText.trim() &&
      !formData.questionImage.trim() &&
      !formData.bottomImage.trim()
    ) {
      return alert("Minimal salah satu teks soal atau gambar stimulus harus diisi.");
    }
    const finalData = { 
      ...formData, 
      topText: formData.topText ? formData.topText.trim() : '',
      text: formData.text ? formData.text.trim() : '',
      bottomText: formData.bottomText ? formData.bottomText.trim() : '',
      questionImage: normalizeImageUrl(formData.questionImage),
      bottomImage: normalizeImageUrl(formData.bottomImage),
      optionImages: formData.optionImages.map(img => img ? normalizeImageUrl(img) : undefined),
      quizToken: formData.quizToken.toUpperCase(), 
      isDeleted: false, 
      createdAt: Date.now(), 
      order: Number(formData.order) 
    };
    if (editingId) onUpdate({ ...finalData, id: editingId } as Question);
    else onAdd(finalData);
    closeForm();
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
      try {
        const imported = await importQuestionsFromExcel(file);
        const normalized = imported.map(item => ({
          ...item,
          topText: item.topText || (item as any).top_text || '',
          bottomText: item.bottomText || (item as any).bottom_text || '',
          questionImage: normalizeImageUrl(item.questionImage),
          bottomImage: normalizeImageUrl(item.bottomImage),
          optionImages: item.optionImages ? item.optionImages.map(img => img ? normalizeImageUrl(img) : undefined) : undefined
        }));
        onImportQuestions(normalized, 'append');
        alert(`Berhasil mengimpor ${imported.length} butir soal dari Excel.`);
      } catch (e) {
        alert("Gagal membaca file Excel. Pastikan format kolom sesuai template.");
      }
    } else {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const parsed = JSON.parse(event.target?.result as string);
          const rawList = Array.isArray(parsed) ? parsed : [parsed];
          if (rawList.length === 0 || !rawList[0].text) {
            return alert("Format file JSON tidak valid. Pastikan berisi butir soal.");
          }
          const normalized = rawList.map(item => ({
            ...item,
            topText: item.topText || item.top_text || '',
            bottomText: item.bottomText || item.bottom_text || item.subText || '',
            questionImage: normalizeImageUrl(item.questionImage || item.question_image),
            bottomImage: normalizeImageUrl(item.bottomImage || item.bottom_image || item.questionImageBottom),
            optionImages: item.optionImages 
              ? item.optionImages.map((img: string) => img ? normalizeImageUrl(img) : undefined) 
              : item.option_images 
                ? item.option_images.map((img: string) => img ? normalizeImageUrl(img) : undefined) 
                : undefined
          }));
          onImportQuestions(normalized, 'append');
          alert(`Berhasil mengimpor ${rawList.length} butir soal.`);
        } catch (e) { alert("Gagal membaca file JSON. Pastikan format sintaks valid."); }
      };
      reader.readAsText(file);
    }

    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePasteImport = () => {
    const trimmed = pasteContent.trim();
    if (!trimmed) {
      alert("Silakan tempel teks JSON terlebih dahulu.");
      return;
    }

    try {
      const parsed = JSON.parse(trimmed);
      // Mendukung baik single object { ... } maupun array [ { ... } ]
      const rawList = Array.isArray(parsed) ? parsed : [parsed];
      if (rawList.length === 0 || typeof rawList[0] !== 'object' || !rawList[0].text) {
        return alert("Format data JSON tidak valid. Pastikan berisi butir soal yang memiliki teks pertanyaan.");
      }

      const normalized = rawList.map(item => ({
        ...item,
        topText: item.topText || item.top_text || '',
        bottomText: item.bottomText || item.bottom_text || item.subText || '',
        questionImage: normalizeImageUrl(item.questionImage || item.question_image),
        bottomImage: normalizeImageUrl(item.bottomImage || item.bottom_image || item.questionImageBottom),
        optionImages: item.optionImages 
          ? item.optionImages.map((img: string) => img ? normalizeImageUrl(img) : undefined) 
          : item.option_images 
            ? item.option_images.map((img: string) => img ? normalizeImageUrl(img) : undefined) 
            : undefined
      }));

      onImportQuestions(normalized, importMode);
      const actionText = importMode === 'append' ? 'ditambahkan ke bank soal' : 'disimpan (mengganti soal lama pada token terkait)';
      alert(`Berhasil! ${rawList.length} butir soal telah ${actionText}.`);
      setIsPasteModalOpen(false);
      setPasteContent('');
    } catch (e: any) { 
      alert(`Teks JSON tidak valid: ${e.message}\nPastikan teks disalin lengkap.`); 
    }
  };

  const handleExportJSON = () => {
    if (processedQuestions.length === 0) {
      alert("Tidak ada soal ditemukan untuk di-export.");
      return;
    }
    const blob = new Blob([JSON.stringify(processedQuestions, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const fileName = tokenFilter.trim() ? `Export_${tokenFilter.toUpperCase()}` : 'BankSoal_Semua';
    link.download = `EduCBT_${fileName}_${new Date().toISOString().split('T')[0]}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const getQuestionsForToken = (tokenStr: string): Question[] => {
    const cleanToken = tokenStr.trim().toUpperCase();
    const pool = questions.filter(q => (activeTab === 'active' ? !q.isDeleted : q.isDeleted));
    if (!cleanToken) return [...pool].sort((a, b) => (a.order || 0) - (b.order || 0));
    const exactMatch = pool.filter(q => (q.quizToken || 'UMUM').toUpperCase() === cleanToken);
    if (exactMatch.length > 0) {
      return [...exactMatch].sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    return [...pool.filter(q => (q.quizToken || '').toUpperCase().includes(cleanToken))].sort(
      (a, b) => (a.order || 0) - (b.order || 0)
    );
  };

  const getPoolForModalToken = (tokenStr: string): Question[] => {
    const pool = questions.filter(q => (activeTab === 'active' ? !q.isDeleted : q.isDeleted));
    if (!tokenStr) {
      return [...pool].sort((a, b) => (a.order || 0) - (b.order || 0));
    }
    return [...pool.filter(q => (q.quizToken || 'UMUM').toUpperCase() === tokenStr.toUpperCase())].sort(
      (a, b) => (a.order || 0) - (b.order || 0)
    );
  };

  const formatNumbersRange = (nums: number[]): string => {
    if (nums.length === 0) return '';
    const sorted = Array.from(new Set(nums)).sort((a, b) => a - b);
    const ranges: string[] = [];
    let start = sorted[0];
    let prev = sorted[0];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] === prev + 1) {
        prev = sorted[i];
      } else {
        ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
        start = sorted[i];
        prev = sorted[i];
      }
    }
    ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
    return ranges.join(', ');
  };

  const parseQuestionRangeInput = (rangeStr: string, pool: Question[]): string[] => {
    const tokens = rangeStr
      .split(/[,\s;]+/)
      .map(s => s.trim())
      .filter(Boolean);
    const wantedNumbers = new Set<number>();
    tokens.forEach(tok => {
      const rangeMatch = tok.match(/^(\d+)\s*-\s*(\d+)$/);
      if (rangeMatch) {
        const a = parseInt(rangeMatch[1], 10);
        const b = parseInt(rangeMatch[2], 10);
        const min = Math.min(a, b);
        const max = Math.max(a, b);
        for (let n = min; n <= max && n - min <= 500; n++) {
          wantedNumbers.add(n);
        }
      } else if (/^\d+$/.test(tok)) {
        wantedNumbers.add(parseInt(tok, 10));
      }
    });
    return pool
      .filter((q, idx) => wantedNumbers.has(q.order || idx + 1))
      .map(q => q.id);
  };

  const openCopyJsonModal = (preferredToken?: string, preselectedIds?: string[]) => {
    const candidate = (preferredToken ?? tokenFilter).trim().toUpperCase();
    const exactExists = availableTokensWithCount.some(t => t.token === candidate);
    let resolvedToken = '';
    if (exactExists) {
      resolvedToken = candidate;
    } else if (!preferredToken && preferredToken === '') {
      resolvedToken = '';
    } else if (availableTokensWithCount.some(t => t.token === activeToken.toUpperCase())) {
      resolvedToken = activeToken.toUpperCase();
    } else if (availableTokensWithCount.length > 0) {
      resolvedToken = availableTokensWithCount[0].token;
    }

    const pool = getPoolForModalToken(resolvedToken);
    const initialIds =
      preselectedIds && preselectedIds.length > 0
        ? pool.filter(q => preselectedIds.includes(q.id)).map(q => q.id)
        : pool.map(q => q.id);
    const initialNums = pool
      .map((q, idx) => ({ id: q.id, num: q.order || idx + 1 }))
      .filter(item => initialIds.includes(item.id))
      .map(item => item.num);

    setCopyModalToken(resolvedToken);
    setCopyModalSelectedIds(initialIds);
    setCopyModalRangeText(formatNumbersRange(initialNums));
    setCopyModalFeedback(false);
    setIsCopyJsonModalOpen(true);
  };

  const selectedInViewQuestions = useMemo(() => {
    return processedQuestions.filter(q => selectedQuestionIds.includes(q.id));
  }, [processedQuestions, selectedQuestionIds]);

  const handleToggleSelectQuestion = (id: string) => {
    setSelectedQuestionIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const handleToggleSelectAllInView = () => {
    const viewIds = processedQuestions.map(q => q.id);
    const allSelected = viewIds.length > 0 && viewIds.every(id => selectedQuestionIds.includes(id));
    if (allSelected) {
      setSelectedQuestionIds(prev => prev.filter(id => !viewIds.includes(id)));
    } else {
      setSelectedQuestionIds(prev => Array.from(new Set([...prev, ...viewIds])));
    }
  };

  const handleCopySelectedJSON = async () => {
    if (selectedInViewQuestions.length === 0) return;
    const jsonString = JSON.stringify(selectedInViewQuestions, null, 2);
    const success = await copyToClipboard(jsonString);
    if (success) {
      setSelectedCopyFeedback(true);
      setTimeout(() => setSelectedCopyFeedback(false), 3000);
    } else {
      const firstToken = (selectedInViewQuestions[0].quizToken || '').toUpperCase();
      const sameToken = selectedInViewQuestions.every(
        q => (q.quizToken || '').toUpperCase() === firstToken
      );
      openCopyJsonModal(sameToken ? firstToken : '', selectedInViewQuestions.map(q => q.id));
    }
  };

  const handleCopyTokenJSON = async () => {
    if (selectedInViewQuestions.length > 0) {
      const jsonString = JSON.stringify(selectedInViewQuestions, null, 2);
      const success = await copyToClipboard(jsonString);
      if (success) {
        setCopyJsonCount(selectedInViewQuestions.length);
        setCopyJsonFeedback(true);
        setTimeout(() => setCopyJsonFeedback(false), 3000);
      } else {
        const firstToken = (selectedInViewQuestions[0].quizToken || '').toUpperCase();
        const sameToken = selectedInViewQuestions.every(
          q => (q.quizToken || '').toUpperCase() === firstToken
        );
        openCopyJsonModal(sameToken ? firstToken : '', selectedInViewQuestions.map(q => q.id));
      }
      return;
    }

    const trimmedFilter = tokenFilter.trim().toUpperCase();
    if (!trimmedFilter) {
      openCopyJsonModal();
      return;
    }

    const targetQuestions = getQuestionsForToken(trimmedFilter);
    if (targetQuestions.length === 0) {
      alert(`Tidak ada soal ditemukan untuk token "${trimmedFilter}".`);
      return;
    }

    const jsonString = JSON.stringify(targetQuestions, null, 2);
    const success = await copyToClipboard(jsonString);
    if (success) {
      setCopyJsonCount(targetQuestions.length);
      setCopyJsonFeedback(true);
      setTimeout(() => setCopyJsonFeedback(false), 3000);
    } else {
      openCopyJsonModal(trimmedFilter);
    }
  };

  const copyModalQuestions = useMemo(() => {
    if (!isCopyJsonModalOpen) return [];
    return getPoolForModalToken(copyModalToken);
  }, [isCopyJsonModalOpen, copyModalToken, questions, activeTab]);

  const copyModalFilteredQuestions = useMemo(() => {
    if (!isCopyJsonModalOpen) return [];
    return copyModalQuestions.filter(q => copyModalSelectedIds.includes(q.id));
  }, [isCopyJsonModalOpen, copyModalQuestions, copyModalSelectedIds]);

  const copyModalJsonString = useMemo(() => {
    if (!isCopyJsonModalOpen || copyModalFilteredQuestions.length === 0) return '';
    return JSON.stringify(copyModalFilteredQuestions, null, 2);
  }, [isCopyJsonModalOpen, copyModalFilteredQuestions]);

  const handleCopyFromModal = async () => {
    if (!copyModalJsonString) return;
    const success = await copyToClipboard(copyModalJsonString);
    if (success) {
      setCopyModalFeedback(true);
      setTimeout(() => setCopyModalFeedback(false), 3000);
    }
  };

  const handleExportExcel = () => {
    if (processedQuestions.length === 0) {
      alert("Tidak ada soal ditemukan untuk di-export.");
      return;
    }
    const fileName = tokenFilter.trim() ? `BankSoal_${tokenFilter.toUpperCase()}` : 'BankSoal_Semua';
    exportQuestionsToExcel(processedQuestions, `${fileName}_${new Date().toISOString().split('T')[0]}`);
  };

  /**
   * Fungsi untuk mengubah teks matematika biasa menjadi LaTeX secara cerdas.
   */
  const applyAutoLatex = (val: string): string => {
    if (!val) return val;
    let result = val;

    // 1. Pecahan Campuran: 1 1/2 -> $1 \frac{1}{2}$
    result = result.replace(/(\d+)\s+(\d+)\/(\d+)/g, '$$$1 \\frac{$2}{$3}$$');

    // 2. Pecahan Biasa: 3/4 atau 1/4 -> $\frac{3}{4}$
    // Menggunakan global flag (g) agar mendeteksi semua kemunculan dalam teks
    result = result.replace(/(^|[^0-9\$])(\d+)\/(\d+)(?![0-9])/g, (match, p1, p2, p3) => {
      return `${p1}$\\frac{${p2}}{${p3}}$`;
    });

    // 3. Pangkat: x^2 -> $x^2$
    result = result.replace(/(^|[^0-9\$])([a-zA-Z0-9]+)\^([a-zA-Z0-9]+)(?![0-9\$])/g, (match, p1, p2, p3) => {
       return `${p1}$${p2}^{${p3}}$`;
    });

    // 4. Akar Kuadrat: sqrt(144) -> $\sqrt{144}$
    result = result.replace(/sqrt\((.*?)\)/g, '$$\\sqrt{$1}$$');
    
    return result;
  };

  const renderPreviewContent = (q: Question) => {
    const isComplex = q.type === QuestionType.TRUE_FALSE || q.type === QuestionType.MATCH;
    const labels = q.tfLabels || { true: 'T', false: 'F' };
    
    const checkIsCorrect = (idx: number) => {
      if (q.type === QuestionType.SINGLE) return q.correctAnswer === idx;
      if (q.type === QuestionType.MULTIPLE) return Array.isArray(q.correctAnswer) && q.correctAnswer.includes(idx);
      if (isComplex) return Array.isArray(q.correctAnswer) && q.correctAnswer[idx] === true;
      return false;
    };

    return (
      <div className="space-y-6">
        {q.topText && (
          <MathText text={q.topText} className="text-sm font-medium text-slate-700 block bg-slate-50 p-6 rounded-2xl border border-slate-100 mb-4" />
        )}
        {q.questionImage && (
          <div className="w-full flex justify-center mb-4">
            <SafeImage 
              src={q.questionImage} 
              onClick={() => setZoomImage(normalizeImageUrl(q.questionImage))} 
              className="max-w-full h-auto rounded-2xl border-4 border-white shadow-lg cursor-zoom-in" 
              alt="Gambar 1 (Atas)" 
              label="Gambar 1 (Atas)"
              mode="admin"
            />
          </div>
        )}
        <MathText text={q.text} className="text-sm font-medium text-slate-700 block bg-slate-50 p-6 rounded-2xl border border-slate-100" />
        {q.bottomImage && (
          <div className="w-full flex justify-center my-4">
            <SafeImage 
              src={q.bottomImage} 
              onClick={() => setZoomImage(normalizeImageUrl(q.bottomImage))} 
              className="max-w-full h-auto rounded-2xl border-4 border-white shadow-lg cursor-zoom-in" 
              alt="Gambar Bawah" 
              label="Gambar Bawah (Sebelum Opsi)"
              mode="admin"
            />
          </div>
        )}
        {q.bottomText && (
          <MathText text={q.bottomText} className="text-sm font-medium text-slate-700 block bg-slate-50 p-6 rounded-2xl border border-slate-100 my-4" />
        )}
        {isComplex ? (
          <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <table className="w-full text-left">
              <thead className="bg-slate-800 text-white"><tr className="text-[9px] font-black uppercase"><th className="p-3">Pernyataan</th><th className="p-3 text-center">Kunci</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {q.options?.map((opt, idx) => {
                  const optImg = q.optionImages?.[idx];
                  return (
                    <tr key={idx}>
                      <td className="p-3">
                        <div className="flex flex-col gap-2">
                          {opt && <MathText text={opt} className="text-xs font-bold text-slate-600" />}
                          {optImg && (
                            <div className="mt-1">
                              <SafeImage 
                                src={optImg} 
                                alt={`Pernyataan ${idx + 1}`} 
                                onClick={() => setZoomImage(normalizeImageUrl(optImg))} 
                                className="max-h-36 max-w-full sm:max-w-xs object-contain rounded-xl border border-slate-200 shadow-sm cursor-zoom-in hover:brightness-95 transition-all" 
                                label={`Gambar Pernyataan ${idx + 1}`}
                                mode="admin"
                              />
                            </div>
                          )}
                          {!opt && !optImg && <span className="text-xs font-bold text-slate-300">...</span>}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex gap-1 justify-center items-center">
                          <div className={`px-3 py-1 rounded text-[8px] font-black ${Array.isArray(q.correctAnswer) && q.correctAnswer[idx] === true ? 'bg-green-600 text-white' : 'bg-slate-100 text-slate-300'}`}>{labels.true.toUpperCase()}</div>
                          <div className={`px-3 py-1 rounded text-[8px] font-black ${Array.isArray(q.correctAnswer) && q.correctAnswer[idx] === false ? 'bg-red-600 text-white' : 'bg-slate-100 text-slate-300'}`}>{labels.false.toUpperCase()}</div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {q.options?.map((opt, idx) => {
              const isCorrect = checkIsCorrect(idx);
              const optImg = q.optionImages?.[idx];
              return (
                <div key={idx} className={`flex flex-col p-4 border-2 rounded-xl ${isCorrect ? 'border-blue-500 bg-blue-50 shadow-sm' : 'border-slate-100 bg-white'}`}>
                  <div className="flex items-start">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs mr-4 shrink-0 ${isCorrect ? 'bg-blue-600 text-white shadow-md' : 'bg-slate-100 text-slate-400'}`}>{String.fromCharCode(65+idx)}</div>
                    <MathText text={opt} className={`text-xs font-bold block ${isCorrect ? 'text-blue-800' : 'text-slate-700'}`} />
                  </div>
                  {optImg && (
                    <div className="mt-3 ml-12">
                      <SafeImage 
                        src={optImg} 
                        onClick={() => setZoomImage(normalizeImageUrl(optImg))} 
                        className="max-h-32 rounded-lg border border-slate-200 cursor-zoom-in" 
                        label={`Gambar Opsi ${String.fromCharCode(65+idx)}`}
                        mode="admin"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {q.explanation && (
          <div className="bg-emerald-50 p-6 rounded-2xl border border-emerald-100">
            <h4 className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-2">Pembahasan:</h4>
            <MathText text={q.explanation} className="text-xs font-medium text-emerald-800 leading-relaxed" />
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden relative">
      <div className="p-4 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
            <button onClick={() => setActiveTab('active')} className={`px-4 py-2 rounded-lg text-[10px] font-black ${activeTab === 'active' ? 'bg-blue-600 text-white' : 'text-slate-400'}`}>BANK SOAL</button>
            <button onClick={() => setActiveTab('trash')} className={`px-4 py-2 rounded-lg text-[10px] font-black ${activeTab === 'trash' ? 'bg-red-500 text-white' : 'text-slate-400'}`}>SAMPAH</button>
          </div>
          <div className="flex items-center gap-1.5">
            <select
              value={availableTokensWithCount.some(t => t.token === tokenFilter.trim().toUpperCase()) ? tokenFilter.trim().toUpperCase() : ''}
              onChange={(e) => setTokenFilter(e.target.value)}
              className="bg-white border border-slate-200 rounded-xl px-2.5 py-1.5 text-[10px] font-black text-slate-700 outline-none focus:border-blue-500 uppercase max-w-[155px]"
              title="Pilih Token Soal"
            >
              <option value="">
                Semua Token ({questions.filter(q => activeTab === 'active' ? !q.isDeleted : q.isDeleted).length})
              </option>
              {availableTokensWithCount.map(({ token, count }) => (
                <option key={token} value={token}>
                  {token} ({count})
                </option>
              ))}
            </select>
            <input type="text" value={tokenFilter} onChange={(e) => setTokenFilter(e.target.value)} placeholder="Cari Token..." className="w-24 bg-white border rounded-xl px-3 py-1.5 text-[10px] font-bold outline-none uppercase" />
          </div>
          
          <div className="flex flex-wrap items-center gap-1 border-l pl-3 ml-2 border-slate-300">
             <input type="file" ref={fileInputRef} onChange={handleFileImport} className="hidden" accept=".json,.xlsx,.xls" />
             <button onClick={() => fileInputRef.current?.click()} className="p-2 hover:bg-slate-200 rounded-lg text-slate-500 transition-colors" title="Upload JSON/Excel">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a2 2 0 002 2h12a2 2 0 002-2v-1m-4-8l-4-4m0 0L8 8m4-4v12" /></svg>
             </button>
             <button onClick={() => setIsPasteModalOpen(true)} className="p-2 hover:bg-slate-200 rounded-lg text-slate-500 transition-colors" title="Paste JSON">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
             </button>
             <button onClick={handleExportJSON} className="p-2 hover:bg-slate-200 rounded-lg text-slate-500 transition-colors" title="Download File JSON">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
             </button>
             <button
               onClick={handleCopyTokenJSON}
               className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black transition-all shadow-sm active:scale-95 cursor-pointer ${
                 copyJsonFeedback
                   ? 'bg-emerald-600 text-white shadow-emerald-200'
                   : 'bg-slate-800 hover:bg-slate-900 text-white'
               }`}
               title={
                 selectedInViewQuestions.length > 0
                   ? `Salin JSON untuk ${selectedInViewQuestions.length} soal terpilih`
                   : tokenFilter.trim()
                     ? `Salin semua JSON untuk token ${tokenFilter.toUpperCase()}`
                     : 'Pilih token & nomor soal untuk disalin'
               }
             >
               {copyJsonFeedback ? (
                 <>
                   <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                     <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                   </svg>
                   <span>TERSALIN ({copyJsonCount})!</span>
                 </>
               ) : (
                 <>
                   <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                     <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                   </svg>
                   <span>
                     {selectedInViewQuestions.length > 0
                       ? `COPY JSON (${selectedInViewQuestions.length})`
                       : 'COPY JSON'}
                   </span>
                 </>
               )}
             </button>
             <button
               onClick={() =>
                 openCopyJsonModal(
                   undefined,
                   selectedInViewQuestions.length > 0
                     ? selectedInViewQuestions.map(q => q.id)
                     : undefined
                 )
               }
               className="flex items-center gap-1 px-2.5 py-1.5 text-slate-600 hover:text-slate-900 bg-white hover:bg-slate-200 border border-slate-200 rounded-xl text-[10px] font-black transition-colors"
               title="Pilih token dan nomor soal mana saja yang ingin disalin JSON-nya"
             >
               <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
               </svg>
               <span>PILIH NO</span>
             </button>
             <button onClick={handleExportExcel} className="p-2 hover:bg-emerald-100 rounded-lg text-emerald-600 transition-colors" title="Export Excel">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 17v-2a2 2 0 00-2-2H5a2 2 0 00-2 2v2a2 2 0 002 2h2a2 2 0 002-2zm0-5V7a2 2 0 012-2h2a2 2 0 012 2v5m-6 0h6" /></svg>
             </button>
             <button onClick={downloadImportTemplate} className="p-2 hover:bg-emerald-100 rounded-lg text-emerald-600 transition-colors border border-emerald-200 bg-emerald-50" title="Download Template Excel">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
             </button>
             <button 
               onClick={() => setIsPrintModalOpen(true)} 
               className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white transition-all shadow-sm active:scale-95 cursor-pointer ml-1"
               title="Cetak Naskah Soal Ujian Sekolah Standar Resmi (Print / Simpan PDF)"
             >
               <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                 <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z" />
               </svg>
               <span>CETAK NASKAH SOAL</span>
             </button>
             <button
               type="button"
               onClick={() => setIsOfflineHtmlOpen(true)}
               className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black bg-emerald-600 hover:bg-emerald-700 text-white transition-all shadow-sm active:scale-95 cursor-pointer ml-1"
               title="Download Paket Soal Offline (.HTML) untuk dikerjakan siswa tanpa internet"
             >
               <span>📦</span>
               <span>OFFLINE (.HTML)</span>
             </button>
          </div>

          <div className="flex items-center gap-1.5 border-l pl-3 ml-1 border-slate-300">
             <button 
                onClick={handleCopyPrompt} 
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black transition-all shadow-sm active:scale-95 ${
                  copyFeedback 
                    ? 'bg-emerald-600 text-white shadow-emerald-200' 
                    : 'bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 text-white hover:opacity-95'
                }`}
                title="Klik untuk langsung menyalin Master Prompt Pembuat Soal AI untuk Gemini"
             >
                {copyFeedback ? (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                    <span>PROMPT TERSALIN!</span>
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                    </svg>
                    <span>SALIN PROMPT GEMINI</span>
                  </>
                )}
             </button>
             <button 
                onClick={() => setIsPromptModalOpen(true)}
                className="p-1.5 text-slate-400 hover:text-purple-600 hover:bg-purple-50 rounded-lg transition-colors"
                title="Lihat isi lengkap prompt AI"
             >
                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                </svg>
             </button>
          </div>
        </div>
        <button onClick={() => { closeForm(); setShowForm(true); }} className="bg-slate-900 text-white px-5 py-2 rounded-xl text-[10px] font-black shadow-lg active:scale-95 transition-all">TAMBAH</button>
      </div>

      {processedQuestions.length > 0 && (
        <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={
                processedQuestions.length > 0 &&
                processedQuestions.every(q => selectedQuestionIds.includes(q.id))
              }
              onChange={handleToggleSelectAllInView}
              className="w-4 h-4 accent-blue-600 rounded cursor-pointer"
            />
            <span className="text-[10px] font-black uppercase text-slate-600 tracking-wider">
              Pilih Semua ({processedQuestions.length} Soal Tampil)
            </span>
          </label>

          {selectedInViewQuestions.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-black text-blue-700 bg-blue-100 px-2.5 py-1 rounded-lg">
                {selectedInViewQuestions.length} Soal Dipilih
              </span>
              <button
                onClick={handleCopySelectedJSON}
                className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase transition-all shadow-sm active:scale-95 ${
                  selectedCopyFeedback
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-900 hover:bg-black text-white'
                }`}
              >
                {selectedCopyFeedback
                  ? `✓ TERSALIN (${selectedInViewQuestions.length})!`
                  : `COPY JSON (${selectedInViewQuestions.length})`}
              </button>
              <button
                onClick={() =>
                  openCopyJsonModal(
                    tokenFilter.trim().toUpperCase() || undefined,
                    selectedInViewQuestions.map(q => q.id)
                  )
                }
                className="px-2.5 py-1.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-700 rounded-lg text-[10px] font-black uppercase transition-colors"
              >
                Lihat JSON
              </button>
              <button
                onClick={() => setSelectedQuestionIds([])}
                className="px-2.5 py-1.5 text-slate-500 hover:text-red-600 text-[10px] font-black uppercase"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto bg-slate-50/30 p-4 space-y-4 custom-scrollbar">
        {processedQuestions.map((q) => {
          const isChecked = selectedQuestionIds.includes(q.id);
          return (
            <div
              key={q.id}
              className={`bg-white p-4 border rounded-2xl group flex gap-3 items-start shadow-sm hover:shadow-md transition-all ${
                isChecked ? 'border-blue-500 ring-2 ring-blue-100 bg-blue-50/20' : ''
              }`}
            >
              <input
                type="checkbox"
                checked={isChecked}
                onChange={() => handleToggleSelectQuestion(q.id)}
                className="w-4 h-4 mt-3 accent-blue-600 rounded cursor-pointer shrink-0"
                title="Centang soal ini untuk Copy JSON pilihan"
              />
              <div className="w-10 h-10 flex items-center justify-center bg-blue-50 text-blue-700 rounded-xl font-black text-xs shrink-0">
                {q.order}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start mb-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[8px] bg-blue-600 text-white px-2 py-0.5 rounded font-black uppercase">TOKEN: {q.quizToken}</span>
                    {q.topText && (
                      <span className="text-[8px] bg-indigo-100 text-indigo-700 px-1.5 py-0.5 rounded font-black uppercase">TEKS 1</span>
                    )}
                    {q.bottomText && (
                      <span className="text-[8px] bg-sky-100 text-sky-700 px-1.5 py-0.5 rounded font-black uppercase">TEKS 3</span>
                    )}
                  </div>
                  <div className="flex gap-4 opacity-0 group-hover:opacity-100 transition-all">
                     <button onClick={() => setPreviewQuestion(q)} className="text-emerald-600 text-[9px] font-black uppercase hover:underline">Preview</button>
                     <button onClick={() => handleEdit(q)} className="text-blue-600 text-[9px] font-black uppercase hover:underline">Edit</button>
                     <button onClick={() => onSoftDelete(q.id)} className="text-red-400 text-[9px] font-black uppercase hover:underline">Buang</button>
                  </div>
                </div>
                <MathText text={q.topText || q.text || q.bottomText || ''} className="font-semibold text-slate-800 text-xs line-clamp-2 block" />
              </div>
            </div>
          );
        })}
      </div>

      {previewQuestion && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[2000] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] border border-white/20">
             <div className="p-6 bg-slate-900 text-white flex justify-between items-center shrink-0">
                <div className="flex items-center gap-3">
                   <div className="w-8 h-8 bg-emerald-500 rounded-lg flex items-center justify-center text-white font-black text-sm">P</div>
                   <h3 className="text-lg font-black uppercase tracking-tight">Pratinjau Soal</h3>
                </div>
                <button onClick={() => setPreviewQuestion(null)} className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center font-black hover:bg-white/20 transition-all">✕</button>
             </div>
             <div className="flex-1 overflow-y-auto p-8 lg:p-10 custom-scrollbar">
                {renderPreviewContent(previewQuestion)}
             </div>
             <div className="p-6 border-t bg-slate-50 flex justify-center">
                <button onClick={() => setPreviewQuestion(null)} className="px-12 py-3.5 bg-slate-900 hover:bg-black text-white font-black rounded-2xl text-[10px] uppercase shadow-xl transition-all active:scale-95">TUTUP PRATINJAU</button>
             </div>
          </div>
        </div>
      )}

      {zoomImage && (
        <div className="fixed inset-0 z-[3000] bg-slate-900/90 backdrop-blur-md flex items-center justify-center p-12 animate-in fade-in duration-300" onClick={() => setZoomImage(null)}>
           <button className="absolute top-8 right-8 w-12 h-12 bg-white/10 rounded-full flex items-center justify-center text-white font-black hover:bg-white/20">✕</button>
           <img 
             src={normalizeImageUrl(zoomImage)} 
             referrerPolicy="no-referrer"
             className="max-w-full max-h-full rounded-3xl border-4 border-white/20 shadow-2xl object-contain" 
             onClick={e => e.stopPropagation()} 
             alt="Zoom Preview"
           />
        </div>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[1500] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] w-full max-w-7xl p-8 shadow-2xl overflow-y-auto max-h-[95vh] custom-scrollbar flex flex-col">
             <div className="flex justify-between items-center mb-6 border-b pb-4 sticky top-0 bg-white shrink-0 z-20">
                <div>
                   <h3 className="text-xl font-black text-slate-800">{editingId ? 'Edit Soal' : 'Tambah Soal'} — Visual Editor</h3>
                   <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Gunakan $...$ untuk merender notasi matematika (Contoh: $x^2$)</p>
                </div>
                <button onClick={closeForm} className="text-2xl font-light text-slate-400 p-2 hover:bg-slate-100 rounded-full transition-all">×</button>
             </div>
             
             <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 flex-1">
                <div className="space-y-6">
                   <div className="grid grid-cols-3 gap-4">
                      <div className="space-y-1"><label className="text-[10px] font-black text-blue-600 uppercase">Token</label><input type="text" value={formData.quizToken} onChange={e => setFormData({...formData, quizToken: e.target.value.toUpperCase()})} className="w-full p-3 border-2 border-blue-50 bg-blue-50 rounded-xl font-black text-blue-700 outline-none" /></div>
                      <div className="space-y-1"><label className="text-[10px] font-black text-slate-400 uppercase">No. Urut</label><input type="number" min="1" value={formData.order} onChange={e => setFormData({...formData, order: parseInt(e.target.value) || 1})} className="w-full p-3 border bg-slate-50 rounded-xl font-black outline-none" /></div>
                      <div className="space-y-1"><label className="text-[10px] font-black text-slate-400 uppercase">Mapel</label><input type="text" value={formData.subject} onChange={e => setFormData({...formData, subject: e.target.value})} className="w-full p-3 border bg-slate-50 rounded-xl font-bold outline-none" /></div>
                   </div>

                   <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-400 uppercase">Tipe Soal</label>
                        <select 
                          value={formData.type} 
                          onChange={e => {
                            const newType = e.target.value as QuestionType;
                            let newAns: any = 0;
                            let newLabels = { ...formData.tfLabels };

                            if (newType === QuestionType.TRUE_FALSE) {
                              newLabels = { true: 'T', false: 'F' };
                              newAns = formData.options.map(() => false);
                            } else if (newType === QuestionType.MATCH) {
                              newLabels = { true: 'T', false: 'F' };
                              newAns = formData.options.map(() => false);
                            } else if (newType === QuestionType.MULTIPLE) {
                              newAns = [];
                            } else {
                              newAns = 0;
                            }
                            
                            setFormData({...formData, type: newType, correctAnswer: newAns, tfLabels: newLabels});
                          }} 
                          className="w-full p-3 border bg-slate-50 rounded-xl font-bold outline-none text-xs"
                        >
                          {Object.values(QuestionType).map(t => <option key={t} value={t}>{t}</option>)}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-black text-slate-400 uppercase">Level Kognitif</label>
                        <select 
                          value={formData.level} 
                          onChange={e => setFormData({...formData, level: e.target.value})} 
                          className="w-full p-3 border bg-slate-50 rounded-xl font-bold outline-none text-xs"
                        >
                          {COGNITIVE_LEVELS.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>
                      </div>
                   </div>

                    <div className="space-y-1">
                       {/* 1. TEKS 1 (DI ATAS GAMBAR 1 - PENGANTAR / PEMBUKA) */}
                       <div className="space-y-1 mb-3">
                         <div className="flex justify-between items-center mb-1">
                           <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                             <span>📝</span> 1. Teks 1: Pembuka / Pengantar (Di Atas Gambar 1)
                           </label>
                           <button 
                             type="button"
                             onClick={() => setFormData(prev => ({...prev, topText: applyAutoLatex(prev.topText)}))}
                             className="text-[9px] font-black bg-purple-100 text-purple-700 px-2 py-1 rounded-lg hover:bg-purple-200 transition-colors uppercase flex items-center gap-1"
                           >
                             ✨ Auto-LaTeX
                           </button>
                         </div>
                         <textarea 
                           value={formData.topText} 
                           onChange={e => setFormData(prev => ({...prev, topText: e.target.value}))} 
                           className="w-full p-4 border bg-slate-50 rounded-2xl h-24 font-mono text-sm outline-none focus:border-blue-500 focus:bg-white transition-all mb-1" 
                           placeholder="Tulis wacana pembuka atau pengantar stimulus di atas gambar pertama (opsional)..." 
                         />
                         <p className="text-[9px] text-slate-400">
                           Teks pengantar yang akan tampil paling atas sebelum Gambar 1.
                         </p>
                       </div>

                       {/* 2. GAMBAR 1 (DI BAWAH TEKS 1 / DI ATAS TEKS 2) */}
                       <div className="space-y-1 mb-3">
                          <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                            <span>🖼️</span> 2. Gambar 1: Stimulus / Infografis Pertama
                          </label>
                          <input 
                             type="text" 
                             value={formData.questionImage} 
                             onChange={e => setFormData({...formData, questionImage: e.target.value})} 
                             onBlur={() => {
                               if (formData.questionImage) {
                                 setFormData(prev => ({ ...prev, questionImage: normalizeImageUrl(prev.questionImage) }));
                               }
                             }}
                             className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500 focus:bg-white" 
                             placeholder="https://... (.png/.jpg, link Google Drive publik, ImgBB)" 
                          />
                          <p className="text-[9px] text-slate-400">
                            Mendukung file langsung (.jpg/.png), link sharing Google Drive publik (otomatis dikonversi), Blogger, & ImgBB.
                          </p>
                          {formData.questionImage && (
                            <div className="mt-2 flex items-center gap-3 bg-white p-2 rounded-xl border border-slate-200">
                               <SafeImage 
                                 src={formData.questionImage} 
                                 className="w-12 h-12 object-cover rounded-lg border cursor-zoom-in" 
                                 onClick={() => setZoomImage(normalizeImageUrl(formData.questionImage))} 
                                 alt="Preview Gambar 1" 
                                 label="Gambar 1 (Atas)"
                                 mode="admin"
                               />
                               <span className="text-[8px] font-bold text-slate-400 uppercase">Preview Gambar 1 (Klik untuk Zoom)</span>
                            </div>
                          )}
                       </div>

                       {/* 3. TEKS 2 (DI BAWAH GAMBAR 1 / DI ATAS GAMBAR 2) */}
                         <div className="flex justify-between items-center mb-1">
                           <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                             <span>📝</span> 3. Teks 2: Isi Teks Soal / Wacana Tengah
                           </label>
                           <button 
                             type="button"
                             onClick={() => setFormData(prev => ({...prev, text: applyAutoLatex(prev.text)}))}
                             className="text-[9px] font-black bg-purple-100 text-purple-700 px-2 py-1 rounded-lg hover:bg-purple-200 transition-colors uppercase flex items-center gap-1"
                           >
                             ✨ Auto-LaTeX
                           </button>
                         </div>
                         <textarea value={formData.text} onChange={e => setFormData(prev => ({...prev, text: e.target.value}))} className="w-full p-4 border bg-slate-50 rounded-2xl h-32 font-mono text-sm outline-none focus:border-blue-500 focus:bg-white transition-all mb-3" placeholder="Tulis teks pertanyaan atau stimulus tengah di sini..." />

                       {/* 4. GAMBAR 2 (DI BAWAH TEKS 2 / DI ATAS TEKS 3) */}
                       <div className="space-y-1 mb-3">
                          <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                            <span>🖼️</span> 4. Gambar 2: Stimulus / Infografis Kedua
                          </label>
                          <input 
                             type="text" 
                             value={formData.bottomImage} 
                             onChange={e => setFormData(prev => ({...prev, bottomImage: e.target.value}))} 
                             onBlur={() => {
                               if (formData.bottomImage) {
                                 setFormData(prev => ({ ...prev, bottomImage: normalizeImageUrl(prev.bottomImage) }));
                               }
                             }}
                             className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono outline-none focus:border-blue-500 focus:bg-white" 
                             placeholder="https://... (.png/.jpg, link Google Drive publik, ImgBB)" 
                          />
                          <p className="text-[9px] text-slate-400">
                            Mendukung file langsung (.jpg/.png), link sharing Google Drive publik (otomatis dikonversi), Blogger, & ImgBB.
                          </p>
                          {formData.bottomImage && (
                            <div className="mt-2 flex items-center gap-3 bg-white p-2 rounded-xl border border-slate-200">
                               <SafeImage 
                                 src={formData.bottomImage} 
                                 className="w-12 h-12 object-cover rounded-lg border cursor-zoom-in" 
                                 onClick={() => setZoomImage(normalizeImageUrl(formData.bottomImage))} 
                                 alt="Preview Gambar 2" 
                                 label="Gambar 2 (Bawah)"
                                 mode="admin"
                               />
                               <span className="text-[8px] font-bold text-slate-400 uppercase">Preview Gambar 2 (Klik untuk Zoom)</span>
                            </div>
                          )}
                       </div>

                       {/* 5. TEKS 3 (DI BAWAH GAMBAR 2, SEBELUM OPSI JAWABAN) */}
                       <div className="space-y-1 mb-3">
                         <div className="flex justify-between items-center mb-1">
                           <label className="text-[10px] font-black text-slate-500 uppercase flex items-center gap-1.5">
                             <span>📝</span> 5. Teks 3: Pertanyaan Utama / Penutup (Di Bawah Gambar 2)
                           </label>
                           <button 
                             type="button"
                             onClick={() => setFormData(prev => ({...prev, bottomText: applyAutoLatex(prev.bottomText)}))}
                             className="text-[9px] font-black bg-purple-100 text-purple-700 px-2 py-1 rounded-lg hover:bg-purple-200 transition-colors uppercase flex items-center gap-1"
                           >
                             ✨ Auto-LaTeX
                           </button>
                         </div>
                         <textarea 
                           value={formData.bottomText} 
                           onChange={e => setFormData(prev => ({...prev, bottomText: e.target.value}))} 
                           className="w-full p-4 border bg-slate-50 rounded-2xl h-24 font-mono text-sm outline-none focus:border-blue-500 focus:bg-white transition-all mb-1" 
                           placeholder="Tulis pertanyaan utama atau teks lanjutan di bawah gambar kedua (opsional)..." 
                         />
                         <p className="text-[9px] text-slate-400">
                           Gunakan jika butir pertanyaan atau teks pendukung berada di bawah gambar kedua (sebelum pilihan opsi).
                         </p>
                       </div>

                      <div className="space-y-1">
                         <div className="flex justify-between items-center mb-1">
                            <label className="text-[10px] font-black text-emerald-600 uppercase">Pembahasan / Solusi (Opsional)</label>
                            <button 
                              onClick={() => setFormData({...formData, explanation: applyAutoLatex(formData.explanation)})}
                              className="text-[9px] font-black bg-emerald-100 text-emerald-700 px-2 py-1 rounded-lg hover:bg-emerald-200 transition-colors uppercase flex items-center gap-1"
                            >
                              ✨ Auto-LaTeX
                            </button>
                         </div>
                         <textarea 
                            value={formData.explanation} 
                            onChange={e => setFormData({...formData, explanation: e.target.value})} 
                            className="w-full p-4 border bg-emerald-50/30 rounded-2xl h-24 font-mono text-sm outline-none focus:border-emerald-500 focus:bg-white transition-all" 
                            placeholder="Tulis pembahasan atau kunci jawaban di sini..." 
                         />
                      </div>
                   </div>

                   <div className="space-y-3">
                      <div className="flex justify-between items-center">
                         <label className="text-[10px] font-black text-slate-400 uppercase">Opsi Jawaban & Pernyataan</label>
                         <button onClick={() => setFormData(prev => ({ ...prev, options: [...prev.options, ''], optionImages: [...prev.optionImages, undefined], correctAnswer: Array.isArray(prev.correctAnswer) ? [...prev.correctAnswer, false] : prev.correctAnswer }))} className="text-[9px] font-black text-blue-600 uppercase">+ Tambah Opsi</button>
                      </div>
                      <div className="space-y-4 max-h-[35vh] overflow-y-auto pr-2 custom-scrollbar">
                         {formData.options.map((opt, idx) => (
                           <div key={idx} className="p-4 bg-slate-50 border rounded-2xl space-y-3 group transition-all hover:border-blue-200 relative">
                              <div className="flex gap-3 items-start">
                                 <div className="pt-2">
                                    <input 
                                      type={formData.type === QuestionType.SINGLE ? 'radio' : 'checkbox'} 
                                      checked={formData.type === QuestionType.SINGLE ? formData.correctAnswer === idx : (Array.isArray(formData.correctAnswer) && (formData.type === QuestionType.MULTIPLE ? formData.correctAnswer.includes(idx) : formData.correctAnswer[idx] === true))} 
                                      onChange={() => {
                                        if(formData.type === QuestionType.SINGLE) setFormData({...formData, correctAnswer: idx});
                                        else if (formData.type === QuestionType.MULTIPLE) {
                                          const cur = formData.correctAnswer || [];
                                          const next = cur.includes(idx) ? cur.filter((i:any) => i !== idx) : [...cur, idx];
                                          setFormData({...formData, correctAnswer: next});
                                        } else {
                                          const next = [...(formData.correctAnswer || formData.options.map(() => false))];
                                          next[idx] = !next[idx];
                                          setFormData({...formData, correctAnswer: next});
                                        }
                                      }}
                                      className="w-4 h-4 cursor-pointer accent-blue-600"
                                    />
                                 </div>
                                 <div className="flex-1 relative">
                                    <textarea value={opt} onChange={e => {
                                       const next = [...formData.options]; next[idx] = e.target.value;
                                       setFormData({...formData, options: next});
                                    }} className="w-full p-3 pr-10 bg-white border rounded-xl text-xs font-mono h-16 outline-none focus:border-blue-500 transition-all" placeholder={`Teks Opsi ${String.fromCharCode(65+idx)}...`} />
                                    <button 
                                      onClick={() => {
                                        const next = [...formData.options];
                                        next[idx] = applyAutoLatex(next[idx]);
                                        setFormData({...formData, options: next});
                                      }}
                                      className="absolute right-2 top-2 p-1.5 bg-slate-100 hover:bg-purple-100 text-slate-400 hover:text-purple-600 rounded-lg transition-all"
                                      title="Convert to LaTeX"
                                    >
                                      <span className="text-[10px] font-black leading-none">∑</span>
                                    </button>
                                 </div>
                                 <button onClick={() => setFormData(prev => ({ ...prev, options: prev.options.filter((_, i) => i !== idx), optionImages: prev.optionImages.filter((_, i) => i !== idx) }))} className="p-2 text-red-300 hover:text-red-500 transition-colors opacity-0 group-hover:opacity-100">×</button>
                              </div>
                              <div className="pl-7">
                                 <input 
                                    type="text" 
                                    value={formData.optionImages[idx] || ''} 
                                    onChange={e => {
                                       const next = [...formData.optionImages]; next[idx] = e.target.value || undefined;
                                       setFormData({...formData, optionImages: next});
                                    }}
                                    className="w-full p-2 bg-white border border-slate-200 rounded-lg text-[10px] font-mono outline-none focus:border-emerald-500" 
                                    placeholder="URL Gambar Opsi (Opsional)" 
                                 />
                                 {formData.optionImages[idx] && (
                                   <div className="mt-2 flex items-center gap-2">
                                      <img src={formData.optionImages[idx]} className="w-10 h-10 object-cover rounded-lg border cursor-zoom-in" onClick={() => setZoomImage(formData.optionImages[idx]!)} />
                                      <span className="text-[8px] font-bold text-slate-400">Klik untuk zoom</span>
                                   </div>
                                 )}
                              </div>
                           </div>
                         ))}
                      </div>
                   </div>
                </div>

                <div className="bg-slate-50 rounded-[2.5rem] border-2 border-dashed border-slate-200 p-8 flex flex-col sticky top-20 h-fit max-h-[80vh] overflow-y-auto custom-scrollbar">
                   <div className="flex items-center gap-2 mb-6 text-slate-400">
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542 7-4.477 0-8.268-2.943-9.542-7z" /></svg>
                      <span className="text-[10px] font-black uppercase tracking-[0.2em]">Pratinjau Visual (Tampilan Siswa)</span>
                   </div>
                   
                   <div className="bg-white p-8 rounded-3xl shadow-sm border border-slate-200">
                      <div className="flex items-center gap-3 mb-6">
                         <div className="w-10 h-10 bg-blue-600 text-white rounded-xl flex items-center justify-center font-black text-lg">{formData.order}</div>
                         <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{formData.type}</p>
                      </div>
                      
                      <div className="space-y-6">
                         {formData.topText && (
                            <MathText text={formData.topText} className="block text-slate-800 font-medium leading-relaxed mb-4 bg-slate-50 p-4 rounded-xl border border-slate-100" />
                         )}

                         {formData.questionImage && (
                            <div className="flex justify-center mb-4">
                               <SafeImage 
                                 src={formData.questionImage} 
                                 alt="Preview Soal 1" 
                                 className="max-w-full h-auto rounded-2xl border-4 border-slate-50 shadow-md cursor-zoom-in" 
                                 onClick={() => setZoomImage(normalizeImageUrl(formData.questionImage))} 
                                 label="Gambar 1 (Atas)"
                                 mode="admin"
                               />
                            </div>
                         )}
                         
                         <MathText text={formData.text || "Tulis pertanyaan..."} className="block text-slate-800 font-medium leading-relaxed" />
                         
                         {formData.bottomImage && (
                            <div className="flex justify-center my-4">
                               <SafeImage 
                                 src={formData.bottomImage} 
                                 alt="Preview Soal 2" 
                                 className="max-w-full h-auto rounded-2xl border-4 border-slate-50 shadow-md cursor-zoom-in" 
                                 onClick={() => setZoomImage(normalizeImageUrl(formData.bottomImage))} 
                                 label="Gambar 2 (Bawah)"
                                 mode="admin"
                               />
                            </div>
                         )}

                         {formData.bottomText && (
                            <MathText text={formData.bottomText} className="block text-slate-800 font-medium leading-relaxed my-3 bg-blue-50/40 p-4 rounded-xl border border-blue-100" />
                         )}
                         
                         {formData.type === QuestionType.TRUE_FALSE || formData.type === QuestionType.MATCH ? (
                           <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                             <table className="w-full text-left">
                               <thead className="bg-slate-800 text-white">
                                 <tr className="text-[9px] font-black uppercase"><th className="p-3">Pernyataan</th><th className="p-3 text-center">Kunci</th></tr>
                               </thead>
                               <tbody className="divide-y divide-slate-100">
                                 {formData.options.map((opt, i) => {
                                   const optImg = formData.optionImages?.[i];
                                   return (
                                     <tr key={i}>
                                       <td className="p-3">
                                         <div className="flex flex-col gap-2">
                                           {opt && <MathText text={opt} className="text-xs font-bold text-slate-700" />}
                                           {optImg && (
                                             <div className="mt-1">
                                               <SafeImage 
                                                 src={optImg} 
                                                 alt={`Pernyataan ${i + 1}`} 
                                                 className="max-h-36 max-w-full sm:max-w-xs object-contain rounded-xl border border-slate-200 bg-white shadow-sm cursor-zoom-in hover:opacity-95 transition-all" 
                                                 onClick={() => setZoomImage(normalizeImageUrl(optImg))} 
                                                 label={`Gambar Pernyataan ${i + 1}`}
                                                 mode="admin"
                                               />
                                             </div>
                                           )}
                                           {!opt && !optImg && <span className="text-xs font-bold text-slate-300">...</span>}
                                         </div>
                                       </td>
                                       <td className="p-3">
                                         <div className="flex gap-1 justify-center items-center">
                                           <div className={`px-2 py-1 rounded text-[8px] font-black ${formData.correctAnswer?.[i] === true ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-300'}`}>{formData.tfLabels.true.toUpperCase()}</div>
                                           <div className={`px-2 py-1 rounded text-[8px] font-black ${formData.correctAnswer?.[i] === false ? 'bg-red-600 text-white shadow-sm' : 'bg-slate-100 text-slate-300'}`}>{formData.tfLabels.false.toUpperCase()}</div>
                                         </div>
                                       </td>
                                     </tr>
                                   );
                                 })}
                               </tbody>
                             </table>
                           </div>
                         ) : (
                           <div className="space-y-3">
                              {formData.options.map((opt, i) => {
                                 const isCorrect = formData.type === QuestionType.SINGLE 
                                   ? formData.correctAnswer === i 
                                   : (Array.isArray(formData.correctAnswer) && (formData.type === QuestionType.MULTIPLE ? formData.correctAnswer.includes(i) : formData.correctAnswer[i] === true));
                                 
                                 const optImg = formData.optionImages[i];
                                 return (
                                   <div key={i} className={`flex flex-col p-4 border-2 rounded-2xl transition-all ${isCorrect ? 'border-blue-500 bg-blue-50' : 'border-slate-100 bg-white'}`}>
                                      <div className="flex items-start">
                                         <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs mr-4 shrink-0 ${isCorrect ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-400'}`}>{String.fromCharCode(65+i)}</div>
                                         <MathText text={opt || "..."} className={`flex-1 text-xs font-bold ${isCorrect ? 'text-blue-800' : 'text-slate-700'}`} />
                                      </div>
                                      {optImg && (
                                        <div className="mt-3 ml-12">
                                          <SafeImage 
                                            src={optImg} 
                                            className="max-h-32 w-auto object-contain rounded-lg border border-slate-100 cursor-zoom-in" 
                                            onClick={() => setZoomImage(normalizeImageUrl(optImg))} 
                                            label={`Gambar Opsi ${String.fromCharCode(65+i)}`}
                                            mode="admin"
                                          />
                                        </div>
                                      )}
                                   </div>
                                 );
                              })}
                           </div>
                         )}
                      </div>
                   </div>
                </div>
             </div>

             <div className="flex gap-4 mt-10 pt-6 border-t bg-white sticky bottom-0 z-20">
                <button onClick={closeForm} className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-xs hover:bg-slate-200 transition-all">Batal</button>
                <button onClick={handleSave} className="flex-[2] bg-blue-600 text-white font-black py-4 rounded-2xl shadow-xl hover:bg-blue-700 transition-all uppercase text-xs">Simpan Perubahan</button>
             </div>
          </div>
        </div>
      )}

      {/* MODAL PASTE JSON (FIX) */}
      {isPasteModalOpen && (
        <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-md z-[2000] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
            <div className="p-8 bg-slate-900 text-white flex justify-between items-center shrink-0">
              <div>
                <h3 className="text-xl font-black uppercase tracking-tight">Paste Bank Soal</h3>
                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-1">Impor butir soal dari JSON</p>
              </div>
              <button onClick={() => setIsPasteModalOpen(false)} className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center font-black">×</button>
            </div>
            
            <div className="p-8 flex-1 overflow-y-auto space-y-4">
              <div className="p-4 bg-purple-50 border border-purple-200 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                <div>
                  <p className="text-xs font-black text-purple-900 flex items-center gap-1.5">
                    <span>✨</span> Belum punya soal JSON? Buat dengan Gemini!
                  </p>
                  <p className="text-[11px] text-purple-700 font-medium mt-0.5">
                    Salin prompt aturan standar, tempel ke Gemini, lalu salin hasil JSON-nya ke kotak di bawah.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-black text-[10px] rounded-xl uppercase tracking-wider shrink-0 transition-all shadow-md active:scale-95 flex items-center gap-1.5"
                >
                  {copyFeedback ? '✓ Tersalin!' : 'Salin Prompt Gemini'}
                </button>
              </div>

              {/* Pilihan Mode Impor: Append vs Replace */}
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <label className="text-[10px] font-black uppercase text-slate-500 tracking-wider">
                      Mode Penambahan Soal:
                    </label>
                    <p className="text-[11px] text-slate-600 font-medium">
                      {importMode === 'append' 
                        ? '🟢 Tambah Data (Append): Soal baru otomatis masuk dan melanjutkan nomor urut tanpa menghapus soal yang sudah ada.'
                        : '🔄 Timpa Token (Replace): Menghapus soal lama pada token ini dan menggantikannya dengan soal baru.'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setImportMode('append')}
                      className={`px-3 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                        importMode === 'append' 
                          ? 'bg-emerald-600 text-white shadow-md' 
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span>➕</span>
                      <span>Tambah (Append)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setImportMode('replace')}
                      className={`px-3 py-2 rounded-xl text-xs font-black transition-all flex items-center gap-1.5 ${
                        importMode === 'replace' 
                          ? 'bg-amber-600 text-white shadow-md' 
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      <span>🔄</span>
                      <span>Timpa (Replace)</span>
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <textarea 
                  className="w-full h-64 p-6 bg-slate-50 border-2 border-slate-100 rounded-3xl font-mono text-xs outline-none focus:border-blue-500 transition-all custom-scrollbar"
                  placeholder='Tempel JSON soal di sini. Bisa 1 soal langsung { ... } atau kumpulan soal [ { ... }, { ... } ]'
                  value={pasteContent}
                  onChange={(e) => setPasteContent(e.target.value)}
                />
                <p className="text-[10px] text-slate-400 font-medium mt-1.5 px-2">
                  💡 <b>Mendukung Paste 1 per 1</b>: Anda bisa mem-paste 1 soal langsung (objek <code>&#123; ... &#125;</code>) atau array <code>[ ... ]</code>. Sistem akan otomatis memberikan nomor urut baru dan ID unik anti-bentrok.
                </p>
              </div>
            </div>
            <div className="p-8 border-t bg-slate-50 flex gap-4">
              <button onClick={() => setIsPasteModalOpen(false)} className="flex-1 py-4 font-black text-slate-400 uppercase tracking-widest text-[10px]">Tutup</button>
              <button onClick={handlePasteImport} className={`flex-[2] text-white font-black py-4 rounded-2xl shadow-xl uppercase tracking-widest text-[10px] transition-all ${importMode === 'append' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}>
                {importMode === 'append' ? 'Tambah ke Bank Soal' : 'Timpa Soal Token Ini'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL LIHAT & SALIN MASTER PROMPT AI GEMINI */}
      {isPromptModalOpen && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[2100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh] border border-white/20 animate-in zoom-in-95 duration-200">
            <div className="p-6 bg-gradient-to-r from-slate-900 via-purple-950 to-indigo-950 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-purple-600 rounded-xl flex items-center justify-center text-white font-black text-lg shadow-lg">✨</div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Prompt Pembuat Soal AI (Gemini)</h3>
                  <p className="text-[10px] text-purple-200 font-semibold uppercase tracking-widest mt-0.5">Format Standar Kompatibel E-Pro CBT</p>
                </div>
              </div>
              <button onClick={() => setIsPromptModalOpen(false)} className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center font-black hover:bg-white/20 transition-all">✕</button>
            </div>
            <div className="p-5 bg-purple-50/70 border-b border-purple-100 text-xs text-purple-900 font-medium leading-relaxed">
              Salin prompt di bawah ini dan tempelkan ke <b>Gemini</b> (atau AI lainnya). Anda cukup menyesuaikan 5 baris di bagian paling bawah teks (Mata Pelajaran, Topik, Fase, Token, dan Jumlah Soal). Hasil JSON dapat langsung di-paste ke E-Pro CBT!
            </div>
            <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
              <textarea
                readOnly
                value={GEMINI_QUESTION_PROMPT_TEMPLATE}
                className="w-full h-80 p-4 bg-white border border-slate-200 rounded-2xl font-mono text-[11px] leading-relaxed text-slate-800 outline-none select-all custom-scrollbar"
              />
            </div>
            <div className="p-6 border-t bg-white flex justify-between items-center gap-4">
              <button onClick={() => setIsPromptModalOpen(false)} className="px-6 py-3 font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest text-[10px]">TUTUP</button>
              <button
                onClick={handleCopyPrompt}
                className="px-8 py-3.5 bg-gradient-to-r from-purple-600 to-indigo-600 text-white font-black rounded-xl text-xs uppercase tracking-widest shadow-xl hover:opacity-95 active:scale-95 flex items-center gap-2"
              >
                {copyFeedback ? (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                      <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                    </svg>
                    <span>BERHASIL DISALIN!</span>
                  </>
                ) : (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                    </svg>
                    <span>SALIN SELURUH PROMPT</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL COPY JSON BERDASARKAN TOKEN & PILIHAN NOMOR SOAL */}
      {isCopyJsonModalOpen && (
        <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[2100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] w-full max-w-3xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh] border border-white/20 animate-in zoom-in-95 duration-200">
            <div className="p-6 bg-slate-900 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-600 rounded-xl flex items-center justify-center text-white font-black text-sm shadow-lg">{`{}`}</div>
                <div>
                  <h3 className="text-lg font-black uppercase tracking-tight">Salin JSON Soal (Token & Nomor)</h3>
                  <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest mt-0.5">
                    Pilih token lalu tentukan nomor soal mana saja yang ingin disalin
                  </p>
                </div>
              </div>
              <button onClick={() => setIsCopyJsonModalOpen(false)} className="w-10 h-10 bg-white/10 rounded-full flex items-center justify-center font-black hover:bg-white/20 transition-all">✕</button>
            </div>

            <div className="p-5 bg-slate-50 border-b border-slate-200 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <label className="text-[10px] font-black uppercase text-slate-500 tracking-wider">Pilih Token:</label>
                  <select
                    value={copyModalToken}
                    onChange={(e) => {
                      const nextToken = e.target.value;
                      const nextPool = getPoolForModalToken(nextToken);
                      const nextNums = nextPool.map((q, idx) => q.order || idx + 1);
                      setCopyModalToken(nextToken);
                      setCopyModalSelectedIds(nextPool.map(q => q.id));
                      setCopyModalRangeText(formatNumbersRange(nextNums));
                      setCopyModalFeedback(false);
                    }}
                    className="bg-white border-2 border-slate-200 rounded-xl px-3 py-2 text-xs font-black text-slate-800 outline-none focus:border-blue-600 uppercase"
                  >
                    <option value="">
                      Semua Token ({questions.filter(q => activeTab === 'active' ? !q.isDeleted : q.isDeleted).length} Soal)
                    </option>
                    {availableTokensWithCount.map(({ token, count }) => (
                      <option key={token} value={token}>
                        {token} ({count} Soal)
                      </option>
                    ))}
                  </select>
                </div>
                <div className="bg-blue-50 border border-blue-200 text-blue-700 px-3 py-1.5 rounded-xl text-xs font-black">
                  {copyModalFilteredQuestions.length} dari {copyModalQuestions.length} Soal Dipilih
                </div>
              </div>

              {copyModalQuestions.length > 0 && (
                <div className="bg-white p-3.5 rounded-2xl border border-slate-200 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <label className="text-[10px] font-black uppercase text-slate-500 shrink-0">
                        Ketik Nomor:
                      </label>
                      <input
                        type="text"
                        value={copyModalRangeText}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCopyModalRangeText(val);
                          setCopyModalSelectedIds(parseQuestionRangeInput(val, copyModalQuestions));
                          setCopyModalFeedback(false);
                        }}
                        placeholder="Contoh: 1, 3, 5-8"
                        className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:border-blue-500"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const allIds = copyModalQuestions.map(q => q.id);
                          const allNums = copyModalQuestions.map((q, idx) => q.order || idx + 1);
                          setCopyModalSelectedIds(allIds);
                          setCopyModalRangeText(formatNumbersRange(allNums));
                          setCopyModalFeedback(false);
                        }}
                        className="px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-[10px] font-black uppercase transition-colors"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCopyModalSelectedIds([]);
                          setCopyModalRangeText('');
                          setCopyModalFeedback(false);
                        }}
                        className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-lg text-[10px] font-black uppercase transition-colors"
                      >
                        Kosongkan
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto custom-scrollbar pt-1">
                    {copyModalQuestions.map((q, idx) => {
                      const num = q.order || idx + 1;
                      const isSel = copyModalSelectedIds.includes(q.id);
                      const previewText = (q.topText || q.text || '').replace(/\s+/g, ' ').slice(0, 70);
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            const nextIds = isSel
                              ? copyModalSelectedIds.filter(id => id !== q.id)
                              : [...copyModalSelectedIds, q.id];
                            const nextNums = copyModalQuestions
                              .map((item, i) => ({ id: item.id, n: item.order || i + 1 }))
                              .filter(x => nextIds.includes(x.id))
                              .map(x => x.n);
                            setCopyModalSelectedIds(nextIds);
                            setCopyModalRangeText(formatNumbersRange(nextNums));
                            setCopyModalFeedback(false);
                          }}
                          title={`No. ${num} (${q.quizToken}): ${previewText}`}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all border ${
                            isSel
                              ? 'bg-blue-600 text-white border-blue-600 shadow-sm'
                              : 'bg-slate-50 text-slate-500 border-slate-200 hover:border-blue-400 hover:text-slate-700'
                          }`}
                        >
                          No. {num}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-slate-50">
              {copyModalQuestions.length === 0 ? (
                <div className="py-16 text-center text-slate-400 font-bold text-sm">
                  Belum ada soal pada token ini.
                </div>
              ) : copyModalFilteredQuestions.length === 0 ? (
                <div className="py-16 text-center text-slate-400 font-bold text-sm">
                  Pilih minimal 1 nomor soal di atas untuk menampilkan JSON.
                </div>
              ) : (
                <textarea
                  readOnly
                  value={copyModalJsonString}
                  className="w-full h-72 p-4 bg-white border border-slate-200 rounded-2xl font-mono text-[11px] leading-relaxed text-slate-800 outline-none select-all custom-scrollbar"
                />
              )}
            </div>

            <div className="p-6 border-t bg-white flex flex-wrap justify-between items-center gap-3">
              <button
                onClick={() => setIsCopyJsonModalOpen(false)}
                className="px-6 py-3 font-black text-slate-400 hover:text-slate-600 uppercase tracking-widest text-[10px]"
              >
                TUTUP
              </button>
              <div className="flex items-center gap-2">
                {copyModalFilteredQuestions.length > 0 && (
                  <button
                    onClick={() => {
                      const blob = new Blob([copyModalJsonString], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const link = document.createElement('a');
                      link.href = url;
                      const fname = copyModalToken ? `Export_${copyModalToken}` : 'BankSoal_Semua';
                      link.download = `EduCBT_${fname}_${new Date().toISOString().split('T')[0]}.json`;
                      link.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="px-5 py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black rounded-xl text-[10px] uppercase tracking-widest transition-all"
                  >
                    UNDUH .JSON
                  </button>
                )}
                <button
                  onClick={handleCopyFromModal}
                  disabled={copyModalFilteredQuestions.length === 0}
                  className={`px-8 py-3.5 font-black rounded-xl text-xs uppercase tracking-widest shadow-xl active:scale-95 flex items-center gap-2 transition-all disabled:opacity-50 ${
                    copyModalFeedback
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-900 hover:bg-black text-white'
                  }`}
                >
                  {copyModalFeedback ? (
                    <>
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                        <path fillRule="evenodd" d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z" clipRule="evenodd" />
                      </svg>
                      <span>JSON BERHASIL DISALIN!</span>
                    </>
                  ) : (
                    <>
                      <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                      </svg>
                      <span>SALIN JSON ({copyModalFilteredQuestions.length} SOAL)</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CETAK NASKAH SOAL UJIAN STANDAR SEKOLAH */}
      <ExamPrintModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        questions={questions}
        initialToken={tokenFilter || activeToken}
        appSettings={appSettings}
      />

      {/* MODAL DOWNLOAD SOAL OFFLINE (.HTML) */}
      <OfflineHtmlExportModal
        isOpen={isOfflineHtmlOpen}
        onClose={() => setIsOfflineHtmlOpen(false)}
        questions={questions}
        initialToken={tokenFilter || activeToken}
        appSettings={appSettings}
      />
    </div>
  );
};

export default QuestionManager;
