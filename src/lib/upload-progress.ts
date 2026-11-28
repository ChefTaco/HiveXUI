// A `fetch` that reports upload progress. fetch() has no upload progress (a streamed request body
// needs HTTP/2 and is missing in some browsers), so a large upload is sent with XMLHttpRequest and
// answered as an ordinary Response. Pass it to `createApiFetch`, which still adds the token, the
// request ID and the step-up handling; nothing here sees a credential.
//
// Differences from fetch: XMLHttpRequest follows redirects itself (see onload), and it always sends
// same-origin cookies, where the transport asks fetch to omit them. The products HiveXUI uploads to
// authenticate by the Authorization header first, so a cookie never changes who the upload is from.

/** Bytes sent so far, and the total when the browser knows it. */
export type UploadProgress = (sent: number, total: number | null) => void;

const NULL_BODY = new Set([101, 204, 205, 304]);

function responseHeaders(raw: string): Headers {
  const headers = new Headers();
  for (const line of raw.trim().split(/[\r\n]+/)) {
    const at = line.indexOf(':');
    if (at > 0) headers.append(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return headers;
}

export function progressFetch(onProgress: UploadProgress, create: () => XMLHttpRequest = () => new XMLHttpRequest()): typeof fetch {
  return (input, init = {}) =>
    new Promise<Response>((resolve, reject) => {
      const target = input instanceof Request ? input.url : String(input);
      const signal = init.signal;
      if (signal?.aborted) {
        reject(signal.reason ?? new DOMException('The upload was cancelled', 'AbortError'));
        return;
      }
      const xhr = create();
      xhr.open((init.method ?? 'GET').toUpperCase(), target);
      xhr.responseType = 'arraybuffer';
      xhr.withCredentials = init.credentials === 'include';
      new Headers(init.headers).forEach((value, name) => xhr.setRequestHeader(name, value));
      const abort = () => xhr.abort();
      signal?.addEventListener('abort', abort, { once: true });
      const done = () => signal?.removeEventListener('abort', abort);
      xhr.upload.onprogress = (event) => onProgress(event.loaded, event.lengthComputable ? event.total : null);
      xhr.onload = () => {
        done();
        // The transport asks fetch never to follow a redirect; XMLHttpRequest follows it silently, so
        // an answer from anywhere else is refused the way fetch refuses it. Limitation: the refusal
        // comes only after the browser has followed the redirect. XMLHttpRequest exposes no event
        // before that (readyState HEADERS_RECEIVED already belongs to the final answer), so a 307 or
        // 308 has the browser send the archive again, with its headers, to the new address. A
        // same-origin target is this console's own ingress. A cross-origin one gets nothing unless it
        // answers the CORS preflight that this non-simple request needs (it carries Authorization and
        // a gzip content type), because the browser checks the redirected request as a cross-origin
        // one. Uploads go only to `/api/<product>/` paths, which the suite ingress proxies without
        // redirecting.
        if (xhr.responseURL && new URL(xhr.responseURL, location.href).href !== new URL(target, location.href).href) {
          reject(new TypeError('The upload was redirected'));
          return;
        }
        if (xhr.status < 200 || xhr.status > 599) {
          reject(new TypeError('The upload failed'));
          return;
        }
        const body = NULL_BODY.has(xhr.status) ? null : (xhr.response as ArrayBuffer | null);
        resolve(new Response(body, { status: xhr.status, statusText: xhr.statusText, headers: responseHeaders(xhr.getAllResponseHeaders()) }));
      };
      xhr.onerror = () => {
        done();
        reject(new TypeError('The upload could not reach the server'));
      };
      xhr.onabort = () => {
        done();
        reject(signal?.reason ?? new DOMException('The upload was cancelled', 'AbortError'));
      };
      xhr.send((init.body ?? null) as XMLHttpRequestBodyInit | null);
    });
}
