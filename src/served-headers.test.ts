// The release workflow checks the headers a candidate image really sends before it publishes
// (scripts/check-served-headers.sh). This runs that script against a stand-in for `docker exec`,
// so a release is not needed to know the check catches a missing or changed header.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../scripts/check-served-headers.sh', import.meta.url));
const config = readFileSync(new URL('../nginx.conf', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/release-image.yml', import.meta.url), 'utf8');

/** The always-sent headers of nginx.conf, as a server would send them. */
const configured = [...config.matchAll(/^\s*add_header\s+(\S+)\s+(?:"([^"]*)"|(\S+))\s+always;/gm)].map((match) => `${match[1]}: ${match[2] ?? match[3]}`);

let directory: string | undefined;
afterEach(() => {
  if (directory) rmSync(directory, { recursive: true, force: true });
  directory = undefined;
});

/** Runs the check with a `docker` that answers `wget` the way the image's BusyBox does. */
function check(headers: (path: string) => string[], server = 'Server: nginx') {
  directory = mkdtempSync(join(tmpdir(), 'served-headers-'));
  const paths = ['/fleet/commands', '/runtime.json', '/version.json', '/assets/index-fixture.js'];
  for (const [index, path] of paths.entries())
    writeFileSync(join(directory, `headers-${index}`), ['HTTP/1.1 200 OK', server, 'Content-Type: text/html', ...headers(path)].map((line) => `  ${line}\r\n`).join(''));
  const cases = paths.map((path, index) => `    *${path}) cat "$here/headers-${index}" >&2 ;;`).join('\n');
  writeFileSync(join(directory, 'docker'), `#!/usr/bin/env bash
here=$(cd -- "$(dirname -- "\${BASH_SOURCE[0]}")" && pwd)
[[ "$1" == exec && "$2" == fixture-container && "$3" == wget ]] || { echo "unexpected: $*" >&2; exit 64; }
url="\${!#}"
if [[ " $* " != *" -S "* ]]; then echo '<script type="module" src="/assets/index-fixture.js"></script><div id="root"></div>'; exit 0; fi
case "$url" in
${cases}
    *) echo '  HTTP/1.1 404 Not Found' >&2; exit 1 ;;
esac
`);
  chmodSync(join(directory, 'docker'), 0o755);
  return spawnSync('bash', [script, 'fixture-container'], { encoding: 'utf8', env: { ...process.env, PATH: `${directory}:${process.env.PATH}` } });
}

describe('the served security headers check', () => {
  it('reads the Content-Security-Policy and the other headers from nginx.conf', () => {
    expect(configured.map((header) => header.split(':')[0])).toEqual(
      expect.arrayContaining(['Content-Security-Policy', 'Cross-Origin-Opener-Policy', 'Permissions-Policy', 'Referrer-Policy', 'X-Content-Type-Options']),
    );
  });

  it('passes when every route sends them', () => {
    const result = check(() => configured);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Security headers match nginx.conf');
  });

  it('fails when one route sends no Content-Security-Policy', () => {
    const result = check((path) => (path === '/runtime.json' ? configured.filter((header) => !header.startsWith('Content-Security-Policy')) : configured));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('/runtime.json is served without "Content-Security-Policy: default-src \'self\'');
  });

  it('fails when the policy sent is not the one in nginx.conf', () => {
    const result = check(() => configured.map((header) => header.replace("object-src 'none'; ", '')));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('/fleet/commands is served without "Content-Security-Policy:');
  });

  it('fails when another header is missing or the server names its version', () => {
    expect(check(() => configured.filter((header) => !header.startsWith('Cross-Origin-Opener-Policy'))).stderr).toContain('served without "Cross-Origin-Opener-Policy: same-origin"');
    const versioned = check(() => configured, 'Server: nginx/1.30.8');
    expect(versioned.status).toBe(1);
    expect(versioned.stderr).toContain('names the server version');
  });

  it('runs in the release workflow on the candidate image, before it is published', () => {
    const verify = workflow.indexOf('bash scripts/check-served-headers.sh "$container"');
    const publish = workflow.indexOf('push-by-digest=true');
    expect(verify).toBeGreaterThan(-1);
    expect(publish).toBeGreaterThan(verify);
  });
});
