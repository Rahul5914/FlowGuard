import { useEffect, useMemo, useRef, useState } from 'react';

import { journeyFileName } from '../../../flowguard/src/journey/index.ts';
import type { Issue } from '../../../flowguard/src/journey/index.ts';
import { FindingForm } from './components/FindingForm.tsx';
import { ReplayGuide } from './components/ReplayGuide.tsx';
import { ReportViewer } from './components/ReportViewer.tsx';
import { StepsEditor } from './components/StepsEditor.tsx';
import { YamlPanel } from './components/YamlPanel.tsx';
import {
  changeAction,
  clearStored,
  emptyDraft,
  exampleDraft,
  guardRoles,
  importYaml,
  loadStoredDraft,
  loadStoredPrivate,
  newStep,
  render,
  storeDraft,
  storePrivate,
} from './model.ts';
import type { Draft, PrivateFields } from './model.ts';

type View = 'author' | 'results';
type ImportState = { kind: 'idle' } | { kind: 'loading'; name: string } | { kind: 'done'; name: string } | { kind: 'failed'; name: string; issues: Issue[] };

function initial(): { draft: Draft; privateFields: PrivateFields } {
  const stored = loadStoredDraft();
  if (stored) return { draft: stored, privateFields: loadStoredPrivate() };
  return exampleDraft();
}

export function App() {
  const start = useMemo(initial, []);
  const [view, setView] = useState<View>('author');
  const [draft, setDraft] = useState<Draft>(start.draft);
  const [privateFields, setPrivateFields] = useState<PrivateFields>(start.privateFields);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [importState, setImportState] = useState<ImportState>({ kind: 'idle' });
  const [announcement, setAnnouncement] = useState('');
  const [copied, setCopied] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => storeDraft(draft), [draft]);
  useEffect(() => storePrivate(privateFields), [privateFields]);

  const rendered = useMemo(() => render(draft, privateFields, includePrivate), [draft, privateFields, includePrivate]);
  const roles = useMemo(() => guardRoles(draft.steps), [draft.steps]);
  const findingErrors = useMemo(() => {
    const find = (pattern: RegExp): string | undefined => rendered.generalIssues.find((issue) => pattern.test(issue.message))?.message;
    const viewports = find(/[Vv]iewport/);
    const out: { name?: string; goal?: string; viewports?: string } = {};
    const name = find(/^"journey"/);
    const goal = find(/^"goal"/);
    if (name) out.name = name;
    if (goal) out.goal = goal;
    if (viewports) out.viewports = viewports;
    return out;
  }, [rendered.generalIssues]);

  const patchDraft = (patch: Partial<Draft>): void => {
    setDraft((current) => ({ ...current, ...patch }));
    setCopied(false);
  };

  const replaceAll = (next: { draft: Draft; privateFields: PrivateFields }, message: string): void => {
    setDraft(next.draft);
    setPrivateFields(next.privateFields);
    setIncludePrivate(false);
    setCopied(false);
    setAnnouncement(message);
  };

  const exportFile = (): void => {
    if (!rendered.ok) return;
    const blob = new Blob([rendered.yaml], { type: 'application/yaml' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = journeyFileName(draft.name);
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    setAnnouncement(`Exported ${link.download}.`);
  };

  const copyYaml = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(rendered.yaml);
      setCopied(true);
      setAnnouncement('YAML copied to the clipboard.');
    } catch {
      setAnnouncement('The browser did not allow copying. Select the text in the preview instead.');
    }
  };

  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    setImportState({ kind: 'loading', name: file.name });
    try {
      const result = importYaml(await file.text());
      if (!result.ok) {
        setImportState({ kind: 'failed', name: file.name, issues: result.issues });
        return;
      }
      // The visible notice below is a status region itself, so nothing extra is announced here.
      replaceAll({ draft: result.draft, privateFields: result.privateFields }, '');
      setImportState({ kind: 'done', name: file.name });
    } catch {
      setImportState({ kind: 'failed', name: file.name, issues: [{ line: 1, col: 1, message: 'The file could not be read.' }] });
    }
  };

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="bar">
        <div className="bar__brand">
          <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true">
            <rect width="32" height="32" rx="4" fill="#12161d" />
            <path d="M12 7H8v18h4M20 7h4v18h-4" fill="none" stroke="#7f93ff" strokeWidth="3" />
            <circle cx="16" cy="16" r="3" fill="#fff" />
          </svg>
          <div>
            <p className="bar__name">FlowGuard Builder</p>
            <p className="bar__tag">Turn what you saw in a session replay into a check that runs on every pull request.</p>
          </div>
        </div>
        <nav className="tabs" aria-label="Views">
          <button type="button" aria-current={view === 'author' ? 'page' : undefined} onClick={() => setView('author')}>
            Write a journey
          </button>
          <button type="button" aria-current={view === 'results' ? 'page' : undefined} onClick={() => setView('results')}>
            Read a report
          </button>
        </nav>
      </header>

      <p className="visually-hidden" role="status" aria-live="polite" data-testid="announcer">
        {announcement}
      </p>

      <main id="main">
        {view === 'results' ? (
          <ReportViewer />
        ) : (
          <div className="workspace">
            <div className="workspace__edit">
              <div className="toolbar" role="group" aria-label="Journey file">
                <button type="button" className="button" onClick={() => fileInput.current?.click()}>
                  Import YAML
                </button>
                <input
                  ref={fileInput}
                  className="visually-hidden"
                  type="file"
                  accept=".yaml,.yml,text/yaml,application/yaml"
                  aria-label="Import a journey file"
                  onChange={(event) => {
                    void importFile(event.target.files?.[0]);
                    event.target.value = '';
                  }}
                />
                <button type="button" className="button" onClick={() => replaceAll(exampleDraft(), 'Example journey loaded.')}>
                  Load the example
                </button>
                <button
                  type="button"
                  className="button"
                  onClick={() => {
                    clearStored();
                    replaceAll({ draft: emptyDraft(), privateFields: { replay: '', notes: '' } }, 'Started an empty journey.');
                    setImportState({ kind: 'idle' });
                  }}
                >
                  Start empty
                </button>
              </div>

              {importState.kind === 'loading' && (
                <p className="loading" role="status">
                  Reading {importState.name}…
                </p>
              )}
              {importState.kind === 'done' && (
                <p className="notice notice--ok" role="status">
                  Imported {importState.name}. Comments in the file are not kept.
                </p>
              )}
              {importState.kind === 'failed' && (
                <div className="notice notice--bad" role="alert">
                  <strong>{importState.name} was not imported.</strong> Your current journey is unchanged.
                  <ul>
                    {importState.issues.slice(0, 8).map((issue, index) => (
                      <li key={index}>
                        Line {issue.line}: {issue.message}
                        {issue.hint ? ` ${issue.hint}` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <ReplayGuide />

              <section aria-labelledby="finding-title">
                <h2 id="finding-title">What happened in the session</h2>
                <FindingForm
                  draft={draft}
                  privateFields={privateFields}
                  includePrivate={includePrivate}
                  onDraft={patchDraft}
                  onPrivate={(patch) => setPrivateFields((current) => ({ ...current, ...patch }))}
                  onIncludePrivate={setIncludePrivate}
                  errors={findingErrors}
                />
              </section>

              <section aria-labelledby="steps-title">
                <h2 id="steps-title">Steps</h2>
                <p className="hint">
                  What the user did, in order, and what must be true along the way. Fields are found by their label and controls by their
                  role and name, the way assistive technology finds them.
                </p>
                <StepsEditor
                  steps={draft.steps}
                  roles={roles}
                  stepLines={rendered.stepLines}
                  stepIssues={rendered.stepIssues}
                  makeStep={newStep}
                  changeAction={changeAction}
                  onChange={(steps, message) => {
                    patchDraft({ steps });
                    if (message) setAnnouncement(message);
                  }}
                />
              </section>
            </div>

            <div className="workspace__preview">
              <YamlPanel
                rendered={rendered}
                journeyName={draft.name}
                includePrivate={includePrivate}
                copied={copied}
                onExport={exportFile}
                onCopy={() => void copyYaml()}
              />
            </div>
          </div>
        )}
      </main>

      {view === 'author' && (
        <a className={`jump ${rendered.ok ? 'jump--ok' : 'jump--bad'}`} href="#yaml-title">
          {rendered.ok ? 'Valid. Go to export' : `${rendered.issues.length} to fix. See the file`}
        </a>
      )}
    </>
  );
}
