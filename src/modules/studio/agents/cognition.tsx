import { ArrowUpRight } from 'lucide-react';
import { buttonClass } from '@ui';
import { StudioLink } from '../link';
import { CognitiveLab } from '../lab/lab';
import { labHref } from '../routes';
import type { AgentContext } from './page';

/** Agent Studio's Cognitive Lab tab: the same Lab as the top-level area, for this agent. */
export function CognitionTab({ context }: { context: AgentContext }) {
  return (
    <div className="page-stack">
      <div>
        <StudioLink href={labHref(context.agentRef, context.projectId)} className={buttonClass({ className: 'no-underline' })}>
          Open in the Cognitive Lab area
          <ArrowUpRight className="btn-ico" aria-hidden="true" />
        </StudioLink>
      </div>
      <CognitiveLab agentRef={context.agentRef} projectId={context.projectId} />
    </div>
  );
}
