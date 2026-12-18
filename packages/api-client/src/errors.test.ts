import { expect, it } from 'vitest';
import { ApiError, createApiClient } from './index';

it('maps a non-JSON error response to ApiError with the HTTP status', async () => {
  const client = createApiClient(
    async () =>
      new Response('Service Unavailable', {
        status: 503,
        headers: { 'content-type': 'text/plain' },
      }),
  );
  await expect(client.practiceProgress()).rejects.toMatchObject({
    name: 'ApiError',
    code: 'INVALID_RESPONSE',
    status: 503,
  });
});

it('maps a non-JSON success response to ApiError INVALID_RESPONSE', async () => {
  const client = createApiClient(
    async () => new Response('<html>bad gateway</html>', { status: 200 }),
  );
  await expect(client.practiceProgress()).rejects.toBeInstanceOf(ApiError);
});

it('maps a schema-drift response to ApiError INVALID_RESPONSE', async () => {
  const client = createApiClient(async () => Response.json({}));
  await expect(client.practiceProgress()).rejects.toMatchObject({
    name: 'ApiError',
    code: 'INVALID_RESPONSE',
    status: 200,
  });
});
