import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, test } from 'vitest';

const workflow = readFileSync(resolve(__dirname, '../../.github/workflows/ci.yml'), 'utf-8');
const cnJob = workflow.split('\n  deploy-cn-test:\n', 2)[1];
const legacy = readFileSync(resolve(__dirname, '../../.github/workflows/deploy-test.yml'), 'utf-8');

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

  test('hands the candidate to the reviewed DevOps action', () => {
    expect(cnJob).toContain('client-id: ${{ vars.DEVOPS_PR_APP_CLIENT_ID }}');
    expect(cnJob).toContain('private-key: ${{ secrets.DEVOPS_PR_APP_PRIVATE_KEY }}');
    expect(cnJob).toContain('repository: readai-team/aibrary-devops');
    expect(cnJob).toContain('permission-contents: read');
    expect(cnJob).toContain('persist-credentials: false');
    expect(cnJob).toContain('uses: ./.devops/.github/actions/deploy-test-cn');
    expect(cnJob).toContain('product: open-maic');
    expect(cnJob).toContain('source-sha: ${{ github.sha }}');
    expect(cnJob).toContain('source-directory: .');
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
