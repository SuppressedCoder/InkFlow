/// <reference types="node" />
import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'tests',
	timeout: 30_000,
	fullyParallel: true,
	workers: 3,
	reporter: process.env.CI ? [['github'], ['list']] : 'list',
	use: {
		baseURL: 'http://localhost:1420',
		viewport: { width: 1280, height: 800 },
		trace: 'retain-on-failure',
		// tests/motion.spec.ts turns it back on.
		contextOptions: { reducedMotion: 'reduce' },
		// Set this to use a browser that is already installed.
		launchOptions: { executablePath: process.env.CHROMIUM_PATH }
	},
	webServer: {
		command: 'npm run build && npx vite preview --port 1420 --strictPort',
		url: 'http://localhost:1420',
		reuseExistingServer: !process.env.CI,
		timeout: 90_000
	}
});
