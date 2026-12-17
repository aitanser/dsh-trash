import fs from 'node:fs';
import { statePath } from './paths.js';
import { note } from './log.js';

export function readState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
  } catch {
    return {};
  }
}

export function writeState(patch) {
  try {
    const next = { ...readState(), ...patch };
    fs.writeFileSync(statePath(), JSON.stringify(next, null, 2), 'utf8');
  } catch (cause) {
    note(`write state failed: ${cause.message}`);
  }
}
