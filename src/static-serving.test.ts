import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** The static container's nginx.conf must send the security headers on every route. */
const config = readFileSync(new URL('../nginx.conf', import.meta.url), 'utf8').replace(/#.*$/gm, '');
const dockerfile = readFileSync(new URL('../Dockerfile', import.meta.url), 'utf8');

const POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-src 'none'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
// What the UI uses is allowed for this origin only; everything else is off.
const USED_FEATURES = ['clipboard-write', 'publickey-credentials-create', 'publickey-credentials-get'];
const UNUSED_FEATURES = [
  'accelerometer', 'autoplay', 'bluetooth', 'browsing-topics', 'camera', 'clipboard-read', 'display-capture', 'encrypted-media', 'fullscreen',
  'geolocation', 'gyroscope', 'hid', 'idle-detection', 'local-fonts', 'magnetometer', 'microphone', 'midi', 'payment', 'picture-in-picture',
  'screen-wake-lock', 'serial', 'usb', 'web-share', 'xr-spatial-tracking',
];
const PERMISSIONS = [...USED_FEATURES.map((feature) => `${feature}=(self)`), ...UNUSED_FEATURES.map((feature) => `${feature}=()`)].sort().join(', ');
const SECURITY = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': POLICY,
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': PERMISSIONS,
};

type Block = { headers: Map<string, string>; always: Set<string>; directives: string[] };

const headerPattern = /add_header\s+(\S+)\s+("[^"]*"|\S+)(\s+always)?\s*;/g;
const parse = (body: string): Block => {
  const matches = [...body.matchAll(headerPattern)];
  return {
    headers: new Map(matches.map((match) => [match[1]!, match[2]!.replace(/^"|"$/g, '')])),
    always: new Set(matches.filter((match) => match[3]).map((match) => match[1]!)),
    directives: body.replace(headerPattern, '').split(';').map((statement) => statement.trim()),
  };
};
const locations = [...config.matchAll(/location\s+([^{]+?)\s*\{([^}]*)\}/g)].map((match) => ({
  path: match[1]!,
  ...parse(match[2]!),
}));
const server = parse(config.replace(/location\s+[^{]+\{[^}]*\}/g, ''));

// nginx drops the server's add_header set in any location that has its own, unless
// add_header_inherit merge (nginx 1.29.3 and later) is set on the server.
const merges = server.directives.includes('add_header_inherit merge');
const effective = (location: Block) =>
  location.headers.size === 0 ? server.headers : new Map([...(merges ? server.headers : []), ...location.headers]);

describe('static serving', () => {
  it('finds the routes the console relies on', () => {
    expect(locations.map((location) => location.path)).toEqual(['= /health', '= /runtime.json', '= /version.json', '/assets/', '/api/', '/']);
  });

  it('sends the CSP and security headers on every route, including ones with their own headers', () => {
    for (const location of locations)
      for (const [name, value] of Object.entries(SECURITY))
        expect(effective(location).get(name), `${name} on ${location.path}`).toBe(value);
  });

  it('sends the security headers on error responses too', () => {
    for (const name of Object.keys(SECURITY)) expect(server.always.has(name), name).toBe(true);
  });

  it('allows no plugin content, no frame and only its own workers', () => {
    const directives = new Map(POLICY.split('; ').map((directive) => [directive.split(' ')[0]!, directive.split(' ').slice(1).join(' ')]));
    expect(directives.get('object-src')).toBe("'none'");
    expect(directives.get('frame-src')).toBe("'none'");
    expect(directives.get('worker-src')).toBe("'self'");
    expect(directives.get('frame-ancestors')).toBe("'none'");
  });

  it('does not name the nginx version in the Server header or on error pages', () => {
    expect(server.directives).toContain('server_tokens off');
    expect(config).not.toMatch(/server_tokens\s+on/);
  });

  it('keeps the cache rules for the shell, assets and runtime config', () => {
    const at = (path: string) => locations.find((location) => location.path === path)!;
    expect(at('/').headers.get('Cache-Control')).toBe('no-cache');
    expect(at('/assets/').headers.get('Cache-Control')).toBe('public, immutable');
    expect(at('= /runtime.json').headers.get('Cache-Control')).toBe('no-store');
    // An open tab compares this with its own build; a cached copy would hide an upgrade.
    expect(at('= /version.json').headers.get('Cache-Control')).toBe('no-store');
  });

  it('runs on an nginx that understands add_header_inherit', () => {
    const version = /^FROM nginxinc\/nginx-unprivileged:(\d+)\.(\d+)\.(\d+)-alpine@sha256:[a-f0-9]{64}$/m.exec(dockerfile);
    expect(version, 'runtime base pinned by exact version and digest').not.toBeNull();
    const [major, minor, patch] = version!.slice(1).map(Number) as [number, number, number];
    expect(major * 1e6 + minor * 1e3 + patch).toBeGreaterThanOrEqual(1_029_003);
  });

  it('serves as the unprivileged user', () => {
    expect(dockerfile.trimEnd().split('\n').filter((line) => line.startsWith('USER ')).at(-1)).toBe('USER 101');
  });
});

// A query can carry a one-time authorization code or its state. The log keeps the path only.
describe('the access log', () => {
  const format = /log_format\s+(\S+)\s+((?:'[^']*'\s*)+);/.exec(config);
  const [, name, body] = format ?? [];
  const map = /map\s+\$request_uri\s+\$request_path\s*\{([^}]*)\}/.exec(config);

  it('records only variables that cannot hold a query: no request line, URI, arguments or referrer', () => {
    expect(format, 'a log_format is defined').not.toBeNull();
    expect([...body!.matchAll(/\$[a-z_]+/g)].map((match) => match[0])).toEqual([
      '$remote_addr', '$remote_user', '$time_local', '$request_method', '$request_path', '$server_protocol',
      '$status', '$body_bytes_sent', '$http_user_agent', '$http_x_forwarded_for',
    ]);
  });

  it('takes the path from the request as sent, up to the first question mark', () => {
    expect(map, '$request_path is mapped from $request_uri').not.toBeNull();
    const pattern = /"~([^"]+)"\s+\$path_only\s*;/.exec(map![1]!);
    expect(pattern, 'the map captures the path').not.toBeNull();
    const path = (uri: string) => new RegExp(pattern![1]!).exec(uri)?.groups?.path_only;
    expect(path('/auth/callback?code=fixture-code&state=fixture-state')).toBe('/auth/callback');
    expect(path('/auth/authorize?client_id=hivexui-example&redirect_uri=https%3A%2F%2Fapp.example.com%2Fcb%3Fa%3D1')).toBe('/auth/authorize');
    expect(path('/fleet/commands')).toBe('/fleet/commands');
    expect(path('/?page=keys')).toBe('/');
  });

  it('is the only format any route logs with', () => {
    const logs = [...config.matchAll(/access_log\s+([^;]+);/g)].map((match) => match[1]!.trim());
    expect(server.directives).toContain(`access_log /var/log/nginx/access.log ${name}`);
    for (const log of logs) expect(log === 'off' || log.endsWith(` ${name}`), log).toBe(true);
  });
});
