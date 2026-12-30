// Local persistence. Projects and the form draft live in this browser only.
// Nothing is sent anywhere, and no invitation email is ever sent.

import { EMPTY_VALUES } from './validation.ts';
import type { ProjectFormValues } from './validation.ts';

export interface Project extends ProjectFormValues {
  id: string;
  inviteStatus: 'pending';
  createdAt: string;
}

const PROJECTS_KEY = 'taskpilot.projects.v1';
const DRAFT_KEY = 'taskpilot.draft.v1';

// Falls back to memory when storage is unavailable (private windows, blocked cookies).
const memory = new Map<string, string>();

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory.get(key) ?? null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    if (value === null) memory.delete(key);
    else memory.set(key, value);
  }
}

function isFormValues(value: unknown): value is ProjectFormValues {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return (Object.keys(EMPTY_VALUES) as (keyof ProjectFormValues)[]).every((key) => typeof record[key] === 'string');
}

function isProject(value: unknown): value is Project {
  if (!isFormValues(value)) return false;
  const record = value as unknown as Record<string, unknown>;
  return typeof record.id === 'string' && typeof record.createdAt === 'string';
}

export function listProjects(): Project[] {
  try {
    const parsed: unknown = JSON.parse(read(PROJECTS_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter(isProject) : [];
  } catch {
    return [];
  }
}

export function findProject(id: string): Project | undefined {
  return listProjects().find((project) => project.id === id);
}

export function createProject(values: ProjectFormValues): Project {
  const project: Project = {
    ...values,
    id: newId(),
    inviteStatus: 'pending',
    createdAt: new Date().toISOString(),
  };
  write(PROJECTS_KEY, JSON.stringify([project, ...listProjects()]));
  return project;
}

function newId(): string {
  const random =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `p-${random}`;
}

export function loadDraft(): ProjectFormValues | undefined {
  try {
    const parsed: unknown = JSON.parse(read(DRAFT_KEY) ?? 'null');
    return isFormValues(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function saveDraft(values: ProjectFormValues): void {
  const empty = Object.values(values).every((value) => value === '');
  write(DRAFT_KEY, empty ? null : JSON.stringify(values));
}

export function clearDraft(): void {
  write(DRAFT_KEY, null);
}

export function resetDemoData(): void {
  write(PROJECTS_KEY, null);
  write(DRAFT_KEY, null);
}
