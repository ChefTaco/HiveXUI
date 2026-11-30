import { FlaskConical } from 'lucide-react';
import { Badge, EmptyState, PageHeader, Panel, buttonClass } from '@ui';
import { useMagnusResource } from '../../magnus/api/use-resource';
import { listAgents } from '../api/endpoints';
import { Loaded } from '../agents/shared';
import { StudioLink } from '../link';
import { agentHref, labHref } from '../routes';
import { CognitiveLab } from './lab';
import './lab.css';

/** /studio/lab[/:agentRef] and /studio/p/:projectId/lab[/:agentRef]: the agent picker, then one agent's Lab. */
export function CognitiveLabPage({ agentRef, projectId }: { agentRef?: string | undefined; projectId?: string | undefined }) {
  const agents = useMagnusResource((signal) => listAgents(signal), []);
  const agent = agents.data?.agents.find((item) => item.agent_ref === agentRef);
  return (
    <div className="page-stack">
      <PageHeader
        eyebrow="Ardent Project Studio"
        title="Cognitive Lab"
        description={
          agentRef
            ? `${agent?.display_name ?? agentRef}: its self-model, self-prediction record, safety reviews and development, from Lucent.`
            : 'Pick an agent to see what Lucent has learned about it, test its beliefs and review its strategies.'
        }
        actions={
          agentRef ? (
            <>
              <StudioLink href={labHref(undefined, projectId)} className={buttonClass({ className: 'no-underline' })}>
                All agents
              </StudioLink>
              <StudioLink href={agentHref(agentRef, projectId)} className={buttonClass({ className: 'no-underline' })}>
                Agent Studio
              </StudioLink>
            </>
          ) : undefined
        }
      />
      {agentRef ? (
        // The Lab needs only the agent reference; Studio's agent list only names it.
        <CognitiveLab key={agentRef} agentRef={agentRef} projectId={projectId} />
      ) : (
        <Loaded resource={agents} title="Agents unavailable">
          {(list) =>
            list.agents.length ? (
              <Panel title="Agents">
                <nav aria-label="Choose an agent" className="lab-picker">
                  {list.agents.map((item) => (
                    <StudioLink key={item.agent_ref} href={labHref(item.agent_ref, projectId)} className={buttonClass({ className: 'no-underline' })}>
                      {item.display_name}
                      <Badge tone={item.available ? 'success' : 'neutral'}>{item.available ? 'Running' : 'Unavailable'}</Badge>
                    </StudioLink>
                  ))}
                </nav>
              </Panel>
            ) : (
              <EmptyState framed icon={<FlaskConical className="size-6" />} title="No agents" message="Magnus reports no Ardent agents for Studio." />
            )
          }
        </Loaded>
      )}
    </div>
  );
}
