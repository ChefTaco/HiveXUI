// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { progressFetch } from './upload-progress';

/** An XMLHttpRequest that answers when the test says so. */
class FakeXhr {
  static last: FakeXhr;
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: unknown;
  withCredentials = false;
  responseType = '';
  status = 0;
  statusText = '';
  response: ArrayBuffer | null = null;
  responseURL = '';
  answerHeaders = '';
  upload: { onprogress: ((event: { loaded: number; total: number; lengthComputable: boolean }) => void) | null } = { onprogress: null };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;
  constructor() {
    FakeXhr.last = this;
  }
  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }
  send(body: unknown) {
    this.body = body;
  }
  abort() {
    this.onabort?.();
  }
  getAllResponseHeaders() {
    return this.answerHeaders;
  }
  answer(status: number, json: unknown, headers = 'content-type: application/json\r\nx-request-id: fixture-request\r\n', url = this.url) {
    this.status = status;
    this.response = new TextEncoder().encode(JSON.stringify(json)).buffer as ArrayBuffer;
    this.answerHeaders = headers;
    this.responseURL = new URL(url, location.href).href;
    this.onload?.();
  }
}
const create = () => new FakeXhr() as unknown as XMLHttpRequest;

describe('progressFetch', () => {
  it('sends the body with its headers, reports progress and answers a Response', async () => {
    const progress = vi.fn();
    const archive = new Blob([new Uint8Array([0x1f, 0x8b, 1, 2])]);
    const pending = progressFetch(progress, create)('/api/skills/admin/skills/demo/releases?version=1.0.0', { method: 'post', headers: { 'Content-Type': 'application/gzip', Authorization: 'Bearer fixture' }, body: archive, credentials: 'omit' });
    const xhr = FakeXhr.last;
    expect(xhr.method).toBe('POST');
    expect(xhr.headers).toEqual({ 'content-type': 'application/gzip', authorization: 'Bearer fixture' });
    expect(xhr.body).toBe(archive);
    expect(xhr.withCredentials).toBe(false);
    xhr.upload.onprogress?.({ loaded: 2, total: 4, lengthComputable: true });
    xhr.upload.onprogress?.({ loaded: 4, total: 0, lengthComputable: false });
    expect(progress.mock.calls).toEqual([[2, 4], [4, null]]);
    xhr.answer(201, { version: '1.0.0' });
    const response = await pending;
    expect(response.status).toBe(201);
    expect(response.headers.get('x-request-id')).toBe('fixture-request');
    expect(await response.json()).toEqual({ version: '1.0.0' });
  });

  it('answers an error status as a Response, like fetch', async () => {
    const pending = progressFetch(() => {}, create)('/api/skills/x', { method: 'POST', body: new Blob(['x']), credentials: 'include' });
    expect(FakeXhr.last.withCredentials).toBe(true);
    FakeXhr.last.answer(413, { error: 'Request body is too large' });
    expect((await pending).status).toBe(413);
  });

  it('refuses an answer that came from a redirect, as the transport asks fetch to', async () => {
    const pending = progressFetch(() => {}, create)('/api/skills/x', { method: 'POST', body: new Blob(['x']) });
    FakeXhr.last.answer(200, {}, '', 'https://elsewhere.example.com/x');
    await expect(pending).rejects.toThrow('The upload was redirected');
  });

  it('rejects on a network failure and when the signal aborts', async () => {
    const failed = progressFetch(() => {}, create)('/api/skills/x', { method: 'POST', body: new Blob(['x']) });
    FakeXhr.last.onerror?.();
    await expect(failed).rejects.toBeInstanceOf(TypeError);
    const controller = new AbortController();
    const cancelled = progressFetch(() => {}, create)('/api/skills/x', { method: 'POST', body: new Blob(['x']), signal: controller.signal });
    controller.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    // Already aborted: nothing is sent.
    const before = FakeXhr.last;
    await expect(progressFetch(() => {}, create)('/api/skills/x', { method: 'POST', signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(FakeXhr.last).toBe(before);
  });
});
