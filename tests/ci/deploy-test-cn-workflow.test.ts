import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, test } from 'vitest';

const workflow = readFileSync(resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf-8');
const cnJob = workflow.split('\n  deploy-cn-test:\n', 2)[1];
const legacy = readFileSync(resolve(__dirname, '../../.github/workflows/deploy-test.yml'), 'utf-8');
const schemaGuard = readFileSync(
  resolve(__dirname, '../../scripts/check-cn-test-schema.mjs'),
  'utf-8',
);
const notification = readFileSync(
  resolve(__dirname, '../../.github/workflows/notify-test-cn-ready.yml'),
  'utf-8',
);

describe('China Test deployment workflow', () => {
  test('runs after every main CI gate on a native ARM64 runner', () => {
    expect(workflow).toContain('on:\n  workflow_dispatch:\n  push:');
    expect(cnJob).toContain("github.ref == 'refs/heads/main'");
    expect(cnJob).toContain(
      "github.event_name == 'push' || github.event_name == 'workflow_dispatch'",
    );
    expect(cnJob).toContain('needs: [check, render-service, e2e]');
    expect(cnJob).toContain(
      'codebuild-botlearn-runner-cb-hk-${{ github.run_id }}-${{ github.run_attempt }}',
    );
    expect(cnJob).toContain('cb-open-maic-cn-test');
    expect(cnJob).not.toContain('botlearn-runner-us');
    expect(cnJob).toContain('fetch-depth: 0');
    expect(cnJob).toContain('test "$GITHUB_REF" = refs/heads/main');
    expect(cnJob).toContain('test "$(uname -m)" = aarch64');
  });

  test('publishes only an immutable ARM64 candidate', () => {
    expect(cnJob).toContain('ECR_REPOSITORY: open/open-maic');
    expect(cnJob).toContain('CANDIDATE_TAG: cn-test-${{ github.sha }}');
    expect(cnJob).toContain('Resolve immutable candidate');
    expect(cnJob).toContain('echo "exists=true" >> "$GITHUB_OUTPUT"');
    expect(cnJob).toContain('echo "exists=false" >> "$GITHUB_OUTPUT"');
    expect(cnJob).toContain('test "$failure_code" = ImageNotFound');
    expect(cnJob).toContain("if: steps.candidate.outputs.exists != 'true'");
    expect(cnJob).toContain('Reusing immutable candidate');
    expect(cnJob).toContain('docker buildx build --platform linux/arm64 --push');
    expect(cnJob).toContain('--build-arg NEXT_PUBLIC_PERSISTENCE=1');
    expect(cnJob).toContain('--label "org.opencontainers.image.revision=$GITHUB_SHA"');
    expect(cnJob).not.toContain(':test');
    expect(cnJob).not.toContain(':prod');
    expect(cnJob).not.toContain(':latest');
  });

  test('signs the verified candidate through the reviewed DevOps action', () => {
    expect(cnJob).toContain('client-id: ${{ vars.DEVOPS_PR_APP_CLIENT_ID }}');
    expect(cnJob).toContain('private-key: ${{ secrets.DEVOPS_PR_APP_PRIVATE_KEY }}');
    expect(cnJob).toContain('repository: readai-team/aibrary-devops');
    expect(cnJob).toContain('permission-contents: read');
    expect(cnJob).toContain('persist-credentials: false');
    const verify = cnJob
      .split('- name: Verify the immutable candidate and source revision', 2)[1]
      .split('- name: Assume the registered China Test signing role', 2)[0];
    const role = cnJob
      .split('- name: Assume the registered China Test signing role', 2)[1]
      .split('- name: Sign the verified China Test runtime', 2)[0];
    const sign = cnJob
      .split('- name: Sign the verified China Test runtime', 2)[1]
      .split('- name: Cleanup isolated Docker state', 2)[0];

    expect(verify).toContain('id: verified');
    expect(verify).toContain('imageTag=$CANDIDATE_TAG');
    expect(verify).toContain('sha256sum');
    expect(verify).toContain('image="$CN_REGISTRY/$ECR_REPOSITORY@$digest"');
    expect(verify).toContain('docker pull --platform linux/arm64 "$image"');
    expect(verify).toContain("--format '{{.Os}}/{{.Architecture}}')\" = linux/arm64");
    expect(verify).toContain(
      `--format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$GITHUB_SHA"`,
    );
    expect(verify).toContain('echo "digest=$digest" >> "$GITHUB_OUTPUT"');
    expect(role).toContain("if: github.event_name == 'push'");
    expect(role).toContain(
      'role-to-assume: arn:aws-cn:iam::247328583315:role/open-maic-test-cn-deploy',
    );
    expect(role).toContain('audience: sts.amazonaws.com.cn');
    expect(role).toContain("allowed-account-ids: '247328583315'");
    expect(role).toContain('unset-current-credentials: true');
    expect(sign).toContain("if: github.event_name == 'push'");
    expect(sign).toContain('uses: ./.devops/.github/actions/sign-test-cn-image');
    expect(sign).toContain('service: open-maic');
    expect(sign).toContain('digest: ${{ steps.verified.outputs.digest }}');
    expect(cnJob).not.toContain('uses: ./.devops/.github/actions/deploy-test-cn');
    expect(cnJob).not.toContain('Promote and restart');
    expect(cnJob).not.toContain('rollout restart');
  });

  test('checks the full source and fixed schema contract before building or signing', () => {
    const gate = cnJob.indexOf('run: node scripts/check-cn-test-schema.mjs');
    expect(gate).toBeGreaterThan(-1);
    expect(gate).toBeLessThan(cnJob.indexOf('- name: Build and push immutable ARM64 candidate'));
    expect(gate).toBeLessThan(cnJob.indexOf('- name: Sign the verified China Test runtime'));
    expect(cnJob).toContain('test "$(git rev-parse HEAD)" = "$GITHUB_SHA"');
    expect(schemaGuard).toContain('const sha = process.env.GITHUB_SHA;');
    expect(schemaGuard).toContain("git(['rev-parse', 'HEAD']) !== sha");
    expect(schemaGuard).toContain(
      "git(['merge-base', '--is-ancestor', sha, 'refs/remotes/origin/main']);",
    );
    expect(schemaGuard).toContain("const baseline = '331305cf8d9482d05c2ec7cec2ca2565ce0724d1';");
    expect(schemaGuard).toContain('packages/@openmaic/storage/src/runtime/pg.ts');
    expect(schemaGuard).toContain('packages/@openmaic/storage/src/document/pg.ts');
    expect(schemaGuard).toContain('app/api/persistence/[...path]/route.ts');
    expect(schemaGuard).toContain('`:(literal)${path}`');
    expect(schemaGuard).toContain("['--no-replace-objects', ...args]");
    expect(schemaGuard).toMatch(/'diff',\s*'--name-only',\s*baseline,\s*sha,/);
    expect(schemaGuard).toContain('process.exit(1)');
  });

  test('notifies only after this main push CI attempt successfully signed a candidate', () => {
    expect(notification).toContain('workflows: ["CI"]');
    expect(notification).toContain("github.event.workflow_run.event == 'push'");
    expect(notification).toContain("github.event.workflow_run.head_branch == 'main'");
    expect(notification).toContain(
      'github.event.workflow_run.head_repository.full_name == github.repository',
    );
    expect(notification).toContain("github.event.workflow_run.conclusion == 'success'");
    expect(notification).toContain(
      '.github/workflows/ci.yml":["Sign the verified China Test runtime"]',
    );
    expect(notification).toContain('/attempts/$RUN_ATTEMPT/jobs?per_page=100');
    expect(notification).toContain('(.name as $name | $expected | index($name) != null)');
    expect(notification).toContain("if: steps.signed.outputs.ready == 'true'");
    expect(notification).toContain('SOURCE_SHA: ${{ github.event.workflow_run.head_sha }}');
    expect(notification).toContain('PRODUCER_RUN_ID: ${{ github.event.workflow_run.id }}');
    expect(notification).toContain(
      'PRODUCER_RUN_ATTEMPT: ${{ github.event.workflow_run.run_attempt }}',
    );
    expect(notification).toContain('role/platform-cn-test-release-notifier');
    expect(notification).toContain('aws events put-events --region ap-east-1');
  });

  test('removes buildx before deleting its isolated Docker config', () => {
    const setup = cnJob
      .split('- name: Set up Docker Buildx', 2)[1]
      .split('- name: Log in to China ECR', 2)[0];
    const cleanup = cnJob.split('- name: Cleanup isolated Docker state', 2)[1];

    expect(setup).toContain('id: buildx');
    expect(setup).toContain('cleanup: false');
    expect(setup).toContain('cache-binary: false');
    expect(cleanup.indexOf('docker buildx rm "${{ steps.buildx.outputs.name }}"')).toBeLessThan(
      cleanup.indexOf('rm -rf -- "$DOCKER_CONFIG"'),
    );
  });

  test('rejects the retired US manual deployment without accessing its host', () => {
    const dispatch = legacy.split('workflow_dispatch:', 2)[1].split('env:', 2)[0];
    expect(dispatch).toContain('default: us');
    expect(dispatch).toContain('          - us\n');
    expect(dispatch).not.toContain('          - cn\n');
    expect(dispatch).not.toContain('          - both\n');
    expect(legacy).toContain('runs-on: ubuntu-latest');
    expect(legacy).toContain('Reject retired host deployment');
    expect(legacy).toContain('exit 1');
    expect(legacy).not.toContain('/www/devops');
    expect(legacy).not.toContain('self-hosted');
    expect(legacy).not.toContain('ECR_CN_REPOSITORY');
    expect(legacy).not.toContain('Push to CN ECR');
    expect(legacy).not.toContain('dkr.ecr.cn-northwest-1.amazonaws.com.cn');
  });
});

const production = readFileSync(
  resolve(__dirname, '../../.github/workflows/docker-build.yml'),
  'utf-8',
);
const ecrLogin = readFileSync(
  resolve(__dirname, '../../.github/actions/ecr-login/action.yml'),
  'utf-8',
);

test('production uses trusted ARM CodeBuild with separate US OIDC and CN credentials', () => {
  expect(production).toContain("if: github.ref == 'refs/heads/main'");
  expect(production).toContain(
    'codebuild-botlearn-runner-cb-hk-${{ github.run_id }}-${{ github.run_attempt }}',
  );
  expect(production).toContain('open-maic-prod-us-publish');
  expect(production).toContain("allowed-account-ids: '928112001319'");
  expect(production).toContain('unset-current-credentials: true');
  expect(production).toContain('test "$(uname -m)" = aarch64');
  expect(production).toContain('--platform linux/arm64');
  expect(production).toContain('workflow_dispatch:');
  expect(production).not.toContain('  push:');
  expect(production).not.toContain('self-hosted');
  expect(production).not.toContain('AWS_US_ACCESS_KEY_ID');
  expect(production).not.toContain('allow-ambient-credentials:');
  expect(production.indexOf('Assume dedicated US publisher')).toBeLessThan(
    production.indexOf('Log in to US ECR'),
  );
  expect(production.indexOf('Log in to US ECR')).toBeLessThan(
    production.indexOf('Log in to CN ECR'),
  );
  expect(production).toContain('access-key-id: ${{ secrets.AWS_CN_ACCESS_KEY_ID }}');
  const staticCredentials = ecrLogin
    .split('- name: Configure static AWS credentials')[1]
    .split('- name: Use ambient AWS credentials')[0];
  expect(staticCredentials).toContain('unset-current-credentials: true');
  expect(staticCredentials).toContain('aws-session-token: ${{ inputs.session-token }}');
  expect(ecrLogin).toContain('elif [ "$ALLOW_AMBIENT_CREDENTIALS" != "true" ]; then');
  expect(ecrLogin).toContain('AUTHENTICATED_ECR_REGISTRY');
});
