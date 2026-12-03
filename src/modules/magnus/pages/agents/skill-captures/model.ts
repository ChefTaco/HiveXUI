// How a captured skill reads on screen, in plain words. Nothing here talks to the API.
import type { CaptureFile, HeldCapture } from './api';

// The limits of Magnus's request schemas (registryConsentRequestSchema and heldCaptureRejectRequestSchema in
// contracts/magnus), as numbers the page can count against. model.test.ts holds them to the contract.
export const EVIDENCE_MIN = 20;
export const EVIDENCE_MAX = 2000;
export const REASON_MAX = 500;

const EXECUTABLE = 493;
/** The most a typed note may hold, so the evidence Magnus stores stays within its limit. */
export const NOTE_MAX = 1500;

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`;

/** The first line of the page and of the overview alert: how many captures wait. */
export function waitingHeadline(total: number): string {
  if (total === 0) return 'No captured skills are waiting for your approval';
  return total === 1 ? '1 captured skill is waiting for your approval' : `${total} captured skills are waiting for your approval`;
}

export const hostLabel = (capture: Pick<HeldCapture, 'sourceHost'>): string => capture.sourceHost ?? 'an unknown host';

/** The profile that captured the skill. An empty id is the installation's default home. */
export function profileLabel(capture: Pick<HeldCapture, 'authorProfileId' | 'authorProfileName'>): string {
  if (capture.authorProfileName) return capture.authorProfileName;
  return capture.authorProfileId === '' ? 'default profile' : 'a profile that no longer exists';
}

export const isExecutable = (file: { mode: number }): boolean => file.mode === EXECUTABLE;
/** A file's mode in words, with the octal an administrator knows from `ls -l`. */
export const modeLabel = (mode: number): string => (mode === EXECUTABLE ? 'Program, can be run (0755)' : 'Plain file (0644)');

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return plural(bytes, 'byte', 'bytes');
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} kB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "3 files, 1 of them a program the agent can run" */
export function filesSummary(files: ReadonlyArray<{ mode: number }>): string {
  const programs = files.filter(isExecutable).length;
  const count = plural(files.length, 'file', 'files');
  if (programs === 0) return files.length === 1 ? `${count}, not a program` : `${count}, none of them a program`;
  if (programs === files.length) return files.length === 1 ? `${count}, a program the agent can run` : `${count}, all of them programs the agent can run`;
  return `${count}, ${programs} of them ${programs === 1 ? 'a program' : 'programs'} the agent can run`;
}

// Characters that change how text is drawn without being seen: direction overrides and isolates, and
// zero-width characters. In a script they can make the text on screen differ from what runs.
const HIDDEN = /[​-‏‪-‮⁠-⁤⁦-⁩﻿]/gu;
/** How many hidden or direction-changing characters a file's text holds. */
export const hiddenCharacters = (text: string): number => text.match(HIDDEN)?.length ?? 0;
/** The text with each such character shown as its code point, so nothing on screen hides what a file holds. */
export const revealHidden = (text: string): string => text.replace(HIDDEN, (character) => `<U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}>`);

/** SKILL.md first, then the rest by path: what the skill says it does before what it ships. */
export function inReadingOrder<T extends { path: string }>(files: readonly T[]): T[] {
  return [...files].sort((left, right) => Number(right.path === 'SKILL.md') - Number(left.path === 'SKILL.md') || left.path.localeCompare(right.path));
}

/** What approving will do, for the confirmation. The first paragraph says what happens. */
export function approvalMessage(capture: HeldCapture): string {
  const programs = capture.files.filter(isExecutable).map((file) => file.path);
  return [
    `Magnus will install ${capture.slug} (revision ${capture.revision}) on the other hosts whose profiles are assigned this skill. Each host does that on its next sync, usually within a few minutes.`,
    ...(capture.tags.length ? ['', `Its tags (${capture.tags.join(', ')}) also assign it to every profile in those groups.`] : []),
    '',
    `It has ${filesSummary(capture.files)}${programs.length ? `: ${programs.join(', ')}` : ''}.`,
    '',
    'You cannot take an approval back in the UI.',
  ].join('\n');
}

/** What rejecting will do, for the confirmation. */
export function rejectionMessage(capture: HeldCapture): string {
  const host = hostLabel(capture);
  return [
    `No other host will get ${capture.slug} (revision ${capture.revision}), and this revision can no longer be approved.`,
    '',
    `Nothing is deleted on ${host}: the skill stays in the profile that captured it. If it is changed there again, the new version comes back here for review.`,
  ].join('\n');
}

/**
 * The evidence Magnus stores with an approval. It states what the UI showed before the button could be
 * pressed, and carries the administrator's own note when there is one.
 */
export function approvalEvidence(capture: Pick<HeldCapture, 'sha256'>, files: readonly CaptureFile[], note: string): string {
  const shown = `Approved in the UI after its files were shown: ${filesSummary(files)}. Artifact SHA-256 ${capture.sha256}.`;
  const trimmed = note.trim().slice(0, NOTE_MAX).trim();
  return (trimmed ? `${shown} Note: ${trimmed}` : shown).slice(0, EVIDENCE_MAX);
}
