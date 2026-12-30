import { useEffect, useId, useRef } from 'react';
import type { FormEvent, ReactNode } from 'react';

import { PlanStrip } from '../components/PlanStrip.tsx';
import { formatDueDate } from '../lib/format.ts';
import { navigate } from '../lib/router.tsx';
import { FIELD_ORDER, LIMITS, isPastDate } from '../lib/validation.ts';
import type { FieldName } from '../lib/validation.ts';
import { useProjectForm } from './useProjectForm.ts';

const LABELS: Record<FieldName, string> = {
  name: 'Project name',
  description: 'Description',
  dueDate: 'Due date',
  teammateEmail: 'Teammate email',
};

interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error: string | undefined;
  note?: ReactNode;
  children: (aria: { id: string; 'aria-describedby': string | undefined; 'aria-invalid': boolean; 'aria-required': true }) => ReactNode;
}

function Field({ id, label, hint, error, note, children }: FieldProps) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${error ? ' field--invalid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {hint && (
        <p className="field__hint" id={hintId}>
          {hint}
        </p>
      )}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': Boolean(error), 'aria-required': true })}
      {error && (
        <p className="field__error" id={errorId}>
          {error}
        </p>
      )}
      {note}
    </div>
  );
}

export function ProjectForm() {
  const { values, errors, attempts, setField, submit } = useProjectForm();
  const prefix = useId();
  const ids: Record<FieldName, string> = {
    name: `${prefix}-name`,
    description: `${prefix}-description`,
    dueDate: `${prefix}-due`,
    teammateEmail: `${prefix}-teammate`,
  };
  const pendingFocus = useRef<FieldName | undefined>(undefined);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  // After a rejected submission, put the cursor where the first problem is.
  useEffect(() => {
    const field = pendingFocus.current;
    if (!field) return;
    pendingFocus.current = undefined;
    document.getElementById(ids[field])?.focus();
  }, [attempts]); // only after a submit attempt, never while typing

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    const outcome = submit();
    if (outcome.ok) {
      navigate(`/projects/${outcome.project.id}`, { justSaved: true });
    } else {
      pendingFocus.current = outcome.firstInvalid;
    }
  };

  const invalid = FIELD_ORDER.filter((field) => errors[field] !== undefined);
  const remaining = LIMITS.descriptionMax - values.description.length;

  return (
    <div className="layout">
      <section className="layout__main" aria-labelledby={`${prefix}-title`}>
        <h1 id={`${prefix}-title`} tabIndex={-1} ref={headingRef}>
          New project
        </h1>
        <p className="lede">Name the work, say when it is due and line up a teammate. You can fix anything before it is saved.</p>

        {invalid.length > 0 && (
          <div className="summary" role="alert" aria-labelledby={`${prefix}-summary`}>
            <p className="summary__title" id={`${prefix}-summary`}>
              {invalid.length === 1 ? 'Fix 1 field to create the project' : `Fix ${invalid.length} fields to create the project`}
            </p>
            <ul>
              {invalid.map((field) => (
                <li key={field}>
                  <a
                    href={`#${ids[field]}`}
                    onClick={(event) => {
                      event.preventDefault();
                      document.getElementById(ids[field])?.focus();
                    }}
                  >
                    {LABELS[field]}: {errors[field]}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}

        <form className="form" onSubmit={handleSubmit} noValidate>
          <Field id={ids.name} label={LABELS.name} error={errors.name}>
            {(aria) => (
              <input
                {...aria}
                type="text"
                name="name"
                autoComplete="off"
                maxLength={120}
                value={values.name}
                onChange={(event) => setField('name', event.target.value)}
              />
            )}
          </Field>

          <Field
            id={ids.description}
            label={LABELS.description}
            hint="One or two sentences about the outcome you want."
            error={errors.description}
            note={
              <p className={`field__count${remaining < 0 ? ' is-over' : ''}`} aria-hidden="true">
                {remaining >= 0 ? `${remaining} characters left` : `${-remaining} characters too many`}
              </p>
            }
          >
            {(aria) => (
              <textarea
                {...aria}
                name="description"
                rows={4}
                value={values.description}
                onChange={(event) => setField('description', event.target.value)}
              />
            )}
          </Field>

          <div className="form__row">
            <Field
              id={ids.dueDate}
              label={LABELS.dueDate}
              hint="Use the calendar or follow the order shown."
              error={errors.dueDate}
              note={
                <>
                  <p className="field__note" role="status" id={ids.dueDate + '-written'} aria-atomic="true">
                    {formatDueDate(values.dueDate)}
                  </p>
                  {!errors.dueDate && isPastDate(values.dueDate) && (
                    <p className="field__note">This date is in the past. You can still save it.</p>
                  )}
                </>
              }
            >
              {(aria) => (
                <input
                  {...aria}
                  type="date"
                  aria-describedby={[aria['aria-describedby'], ids.dueDate + '-written'].filter(Boolean).join(' ')}
                  name="dueDate"
                  value={values.dueDate}
                  onChange={(event) => setField('dueDate', event.target.value)}
                />
              )}
            </Field>

            <Field
              id={ids.teammateEmail}
              label={LABELS.teammateEmail}
              hint="They are added as pending. No email is sent in this demo."
              error={errors.teammateEmail}
            >
              {(aria) => (
                <input
                  {...aria}
                  type="email"
                  name="teammateEmail"
                  inputMode="email"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={values.teammateEmail}
                  onChange={(event) => setField('teammateEmail', event.target.value)}
                />
              )}
            </Field>
          </div>

          <div className="form__actions">
            <button type="submit" className="button button--primary">
              Create project
            </button>
            <p className="form__draft">Your draft is kept on this device until the project is saved.</p>
          </div>
        </form>
      </section>

      <aside className="layout__side" aria-label="Preview of the project">
        <PlanStrip {...values} state="draft" />
      </aside>
    </div>
  );
}
