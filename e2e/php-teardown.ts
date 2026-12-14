import { spawnSync } from 'node:child_process';

// Stops the container that playwright.config.ts started for the `php` project (KELID_E2E_PHP=docker).
export default function teardown(): void {
  const name = process.env.KELID_E2E_DOCKER_NAME;
  if (name) spawnSync('docker', ['rm', '-f', name], { stdio: 'ignore' });
}
