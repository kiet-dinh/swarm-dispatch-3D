#!/usr/bin/env node
// Ship the current branch: run the tests and build, push, open a pull request
// if the branch has none, and label it `automerge` so CI merges it once tests
// and build pass on GitHub.
//
//   npm run ship                 test, build, push, open or update the PR, automerge
//   npm run ship -- --no-merge   the same, but leave the PR for a manual merge
//   npm run ship -- --skip-checks  skip the local tests and build
//   npm run ship -- --watch      wait for CI and the merge, and report the result
//
// Commit your work first: the script refuses to ship uncommitted changes to tracked files (untracked files are left alone).
import { execFileSync, spawnSync } from 'node:child_process';

const args = new Set(process.argv.slice(2));
const merge = !args.has('--no-merge');
const LABEL = 'automerge';

const run = (cmd, argv, opts = {}) =>
  execFileSync(cmd, argv, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
const tryRun = (cmd, argv) => {
  try { return run(cmd, argv); } catch { return null; }
};
const fail = (msg) => { console.error(`ship: ${msg}`); process.exit(1); };
const step = (msg) => console.log(`\n> ${msg}`);

for (const tool of ['git', 'gh']) {
  if (tryRun(tool, ['--version']) === null) fail(`${tool} is not installed or not on PATH.`);
}
if (tryRun('gh', ['auth', 'status']) === null) fail('gh is not signed in. Run: gh auth login');

const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
const base = (tryRun('gh', ['repo', 'view', '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name']) || 'main');
if (branch === 'HEAD') fail('not on a branch (detached HEAD).');
if (branch === base) fail(`you are on ${base}. Make a branch first: git switch -c <name>`);
// Untracked files are never pushed, so only edits to tracked files block shipping.
if (run('git', ['status', '--porcelain', '--untracked-files=no'])) fail('there are uncommitted changes to tracked files. Commit them first.');

run('git', ['fetch', 'origin', base]);
const ahead = Number(run('git', ['rev-list', '--count', `origin/${base}..HEAD`]));
if (!ahead) fail(`${branch} has no commits that are not on ${base}.`);

if (!args.has('--skip-checks')) {
  for (const script of ['test', 'build']) {
    step(`npm run ${script}`);
    // One command string, not args: npm is a .cmd on Windows, which needs a shell, and Node warns when args go through one.
    const r = spawnSync(`npm run ${script}`, { stdio: 'inherit', shell: true });
    if (r.status !== 0) fail(`npm run ${script} failed; nothing was pushed.`);
  }
}

const head = run('git', ['rev-parse', 'HEAD']);
// What the branch held on GitHub before this push: if it was already HEAD, the push starts no CI run.
const before = (tryRun('git', ['ls-remote', 'origin', `refs/heads/${branch}`]) ?? '').split('\t')[0];

step(`push ${branch}`);
const push = spawnSync('git', ['push', '-u', 'origin', branch], { stdio: 'inherit' });
if (push.status !== 0) fail('push failed.');

let pr = tryRun('gh', ['pr', 'view', branch, '--json', 'number,url,state', '--jq', '[.number,.url,.state]|@tsv']);
let [number, url, state] = pr ? pr.split('\t') : [];
const opened = !pr || state !== 'OPEN';
if (opened) {
  step('open a pull request');
  const title = run('git', ['log', '-1', '--format=%s']);
  const commits = run('git', ['log', '--reverse', '--format=- %s', `origin/${base}..HEAD`]);
  const body = `${ahead === 1 ? run('git', ['log', '-1', '--format=%b']).replace(/^Co-Authored-By:.*$/gim, '').trim() : commits}

## Checks

CI runs \`npm test\` and \`npm run build\`.${merge ? ' The `automerge` label makes CI squash-merge this PR once they pass.' : ''}`;
  url = run('gh', ['pr', 'create', '--base', base, '--head', branch, '--title', title, '--body', body]);
  number = url.split('/').pop();
} else {
  step(`PR #${number} is already open; the push updated it`);
}

if (merge) {
  // Make sure the label exists, then add it. Adding it starts no CI run (ci.yml leaves out `labeled`, so that
  // opening and labelling do not start two runs on one commit): the run started by opening or pushing reads the
  // labels when its tests finish, and merges on success.
  tryRun('gh', ['label', 'create', LABEL, '--color', '0E8A16', '--description', 'CI merges this PR once tests and build pass']);
  run('gh', ['pr', 'edit', number, '--add-label', LABEL]);
  if (!opened && before === head) {
    // Nothing new was pushed, so no run started. One still going will see the label; a finished one is rerun so it does.
    const last = tryRun('gh', ['run', 'list', '--workflow', 'CI', '--branch', branch, '--commit', head, '--event', 'pull_request', '--limit', '1', '--json', 'databaseId,status,conclusion', '--jq', '.[0] | [.databaseId,.status,.conclusion] | @tsv']);
    const [id, status, conclusion] = (last ?? '').split('\t');
    if (!id) {
      console.log(`\nship: no CI run found for ${head.slice(0, 7)}. Push a commit, or rerun CI from the PR, to merge.`);
    } else if (status === 'completed') {
      step(`rerun CI run ${id} (${conclusion}), so it sees the label`);
      // After a pass only the merge job need run again; otherwise the failed and cancelled jobs, and what follows them.
      const automergeJob = conclusion === 'success'
        ? tryRun('gh', ['run', 'view', id, '--json', 'jobs', '--jq', '.jobs[] | select(.name == "automerge") | .databaseId'])
        : null;
      const rerun = automergeJob ? ['run', 'rerun', '--job', automergeJob] : ['run', 'rerun', id, '--failed'];
      if (tryRun('gh', rerun) === null) fail(`could not rerun CI run ${id}. Rerun it from the PR to merge.`);
    }
  }
}

console.log(`\nship: ${url}`);
console.log(merge
  ? 'CI will run the tests and build, then squash-merge and delete the branch if they pass.'
  : 'CI will run the tests and build. Merge by hand when ready (or add the automerge label).');

if (args.has('--watch')) {
  step('wait for CI');
  const pause = (ms) => spawnSync(process.execPath, ['-e', `setTimeout(()=>{}, ${ms})`]);
  // Watch the newest run on the branch and look again when it ends, in case a newer one started meanwhile (a push
  // during the run cancels it). Cancelled runs are not failures.
  const latest = () => tryRun('gh', ['run', 'list', '--workflow', 'CI', '--branch', branch, '--limit', '1', '--json', 'databaseId,status,conclusion', '--jq', '.[0] | [.databaseId,.status,.conclusion] | @tsv']);
  let result = null;
  for (let tries = 0; tries < 20 && !result; tries++) {
    // Give GitHub a moment to register the run before watching it.
    pause(10000);
    const row = latest();
    if (!row) continue;
    const [id] = row.split('\t');
    spawnSync('gh', ['run', 'watch', id, '--interval', '15'], { stdio: 'inherit' });
    const [againId, status, conclusion] = (latest() ?? '').split('\t');
    if (againId === id && status === 'completed' && conclusion !== 'cancelled') result = conclusion;
  }
  if (result !== 'success') fail(`CI ${result ?? 'did not finish'}. See the PR for details.`);
  console.log('\nship: CI passed.');
  if (merge) {
    let state = '';
    for (let tries = 0; tries < 12 && state !== 'MERGED'; tries++) {
      pause(5000);
      state = tryRun('gh', ['pr', 'view', number, '--json', 'state', '--jq', '.state']) ?? '';
    }
    if (state !== 'MERGED') fail(`CI passed but PR #${number} is ${state || 'in an unknown state'}, not merged. See the automerge job.`);
    console.log(`ship: PR #${number} merged.`);
  }
}
