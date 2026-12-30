import { journeyFileName } from '../../../../flowguard/src/journey/index.ts';
import type { Rendered } from '../model.ts';

interface Props {
  rendered: Rendered;
  journeyName: string;
  includePrivate: boolean;
  copied: boolean;
  onExport: () => void;
  onCopy: () => void;
}

function CodeLine({ text }: { text: string }) {
  if (text.trimStart().startsWith('#')) return <span className="tok-comment">{text}</span>;
  const match = /^(\s*(?:- )?)([A-Za-z][\w]*)(:)(.*)$/.exec(text);
  if (!match) return <>{text}</>;
  return (
    <>
      {match[1]}
      <span className="tok-key">{match[2]}</span>
      {match[3]}
      {match[4]}
    </>
  );
}

export function YamlPanel({ rendered, journeyName, includePrivate, copied, onExport, onCopy }: Props) {
  const lines = rendered.yaml.replace(/\n$/, '').split('\n');
  const flagged = new Set(rendered.issues.map((issue) => issue.line));
  const fileName = journeyFileName(journeyName);

  return (
    <section className="yaml" aria-labelledby="yaml-title">
      <div className="yaml__head">
        <h2 id="yaml-title">Journey file</h2>
        <p className={`status ${rendered.ok ? 'status--ok' : 'status--bad'}`} role="status" data-testid="validation-status">
          {rendered.ok ? 'Valid. Ready to export.' : `${rendered.issues.length} ${rendered.issues.length === 1 ? 'problem' : 'problems'} to fix before exporting`}
        </p>
      </div>

      {!rendered.ok && (
        <ul className="yaml__issues" aria-label="Problems in the journey">
          {rendered.issues.map((issue, index) => (
            <li key={index}>
              <span className="yaml__issue-line">Line {issue.line}</span>
              <span>
                {issue.message}
                {issue.hint ? ` ${issue.hint}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="code" role="region" aria-label="YAML preview" tabIndex={0}>
        <pre data-testid="yaml-preview">
          {lines.map((line, index) => (
            <span key={index} className={`code__line${flagged.has(index + 1) ? ' code__line--flagged' : ''}`}>
              <span className="code__number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="code__text">
                <CodeLine text={line} />
              </span>
              {'\n'}
            </span>
          ))}
        </pre>
      </div>

      <div className="yaml__actions">
        <button type="button" className="button button--primary" onClick={onExport} disabled={!rendered.ok}>
          Export {fileName}
        </button>
        <button type="button" className="button" onClick={onCopy}>
          {copied ? 'Copied' : 'Copy YAML'}
        </button>
      </div>
      <p className="yaml__note">
        {includePrivate
          ? 'This export includes the private fields. Do not commit it to a public repository.'
          : 'Private fields are left out of this file.'}{' '}
        Save it in your journeys folder, then run <code>node flowguard/bin/flowguard.mjs run</code>.
      </p>
    </section>
  );
}
