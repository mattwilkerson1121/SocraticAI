import { beforeEach, describe, expect, it, vi } from 'vitest';

const logoutMock = vi.hoisted(() => vi.fn());

vi.mock('../services/api.client', () => ({
  getApiClient: () => ({
    logout: logoutMock,
  }),
  getApiErrorMessage: (_error: unknown, fallback: string) => fallback,
}));

import { useAuthStore } from './auth.store';
import { useChatStore } from './chat.store';
import { useDocumentsStore } from './documents.store';
import { useProjectsStore } from './projects.store';

function installLocalStorage() {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
    removeItem: (key: string) => {
      saved.delete(key);
    },
  });
}

describe('logout workspace cleanup', () => {
  beforeEach(() => {
    logoutMock.mockReset();
    installLocalStorage();
    useAuthStore.setState({
      user: { id: 'user-a', email: 'a@example.com', name: 'a', tier: 'free', role: 'user' },
      isAuthenticated: true,
      isLoading: false,
      accessToken: 'token-a',
      refreshToken: 'refresh-a',
    });
    useChatStore.setState({
      sessions: [
        {
          id: 'session-a',
          user_id: 'user-a',
          project_id: 'project-a',
          title: 'Private strategy',
          created_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      ],
      currentSession: {
        id: 'session-a',
        user_id: 'user-a',
        project_id: 'project-a',
        title: 'Private strategy',
        created_at: '2026-12-01T00:00:00.000Z',
        updated_at: '2026-12-01T00:00:00.000Z',
      },
      messages: [
        {
          id: 'message-a',
          session_id: 'session-a',
          document_id: null,
          role: 'user',
          content: 'Confidential claim that must not survive logout',
          modality_type: 'socratic_auditor',
          created_at: '2026-12-01T00:00:00.000Z',
        },
      ],
    });
    useDocumentsStore.setState({
      documents: [
        {
          id: 'doc-a',
          user_id: 'user-a',
          project_id: 'project-a',
          filename: 'secret.pdf',
          file_path: 'user-a/project-a/secret.pdf',
          file_type: 'pdf',
          size: 10,
          mime_type: 'application/pdf',
          uploaded_at: '2026-12-01T00:00:00.000Z',
          updated_at: '2026-12-01T00:00:00.000Z',
        },
      ],
      selectedDocument: null,
    });
    const project = {
      id: 'project-a',
      user_id: 'user-a',
      name: 'Alice project',
      description: 'Private',
      created_at: '2026-12-01T00:00:00.000Z',
      updated_at: '2026-12-01T00:00:00.000Z',
    };
    useProjectsStore.setState({ projects: [project], currentProject: project });
    localStorage.setItem('socratic_current_project_id', project.id);
  });

  it('drops the previous account transcript even when session revoke fails', async () => {
    logoutMock.mockRejectedValue(new Error('network'));

    await useAuthStore.getState().logout();

    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(useAuthStore.getState().accessToken).toBeNull();
    expect(useChatStore.getState().messages).toEqual([]);
    expect(useChatStore.getState().sessions).toEqual([]);
    expect(useChatStore.getState().currentSession).toBeNull();
    expect(useDocumentsStore.getState().documents).toEqual([]);
    expect(useProjectsStore.getState().currentProject).toBeNull();
    expect(useProjectsStore.getState().projects).toEqual([]);
    expect(localStorage.getItem('socratic_current_project_id')).toBeNull();
  });
});
