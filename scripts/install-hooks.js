// Points git at the versioned hooks in .githooks/ (no extra dependency needed).
// Runs on `npm install`; silently does nothing outside a git checkout (e.g. in CI tarballs).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync('.git')) {
  try {
    execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { stdio: 'ignore' });
  } catch {
    // git missing: the hook is a convenience, CI runs the same checks anyway.
  }
}
