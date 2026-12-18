import {
  attemptHistorySchema,
  practiceAttemptSchema,
  practiceSavedSchema,
  practiceProgressSchema,
  type PracticeAttemptInput,
  apiErrorSchema,
  socialRequestSchema,
  socialProvidersResponseSchema,
  socialRedirectSchema,
  revokeSessionsResponseSchema,
  deleteAccountSchema,
  deleteAccountResponseSchema,
  accountResponseSchema,
  capabilitiesResponseSchema,
  signInRequestSchema,
  draftResponseSchema,
  savedDraftResponseSchema,
  preferencesResponseSchema,
  preferencesSchema,
  type LearningPreferences,
  lessonListResponseSchema,
  lessonResponseSchema,
  predictionResponseSchema,
  type Locale,
} from '@learntify/api-contracts';

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
  ) {
    super(code);
    this.name = 'ApiError';
  }
}

type ResponseSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false };
};

async function read<T = unknown>(response: Response, schema?: ResponseSchema<T>): Promise<T> {
  const text = await response.text();
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      throw new ApiError('INVALID_RESPONSE', response.status);
    }
  }
  if (!response.ok) {
    const error = apiErrorSchema.safeParse(body);
    throw new ApiError(error.success ? error.data.error.code : 'INVALID_RESPONSE', response.status);
  }
  if (!schema) return body as T;
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new ApiError('INVALID_RESPONSE', response.status);
  return parsed.data;
}

export function createApiClient(fetcher: typeof fetch = fetch) {
  return {
    async attemptHistory(lessonId: string, signal?: AbortSignal) {
      return (
        await read(
          await fetcher(
            '/api/v1/practice/history/' + encodeURIComponent(lessonId),
            signal ? { signal } : {},
          ),
          attemptHistorySchema,
        )
      ).data;
    },
    async saveAttempt(input: PracticeAttemptInput) {
      return (
        await read(
          await fetcher('/api/v1/practice/attempts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(practiceAttemptSchema.parse(input)),
          }),
          practiceSavedSchema,
        )
      ).data;
    },
    async practiceProgress(signal?: AbortSignal) {
      return (
        await read(
          await fetcher('/api/v1/practice/progress', signal ? { signal } : {}),
          practiceProgressSchema,
        )
      ).data;
    },
    async socialProviders() {
      return (
        await read(await fetcher('/api/auth/social-providers'), socialProvidersResponseSchema)
      ).providers;
    },
    async socialConnections() {
      return (
        await read(await fetcher('/api/auth/social-connections'), socialProvidersResponseSchema)
      ).providers;
    },
    async startSocial(action: 'sign-in' | 'link', provider: 'google' | 'github', locale: Locale) {
      const result = await read(
        await fetcher('/api/auth/social/' + action, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(socialRequestSchema.parse({ provider, locale })),
        }),
        socialRedirectSchema,
      );
      const url = new URL(result.url);
      const expected = provider === 'google' ? 'accounts.google.com' : 'github.com';
      if (url.protocol !== 'https:' || url.hostname !== expected || url.username || url.password)
        throw new ApiError('INVALID_RESPONSE', 502);
      return result.url;
    },
    async revokeOtherSessions() {
      await read(
        await fetcher('/api/auth/revoke-other-sessions', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
        revokeSessionsResponseSchema,
      );
    },
    async deleteAccount(confirmation: string) {
      return read(
        await fetcher('/api/auth/delete-user', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(deleteAccountSchema.parse({ confirmation })),
        }),
        deleteAccountResponseSchema,
      );
    },
    async getPreferences(signal?: AbortSignal) {
      return (
        await read(
          await fetcher('/api/v1/preferences', signal ? { signal } : {}),
          preferencesResponseSchema,
        )
      ).data;
    },
    async savePreferences(input: LearningPreferences) {
      return (
        await read(
          await fetcher('/api/v1/preferences', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(preferencesSchema.parse(input)),
          }),
          preferencesResponseSchema,
        )
      ).data;
    },
    async openDraft(
      lessonId: string,
      lessonVersion: number,
      kind: 'notes' | 'code' = 'notes',
      expectedAccountId?: string,
    ) {
      return (
        await read(
          await fetcher('/api/v1/drafts/open', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lessonId,
              lessonVersion,
              kind,
              ...(expectedAccountId ? { expectedAccountId } : {}),
            }),
          }),
          draftResponseSchema,
        )
      ).data;
    },
    async getDraft(id: string) {
      return (
        await read(await fetcher('/api/v1/drafts/' + encodeURIComponent(id)), draftResponseSchema)
      ).data;
    },
    async saveDraft(input: {
      id: string;
      content: string;
      expectedRevision: number;
      operationId: string;
    }) {
      const { id, ...body } = input;
      return (
        await read(
          await fetcher('/api/v1/drafts/' + encodeURIComponent(id), {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
          savedDraftResponseSchema,
        )
      ).data;
    },
    async capabilities(signal?: AbortSignal) {
      return (
        await read(
          await fetcher('/api/v1/capabilities', signal ? { signal } : {}),
          capabilitiesResponseSchema,
        )
      ).data;
    },
    async currentAccount(signal?: AbortSignal) {
      const response = await fetcher('/api/v1/me', {
        credentials: 'same-origin',
        ...(signal ? { signal } : {}),
      });
      if (response.status === 401) return null;
      return (await read(response, accountResponseSchema)).data;
    },
    async requestSignIn(
      email: string,
      adultConfirmed: boolean,
      locale: Locale,
      dedicated = false,
      reauthenticate = false,
    ) {
      const body = signInRequestSchema.parse({
        email,
        metadata: { adultConfirmed },
        callbackURL: reauthenticate
          ? '/' + locale + '/settings'
          : dedicated
            ? '/' + locale + '/today'
            : '/?lang=' + locale,
        ...(dedicated
          ? {
              newUserCallbackURL: '/' + locale + '/start',
              errorCallbackURL: '/' + locale + '/auth',
            }
          : {}),
      });
      await read(
        await fetcher('/api/auth/sign-in/magic-link', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }),
      );
    },
    async signOut() {
      await read(
        await fetcher('/api/auth/sign-out', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        }),
      );
    },
    async listLessons(locale: Locale, signal?: AbortSignal) {
      const response = await fetcher('/api/v1/lessons?locale=' + locale, signal ? { signal } : {});
      return (await read(response, lessonListResponseSchema)).data;
    },
    async getLesson(id: string, locale: Locale, signal?: AbortSignal) {
      const response = await fetcher(
        '/api/v1/lessons/' + encodeURIComponent(id) + '?locale=' + locale,
        signal ? { signal } : {},
      );
      return (await read(response, lessonResponseSchema)).data;
    },
    async predict(id: string, locale: Locale, lessonVersion: number, choiceId: string) {
      const response = await fetcher('/api/v1/lessons/' + encodeURIComponent(id) + '/predictions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ locale, lessonVersion, choiceId }),
      });
      return (await read(response, predictionResponseSchema)).data;
    },
  };
}

export type { Lesson, LessonListItem, Locale, PredictionFeedback } from '@learntify/api-contracts';

export { createStudyPlanClient, type PlanActivity } from './study-plans';
