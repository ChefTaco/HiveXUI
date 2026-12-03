import { describe, expect, it } from 'vitest';
import { heldCaptureRejectRequestSchema, heldCapturesResponseSchema, registryConsentRequestSchema, registryRevisionReviewResponseSchema } from '@contracts/magnus/browser';
import type { CaptureFile, HeldCapture } from './api';
import { capture, review } from './fixtures';
import { approvalEvidence, approvalMessage, EVIDENCE_MAX, EVIDENCE_MIN, filesSummary, formatBytes, hiddenCharacters, inReadingOrder, modeLabel, NOTE_MAX, profileLabel, REASON_MAX, rejectionMessage, revealHidden, waitingHeadline } from './model';

const held = (overrides: Record<string, unknown> = {}) => capture(overrides) as unknown as HeldCapture;
const files = review().files as unknown as CaptureFile[];

describe('the wording of the captured-skill review', () => {
  it('says how many skills wait, in the first line', () => {
    expect(waitingHeadline(3)).toBe('3 captured skills are waiting for your approval');
    expect(waitingHeadline(1)).toBe('1 captured skill is waiting for your approval');
    expect(waitingHeadline(0)).toBe('No captured skills are waiting for your approval');
  });

  it('names the profile, the default home and a profile that is gone', () => {
    expect(profileLabel(held())).toBe('cartographer');
    expect(profileLabel(held({ authorProfileId: '', authorProfileName: null }))).toBe('default profile');
    expect(profileLabel(held({ authorProfileName: null }))).toBe('a profile that no longer exists');
  });

  it('calls a mode what it means and counts the programs', () => {
    expect(modeLabel(493)).toBe('Program, can be run (0755)');
    expect(modeLabel(420)).toBe('Plain file (0644)');
    expect(filesSummary([{ mode: 420 }])).toBe('1 file, not a program');
    expect(filesSummary([{ mode: 420 }, { mode: 420 }])).toBe('2 files, none of them a program');
    expect(filesSummary([{ mode: 420 }, { mode: 493 }, { mode: 420 }])).toBe('3 files, 1 of them a program the agent can run');
    expect(filesSummary([{ mode: 420 }, { mode: 493 }, { mode: 493 }])).toBe('3 files, 2 of them programs the agent can run');
    expect(filesSummary([{ mode: 493 }, { mode: 493 }])).toBe('2 files, all of them programs the agent can run');
    expect(filesSummary([{ mode: 493 }])).toBe('1 file, a program the agent can run');
    expect([formatBytes(1), formatBytes(512), formatBytes(2048), formatBytes(3 * 1024 * 1024)]).toEqual(['1 byte', '512 bytes', '2.0 kB', '3.0 MB']);
  });

  it('says in the first paragraph what approving does, and names the programs', () => {
    const [first, ...rest] = approvalMessage(held()).split('\n\n');
    expect(first).toBe('Magnus will install draw-maps (revision 2) on the other hosts whose profiles are assigned this skill. Each host does that on its next sync, usually within a few minutes.');
    expect(rest).toEqual([
      'Its tags (writers) also assign it to every profile in those groups.',
      'It has 2 files, 1 of them a program the agent can run: scripts/draw.sh.',
      'You cannot take an approval back in the UI.',
    ]);
    expect(approvalMessage(held({ tags: [] }))).not.toContain('tags');
  });

  it('says what rejecting does and that nothing is deleted on the host', () => {
    expect(rejectionMessage(held())).toBe('No other host will get draw-maps (revision 2), and this revision can no longer be approved.\n\nNothing is deleted on node-1: the skill stays in the profile that captured it. If it is changed there again, the new version comes back here for review.');
    expect(rejectionMessage(held({ sourceHost: null }))).toContain('Nothing is deleted on an unknown host');
  });

  it('writes evidence Magnus accepts: what was shown, the artifact hash and the note', () => {
    const plain = approvalEvidence(held(), files, '   ');
    expect(plain).toBe(`Approved in the UI after its files were shown: 2 files, 1 of them a program the agent can run. Artifact SHA-256 ${'a'.repeat(64)}.`);
    expect(plain.length).toBeGreaterThanOrEqual(EVIDENCE_MIN);
    expect(approvalEvidence(held(), files, ' The script only calls the map tool. ')).toBe(`${plain} Note: The script only calls the map tool.`);
    expect(approvalEvidence(held(), files, 'x'.repeat(5000)).length).toBeLessThanOrEqual(EVIDENCE_MAX);
    expect(approvalEvidence(held(), files, 'x'.repeat(5000))).toContain(`Note: ${'x'.repeat(NOTE_MAX)}`);
  });

  it('puts SKILL.md first and finds characters that hide what a script does', () => {
    expect(inReadingOrder([{ path: 'scripts/draw.sh' }, { path: 'notes.txt' }, { path: 'SKILL.md' }]).map((file) => file.path)).toEqual(['SKILL.md', 'notes.txt', 'scripts/draw.sh']);
    expect(hiddenCharacters('echo safe\n')).toBe(0);
    const tricky = 'echo ‮evil‬ ​done﻿';
    expect(hiddenCharacters(tricky)).toBe(4);
    expect(revealHidden(tricky)).toBe('echo <U+202E>evil<U+202C> <U+200B>done<U+FEFF>');
  });
});

describe('the Magnus contract of the review routes', () => {
  it('accepts what Magnus sends and strips what it does not publish', () => {
    const listed = heldCapturesResponseSchema.parse({ success: true, data: { total: 1, captures: [{ ...capture(), internal: 'not for the page' }] } });
    expect(listed.data.captures[0]).toEqual(capture());
    const read = registryRevisionReviewResponseSchema.parse({ success: true, data: { ...review(), internal: 'not for the page' } });
    expect(read.data).toEqual(review());
  });
  it('has the limits the page counts against', () => {
    const evidence = (length: number) => registryConsentRequestSchema.safeParse({ evidence: 'x'.repeat(length) }).success;
    expect([EVIDENCE_MIN - 1, EVIDENCE_MIN, EVIDENCE_MAX, EVIDENCE_MAX + 1].map(evidence)).toEqual([false, true, true, false]);
    const reason = (length: number) => heldCaptureRejectRequestSchema.safeParse({ reason: 'x'.repeat(length) }).success;
    expect([REASON_MAX, REASON_MAX + 1].map(reason)).toEqual([true, false]);
  });
  it('refuse a file mode Magnus never stores, rather than guess what it means', () => {
    expect(heldCapturesResponseSchema.safeParse({ success: true, data: { total: 1, captures: [capture({ files: [{ path: 'SKILL.md', mode: 511, size: 1, sha256: 'b'.repeat(64) }] })] } }).success).toBe(false);
  });
});
