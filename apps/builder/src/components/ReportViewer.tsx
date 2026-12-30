import { useEffect, useRef, useState } from 'react';

import { agentBrief, describeChange, formatDuration, readReport } from '../report.ts';
import type { ReportRun, ReportView } from '../report.ts';

type State =
  | { kind: 'empty' }
  | { kind: 'loading'; name: string }
  | { kind: 'error'; reason: string }
  | { kind: 'ready'; report: ReportView; fileName: string; images: Map<string, string> };

const OUTCOME: Record<ReportView['outcome'], { label: string; tone: string }> = {
  passed: { label: 'Passed', tone: 'ok' },
  failed: { label: 'Failed: product regression', tone: 'bad' },
  skipped: { label: 'Skipped: no journeys configured', tone: 'neutral' },
  error: { label: 'Could not run: infrastructure problem', tone: 'warn' },
};

export function ReportViewer() {
  const [state, setState] = useState<State>({ kind: 'empty' });
  const [copied, setCopied] = useState(false);
  const urls = useRef<string[]>([]);

  useEffect(
    () => () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
    },
    [],
  );

  const open = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return;
    const all = Array.from(files);
    const json = all.find((file) => file.name.toLowerCase().endsWith('.json'));
    if (!json) {
      setState({ kind: 'error', reason: 'Choose the report.json file from the flowguard-report folder.' });
      return;
    }
    setState({ kind: 'loading', name: json.name });
    setCopied(false);
    try {
      const result = readReport(await json.text());
      if (!result.ok) {
        setState({ kind: 'error', reason: result.reason });
        return;
      }
      for (const url of urls.current) URL.revokeObjectURL(url);
      urls.current = [];
      const images = new Map<string, string>();
      for (const file of all) {
        if (!file.name.toLowerCase().endsWith('.png')) continue;
        const url = URL.createObjectURL(file);
        urls.current.push(url);
        images.set(file.name, url);
      }
      setState({ kind: 'ready', report: result.report, fileName: json.name, images });
    } catch {
      setState({ kind: 'error', reason: 'The file could not be read.' });
    }
  };

  const picker = (
    <div className="picker">
      <label className="button button--primary" htmlFor="report-files">
        Open report.json
      </label>
      <input
        id="report-files"
        className="visually-hidden"
        type="file"
        accept=".json,.png,application/json,image/png"
        multiple
        onChange={(event) => {
          void open(event.target.files);
          event.target.value = '';
        }}
      />
      <p className="hint">
        Pick <code>report.json</code> from your <code>flowguard-report</code> folder. Select the screenshots in the same dialog to see them
        here. Files are read in this tab and are not uploaded.
      </p>
    </div>
  );

  if (state.kind === 'empty') {
    return (
      <section className="results" aria-labelledby="results-title">
        <h2 id="results-title">Results of a real run</h2>
        <div className="empty">
          <p className="empty__title">No report open</p>
          <p>
            Run <code>node flowguard/bin/flowguard.mjs run</code> first. It writes <code>flowguard-report/report.json</code>. This page only
            shows what that file contains.
          </p>
          {picker}
        </div>
      </section>
    );
  }

  if (state.kind === 'loading') {
    return (
      <section className="results" aria-labelledby="results-title" aria-busy="true">
        <h2 id="results-title">Results of a real run</h2>
        <p role="status" className="loading">
          Reading {state.name}…
        </p>
      </section>
    );
  }

  if (state.kind === 'error') {
    return (
      <section className="results" aria-labelledby="results-title">
        <h2 id="results-title">Results of a real run</h2>
        <div className="notice notice--bad" role="alert">
          <strong>That file could not be shown.</strong> {state.reason}
        </div>
        {picker}
      </section>
    );
  }

  const { report, images } = state;
  const outcome = OUTCOME[report.outcome];
  const failedRun: ReportRun | undefined = report.results.find((run) => run.status === 'failed' && run.failure);
  const failure = failedRun?.failure;
  const blocked = new Map<string, number>();
  for (const run of report.results) for (const entry of run.blockedHosts ?? []) blocked.set(entry.host, (blocked.get(entry.host) ?? 0) + entry.count);

  const copyBrief = async (): Promise<void> => {
    if (!failedRun) return;
    try {
      await navigator.clipboard.writeText(agentBrief(report, failedRun));
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section className="results" aria-labelledby="results-title">
      <div className="results__head">
        <h2 id="results-title">Results of a real run</h2>
        {picker}
      </div>

      <div className={`verdict verdict--${outcome.tone}`} data-testid="report-outcome">
        <p className="verdict__label">{outcome.label}</p>
        <p className="verdict__meta">
          {report.summary.runs} {report.summary.runs === 1 ? 'run' : 'runs'}: {report.summary.passed} passed, {report.summary.failed} failed
          {report.summary.errors > 0 ? `, ${report.summary.errors} could not run` : ''}. Exit code {report.exitCode}.{' '}
          {report.origin ? `Tested ${report.origin}. ` : ''}
          {report.browser ? `Chromium ${report.browser.version}. ` : ''}
          Took {formatDuration(report.durationMs)}.
        </p>
      </div>

      {report.infrastructure.length > 0 && (
        <div className="notice notice--warn">
          <strong>FlowGuard could not do its job. This says nothing about the app.</strong>
          <ul>
            {report.infrastructure.map((entry, index) => (
              <li key={index}>
                {entry.message}
                {entry.hint ? ` ${entry.hint}` : ''}
                {entry.details.length > 0 && (
                  <ul>
                    {entry.details.map((detail, i) => (
                      <li key={i}>{detail}</li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {failedRun && failure && (
        <article className="broken" aria-labelledby="broken-title">
          <p className="broken__where">
            First broken step, <code>{failedRun.file}:{failure.step.line}</code>
          </p>
          <h3 id="broken-title">{failure.title}</h3>
          <p className="broken__context">
            {failedRun.journey}, {failedRun.viewport.name} {failedRun.viewport.width}×{failedRun.viewport.height}. Step {failure.step.index} of{' '}
            {failedRun.steps.length}: <code>{failure.step.action}</code> ({failure.step.summary}) on <code>{failure.pagePath}</code>.
          </p>

          <div className="versus">
            <div className="versus__side versus__side--expected">
              <h4>Expected</h4>
              <p data-testid="report-expected">{failure.expected}</p>
            </div>
            <div className="versus__side versus__side--observed">
              <h4>Observed</h4>
              <p data-testid="report-observed">{failure.observed}</p>
            </div>
          </div>

          {failure.fields && failure.fields.length > 0 && (
            <ul className="chips" aria-label="Affected fields">
              {failure.fields.map((field) => (
                <li key={field.label}>{describeChange(field)}</li>
              ))}
            </ul>
          )}

          <div className="hintbox">
            <h4>Where to look</h4>
            <p>{failure.hint}</p>
            {failure.pageErrors.length > 0 && <p>The page also threw: {failure.pageErrors.join(' / ')}</p>}
          </div>

          <div className="broken__actions">
            <button type="button" className="button" onClick={() => void copyBrief()}>
              {copied ? 'Brief copied' : 'Copy a brief for a coding agent'}
            </button>
            {report.reproduce && (
              <p className="hint">
                Run it again with <code>{report.reproduce}</code>
              </p>
            )}
          </div>

          <h4>What the user did before it broke</h4>
          <ol className="replay">
            {failedRun.steps.map((step) => (
              <li key={step.index} className={`replay__step replay__step--${step.status}`}>
                <span>{step.summary}</span>
                <span className="replay__meta">
                  line {step.line}, {step.status === 'passed' ? 'passed' : step.status === 'failed' ? 'failed here' : 'not run'}
                </span>
              </li>
            ))}
          </ol>

          {failure.screenshot &&
            (images.has(failure.screenshot) ? (
              <figure className="shot">
                <img src={images.get(failure.screenshot)} alt={`The page when step ${failure.step.index} failed`} />
                <figcaption>{failure.screenshot}, from your report folder</figcaption>
              </figure>
            ) : (
              <p className="hint">
                A screenshot was saved as <code>{failure.screenshot}</code>. Open the report again and select that file too to see it here.
              </p>
            ))}
        </article>
      )}

      {report.results.length > 0 && (
        <div className="runs">
          <h3>All runs</h3>
          <div className="tablewrap" tabIndex={0} role="region" aria-label="All runs">
            <table>
              <thead>
                <tr>
                  <th scope="col">Result</th>
                  <th scope="col">Journey</th>
                  <th scope="col">Viewport</th>
                  <th scope="col">Steps</th>
                  <th scope="col">Time</th>
                </tr>
              </thead>
              <tbody>
                {report.results.map((run, index) => (
                  <tr key={index}>
                    <td>
                      <span className={`pill pill--${run.status}`}>{run.status === 'passed' ? 'Pass' : run.status === 'failed' ? 'Fail' : 'Error'}</span>
                    </td>
                    <td>{run.journey}</td>
                    <td>{run.viewport.name}</td>
                    <td>
                      {run.steps.filter((step) => step.status === 'passed').length}/{run.steps.length}
                    </td>
                    <td>{formatDuration(run.durationMs)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <dl className="facts">
        {report.journeys.digest && (
          <div>
            <dt>Journeys digest</dt>
            <dd>
              <code>sha256:{report.journeys.digest}</code>
              <span className="hint"> The same digest on a failing and a passing commit means the tests were not changed in between.</span>
            </dd>
          </div>
        )}
        {blocked.size > 0 && (
          <div>
            <dt>Blocked requests to other origins</dt>
            <dd>{[...blocked.entries()].map(([host, count]) => `${host} (${count})`).join(', ')}</dd>
          </div>
        )}
        {(report.browserBlockedHosts ?? []).length > 0 && (
          <div>
            <dt>Refused background traffic of the browser itself</dt>
            <dd>
              {(report.browserBlockedHosts ?? []).map((entry) => `${entry.host} (${entry.count})`).join(', ')}
              <span className="hint"> No page asked for these. Some Chromium builds contact their own services.</span>
            </dd>
          </div>
        )}
        {report.notes.map((note, index) => (
          <div key={index}>
            <dt>Note</dt>
            <dd>{note}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
