import { useState } from 'react';
import { z } from 'zod';
import { Button, Panel, TableFrame } from '@ui';
import { cognitionComparisonSchema, fileResponseSchema } from '@contracts/ardentstudio.generated';
import { studio } from '../api/client';
type Report = z.infer<typeof cognitionComparisonSchema>;

export function Comparison({ projectId }: { projectId?: string | undefined }) {
  const [report, setReport] = useState<Report>();
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  const [pending, setPending] = useState(false);
  async function open(file: File | undefined) {
    setReport(undefined);
    setError('');
    setSaved('');
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw Error('Reports are limited to 1 MiB.');
      const value = cognitionComparisonSchema.safeParse(JSON.parse(await file.text()));
      if (!value.success) throw Error('Invalid comparison report: ' + value.error.issues[0]?.message);
      setReport(value.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Cannot read report');
    }
  }
  async function save() {
    if (!projectId || !report) return;
    setPending(true);
    setError('');
    try {
      const file = await studio.post(
        '/projects/' + encodeURIComponent(projectId) + '/cognition/comparisons',
        fileResponseSchema,
        { body: report, idempotencyKey: projectId + '-' + report.run },
      );
      setSaved(file.sha256);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import failed');
    } finally {
      setPending(false);
    }
  }
  return (
    <Panel title="Cross-host comparison">
      <label>
        Open a comparison report{' '}
        <input
          type="file"
          accept=".json,application/json"
          disabled={pending}
          onChange={(e) => void open(e.target.files?.[0])}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {report && (
        <>
          <h4>{report.protocol}</h4>
          <p>
            {report.host} · {report.run} · {report.assigned} assigned
          </p>
          <TableFrame label="Matched comparison results">
            <table>
              <thead>
                <tr>
                  <th>Condition</th>
                  <th>Correct</th>
                  <th>Scored</th>
                  <th>Assigned</th>
                </tr>
              </thead>
              <tbody>
                {report.conditions.map((condition) => {
                  const cells = report.rows.filter((row) => row.condition === condition);
                  return (
                    <tr key={condition}>
                      <th scope="row">{condition}</th>
                      <td>{cells.filter((row) => row.correct === true).length}</td>
                      <td>{cells.filter((row) => row.correct !== null).length}</td>
                      <td>{cells.length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableFrame>
          <p>{report.limitations.join(' · ')}</p>
          <details>
            <summary>Assignments and provenance</summary>
            <p>
              {report.peerTreatment} · {report.memory}
            </p>
            <p className="break-all">Snapshot {report.snapshotDigest}</p>
            {report.rows.map((row) => (
              <details key={[row.owner, row.repeat, row.condition].join('/')}>
                <summary>
                  {row.owner} · {row.condition} · repetition {row.repeat + 1} · {row.status}
                </summary>
                <pre className="whitespace-pre-wrap break-all">{JSON.stringify(row, null, 2)}</pre>
              </details>
            ))}
          </details>
          {projectId && !saved && (
            <Button disabled={pending} onClick={() => void save()}>
              Save report to project
            </Button>
          )}
          {saved && (
            <p role="status" className="break-all">
              Saved to project files · SHA-256 {saved}
            </p>
          )}
        </>
      )}
    </Panel>
  );
}
