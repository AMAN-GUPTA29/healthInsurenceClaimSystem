/**
 * Kavach AI API client — thin, typed, same conventions as services/api.ts.
 *
 * Differences from the claims client, both required by the backend:
 * - `credentials: 'include'` so the opaque HttpOnly owner cookie travels.
 * - every request carries `X-Kavach-Client: web` (CSRF guard on writes).
 */

import type {
  DraftEdit,
  KavachCatalogView,
  KavachLanguage,
  KavachSessionView,
  KavachStatusView,
  ReviewView,
} from '../types/kavach'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000'
const BASE = `${API_BASE_URL}/api/v1/kavach`

export class KavachApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message)
    this.name = 'KavachApiError'
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      credentials: 'include',
      headers: {
        'X-Kavach-Client': 'web',
        ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...init.headers,
      },
    })
  } catch {
    throw new KavachApiError(0, 'NETWORK', 'Could not reach the server. Check your connection and retry.')
  }
  if (!response.ok) {
    let code = 'HTTP_ERROR'
    let message = `Request failed (${response.status}).`
    try {
      const body = await response.json()
      code = body.error ?? code
      message =
        typeof body.message === 'string'
          ? body.message
          : typeof body.detail === 'string'
            ? body.detail
            : message
    } catch {
      /* non-JSON error body */
    }
    throw new KavachApiError(response.status, code, message)
  }
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}

const json = (body: unknown) => JSON.stringify(body)

export function newClientId(prefix = 'c'): string {
  const rand =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`
  return `${prefix}-${rand}`.slice(0, 60)
}

export const kavachApi = {
  status: () => call<KavachStatusView>('/status'),

  catalog: (language: KavachLanguage) =>
    call<KavachCatalogView>(`/catalog?language=${encodeURIComponent(language)}`),

  start: (options: { new?: boolean; language?: KavachLanguage } = {}) =>
    call<KavachSessionView>('/sessions', { method: 'POST', body: json(options) }),

  get: (sessionId: string) => call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}`),

  send: (sessionId: string, text: string, clientMessageId: string, language?: KavachLanguage) =>
    call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}/messages`, {
      method: 'POST',
      body: json({ client_message_id: clientMessageId, text, ...(language ? { language } : {}) }),
    }),

  upload: (sessionId: string, files: File[]) => {
    const form = new FormData()
    files.forEach((f) => form.append('documents', f))
    return call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}/documents`, {
      method: 'POST',
      body: form,
    })
  },

  removeDocument: (sessionId: string, fileId: string) =>
    call<KavachSessionView>(
      `/sessions/${encodeURIComponent(sessionId)}/documents/${encodeURIComponent(fileId)}`,
      { method: 'DELETE' }
    ),

  editDraft: (sessionId: string, draftVersion: number, edit: DraftEdit) =>
    call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}/draft`, {
      method: 'PATCH',
      body: json({ draft_version: draftVersion, ...edit }),
    }),

  setLanguage: (sessionId: string, language: KavachLanguage) =>
    call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}/preferences`, {
      method: 'PATCH',
      body: json({ language }),
    }),

  review: (sessionId: string, draftVersion: number) =>
    call<ReviewView>(`/sessions/${encodeURIComponent(sessionId)}/review`, {
      method: 'POST',
      body: json({ draft_version: draftVersion }),
    }),

  confirm: (sessionId: string, draftVersion: number, confirmationToken: string, idempotencyKey: string) =>
    call<KavachSessionView>(`/sessions/${encodeURIComponent(sessionId)}/confirm`, {
      method: 'POST',
      body: json({
        draft_version: draftVersion,
        confirmation_token: confirmationToken,
        idempotency_key: idempotencyKey,
      }),
    }),

  summary: async (sessionId: string): Promise<Blob> => {
    const response = await fetch(`${BASE}/sessions/${encodeURIComponent(sessionId)}/summary`, {
      credentials: 'include',
      headers: { 'X-Kavach-Client': 'web' },
    }).catch(() => {
      throw new KavachApiError(0, 'NETWORK', 'Could not reach the server.')
    })
    if (!response.ok) throw new KavachApiError(response.status, 'HTTP_ERROR', 'Could not prepare the summary.')
    return response.blob()
  },

  remove: (sessionId: string) =>
    call<void>(`/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }),
}
