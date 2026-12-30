import { formatDueDate } from '../lib/format.ts';

interface PlanStripProps {
  name: string;
  description: string;
  dueDate: string;
  teammateEmail: string;
  /** "draft" while the form is being filled in, "saved" on the confirmation page. */
  state: 'draft' | 'saved';
}

/**
 * The project as a boarding-pass style strip. On the form it mirrors what has
 * been typed so far; after saving it is the confirmation of what was stored.
 */
export function PlanStrip({ name, description, dueDate, teammateEmail, state }: PlanStripProps) {
  const due = formatDueDate(dueDate);
  const saved = state === 'saved';
  return (
    <div className={`strip strip--${state}`}>
      <div className="strip__main">
        <p className="strip__kicker">{saved ? 'Saved project' : 'Your plan so far'}</p>
        <p className={`strip__name${name.trim() ? '' : ' is-empty'}`}>{name.trim() || 'Untitled project'}</p>
        <p className={`strip__description${description.trim() ? '' : ' is-empty'}`}>
          {description.trim() || 'No description yet'}
        </p>
      </div>
      <dl className="strip__stub">
        <div>
          <dt>Due</dt>
          <dd className={due ? '' : 'is-empty'}>{due ? <time dateTime={dueDate}>{due}</time> : 'Not set'}</dd>
        </div>
        <div>
          <dt>Teammate</dt>
          <dd className={teammateEmail.trim() ? 'strip__email' : 'is-empty'}>{teammateEmail.trim() || 'Not added'}</dd>
        </div>
        {saved && (
          <div>
            <dt>Invite</dt>
            <dd>
              <span className="badge badge--pending">Invite pending</span>
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}
