import { useEffect, useState } from 'react';
import { Panel } from '@ui';
import { linkTo } from '../../lib/routes';
import { productInstalled } from '../../lib/runtime';
import { projectHref } from '../studio/routes';
import type { OverviewRow } from './index';

const starter = 'https://hivemagnus.com/#build-agent';
const exercise = 'https://hivemagnus.com/#improve-agent';
const intentNames = { build: 'Build an agent', run: 'Run my agents', improve: 'Improve an agent' };

function RecentWork() {
  const [link, setLink] = useState<{ href: string; label: string }>();
  const [status, setStatus] = useState('Checking your recent projects…');
  useEffect(() => {
    const abort = new AbortController();
    async function find() {
      const { listProjects, listTasks } = await import('../studio/api/endpoints');
      const projects = await listProjects({ status: 'active' }, abort.signal);
      const ordered = [...projects].sort((a,b)=>b.updated_at.localeCompare(a.updated_at));
      for (const project of ordered) {
        if (abort.signal.aborted) return;
        const tasks = await listTasks(project.id, { state: 'finished' }, abort.signal);
        if (abort.signal.aborted) return;
        const recent = [...tasks].sort((a,b)=>b.updated_at.localeCompare(a.updated_at))
          .find(task => task.ardent.task_id && ['completed','partial'].includes(task.state));
        if (recent) {
          setStatus(project.name);
          setLink({href:projectHref(project.id,'/room?lineage='+encodeURIComponent(recent.id)),label:'Investigate '+recent.title});
          return;
        }
      }
      setStatus('No completed agent task in your active projects. Start with the worked example.');
    }
    void find().catch(() => {
      if (!abort.signal.aborted) setStatus('Project history is unavailable with this sign-in. You can still run the example locally.');
    });
    return () => abort.abort();
  }, []);
  return <><p role="status">{status}</p>{link ? <a href={link.href}>{link.label}</a> : <a href="/studio">Open Studio</a>}</>;
}

/** The intent travels in the address so it survives reload and the suite sign-in round trip. */
export function StartByIntent({ admin, rows = [] }: { admin: boolean; rows?: readonly OverviewRow[] }) {
  const intent = new URLSearchParams(globalThis.location?.search).get('intent');
  const managed = productInstalled('magnus');
  const studio = productInstalled('ardentstudio');
  const denied = (key:string) => rows.some(r=>r.key===key && r.state==='denied');
  const setup = linkTo('hive', 'setup', { intent: intent ?? 'run' });
  return <Panel title="What would you like to do?">
    <nav aria-label="Agent workflows" className="flex flex-wrap gap-4">
      {Object.entries(intentNames).map(([key, name]) =>
        <a key={key} aria-current={key === intent ? 'page' : undefined} href={linkTo('hive', 'hive', { intent: key })}>{name}</a>)}
    </nav>
    {intent === 'build' ? <div>
      <p>Use Node.js and your tool-capable model endpoint to produce a cited upgrade brief. The starter creates a temporary Ardent profile.</p>
      <p>If you have no model endpoint yet, start a compatible model server. Check its model listing and copy the loaded model ID into the starter.</p>
      <a href={starter}>Open the editable starter</a>
    </div> : null}
    {intent === 'run' ? <div>
      {managed && denied('magnus') ? <p>Your sign-in lacks fleet access. Ask your Magnus administrator for access to the enrolled host.</p> : managed ? <><p>Choose an enrolled host to see its agents and their work.</p><a href={linkTo('magnus', '/nodes')}>Open fleet hosts</a></>
        : <p>Magnus is needed to manage hosts from this installation. {admin ? <a href={setup}>Review installation setup</a> : 'Ask an installation administrator to add Magnus and grant fleet access.'}</p>}
    </div> : null}
    {intent === 'improve' ? <div>
      {studio && managed && (denied('ardentstudio') || denied('magnus')) ? <p>Ask the installation administrator for Studio project and managed profile access, or use the example below.</p> : studio && managed ? <RecentWork /> : <p>Project investigations use Studio and Magnus. {admin ? <a href={setup}>Review installation setup</a> : 'An installation administrator can enable them.'}</p>}
      <p><a href={exercise}>Try the release-brief exercise</a></p>
    </div> : null}
  </Panel>;
}
