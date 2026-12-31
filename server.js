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

// Hàm tạo MCP Server MỚI cho mỗi request
function buildServer() {
  const server = new McpServer({
    name: 'blsoft-exam-mcp',
    version: '1.0.0',
  });

  // ===== TOOL: Thêm câu hỏi =====
  server.tool(
    'create_question',
    'Thêm một câu hỏi mới vào ngân hàng',
    {
      content: z.string().describe('Nội dung câu hỏi'),
      type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'essay']),
      exam_name: z.string().optional(),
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
      return { content: [{ type: 'text', text: `Đã thêm câu hỏi: ${JSON.stringify(data.question)}` }] };
    }
  );

  // ===== TOOL: Sửa câu hỏi =====
  server.tool(
    'update_question',
    'Sửa một câu hỏi đã có theo ID',
    {
      id: z.string(),
      content: z.string().optional(),
      type: z.enum(['single_choice', 'multiple_choice', 'true_false', 'essay']).optional(),
      exam_name: z.string().optional(),
      options: z.array(z.object({ label: z.string(), text: z.string() })).optional(),
      correct_answer: z.any().optional(),
    },
    async ({ id, ...rest }) => {
      const data = await callWebApi('/api/ai/questions', 'PUT', { id, ...rest });
      return { content: [{ type: 'text', text: `Đã sửa câu hỏi: ${JSON.stringify(data.question)}` }] };
    }
  );

  // ===== TOOL: Xóa câu hỏi =====
  server.tool(
    'delete_question',
    'Xóa một câu hỏi theo ID',
    { id: z.string() },
    async ({ id }) => {
      await callWebApi(`/api/ai/questions?id=${encodeURIComponent(id)}`, 'DELETE');
      return { content: [{ type: 'text', text: `Đã xóa câu hỏi ID ${id}` }] };
    }
  );

  // ===== TOOL: Thêm người dùng =====
  server.tool(
    'create_user',
    'Thêm người dùng mới',
    {
      full_name: z.string(),
      email: z.string().email().optional(),
      role: z.enum(['student', 'teacher', 'admin']).default('student'),
      password: z.string().default('123456'),
    },
    async ({ full_name, email, role, password }) => {
      const data = await callWebApi('/api/ai/users', 'POST', { full_name, email, role, password });
      return { content: [{ type: 'text', text: `Đã thêm người dùng: ${JSON.stringify(data.user)}` }] };
    }
  );

  // ===== TOOL: Sửa người dùng =====
  server.tool(
    'update_user',
    'Sửa thông tin người dùng theo ID',
    {
      id: z.string(),
      full_name: z.string().optional(),
      email: z.string().email().optional(),
      role: z.enum(['student', 'teacher', 'admin']).optional(),
      password: z.string().optional(),
      class_name: z.string().optional(),
    },
    async ({ id, ...rest }) => {
      const data = await callWebApi('/api/ai/users', 'PUT', { id, ...rest });
      return { content: [{ type: 'text', text: `Đã sửa người dùng: ${JSON.stringify(data.user)}` }] };
    }
  );

  // ===== TOOL: Xóa người dùng =====
  server.tool(
    'delete_user',
    'Xóa người dùng theo ID',
    { id: z.string() },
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

// Endpoint GET /mcp: Trả về 405 chuẩn MCP (quan trọng để Claude nhận diện)
app.get('/mcp', (req, res) => {
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

// Endpoint DELETE /mcp: Cũng trả về 405 (stateless không hỗ trợ kết thúc session)
app.delete('/mcp', (req, res) => {
  res.status(405).set('Allow', 'POST').json({
    jsonrpc: '2.0',
    error: { code: -32000, message: 'Method not allowed.' },
    id: null,
  });
});

// Health check
app.get('/health', (req, res) => res.send('OK'));

// Lắng nghe trên 0.0.0.0 để Render có thể truy cập
app.listen(PORT, '0.0.0.0', () => {
  console.log(`MCP server đang chạy tại cổng ${PORT}`);
});