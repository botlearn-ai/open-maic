import { execFileSync } from 'node:child_process';

// Test has no registered schema migrator. Advance this baseline only with the
// reviewed database migration that establishes the next compatible contract.
const baseline = '331305cf8d9482d05c2ec7cec2ca2565ce0724d1';
const paths = [
  'packages/@openmaic/storage/src/runtime/pg.ts',
  'packages/@openmaic/storage/src/document/pg.ts',
  'app/api/persistence/[...path]/route.ts',
];

function git(args) {
  return execFileSync('git', ['--no-replace-objects', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

try {
  const sha = process.env.GITHUB_SHA;
  if (!/^[0-9a-f]{40}$/.test(sha ?? '') || git(['rev-parse', 'HEAD']) !== sha) {
    throw new Error('The application checkout must match the complete workflow source SHA.');
  }
  git(['merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main']);
  git(['cat-file', '-e', `${baseline}^{commit}`]);
  const changed = git([
    'diff',
    '--name-only',
    baseline,
    sha,
    '--',
    ...paths.map((path) => `:(literal)${path}`),
  ]);
  if (changed) {
    throw new Error(
      'Schema contract changed. Complete the reviewed Test migration and update its baseline before publication.',
    );
  }
  console.log('The complete source SHA preserves the registered China Test database contract.');
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
