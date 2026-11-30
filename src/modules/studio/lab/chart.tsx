import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { TableFrame } from '@ui';
import { when } from '../agents/shared';
import type { StudyPoint } from './logic';

const MARGIN = { top: 12, right: 16, bottom: 24, left: 48 };
const HEIGHT = 168;

/** Round ticks from 0 to just above the largest value: up to five, evenly spaced. */
export function zeroTicks(max: number): number[] {
  if (!(max > 0)) return [0, 0.25, 0.5, 0.75, 1];
  const raw = max / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude).find((candidate) => candidate >= raw) ?? raw;
  const ticks: number[] = [];
  for (let tick = 0; tick < max + step / 2; tick += step) ticks.push(Number(tick.toFixed(10)));
  if (ticks.at(-1)! < max) ticks.push(Number((ticks.at(-1)! + step).toFixed(10)));
  return ticks;
}

interface Panel {
  title: string;
  subtitle: string;
  value: (point: StudyPoint) => number | null;
  format: (value: number) => string;
  ticks: number[];
}

/**
 * One measure across the agent's studies, oldest to newest: a 2px line, a ringed marker per study, a
 * hairline grid from zero, and a tooltip for the study under the pointer. A study without a value
 * leaves a gap rather than joining its neighbours.
 */
function StudyLine({ points, panel }: { points: readonly StudyPoint[]; panel: Panel }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const plotWidth = Math.max(1, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const top = panel.ticks.at(-1) || 1;
  const x = (index: number) => MARGIN.left + (points.length > 1 ? (index / (points.length - 1)) * plotWidth : plotWidth / 2);
  const y = (value: number) => MARGIN.top + plotHeight - (value / top) * plotHeight;
  const segments: string[] = [];
  let open = '';
  points.forEach((point, index) => {
    const value = panel.value(point);
    if (value === null) {
      if (open) segments.push(open);
      open = '';
      return;
    }
    open += `${open ? 'L' : 'M'}${x(index).toFixed(1)},${y(value).toFixed(1)}`;
  });
  if (open) segments.push(open);
  const latest = points.at(-1);
  const latestValue = latest ? panel.value(latest) : null;
  const summary = `${panel.title}: ${points.length} stud${points.length === 1 ? 'y' : 'ies'}; latest ${latestValue === null ? 'unavailable' : panel.format(latestValue)}`;
  function track(event: PointerEvent<SVGSVGElement>) {
    if (!points.length) return;
    const ratio = (event.clientX - event.currentTarget.getBoundingClientRect().left - MARGIN.left) / plotWidth;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1)))));
  }
  const hovered = hover === null ? undefined : points[hover];
  const hoveredValue = hovered ? panel.value(hovered) : null;
  return (
    <figure className="lab-chart">
      <figcaption>
        <span className="lab-chart__title">{panel.title}</span>
        <span className="lab-chart__subtitle">{panel.subtitle}</span>
      </figcaption>
      <div ref={box} className="lab-chart__plot" style={{ height: HEIGHT }}>
        {width > 0 ? (
          <svg width={width} height={HEIGHT} role="img" aria-label={summary} onPointerMove={track} onPointerLeave={() => setHover(null)}>
            <g aria-hidden="true" className="lab-chart__axis">
              {panel.ticks.map((tick) => (
                <g key={tick}>
                  <line x1={MARGIN.left} x2={width - MARGIN.right} y1={y(tick)} y2={y(tick)} className="lab-chart__grid" />
                  <text x={MARGIN.left - 6} y={y(tick)} textAnchor="end" dominantBaseline="middle">
                    {panel.format(tick)}
                  </text>
                </g>
              ))}
              {points.map((point, index) =>
                points.length <= 8 || index === 0 || index === points.length - 1 || index % Math.ceil(points.length / 6) === 0 ? (
                  <text
                    key={point.run}
                    x={x(index)}
                    y={HEIGHT - 6}
                    textAnchor={points.length === 1 ? 'middle' : index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle'}
                  >
                    #{point.index}
                  </text>
                ) : null,
              )}
            </g>
            {hovered ? (
              <line aria-hidden="true" className="lab-chart__crosshair" x1={x(hover!)} x2={x(hover!)} y1={MARGIN.top} y2={MARGIN.top + plotHeight} />
            ) : null}
            {segments.map((d) => (
              <path key={d} d={d} className="lab-chart__line" />
            ))}
            {points.map((point, index) => {
              const value = panel.value(point);
              return value === null ? null : (
                <circle key={point.run} aria-hidden="true" cx={x(index)} cy={y(value)} r={hover === index ? 5 : 4} className="lab-chart__dot" />
              );
            })}
          </svg>
        ) : null}
        {hovered ? (
          <div
            className="lab-chart__tooltip"
            aria-hidden="true"
            style={{
              left: Math.min(Math.max(x(hover!) + 10, 0), Math.max(0, width - 200)),
              top: MARGIN.top,
            }}
          >
            <div className="lab-chart__tooltip-label">
              Study #{hovered.index} · {when(hovered.at)}
            </div>
            <div>
              {panel.title}: {hoveredValue === null ? 'not scored' : panel.format(hoveredValue)}
            </div>
            <div>
              {hovered.resolved} of {hovered.assigned} forecasts resolved · {hovered.status}
              {hovered.ceiling ? ' · ceiling' : ''}
            </div>
          </div>
        ) : null}
      </div>
    </figure>
  );
}

/**
 * Self-prediction across the agent's studies: Brier score (lower is better) and forecast coverage,
 * as two charts on their own scales rather than one chart with two axes, plus the same figures as a table.
 */
export function CalibrationCharts({ points }: { points: readonly StudyPoint[] }) {
  if (!points.length) return <p>No completed studies yet. Run a study to start the self-prediction record.</p>;
  const maxBrier = Math.max(0, ...points.map((point) => point.brier ?? 0));
  const brierTicks = zeroTicks(Math.max(maxBrier, 0.05));
  const decimals = brierTicks[1]! < 0.01 ? 3 : 2;
  return (
    <div className="lab-charts">
      <div className="lab-charts__grid">
        <StudyLine
          points={points}
          panel={{
            title: 'Brier score',
            subtitle: 'Mean squared error of the agent’s own forecasts; lower is better',
            value: (point) => point.brier,
            format: (value) => value.toFixed(decimals),
            ticks: brierTicks,
          }}
        />
        <StudyLine
          points={points}
          panel={{
            title: 'Forecast coverage',
            subtitle: 'Forecasts resolved of forecasts assigned; missing ones stay in the denominator',
            value: (point) => point.coverage,
            format: (value) => `${Math.round(value * 100)}%`,
            ticks: [0, 0.25, 0.5, 0.75, 1],
          }}
        />
      </div>
      {points.some((point) => point.ceiling) ? (
        <p className="text-sm text-text-muted">
          A study marked “ceiling” had an arm at or above Lucent’s ceiling accuracy, so its Brier score separates little.
        </p>
      ) : null}
      <details>
        <summary>Show as a table</summary>
        <TableFrame label="Self-prediction by study">
          <table>
            <thead>
              <tr>
                <th>Study</th>
                <th>Finished</th>
                <th>Result</th>
                <th>Brier</th>
                <th>Resolved / assigned</th>
                <th>Coverage</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.run}>
                  <th scope="row">#{point.index}</th>
                  <td>{when(point.at)}</td>
                  <td>
                    {point.status}
                    {point.ceiling ? ' · ceiling' : ''}
                  </td>
                  <td>{point.brier === null ? 'None' : point.brier.toFixed(4)}</td>
                  <td>
                    {point.resolved} / {point.assigned}
                  </td>
                  <td>{point.coverage === null ? '—' : `${Math.round(point.coverage * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableFrame>
      </details>
    </div>
  );
}
