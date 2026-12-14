import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// The `php` project drives the PHP server (examples/php) through the real <kelid-captcha> element.
// It exists only when PHP can be run:
//   - `php` on the PATH (CI installs it with shivammathur/setup-php), or
//   - KELID_E2E_PHP=docker: the server runs in the local `kelid-php-dev` image (PHP 8.3 with the
//     PDO drivers), for machines without PHP. Build or pull that image first.
// KELID_E2E_PHP=off never defines the project. The chromium project and its own in-process
// server (e2e/captcha.spec.ts) do not depend on any of this.
const PHP_PORT = Number(process.env.KELID_E2E_PHP_PORT ?? 18788);
// A unique name per run: no clash with a container a killed earlier run left behind.
const DOCKER_NAME = `kelid-e2e-php-${process.pid}`;
process.env.KELID_E2E_DOCKER_NAME = DOCKER_NAME;
const mode = process.env.KELID_E2E_PHP ?? 'auto';
const hostHasPhp = mode === 'auto' && spawnSync('php', ['-v'], { stdio: 'ignore' }).status === 0;
const phpMode = mode === 'docker' ? 'docker' : hostHasPhp ? 'host' : 'off';

// `--project=chromium` alone must not start a PHP server it will not use.
const argv = process.argv;
const picked = argv.flatMap((arg, i) =>
  arg.startsWith('--project=') ? [arg.slice(10)] : arg === '--project' ? [argv[i + 1] ?? ''] : [],
);
const phpWanted = phpMode !== 'off' && (picked.length === 0 || picked.includes('php'));

const serverEnv = {
  APP_ENV: 'dev',
  KELID_E2E: '1', // adds GET /__e2e/answer (test seam, private and loopback clients only)
  PHP_CLI_SERVER_WORKERS: '4', // parallel requests (the built-in server is single-threaded otherwise)
};

function phpServer() {
  const url = `http://127.0.0.1:${PHP_PORT}`;
  if (phpMode === 'docker') {
    const repo = process.cwd().replaceAll('\\', '/');
    return {
      // A fresh SQLite file inside the container (WAL needs real shared memory, not a bind mount).
      command: [
        `docker run --rm --init --name ${DOCKER_NAME} -p 127.0.0.1:${PHP_PORT}:8787`,
        ...Object.entries(serverEnv).map(([k, v]) => `-e ${k}=${v}`),
        '-e KELID_DB=/tmp/kelid-e2e.sqlite',
        `-v "${repo}:/repo" -w /repo/examples/php kelid-php-dev`,
        'php -S 0.0.0.0:8787 -t public public/index.php',
      ].join(' '),
      url,
      reuseExistingServer: false,
      timeout: 120_000,
    };
  }
  return {
    command: `php -S 127.0.0.1:${PHP_PORT} -t public public/index.php`,
    cwd: 'examples/php',
    env: { ...serverEnv, KELID_DB: join(tmpdir(), `kelid-e2e-${process.pid}.sqlite`) },
    url,
    reuseExistingServer: false,
    timeout: 60_000,
  };
}

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    headless: true,
    trace: 'on-first-retry',
  },
  // A docker container is not stopped when Playwright kills the `docker run` client on Windows;
  // the teardown removes it by name.
  ...(phpWanted && phpMode === 'docker' ? { globalTeardown: './e2e/php-teardown.ts' } : {}),
  webServer: phpWanted ? [phpServer()] : [],
  projects: [
    {
      name: 'chromium',
      testIgnore: /php\.spec\.ts/,
      use: { ...devices['Desktop Chrome'] },
    },
    ...(phpMode === 'off'
      ? []
      : [
          {
            name: 'php',
            testMatch: /php\.spec\.ts/,
            // PHP draws a puzzle in tens of ms to a few seconds (hardware, docker, no opcache).
            timeout: 90_000,
            use: { ...devices['Desktop Chrome'], baseURL: `http://127.0.0.1:${PHP_PORT}` },
          },
        ]),
  ],
});
