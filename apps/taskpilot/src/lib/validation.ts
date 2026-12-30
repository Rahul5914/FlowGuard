// Validation rules for the project form. Pure functions, so they are easy to test.

export interface ProjectFormValues {
  name: string;
  description: string;
  dueDate: string;
  teammateEmail: string;
}

export type FieldName = keyof ProjectFormValues;
export type FormErrors = Partial<Record<FieldName, string>>;

export const FIELD_ORDER: FieldName[] = ['name', 'description', 'dueDate', 'teammateEmail'];

export const EMPTY_VALUES: ProjectFormValues = { name: '', description: '', dueDate: '', teammateEmail: '' };

export const LIMITS = { nameMin: 3, nameMax: 60, descriptionMax: 280 } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isRealDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function validateField(field: FieldName, values: ProjectFormValues): string | undefined {
  const value = values[field].trim();
  switch (field) {
    case 'name':
      if (value === '') return 'Enter a project name.';
      if (value.length < LIMITS.nameMin) return `Use at least ${LIMITS.nameMin} characters for the project name.`;
      if (value.length > LIMITS.nameMax) return `Use ${LIMITS.nameMax} characters or fewer for the project name.`;
      return undefined;
    case 'description':
      if (value === '') return 'Add a short description so your teammate knows what this is.';
      if (value.length > LIMITS.descriptionMax) return `Use ${LIMITS.descriptionMax} characters or fewer for the description.`;
      return undefined;
    case 'dueDate':
      if (value === '') return 'Choose a due date.';
      if (!isRealDate(value)) return 'Enter the due date as a real calendar date.';
      return undefined;
    case 'teammateEmail':
      if (value === '') return "Enter your teammate's email address.";
      if (!EMAIL.test(value)) return 'Enter a valid email address, like name@example.com.';
      return undefined;
  }
}

export type ValidationResult =
  | { ok: true; errors: FormErrors; project: ProjectFormValues }
  | { ok: false; errors: FormErrors };

export function validateProject(values: ProjectFormValues): ValidationResult {
  const errors: FormErrors = {};
  for (const field of FIELD_ORDER) {
    const message = validateField(field, values);
    if (message) errors[field] = message;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors,
    project: {
      name: values.name.trim(),
      description: values.description.trim(),
      dueDate: values.dueDate,
      teammateEmail: values.teammateEmail.trim(),
    },
  };
}

export function firstInvalidField(errors: FormErrors): FieldName | undefined {
  return FIELD_ORDER.find((field) => errors[field] !== undefined);
}

/** True when the date is before today. Only used for a gentle, non-blocking note. */
export function isPastDate(value: string, today: Date = new Date()): boolean {
  if (!isRealDate(value)) return false;
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  return value < iso;
}
