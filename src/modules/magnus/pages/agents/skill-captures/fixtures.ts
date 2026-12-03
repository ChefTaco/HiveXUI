// Test data for the captured-skill review. Placeholder names only.
const SHA = (letter: string) => letter.repeat(64);

export const session = (role: string, hermes = true) => ({ success: true, data: { userId: 'alice', role, capabilities: { hermes, terminal: false, agentVersion: '4.5.0', magnusVersion: '4.5.0', securityConsoleUrl: null } } });

export const capture = (overrides: Record<string, unknown> = {}) => ({
  slug: 'draw-maps',
  revision: 2,
  sha256: SHA('a'),
  sourceHost: 'node-1',
  createdAt: '2026-12-01T10:00:00.000Z',
  capturedByInstallationId: 'installation-1',
  authorProfileId: 'profile-1',
  authorProfileName: 'cartographer',
  tags: ['writers'],
  installPath: 'draw-maps',
  files: [
    { path: 'SKILL.md', mode: 420, size: 61, sha256: SHA('b') },
    { path: 'scripts/draw.sh', mode: 493, size: 24, sha256: SHA('c') },
  ],
  ...overrides,
});

export const SKILL_TEXT = '---\nname: draw-maps\ndescription: Draws maps\n---\n# Draw maps\n<img src=x onerror="window.__ran = true"><script>window.__ran = true</script>\n';
export const SCRIPT_TEXT = '#!/bin/sh\necho drawing\n';

export const review = (overrides: Record<string, unknown> = {}) => ({
  kind: 'skill',
  slug: 'draw-maps',
  revision: 2,
  sha256: SHA('a'),
  status: 'needs-consent',
  sourceHost: 'node-1',
  publishedBy: 'node:installation-1',
  createdAt: '2026-12-01T10:00:00.000Z',
  ownerInstallationId: 'installation-1',
  tags: ['writers'],
  authorProfileId: 'profile-1',
  capturedByInstallationId: 'installation-1',
  admissionReason: 'capture-review',
  consentBy: null,
  artifact: { format: 'magnus-hermes-skill-v1', installPath: 'draw-maps' },
  files: [
    { path: 'scripts/draw.sh', mode: 493, sha256: SHA('c'), size: SCRIPT_TEXT.length, text: SCRIPT_TEXT },
    { path: 'SKILL.md', mode: 420, sha256: SHA('b'), size: SKILL_TEXT.length, text: SKILL_TEXT },
  ],
  ...overrides,
});

export const waiting = (captures: unknown[], total = captures.length) => ({ success: true, data: { total, captures } });
