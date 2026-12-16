import express from 'express';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  deletes: [] as Array<Record<string, string>>,
  apiKey: null as string | null,
  generateError: null as Error | null,
  insertError: null as { message: string } | null,
  assistantInsertError: null as { message: string } | null,
  messageReads: 0,
}));

vi.mock('../middleware/auth', () => ({
  default: (req: express.Request, _res: express.Response, next: express.NextFunction) => {
    (req as express.Request & { user: { id: string; email: string; aud: string; role: string } }).user =
      {
        id: 'user-1',
        email: 'user@example.com',
        aud: 'authenticated',
        role: 'user',
      };
    next();
  },
}));

vi.mock('../services/document.service', () => ({
  DocumentService: class {
    async parseDocument(): Promise<string> {
      return 'parsed';
    }
  },
}));

vi.mock('../services/openai.service', () => ({
  OpenAIService: class {
    async classifyIntent(): Promise<string> {
      return 'socratic_auditor';
    }

    async generateSocraticResponse(): Promise<{
      response: string;
      reasoning: string;
      usageMetrics: { promptTokens: number; completionTokens: number; totalTokens: number };
    }> {
      if (state.generateError) {
        throw state.generateError;
      }
      return {
        response: 'What assumption is doing the work here?',
        reasoning: '',
        usageMetrics: { promptTokens: 1, completionTokens: 1, totalTokens: 2 },
      };
    }
  },
}));

vi.mock('../config/supabase', () => {
  function chain(resolveValue: () => { data: unknown; error: unknown }) {
    const self: Record<string, unknown> = {};
    const passthrough = () => self;
    self.select = passthrough;
    self.insert = passthrough;
    self.update = passthrough;
    self.delete = passthrough;
    self.eq = passthrough;
    self.order = passthrough;
    self.limit = passthrough;
    self.single = async () => resolveValue();
    self.then = (
      onFulfilled: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => Promise.resolve(resolveValue()).then(onFulfilled, onRejected);
    return self;
  }

  function messagesChain() {
    const eqs: Record<string, string> = {};
    let isDelete = false;
    const self: Record<string, unknown> = {};
    const passthrough = () => self;
    self.select = passthrough;
    self.update = passthrough;
    self.order = passthrough;
    self.limit = passthrough;
    self.insert = passthrough;
    self.eq = (column: string, value: string) => {
      eqs[column] = value;
      return self;
    };
    self.delete = () => {
      isDelete = true;
      return self;
    };
    self.single = async () => {
      state.messageReads += 1;
      if (state.messageReads === 1) {
        if (state.insertError) {
          return { data: null, error: state.insertError };
        }
        return {
          data: {
            id: 'user-msg-1',
            session_id: 'session-1',
            role: 'user',
            content: 'Is democracy stable?',
          },
          error: null,
        };
      }

      if (state.assistantInsertError) {
        return { data: null, error: state.assistantInsertError };
      }

      return {
        data: {
          id: 'ai-msg-1',
          session_id: 'session-1',
          role: 'assistant',
          content: 'What assumption is doing the work here?',
        },
        error: null,
      };
    };
    self.then = (
      onFulfilled: (value: unknown) => unknown,
      onRejected?: (reason: unknown) => unknown
    ) => {
      if (isDelete) {
        state.deletes.push({ ...eqs });
      }
      const value = isDelete
        ? { data: null, error: null }
        : { data: [], error: null };
      return Promise.resolve(value).then(onFulfilled, onRejected);
    };
    return self;
  }

  return {
    supabaseAdmin: {
      from(table: string) {
        if (table === 'sessions') {
          return chain(() => ({
            data: { id: 'session-1', project_id: 'project-1' },
            error: null,
          }));
        }
        if (table === 'user_api_keys') {
          return chain(() => ({
            data: state.apiKey
              ? [{ encrypted_key: state.apiKey, model_name: 'gpt-test' }]
              : [],
            error: null,
          }));
        }
        if (table === 'messages') {
          return messagesChain();
        }
        return chain(() => ({ data: null, error: null }));
      },
    },
  };
});

import messageRoutes from './messages';

async function postMessage(body: Record<string, unknown>) {
  const app = express();
  app.use(express.json());
  app.use('/api/messages', messageRoutes);
  const server = app.listen(0);
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await response.json()) as {
      error?: { code?: string; message?: string };
      ai_response?: { id?: string };
    };
    return { status: response.status, json };
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

describe('POST /api/messages failed-send rollback', () => {
  beforeEach(() => {
    state.deletes = [];
    state.apiKey = null;
    state.generateError = null;
    state.insertError = null;
    state.assistantInsertError = null;
    state.messageReads = 0;
    delete process.env.OPENAI_API_KEY;
  });

  it('removes the user turn when no model key is configured', async () => {
    const { status, json } = await postMessage({
      session_id: 'session-1',
      content: 'Is democracy stable?',
    });

    expect(status).toBe(400);
    expect(json.error?.code).toBe('MISSING_API_KEY');
    expect(state.deletes).toEqual([
      { id: 'user-msg-1', session_id: 'session-1', role: 'user' },
    ]);
  });

  it('removes the user turn when the model provider rejects the request', async () => {
    state.apiKey = 'sk-test';
    state.generateError = new Error('unsupported parameter: max_completion_tokens');

    const { status, json } = await postMessage({
      session_id: 'session-1',
      content: 'Is democracy stable?',
    });

    expect(status).toBe(502);
    expect(json.error?.code).toBe('AI_PROVIDER_ERROR');
    expect(state.deletes).toEqual([
      { id: 'user-msg-1', session_id: 'session-1', role: 'user' },
    ]);
  });

  it('removes the user turn when the assistant row cannot be saved', async () => {
    state.apiKey = 'sk-test';
    state.assistantInsertError = { message: 'insert failed' };

    const { status, json } = await postMessage({
      session_id: 'session-1',
      content: 'Is democracy stable?',
    });

    expect(status).toBe(500);
    expect(json.error?.code).toBe('AI_MESSAGE_ERROR');
    expect(state.deletes).toEqual([
      { id: 'user-msg-1', session_id: 'session-1', role: 'user' },
    ]);
  });

  it('does not delete anything when the user row itself was not stored', async () => {
    state.insertError = { message: 'insert failed' };

    const { status, json } = await postMessage({
      session_id: 'session-1',
      content: 'Is democracy stable?',
    });

    expect(status).toBe(500);
    expect(json.error?.code).toBe('MESSAGE_ERROR');
    expect(state.deletes).toEqual([]);
  });

  it('keeps both turns when the reply is saved', async () => {
    state.apiKey = 'sk-test';

    const { status, json } = await postMessage({
      session_id: 'session-1',
      content: 'Is democracy stable?',
      modality_type: 'socratic_auditor',
    });

    expect(status).toBe(201);
    expect(json.ai_response?.id).toBe('ai-msg-1');
    expect(state.deletes).toEqual([]);
  });
});
