// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccess, configureEndpoint } from '../../../../../lib/transport';
import { visibleMagnusNav } from '../../../nav';
import { matchRoute } from '../../../routes';
import { sessionStore } from '../../../session-store';
import { button, click, dialog, mount, settle, stubApi, stubBrowser, type, type RecordedRequest } from '../../../test-dom';
import HermesOverviewPage from '../orchestra/page';
import { SkillCapturesAlert } from './alert';
import { capture, review, SCRIPT_TEXT, session, SKILL_TEXT, waiting } from './fixtures';
import SkillCapturesPage from './page';

const LIST = '/hermes-registry/held-captures';
const REVISION = '/hermes-registry/revisions/skill/draw-maps/2';
const ok = (data: unknown) => ({ success: true, data });
const refusal = (status: number, code: string, message: string) => Response.json({ success: false, error: { code, message } }, { status });

interface Served {
  role?: string;
  hermes?: boolean;
  /** What the list answers, read again on every request. Undefined answers 404. */
  list?: () => unknown;
  files?: () => unknown;
  decision?: (request: RecordedRequest) => unknown;
}
function serve({ role = 'ADMIN', hermes = true, list, files = () => ok(review()), decision }: Served) {
  const stub = stubApi((request) => {
    const { method, path } = request;
    if (path === '/console/session') return session(role, hermes);
    if (method === 'GET' && path === LIST) return list?.();
    if (method === 'GET' && path === REVISION) return files();
    if (method === 'POST' && path.startsWith('/hermes-registry/revisions/')) return decision?.(request);
    if (method === 'GET' && path === '/orchestra/installations') return ok([]);
    if (method === 'GET' && path === '/orchestra/profiles') return ok([]);
    return undefined;
  });
  vi.stubGlobal('fetch', stub.request);
  return stub;
}
async function open(element: React.ReactElement, served: Served) {
  const stub = serve(served);
  await sessionStore.load();
  const mounted = await mount(element);
  await settle(5);
  await settle(5);
  return { stub, mounted };
}
const text = () => document.body.textContent ?? '';
const card = (name: string) => document.querySelector<HTMLElement>(`article[aria-label^="${name},"]`)!;
const registryRequests = (stub: { requests: RecordedRequest[] }) => stub.requests.filter((request) => request.path.startsWith('/hermes-registry'));

beforeEach(() => {
  stubBrowser();
  configureEndpoint('magnus', '/api/magnus');
  sessionStore.reset();
});
afterEach(() => {
  clearAccess();
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
});

describe('the captured skills page for an administrator', () => {
  it('lists each waiting capture with its host, profile, revision, time and files', async () => {
    const second = capture({ slug: 'summarize-notes', revision: 1, sourceHost: 'node-2', authorProfileId: '', authorProfileName: null, tags: [], installPath: 'writing/summarize-notes', files: [{ path: 'SKILL.md', mode: 420, size: 2048, sha256: 'd'.repeat(64) }] });
    const { stub, mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture(), second]) });
    expect(document.querySelector('[role="status"]')?.textContent).toBe('2 captured skills are waiting for your approval');
    const first = card('draw-maps');
    expect(first.querySelector('h3')?.textContent).toBe('draw-maps');
    expect(first.textContent).toContain('Captured on node-1, which already uses it. No other host has it.');
    expect(first.textContent).toContain('Host that captured itnode-1');
    expect(first.textContent).toContain('Profilecartographer');
    expect(first.textContent).toContain('Revision2');
    expect(first.textContent).toMatch(/Captured.*Dec.*\(\d+[smhd] ago\)/u);
    expect(first.textContent).toContain('skills/draw-maps');
    expect(first.textContent).toContain('Tagswriters');
    const rows = [...first.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent));
    expect(rows).toEqual([['SKILL.md', 'Plain file (0644)', '61 bytes'], ['scripts/draw.sh', 'Program, can be run (0755)', '24 bytes']]);
    const other = card('summarize-notes');
    expect(other.textContent).toContain('Profiledefault profile');
    expect(other.textContent).toContain('skills/writing/summarize-notes');
    expect(other.textContent).toContain('Tagsnone');
    // The list alone asks for no file contents and changes nothing.
    expect(registryRequests(stub).map((request) => `${request.method} ${request.path}`)).toEqual([`GET ${LIST}`]);
    await mounted.unmount();
  });

  it('shows SKILL.md and every other file as text, never as markup, and only then allows approval', async () => {
    const { stub, mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()]) });
    const approve = () => button('Approve for other hosts: draw-maps')!;
    expect(approve().disabled).toBe(true);
    expect(text()).toContain('Read the files before you approve.');
    await click(button('Read the files of draw-maps'));
    await settle(5);
    expect(stub.of(REVISION)).toHaveLength(1);
    const contents = [...card('draw-maps').querySelectorAll('pre')];
    // SKILL.md comes first, whatever order Magnus sends.
    expect(contents.map((block) => block.getAttribute('aria-label'))).toEqual(['Text of SKILL.md', 'Text of scripts/draw.sh']);
    expect(contents[0]!.textContent).toBe(SKILL_TEXT);
    expect(contents[1]!.textContent).toBe(SCRIPT_TEXT);
    // The markup inside the skill is text on the page: no element was made from it and nothing ran.
    expect(contents[0]!.children).toHaveLength(0);
    expect(document.querySelector('pre img, pre script, article img, article script')).toBeNull();
    expect((window as unknown as { __ran?: boolean }).__ran).toBeUndefined();
    expect(card('draw-maps').querySelector('section[aria-label="Contents of scripts/draw.sh"] .badge')?.textContent).toBe('Program, can be run (0755)');
    expect(approve().disabled).toBe(false);
    expect(text()).not.toContain('Read the files before you approve.');
    expect(stub.mutations()).toEqual([]);
    await mounted.unmount();
  });

  it('says so when a file is not text, and writes out hidden characters', async () => {
    const tricky = 'echo ‮safe‬\n';
    const files = () => ok(review({ files: [
      { path: 'SKILL.md', mode: 420, sha256: 'b'.repeat(64), size: 10, text: tricky },
      { path: 'icon.png', mode: 420, sha256: 'e'.repeat(64), size: 3, contentBase64: 'AAEC' },
    ] }));
    const { mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()]), files });
    await click(button('Read the files of draw-maps'));
    await settle(5);
    expect(card('draw-maps').querySelector('pre')?.textContent).toBe('echo <U+202E>safe<U+202C>\n');
    expect(card('draw-maps').querySelector('[role="alert"]')?.textContent).toContain('This file holds 2 hidden or direction-changing characters.');
    const binary = card('draw-maps').querySelector('section[aria-label="Contents of icon.png"]')!;
    expect(binary.textContent).toContain('This file is not text, so it cannot be shown here.');
    expect(binary.querySelector('pre')).toBeNull();
    expect(text()).not.toContain('AAEC');
    await mounted.unmount();
  });

  it('approves only after a confirmation that says what will happen, then reads the list again', async () => {
    let captures = [capture()];
    const decision = (request: RecordedRequest) => {
      captures = [];
      return ok({ kind: 'skill', slug: 'draw-maps', revision: 2, status: 'published', assignedTargets: 3, path: request.path });
    };
    const { stub, mounted } = await open(<SkillCapturesPage />, { list: () => waiting(captures), decision });
    await click(button('Read the files of draw-maps'));
    await settle(5);
    await click(button('Approve for other hosts: draw-maps'));
    const asked = dialog()!;
    expect(asked.querySelector('h3')?.textContent).toBe('Approve draw-maps for other hosts?');
    expect(asked.querySelector('p')?.textContent).toContain('Magnus will install draw-maps (revision 2) on the other hosts whose profiles are assigned this skill.');
    expect(asked.querySelector('p')?.textContent).toContain('1 of them a program the agent can run: scripts/draw.sh');
    // Cancelling sends nothing.
    await click(button('Cancel', asked));
    expect(dialog()).toBeNull();
    expect(stub.mutations()).toEqual([]);

    await click(button('Approve for other hosts: draw-maps'));
    await type(dialog()!.querySelector('textarea'), 'The script only calls the map tool.');
    await click(button('Approve for other hosts', dialog()!));
    await settle(5);
    expect(stub.mutations()).toEqual([{ method: 'POST', path: `${REVISION}/consent`, body: {
      evidence: `Approved in the UI after its files were shown: 2 files, 1 of them a program the agent can run. Artifact SHA-256 ${'a'.repeat(64)}. Note: The script only calls the map tool.`,
    } }]);
    expect(document.querySelector('.toast--success')?.textContent).toContain('draw-maps is approved for other hosts');
    expect(document.querySelector('.toast--success')?.textContent).toContain('Its tags assign it to 3 profiles. Each host installs it on its next sync.');
    expect(stub.of(LIST)).toHaveLength(2);
    expect(document.querySelector('[role="status"]')?.textContent).toBe('No captured skills are waiting for your approval');
    expect(card('draw-maps')).toBeNull();
    await mounted.unmount();
  });

  it('rejects behind a confirmation, with or without a reason', async () => {
    const decision = () => ok({ kind: 'skill', slug: 'draw-maps', revision: 2, status: 'rejected' });
    const { stub, mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()]), decision });
    // Rejecting needs no reading first.
    await click(button('Reject draw-maps'));
    const asked = dialog()!;
    expect(asked.querySelector('h3')?.textContent).toBe('Reject draw-maps?');
    expect(asked.querySelector('p')?.textContent).toContain('No other host will get draw-maps (revision 2), and this revision can no longer be approved.');
    expect(asked.querySelector('p')?.textContent).toContain('Nothing is deleted on node-1');
    await type(asked.querySelector('textarea'), '  The script downloads a program.  ');
    await click(button('Reject', asked));
    await settle(5);
    expect(stub.mutations()).toEqual([{ method: 'POST', path: `${REVISION}/reject`, body: { reason: 'The script downloads a program.' } }]);
    expect(document.querySelector('.toast--success')?.textContent).toContain('draw-maps was rejected');
    expect(stub.of(LIST)).toHaveLength(2);

    await click(button('Reject draw-maps'));
    // The reason typed for the last decision is gone.
    expect(dialog()!.querySelector('textarea')?.value).toBe('');
    await click(button('Reject', dialog()!));
    await settle(5);
    expect(stub.mutations()[1]).toEqual({ method: 'POST', path: `${REVISION}/reject`, body: {} });
    await mounted.unmount();
  });

  it('explains a refused decision and reads the list again', async () => {
    const decision = () => refusal(409, 'CONSENT_NOT_PENDING', 'Revision is not waiting for consent');
    const { stub, mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()]), decision });
    await click(button('Reject draw-maps'));
    await click(button('Reject', dialog()!));
    await settle(5);
    const toast = document.querySelector('.toast--error')!;
    expect(toast.textContent).toContain('draw-maps could not be rejected');
    expect(toast.textContent).toContain('This capture is no longer waiting. Someone approved or rejected it, or a newer revision of the skill was published.');
    expect(stub.of(LIST)).toHaveLength(2);
    await mounted.unmount();
  });

  it('shows an empty state when nothing waits', async () => {
    const { mounted } = await open(<SkillCapturesPage />, { list: () => waiting([]) });
    expect(document.querySelector('[role="status"]')?.textContent).toBe('No captured skills are waiting for your approval');
    expect(text()).toContain('Nothing to review');
    expect(text()).toContain('When a Hermes agent writes or changes a skill on a host, it appears here until you approve or reject it.');
    expect(document.querySelector('article')).toBeNull();
    expect(button(/Approve|Reject/u)).toBeUndefined();
    await mounted.unmount();
  });

  it('says how many more wait than the page shows', async () => {
    const { mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()], 140) });
    expect(document.querySelector('[role="status"]')?.textContent).toBe('140 captured skills are waiting for your approval');
    expect(text()).toContain('This page shows the 1 that have waited longest.');
    await mounted.unmount();
  });

  it('shows a failure with a retry, and no controls', async () => {
    let fail = true;
    const list = () => (fail ? refusal(500, 'INTERNAL', 'The database is unavailable') : waiting([capture()]));
    const { mounted } = await open(<SkillCapturesPage />, { list });
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('Captured skills could not be loaded');
    expect(alert.textContent).toContain('The database is unavailable');
    expect(button(/Approve|Reject/u)).toBeUndefined();
    fail = false;
    await click(button('Retry'));
    await settle(5);
    expect(card('draw-maps')).not.toBeNull();
    await mounted.unmount();
  });

  it('shows a failure to read the files with a retry, and keeps approval off', async () => {
    let fail = true;
    const files = () => (fail ? refusal(500, 'INTERNAL', 'The revision could not be read') : ok(review()));
    const { mounted } = await open(<SkillCapturesPage />, { list: () => waiting([capture()]), files });
    await click(button('Read the files of draw-maps'));
    await settle(5);
    expect(card('draw-maps').querySelector('[role="alert"]')?.textContent).toContain('The files could not be read');
    expect(button('Approve for other hosts: draw-maps')!.disabled).toBe(true);
    fail = false;
    await click(button('Retry', card('draw-maps')));
    await settle(5);
    expect(card('draw-maps').querySelectorAll('pre')).toHaveLength(2);
    expect(button('Approve for other hosts: draw-maps')!.disabled).toBe(false);
    await mounted.unmount();
  });

  it('says so when this Magnus or its ingress does not offer the review', async () => {
    const { mounted } = await open(<SkillCapturesPage />, {});
    expect(text()).toContain('This Magnus does not offer the review of captured skills yet');
    expect(button(/Approve|Reject|Retry/u)).toBeUndefined();
    await mounted.unmount();
  });
});

describe('the captured skills page for anyone else', () => {
  it.each(['OPERATOR', 'VIEWER'])('gives a %s no list, no controls and no request', async (role) => {
    const { stub, mounted } = await open(<SkillCapturesPage />, { role, list: () => waiting([capture()]) });
    expect(text()).toContain('Only a Magnus administrator can review captured skills');
    expect(document.querySelector('article')).toBeNull();
    expect(document.querySelectorAll('button')).toHaveLength(0);
    expect(registryRequests(stub)).toEqual([]);
    await mounted.unmount();
  });

  it('keeps the page and its sidebar entry to administrators on a Magnus with Hermes on', () => {
    const found = matchRoute('/orchestra/skill-captures')!;
    expect(found.route).toMatchObject({ title: 'Captured skills', roles: ['ADMIN'], capability: 'hermes' });
    const entries = (role: 'ADMIN' | 'OPERATOR' | 'VIEWER', hermes: boolean) => visibleMagnusNav({ role, hermes }).flatMap((section) => section.items.map((item) => item.path));
    expect(entries('ADMIN', true)).toContain('/orchestra/skill-captures');
    expect(entries('ADMIN', false)).not.toContain('/orchestra/skill-captures');
    expect(entries('OPERATOR', true)).not.toContain('/orchestra/skill-captures');
    expect(entries('VIEWER', true)).not.toContain('/orchestra/skill-captures');
  });
});

describe('the count of waiting captures on an overview', () => {
  it('tells an administrator how many wait and links to the review', async () => {
    const { mounted } = await open(<SkillCapturesAlert />, { list: () => waiting([capture()], 3) });
    const alert = document.querySelector('[role="alert"]')!;
    expect(alert.querySelector('h3')?.textContent).toBe('3 captured skills are waiting for your approval');
    const link = alert.querySelector('a')!;
    expect(link.textContent).toBe('Review captured skills');
    expect(link.getAttribute('href')).toBe('/fleet/orchestra/skill-captures');
    await mounted.unmount();
  });

  it('shows on the Hermes overview', async () => {
    const { mounted } = await open(<HermesOverviewPage />, { list: () => waiting([capture()]) });
    expect(document.querySelector('[role="alert"] h3')?.textContent).toBe('1 captured skill is waiting for your approval');
    await mounted.unmount();
  });

  it('stays away when nothing waits, and on a Magnus without the review', async () => {
    const none = await open(<SkillCapturesAlert />, { list: () => waiting([]) });
    expect(document.body.textContent).toBe('');
    await none.mounted.unmount();
    sessionStore.reset();
    const missing = await open(<SkillCapturesAlert />, {});
    expect(document.body.textContent).toBe('');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await missing.mounted.unmount();
  });

  it.each([['OPERATOR', true], ['VIEWER', true], ['ADMIN', false]] as const)('asks for nothing as %s with Hermes %s', async (role, hermes) => {
    const { stub, mounted } = await open(<SkillCapturesAlert />, { role, hermes, list: () => waiting([capture()]) });
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(registryRequests(stub)).toEqual([]);
    await mounted.unmount();
  });
});
