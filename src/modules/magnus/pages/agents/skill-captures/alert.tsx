import { ShieldAlert } from 'lucide-react';
import { Panel, buttonClass } from '@ui';
import { useMagnusResource } from '../../../api/use-resource';
import { PageItem } from '../../../effects';
import Link from '../../../navigation';
import { ADMIN_ONLY, useMagnusSession } from '../../../session';
import { listHeldCaptures } from './api';
import { waitingHeadline } from './model';

export const SKILL_CAPTURES_PATH = '/orchestra/skill-captures';
const POLL_MS = 5 * 60_000;

/**
 * For an overview: how many captured skills wait for this administrator, with the way to review them.
 * Nothing is requested or shown for another role, with Hermes off, on a Magnus without the review, or
 * while none wait.
 */
export function SkillCapturesAlert() {
  const { can, hermes } = useMagnusSession();
  const enabled = can(ADMIN_ONLY) && hermes;
  const waiting = useMagnusResource((signal) => listHeldCaptures(signal), [], { enabled, pollMs: POLL_MS });
  const total = enabled ? waiting.data?.total ?? 0 : 0;
  if (total === 0) return null;
  return (
    <PageItem>
      <div role="alert">
        <Panel
          tone="warning"
          glow="warning"
          className="panel-corners [--panel-corner-color:var(--warning)]"
          title={<span className="flex items-center gap-2"><ShieldAlert aria-hidden="true" className="size-4 text-warning" />{waitingHeadline(total)}</span>}
          description="A Hermes agent wrote or changed them on one host. The other hosts get them only after you approve."
          actions={<Link href={SKILL_CAPTURES_PATH} className={buttonClass({ size: 'sm' })}>Review captured skills</Link>}
        />
      </div>
    </PageItem>
  );
}
