import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortalApiError, portalApi } from '../src/api/portalClient';

type FetchArgs = Parameters<typeof fetch>;

function mockFetch(handler: (input: FetchArgs[0], init?: FetchArgs[1]) => Response | Promise<Response>) {
  const spy = vi.fn(async (input: FetchArgs[0], init?: FetchArgs[1]) => handler(input, init));
  globalThis.fetch = spy as unknown as typeof fetch;
  return spy;
}

describe('portalClient', () => {
  beforeEach(() => {
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends GET /portal/auth/me with credentials: include', async () => {
    const spy = mockFetch(() =>
      new Response(JSON.stringify({ teacher: { id: 1, email: 'a@b.com' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const res = await portalApi.me();

    expect(res).toEqual({ teacher: { id: 1, email: 'a@b.com' } });
    expect(spy).toHaveBeenCalledTimes(1);
    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('/portal/auth/me');
    expect(init?.credentials).toBe('include');
    expect((init?.headers as Record<string, string>)['content-type']).toBe('application/json');
  });

  it('serializes POST bodies as JSON', async () => {
    const spy = mockFetch(() =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await portalApi.requestMagicLink({ email: 'teacher@school.edu' });

    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('/portal/auth/request');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(JSON.stringify({ email: 'teacher@school.edu' }));
  });

  it('throws PortalApiError carrying status + server message on non-2xx', async () => {
    mockFetch(() =>
      new Response(
        JSON.stringify({ error: { message: 'no class with that code', code: 'not_found' } }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ),
    );

    await expect(portalApi.getClass(99)).rejects.toMatchObject({
      status: 404,
      message: 'no class with that code',
    });
    await expect(portalApi.getClass(99)).rejects.toBeInstanceOf(PortalApiError);
  });

  it('falls back to statusText when the error body is not JSON', async () => {
    mockFetch(
      () =>
        new Response('upstream blew up', {
          status: 502,
          statusText: 'Bad Gateway',
        }),
    );

    await expect(portalApi.listClasses()).rejects.toMatchObject({
      status: 502,
      message: 'Bad Gateway',
    });
  });

  it('builds usage URL with windowSeconds query param when provided', async () => {
    const spy = mockFetch(() =>
      new Response(JSON.stringify({ classId: 5, windowSeconds: 3600, turns: 0, tokens: 0 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await portalApi.getUsage(5, 3600);
    expect(spy.mock.calls[0][0]).toBe('/portal/classes/5/usage?windowSeconds=3600');

    await portalApi.getUsage(5);
    expect(spy.mock.calls[1][0]).toBe('/portal/classes/5/usage');
  });

  it('uploadRoster posts multipart FormData without setting content-type', async () => {
    const spy = mockFetch(
      () =>
        new Response(JSON.stringify({ added: 1, skipped: 0, errors: [] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const file = new File(['name,email\nAda,ada@x'], 'roster.csv', { type: 'text/csv' });
    await portalApi.uploadRoster(7, file);

    const [url, init] = spy.mock.calls[0];
    expect(url).toBe('/portal/classes/7/students/roster');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.headers as Record<string, string> | undefined)?.['content-type']).toBeUndefined();
  });

  it('assignmentMaterialDownloadUrl returns the expected relative path', () => {
    expect(portalApi.assignmentMaterialDownloadUrl(1, 2, 3)).toBe(
      '/portal/classes/1/assignments/2/materials/3/download',
    );
  });
});
