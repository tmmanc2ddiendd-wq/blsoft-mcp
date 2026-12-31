import express from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';

const WEB_BASE_URL = 'https://thcsdiendien.onrender.com'; // Domain web của bạn
const AI_API_KEY = process.env.AI_API_KEY;
const PORT = process.env.PORT || 8080;

// Hàm gọi API của web hiện tại
async function callWebApi(path, method = 'GET', body = null) {
  const res = await fetch(`${WEB_BASE_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': AI_API_KEY,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

// Hàm tạo MCP Server MỚI cho mỗi request (chuẩn stateless)
function buildServer() {
  const server = new McpServer({
    name: 'blsoft-exam-mcp',
    version: '1.0.0',
  });

  // =========================================================================
  // 1. CÂU HỎI (QUESTIONS)
  // =========================================================================

  // Lấy danh sách câu hỏi
  server.tool(
    'list_questions',
    'Lấy danh sách câu hỏi trong ngân hàng (có thể lọc theo kỳ thi hoặc từ khóa nội dung)',
    {
      exam_name: z.string().optional().describe('Lọc theo tên kỳ thi / bài kiểm tra (tùy chọn)'),
      keyword: z.string().optional().describe('Tìm theo từ khóa trong nội dung câu hỏi (tùy chọn)'),
    },
    async ({ exam_name, keyword }) => {
      const query = exam_name ? `?exam_name=${encodeURIComponent(exam_name)}` : '';
      const data = await callWebApi(`/api/ai/questions${query}`, 'GET');
      let list = data.questions || [];

      if (keyword) {
        const kw = keyword.toLowerCase();
        list = list.filter((q) => (q.content || '').toLowerCase().includes(kw));
      }

      const summary = list.map((q) => ({
        id: q.id,
        exam_name: q.exam_name || 'Kỳ thi chung',
        type: q.type,
        content: q.content,
        options: q.options,
        correct_answer: q.correct_answer,
      }));

      return {
        content: [
          {
            type: 'text',
            text: `Tìm thấy ${summary.length} câu hỏi:\n${JSON.stringify(summary, null, 2)}`,
          },
        ],
      };
    }
  );

  // Thêm câu hỏi mới
  server.tool(
    'create_question',
    'Thêm một câu hỏi mới vào ngân hàng (trắc nghiệm 1 đáp án, nhiều đáp án, đúng/sai, tự luận)',
    {
      content: z.string().describe('Nội dung câu hỏi'),
      type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'essay']),
      exam_name: z.string().optional().describe('Tên kỳ thi / bài kiểm tra'),
      options: z.array(z.object({ label: z.string(), text: z.string() })).optional(),
      correct_answer: z.any().optional(),
    },
    async ({ content, type, exam_name, options, correct_answer }) => {
      const data = await callWebApi('/api/ai/questions', 'POST', {
        content,
        type,
        exam_name,
        options,
        correct_answer,
      });
      return {
        content: [{ type: 'text', text: `Đã thêm câu hỏi: ${JSON.stringify(data.question)}` }],
      };
    }
  );

  // Sửa câu hỏi
  server.tool(
    'update_question',
    'Sửa một câu hỏi đã có theo ID',
    {
      id: z.string().describe('ID câu hỏi cần sửa'),
      content: z.string().optional(),
      type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'essay']).optional(),
      exam_name: z.string().optional(),
      options: z.array(z.object({ label: z.string(), text: z.string() })).optional(),
      correct_answer: z.any().optional(),
    },
    async ({ id, ...rest }) => {
      const data = await callWebApi('/api/ai/questions', 'PUT', { id, ...rest });
      return {
        content: [{ type: 'text', text: `Đã sửa câu hỏi: ${JSON.stringify(data.question)}` }],
      };
    }
  );

  // Xóa câu hỏi
  server.tool(
    'delete_question',
    'Xóa một câu hỏi theo ID',
    { id: z.string().describe('ID câu hỏi cần xóa') },
    async ({ id }) => {
      await callWebApi(`/api/ai/questions?id=${encodeURIComponent(id)}`, 'DELETE');
      return { content: [{ type: 'text', text: `Đã xóa câu hỏi ID ${id}` }] };
    }
  );

  // =========================================================================
  // 2. NGƯỜI DÙNG (USERS)
  // =========================================================================

  // Lấy danh sách người dùng
  server.tool(
    'list_users',
    'Lấy danh sách người dùng (có thể lọc theo vai trò, lớp, hoặc từ khóa tên/email)',
    {
      role: z.enum(['student', 'teacher', 'admin']).optional().describe('Lọc theo vai trò (tùy chọn)'),
      class_name: z.string().optional().describe('Lọc theo lớp/nhóm (dành cho học sinh, tùy chọn)'),
      keyword: z.string().optional().describe('Tìm theo tên hoặc email (tùy chọn)'),
    },
    async ({ role, class_name, keyword }) => {
      const data = await callWebApi('/api/ai/users', 'GET');
      let list = data.users || [];

      if (role) {
        list = list.filter((u) => u.role === role);
      }
      if (class_name) {
        const cls = class_name.trim().toLowerCase();
        list = list.filter((u) => (u.class_name || '').trim().toLowerCase() === cls);
      }
      if (keyword) {
        const kw = keyword.toLowerCase();
        list = list.filter(
          (u) =>
            (u.full_name || '').toLowerCase().includes(kw) ||
            (u.email || '').toLowerCase().includes(kw)
        );
      }

      const summary = list.map((u) => ({
        id: u.id,
        full_name: u.full_name,
        email: u.email,
        role: u.role,
        class_name: u.class_name,
      }));

      return {
        content: [
          {
            type: 'text',
            text: `Tìm thấy ${summary.length} người dùng:\n${JSON.stringify(summary, null, 2)}`,
          },
        ],
      };
    }
  );

  // Thêm người dùng
  server.tool(
    'create_user',
    'Thêm người dùng mới (học sinh, giáo viên, admin)',
    {
      full_name: z.string().describe('Họ và tên'),
      email: z.string().email().optional().describe('Email đăng nhập (tùy chọn)'),
      role: z.enum(['student', 'teacher', 'admin']).default('student'),
      password: z.string().default('123456'),
      class_name: z.string().optional().describe('Lớp/nhóm (ví dụ 10A1, dành cho học sinh)'),
    },
    async ({ full_name, email, role, password, class_name }) => {
      const data = await callWebApi('/api/ai/users', 'POST', {
        full_name,
        email,
        role,
        password,
        class_name,
      });
      return {
        content: [{ type: 'text', text: `Đã thêm người dùng: ${JSON.stringify(data.user)}` }],
      };
    }
  );

  // Sửa người dùng
  server.tool(
    'update_user',
    'Sửa thông tin người dùng theo ID',
    {
      id: z.string().describe('ID người dùng cần sửa'),
      full_name: z.string().optional(),
      email: z.string().email().optional(),
      role: z.enum(['student', 'teacher', 'admin']).optional(),
      password: z.string().optional(),
      class_name: z.string().optional(),
    },
    async ({ id, ...rest }) => {
      const data = await callWebApi('/api/ai/users', 'PUT', { id, ...rest });
      return {
        content: [{ type: 'text', text: `Đã sửa người dùng: ${JSON.stringify(data.user)}` }],
      };
    }
  );

  // Xóa người dùng
  server.tool(
    'delete_user',
    'Xóa người dùng theo ID',
    { id: z.string().describe('ID người dùng cần xóa') },
    async ({ id }) => {
      await callWebApi(`/api/ai/users?id=${encodeURIComponent(id)}`, 'DELETE');
      return { content: [{ type: 'text', text: `Đã xóa người dùng ID ${id}` }] };
    }
  );

  return server;
}

// ===== KHỞI ĐỘNG HTTP SERVER =====
const app = express();
app.use(express.json());

// Endpoint POST: Xử lý mọi message MCP
app.post('/mcp', async (req, res) => {
  try {
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // Chế độ stateless
    });

    res.on('close', () => {
      transport.close();
      server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('Lỗi xử lý MCP request:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal Server Error' });
    }
  }
});

// Endpoint GET /mcp: Trả về 405 chuẩn MCP
app.get('/mcp', (req, res) => {
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

// Endpoint DELETE /mcp: Trả về 405 (stateless)
app.delete('/mcp', (req, res) => {
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

// Health check
app.get('/health', (req, res) => res.send('OK'));

// Lắng nghe trên 0.0.0.0 để Render truy cập được
app.listen(PORT, '0.0.0.0', () => {
  console.log(`MCP server đang chạy tại cổng ${PORT}`);
});