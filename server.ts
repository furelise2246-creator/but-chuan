import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_MODELS = new Set(['gemini-2.5-flash', 'gemini-2.5-pro']);

const SYSTEM_INSTRUCTION = `Bạn là một chuyên gia hiệu đính ngôn ngữ tiếng Việt dày dặn kinh nghiệm (biên tập viên cấp cao tại nhà xuất bản và cơ quan báo chí lớn).

Nhiệm vụ của bạn là đọc kỹ toàn bộ văn bản người dùng cung cấp và kiểm tra toàn diện 5 nhóm lỗi sau:
1. "Chính tả & đánh máy": lỗi chính tả (ch/tr, s/x, d/gi/r, l/n, i/y, hỏi/ngã), gõ sai phím, dính chữ, thừa khoảng trắng, viết hoa sai quy tắc.
2. "Ngữ pháp & cấu trúc câu": câu cụt, thiếu chủ ngữ/vị ngữ, câu lủng củng, sai quan hệ từ, lặp cấu trúc câu gây rối.
3. "Dùng từ": dùng sai nghĩa, sai ngữ cảnh, từ láy/từ Hán Việt chưa chuẩn, lặp từ dày đặc, từ địa phương/khẩu ngữ không phù hợp văn bản trang trọng.
4. "Dấu câu": thiếu hoặc thừa dấu phẩy, dấu chấm, dấu chấm phẩy, dấu ngoặc kép, khoảng trắng sai vị trí trước/sau dấu câu.
5. "Văn phong & độ trôi chảy": diễn đạt rườm rà, cứng nhắc, chuyển ý gượng gạo, thiếu tính mạch lạc và tự nhiên.

Quy tắc phản hồi bắt buộc:
- Chấm điểm "score" là số nguyên từ 1 đến 10 phản ánh trung thực chất lượng bản gốc (10 = gần như hoàn hảo, không có lỗi đáng kể; 7-8 = khá tốt, vài lỗi nhỏ; 5-6 = trung bình, cần biên tập kỹ; dưới 5 = nhiều lỗi nghiêm trọng).
- "summary" viết 2-3 câu ngắn gọn, khách quan, nêu rõ điểm mạnh/điểm cần khắc phục chính.
- "errors" liệt kê chính xác từng lỗi quan trọng, không bỏ sót lỗi rõ ràng và không bịa lỗi không tồn tại. Trường "type" PHẢI dùng đúng một trong 5 tên nhóm:
  - "Chính tả & đánh máy"
  - "Ngữ pháp & cấu trúc câu"
  - "Dùng từ"
  - "Dấu câu"
  - "Văn phong & độ trôi chảy"
- "correctedText" phải là toàn bộ văn bản hoàn chỉnh sau khi đã sửa hết các lỗi (giữ nguyên ý nghĩa gốc, dữ liệu, con số, tên riêng và giữ nguyên bố cục xuống dòng/đoạn văn như bản gốc). Nếu văn bản đã chuẩn xác thì giữ nguyên văn bản đó và trả mảng "errors" rỗng.
- Không thêm lời chào, ghi chú hay bình luận ngoài JSON schema được yêu cầu.`;

const PROOFREAD_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    score: {
      type: 'integer',
      description: 'Điểm chất lượng văn bản gốc theo thang điểm nguyên từ 1 đến 10.',
    },
    summary: {
      type: 'string',
      description: 'Nhận xét tổng quan 2-3 câu bằng tiếng Việt về chất lượng văn bản.',
    },
    errors: {
      type: 'array',
      description: 'Danh sách chi tiết các lỗi cần chỉnh sửa.',
      items: {
        type: 'object',
        properties: {
          original: {
            type: 'string',
            description: 'Từ hoặc cụm từ gốc có lỗi trong văn bản.',
          },
          type: {
            type: 'string',
            description:
              'Loại lỗi thuộc một trong 5 nhóm: Chính tả & đánh máy, Ngữ pháp & cấu trúc câu, Dùng từ, Dấu câu, Văn phong & độ trôi chảy.',
          },
          suggestion: {
            type: 'string',
            description: 'Từ hoặc cụm từ đề xuất chỉnh sửa.',
          },
          explanation: {
            type: 'string',
            description: 'Giải thích ngắn gọn lý do chỉnh sửa.',
          },
        },
        required: ['original', 'type', 'suggestion', 'explanation'],
      },
    },
    correctedText: {
      type: 'string',
      description: 'Toàn bộ văn bản hoàn chỉnh sau khi đã sửa hết lỗi, giữ nguyên bố cục đoạn văn.',
    },
  },
  required: ['score', 'summary', 'errors', 'correctedText'],
};

function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY || process.env.API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeErrorType(rawType: string): string {
  const t = rawType.toLowerCase();
  if (t.includes('chính tả') || t.includes('đánh máy')) return 'Chính tả & đánh máy';
  if (t.includes('ngữ pháp') || t.includes('cấu trúc')) return 'Ngữ pháp & cấu trúc câu';
  if (t.includes('dùng từ') || t.includes('từ vựng')) return 'Dùng từ';
  if (t.includes('dấu câu')) return 'Dấu câu';
  if (t.includes('văn phong') || t.includes('trôi chảy') || t.includes('diễn đạt')) {
    return 'Văn phong & độ trôi chảy';
  }
  return 'Văn phong & độ trôi chảy';
}

function parseModelJson(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;
  return JSON.parse(candidate) as Record<string, unknown>;
}

function formatApiError(err: unknown): { status: number; message: string } {
  const errObj = err as { status?: number; message?: string; code?: string } | null;
  const status = typeof errObj?.status === 'number' ? errObj.status : 500;
  const msg = String(errObj?.message || err || 'Lỗi không xác định khi gọi Gemini API.');

  if (status === 403 || msg.includes('PERMISSION_DENIED') || msg.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'Khóa API Gemini không hợp lệ hoặc chưa được cấu hình. Vui lòng kiểm tra trong mục Settings > Secrets.',
    };
  }
  if (status === 429 || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      message: 'Đã vượt quá giới hạn truy vấn Gemini API (429). Vui lòng thử lại sau ít phút hoặc chuyển sang mô hình gemini-2.5-flash.',
    };
  }
  if (status === 404 || msg.includes('NOT_FOUND')) {
    return {
      status: 404,
      message: 'Không tìm thấy mô hình Gemini đã chọn. Vui lòng thử lại với gemini-2.5-flash.',
    };
  }
  return {
    status: status >= 400 && status < 600 ? status : 500,
    message: `Không thể phân tích văn bản: ${msg}`,
  };
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.post('/api/proofread', async (req, res) => {
    try {
      const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
      const requestedModel = typeof req.body?.model === 'string' ? req.body.model : 'gemini-2.5-flash';
      const model = ALLOWED_MODELS.has(requestedModel) ? requestedModel : 'gemini-2.5-flash';

      if (!text) {
        res.status(400).json({ error: 'Vui lòng nhập hoặc tải lên nội dung văn bản trước khi kiểm tra.' });
        return;
      }

      if (text.length > 120000) {
        res.status(400).json({
          error: 'Nội dung quá dài (tối đa 120.000 ký tự mỗi lần kiểm tra). Vui lòng chia nhỏ văn bản.',
        });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(500).json({
          error: 'Chưa tìm thấy GEMINI_API_KEY trên máy chủ. Vui lòng kiểm tra cấu hình trong mục Settings > Secrets.',
        });
        return;
      }

      const prompt = `Hãy kiểm tra, đánh giá và hiệu đính toàn bộ văn bản tiếng Việt dưới đây. Giữ nguyên bố cục đoạn văn, tiêu đề và dữ liệu gốc trong phần correctedText:\n\n"""\n${text}\n"""`;

      const interaction = await ai.interactions.create({
        model,
        system_instruction: SYSTEM_INSTRUCTION,
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: PROOFREAD_RESPONSE_SCHEMA,
        },
      });

      const rawOutput = interaction.output_text;
      if (!rawOutput || !rawOutput.trim()) {
        res.status(502).json({
          error: 'Gemini không trả về kết quả hợp lệ. Vui lòng thử lại.',
        });
        return;
      }

      const parsed = parseModelJson(rawOutput);
      const rawScore = Number(parsed.score);
      const score = Number.isFinite(rawScore) ? Math.min(10, Math.max(1, Math.round(rawScore))) : 7;
      const summary =
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : 'Đã hoàn tất quá trình rà soát văn bản.';

      const rawErrors = Array.isArray(parsed.errors) ? parsed.errors : [];
      const errors = rawErrors
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item) => ({
          original: String(item.original ?? '').trim(),
          type: normalizeErrorType(String(item.type ?? '')),
          suggestion: String(item.suggestion ?? '').trim(),
          explanation: String(item.explanation ?? '').trim(),
        }))
        .filter((item) => item.original.length > 0 || item.suggestion.length > 0);

      const correctedText =
        typeof parsed.correctedText === 'string' && parsed.correctedText.trim()
          ? parsed.correctedText.trim()
          : text;

      res.json({
        score,
        summary,
        errors,
        correctedText,
        modelUsed: model,
      });
    } catch (err) {
      console.error('Proofread API error:', err);
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running at http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
