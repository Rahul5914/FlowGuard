// A small, strict applier for unified diffs.
//
// The demo needs to switch one planted regression on and off on Windows and
// Linux, with or without Git installed, and to do the same to a temporary copy
// of the app during verification. This applies a patch only when the file
// matches exactly, reports what state a file is in, and never guesses.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** @typedef {{ before: string[], after: string[], oldStart: number }} Hunk */
/** @typedef {{ file: string, hunks: Hunk[] }} FilePatch */

/** @param {string} text @returns {FilePatch[]} */
export function parsePatch(text) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  /** @type {FilePatch[]} */
  const files = [];
  /** @type {FilePatch | undefined} */
  let current;
  /** @type {Hunk | undefined} */
  let hunk;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('--- ') && lines[i + 1]?.startsWith('+++ ')) {
      const target = lines[i + 1].slice(4).trim().replace(/^b\//, '');
      current = { file: target, hunks: [] };
      files.push(current);
      hunk = undefined;
      i += 1;
      continue;
    }
    const header = /^@@ -(\d+)(?:,\d+)? \+\d+(?:,\d+)? @@/.exec(line);
    if (header) {
      if (!current) throw new Error(`Patch line ${i + 1}: a hunk appears before any file header.`);
      hunk = { before: [], after: [], oldStart: Number(header[1]) };
      current.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue; // comments and "diff --git" lines
    if (line.startsWith('+')) hunk.after.push(line.slice(1));
    else if (line.startsWith('-')) hunk.before.push(line.slice(1));
    else if (line.startsWith(' ')) {
      hunk.before.push(line.slice(1));
      hunk.after.push(line.slice(1));
    } else if (line.startsWith('\\')) {
      // "\ No newline at end of file": nothing to do for these patches.
    } else if (line === '' && i === lines.length - 1) {
      // trailing newline of the patch file
    } else if (line.startsWith('diff ')) {
      hunk = undefined;
    } else {
      throw new Error(`Patch line ${i + 1}: unexpected content "${line.slice(0, 40)}".`);
    }
  }
  if (files.length === 0 || files.some((file) => file.hunks.length === 0)) {
    throw new Error('The patch contains no usable hunks.');
  }
  return files;
}

/** Positions where "block" occurs in "lines". */
function occurrences(lines, block) {
  const found = [];
  for (let start = 0; start + block.length <= lines.length; start++) {
    let same = true;
    for (let j = 0; j < block.length; j++) {
      if (lines[start + j] !== block[j]) {
        same = false;
        break;
      }
    }
    if (same) found.push(start);
  }
  return found;
}

function readLines(file) {
  const raw = readFileSync(file, 'utf8');
  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  return { lines: raw.split(/\r?\n/), eol };
}

/**
 * Resolves a path from the patch to a file on disk.
 * @param {string} patchPath
 * @param {{ root: string, map?: Record<string, string> }} options  map: patch path prefix -> folder
 */
function resolveTarget(patchPath, options) {
  for (const [prefix, folder] of Object.entries(options.map ?? {})) {
    if (patchPath === prefix || patchPath.startsWith(`${prefix}/`)) {
      return path.join(folder, ...patchPath.slice(prefix.length).split('/').filter(Boolean));
    }
  }
  return path.join(options.root, ...patchPath.split('/'));
}

/**
 * @returns {'original' | 'patched' | 'unknown'} whether every hunk's "before" or "after" text is in place
 */
export function patchState(patchText, options) {
  let original = 0;
  let patched = 0;
  let total = 0;
  for (const file of parsePatch(patchText)) {
    const { lines } = readLines(resolveTarget(file.file, options));
    for (const hunk of file.hunks) {
      total += 1;
      const hasAfter = occurrences(lines, hunk.after).length === 1;
      const hasBefore = occurrences(lines, hunk.before).length === 1;
      // "before" is a subset of "after" for a pure addition, so check "after" first.
      if (hasAfter) patched += 1;
      else if (hasBefore) original += 1;
    }
  }
  if (patched === total) return 'patched';
  if (original === total) return 'original';
  return 'unknown';
}

/**
 * Applies (or, with reverse, removes) a patch. Throws when a file does not match exactly.
 * @returns {string[]} the files that were changed
 */
export function applyPatch(patchText, options) {
  const changed = [];
  const edits = [];
  for (const file of parsePatch(patchText)) {
    const target = resolveTarget(file.file, options);
    const { lines, eol } = readLines(target);
    for (const hunk of file.hunks) {
      const from = options.reverse ? hunk.after : hunk.before;
      const to = options.reverse ? hunk.before : hunk.after;
      const at = occurrences(lines, from);
      if (at.length !== 1) {
        throw new Error(
          `${file.file}: the text this patch expects was found ${at.length} times, not exactly once. ` +
            'The file was edited since the patch was made; nothing was changed.',
        );
      }
      lines.splice(at[0], from.length, ...to);
    }
    edits.push({ target, text: lines.join(eol) });
    changed.push(target);
  }
  // Write only after every hunk of every file has matched.
  for (const edit of edits) writeFileSync(edit.target, edit.text);
  return changed;
}
