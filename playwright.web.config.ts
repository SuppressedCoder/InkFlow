/// <reference types="node" />
import { defineConfig, devices } from '@playwright/test';

/** Tests the finished web app in the engines of the common browsers. Build it first: docs/web.md. */
export default defineConfig({
	testDir: 'tests-web',
	timeout: 60_000,
	// The first page of each engine starts cold, with others next to it.
	expect: { timeout: 15_000 },
	fullyParallel: true,
	workers: 3,
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
	use: { baseURL: 'http://localhost:1430', trace: 'retain-on-failure' },
	projects: [
		{
			name: 'chrome',
			use: {
				...devices['Desktop Chrome'],
				// Set this to use a browser that is already installed.
				launchOptions: { executablePath: process.env.CHROMIUM_PATH }
			}
		},
		{
			name: 'android',
			use: {
				...devices['Pixel 7'],
				launchOptions: { executablePath: process.env.CHROMIUM_PATH }
			}
		},
		{ name: 'safari', use: devices['Desktop Safari'] },
		{ name: 'iphone', use: devices['iPhone 15'] },
		{ name: 'ipad', use: devices['iPad Pro 11'] },
		{ name: 'firefox', use: devices['Desktop Firefox'] }
	],
	webServer: {
		command: 'node scripts/serve-web.mjs 1430 --test',
		url: 'http://localhost:1430',
		reuseExistingServer: !process.env.CI
	}
});
