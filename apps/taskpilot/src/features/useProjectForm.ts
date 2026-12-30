// State and submit logic of the "New project" form.
//
// What the user types is kept in one place and mirrored into a local draft, so
// it survives validation errors and page reloads. It is only cleared after a
// project has actually been saved.

import { useCallback, useState } from 'react';

import { clearDraft, createProject, loadDraft, saveDraft } from '../lib/storage.ts';
import type { Project } from '../lib/storage.ts';
import { EMPTY_VALUES, firstInvalidField, validateField, validateProject } from '../lib/validation.ts';
import type { FieldName, FormErrors, ProjectFormValues } from '../lib/validation.ts';

export type SubmitOutcome = { ok: true; project: Project } | { ok: false; firstInvalid: FieldName | undefined };

export function useProjectForm() {
  const [values, setValues] = useState<ProjectFormValues>(() => loadDraft() ?? EMPTY_VALUES);
  const [errors, setErrors] = useState<FormErrors>({});
  const [attempts, setAttempts] = useState(0);

  const updateValues = useCallback((next: ProjectFormValues) => {
    setValues(next);
    saveDraft(next);
  }, []);

  const setField = useCallback(
    (field: FieldName, value: string) => {
      const next = { ...values, [field]: value };
      updateValues(next);
      // Once a field has an error, re-check it while the user corrects it.
      if (errors[field] !== undefined) {
        const message = validateField(field, next);
        setErrors((current) => {
          const { [field]: _removed, ...rest } = current;
          return message ? { ...rest, [field]: message } : rest;
        });
      }
    },
    [values, errors, updateValues],
  );

  const submit = useCallback((): SubmitOutcome => {
    const result = validateProject(values);
    setErrors(result.errors);
    setAttempts((count) => count + 1);
    // Start the next project from a clean slate, but keep the schedule and the
    // teammate so a second project for the same person is quicker to create.
    updateValues({ ...values, name: '', description: '' });
    if (!result.ok) {
      return { ok: false, firstInvalid: firstInvalidField(result.errors) };
    }
    const project = createProject(result.project);
    clearDraft();
    setValues(EMPTY_VALUES);
    return { ok: true, project };
  }, [values]);

  return { values, errors, attempts, setField, submit };
}
