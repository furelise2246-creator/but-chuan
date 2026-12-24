import { useState } from 'react';
import { CheckCircle2, AlertCircle, X } from 'lucide-react';
import { InputPanel } from './components/InputPanel';
import { ResultPanel } from './components/ResultPanel';
import type {
  ExportFormat,
  ExtractedDocument,
  GeminiModelOption,
  ProofreadResult,
} from './types/proofread';
import { extractDocumentText } from './utils/fileParsers';
import {
  exportToDocx,
  exportToPdf,
  exportToPptx,
  exportToXlsx,
} from './utils/fileExporters';
import { SAMPLE_VIETNAMESE_TEXT } from './utils/sampleText';

interface ToastState {
  type: 'success' | 'error';
  message: string;
}

export default function App() {
  const [text, setText] = useState('');
  const [documentInfo, setDocumentInfo] = useState<ExtractedDocument | null>(null);
  const [selectedModel, setSelectedModel] = useState<GeminiModelOption>('gemini-2.5-flash');

  const [isParsingFile, setIsParsingFile] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [result, setResult] = useState<ProofreadResult | null>(null);
  const [analyzedSourceText, setAnalyzedSourceText] = useState('');

  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const showToast = (next: ToastState) => {
    setToast(next);
    window.setTimeout(() => {
      setToast((curr) => (curr === next ? null : curr));
    }, 3500);
  };

  const handleFileSelect = async (file: File) => {
    setFileError(null);
    setIsParsingFile(true);
    try {
      const extracted = await extractDocumentText(file);
      setDocumentInfo(extracted);
      setText(extracted.text);
      setAnalysisError(null);
      showToast({
        type: 'success',
        message: `Đã trích xuất nội dung từ "${extracted.fileName}".`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Không thể đọc tệp tin đã chọn.';
      setFileError(msg);
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleClearDocument = () => {
    setDocumentInfo(null);
    setFileError(null);
  };

  const handleLoadSample = () => {
    setDocumentInfo(null);
    setFileError(null);
    setAnalysisError(null);
    setText(SAMPLE_VIETNAMESE_TEXT);
  };

  const handleClearAll = () => {
    setText('');
    setDocumentInfo(null);
    setFileError(null);
    setAnalysisError(null);
    setResult(null);
    setAnalyzedSourceText('');
  };

  const runProofread = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      setFileError('Vui lòng nhập nội dung hoặc tải tệp lên trước khi kiểm tra.');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError(null);
    setFileError(null);

    try {
      const response = await fetch('/api/proofread', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          model: selectedModel,
        }),
      });

      const payload = (await response.json()) as ProofreadResult & { error?: string };

      if (!response.ok) {
        throw new Error(
          payload?.error || `Yêu cầu thất bại với mã lỗi ${response.status}.`,
        );
      }

      setResult(payload);
      setAnalyzedSourceText(trimmed);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Không thể kết nối tới máy chủ để phân tích văn bản.';
      setAnalysisError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!result || exportingFormat) return;
    setExportingFormat(format);
    const meta = { sourceName: documentInfo?.fileName };

    try {
      switch (format) {
        case 'docx':
          await exportToDocx(result, meta);
          break;
        case 'xlsx':
          await exportToXlsx(result, meta);
          break;
        case 'pptx':
          await exportToPptx(result, meta);
          break;
        case 'pdf':
          await exportToPdf(result, meta);
          break;
      }

      const formatName: Record<ExportFormat, string> = {
        docx: 'Word (.docx)',
        xlsx: 'Excel (.xlsx)',
        pptx: 'PowerPoint (.pptx)',
        pdf: 'PDF (.pdf)',
      };
      showToast({
        type: 'success',
        message: `Đã xuất báo cáo ${formatName[format]} thành công.`,
      });
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Có lỗi xảy ra khi tạo tệp tải xuống.';
      showToast({
        type: 'error',
        message: `Không thể xuất tệp: ${msg}`,
      });
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F9FB] text-[#111827]">
      {/* Top Bar Contract: single row, 3 zones */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E2E8F0]">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a
            href="#top"
            className="font-serif text-xl font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            Bút Chuẩn
          </a>

          <nav
            aria-label="Điều hướng chính"
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[#475569]"
          >
            <a
              href="#input-section"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Nhập văn bản
            </a>
            <a
              href="#result-section"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Kết quả &amp; Xuất tệp
            </a>
            <a
              href="#guide-section"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Hướng dẫn
            </a>
          </nav>

          <button
            type="button"
            onClick={handleLoadSample}
            disabled={isAnalyzing || isParsingFile}
            className="rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#1E293B] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            Thử văn bản mẫu
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main id="top" className="flex-1 mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8 py-7 sm:py-9">
        <div className="mb-7 max-w-2xl">
          <h1 className="font-serif text-[clamp(1.65rem,2.6vw,2.25rem)] font-bold leading-tight tracking-tight text-[#0F172A] text-balance">
            Kiểm tra lỗi và hiệu đính văn bản tiếng Việt
          </h1>
          <p className="mt-2 text-[15px] leading-relaxed text-[#475569]">
            Trích xuất trực tiếp từ Word, Excel, PowerPoint hoặc PDF trên trình duyệt, phân tích 5 nhóm lỗi bằng Gemini và xuất báo cáo chuẩn dấu tiếng Việt.
          </p>
        </div>

        {/* Two-column workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 flex flex-col">
            <InputPanel
              text={text}
              onTextChange={setText}
              documentInfo={documentInfo}
              onFileSelect={handleFileSelect}
              onClearDocument={handleClearDocument}
              onLoadSample={handleLoadSample}
              onClearAll={handleClearAll}
              onSubmit={runProofread}
              selectedModel={selectedModel}
              onModelChange={setSelectedModel}
              isParsingFile={isParsingFile}
              isAnalyzing={isAnalyzing}
              fileError={fileError}
              onDismissFileError={() => setFileError(null)}
            />
          </div>

          <div className="lg:col-span-7 flex flex-col min-w-0">
            <ResultPanel
              result={result}
              originalText={analyzedSourceText || text}
              isAnalyzing={isAnalyzing}
              analysisError={analysisError}
              onRetry={runProofread}
              exportingFormat={exportingFormat}
              onExport={handleExport}
            />
          </div>
        </div>

        {/* Compact Reference Guide */}
        <section
          id="guide-section"
          className="mt-12 pt-8 border-t border-[#E2E8F0] grid grid-cols-1 md:grid-cols-3 gap-8"
        >
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              01. Định dạng đầu vào hỗ trợ
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#475569]">
              Đọc trực tiếp trên trình duyệt: Word (.docx), bảng tính Excel (.xlsx, .xls) qua tất cả sheet, bản trình chiếu PowerPoint (.pptx) từ nội dung slide và PDF (.pdf) có lớp văn bản.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              02. Tiêu chuẩn hiệu đính 5 nhóm lỗi
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#475569]">
              Phân tích có cấu trúc JSON chặt chẽ bao phủ chính tả &amp; đánh máy, ngữ pháp &amp; cấu trúc câu, dùng từ, dấu câu và văn phong. Giữ nguyên bố cục đoạn văn và số liệu gốc.
            </p>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-[#0F172A]">
              03. Xuất báo cáo đa định dạng
            </h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[#475569]">
              Tải về Word (.docx) có bảng biểu định dạng rõ ràng, Excel (.xlsx) gồm 2 sheet tách biệt, PowerPoint (.pptx) chia slide mạch lạc, hoặc PDF (.pdf) giữ trọn font chữ tiếng Việt có dấu.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E2E8F0] bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-4 text-xs text-[#64748B]">
          <span>Bút Chuẩn · Công cụ kiểm tra &amp; hiệu đính văn bản tiếng Việt</span>
          <span>Xử lý tệp trực tiếp trên trình duyệt</span>
        </div>
      </footer>

      {/* Notification Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-lg border px-4 py-3 text-[13px] font-medium shadow-lg max-w-sm ${
            toast.type === 'success'
              ? 'bg-white border-[#BBF7D0] text-[#14532D]'
              : 'bg-white border-[#FECACA] text-[#7F1D1D]'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-[#DC2626] shrink-0" />
          )}
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Đóng thông báo"
            className="text-[#64748B] hover:text-[#0F172A] shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
