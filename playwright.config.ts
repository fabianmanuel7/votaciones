import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, defineConfig } from '@playwright/test';

function resolveChromiumExecutable(): string | undefined {
  if (process.env.PLAYWRIGHT_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_EXECUTABLE_PATH;
  }
  const defaultPath = chromium.executablePath();
  if (existsSync(defaultPath)) {
    return undefined;
  }
  const cacheDir =
    process.env.PLAYWRIGHT_BROWSERS_PATH ||
    path.join(os.homedir(), 'AppData', 'Local', 'ms-playwright');
  if (!existsSync(cacheDir)) {
    return undefined;
  }
  const candidates = readdirSync(cacheDir)
    .filter((name) => name.startsWith('chromium_headless_shell-') || name.startsWith('chromium-'))
    .sort()
    .reverse();

  // Prefer full chromium or matching headless shell (newest revision first)
  for (const name of candidates) {
    if (name.startsWith('chromium-')) {
      const exe = path.join(cacheDir, name, 'chrome-win64', 'chrome.exe');
      if (existsSync(exe)) return exe;
    }
    if (name.startsWith('chromium_headless_shell-')) {
      const exe = path.join(
        cacheDir,
        name,
        'chrome-headless-shell-win64',
        'chrome-headless-shell.exe',
      );
      if (existsSync(exe)) return exe;
    }
  }
  return undefined;
}

const fallbackExecutablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3199',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: fallbackExecutablePath
          ? { executablePath: fallbackExecutablePath }
          : undefined,
      },
    },
  ],
  webServer: {
    command: 'npx tsx tests/e2e/serve.ts',
    url: 'http://127.0.0.1:3199/api/health',
    reuseExistingServer: false,
    timeout: 30_000,
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
