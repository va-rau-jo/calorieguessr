import { afterEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { withBasePath } from '../../src/utils.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const ORIGINAL_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH;

function restoreBasePath() {
	if (ORIGINAL_BASE_PATH === undefined) {
		delete process.env.NEXT_PUBLIC_BASE_PATH;
	} else {
		process.env.NEXT_PUBLIC_BASE_PATH = ORIGINAL_BASE_PATH;
	}
}

afterEach(() => {
	restoreBasePath();
});

describe('withBasePath', () => {
	it('normalizes local paths when NEXT_PUBLIC_BASE_PATH is unset or empty', () => {
		for (const basePath of [undefined, '', '   ']) {
			if (basePath === undefined) {
				delete process.env.NEXT_PUBLIC_BASE_PATH;
			} else {
				process.env.NEXT_PUBLIC_BASE_PATH = basePath;
			}
			assert.equal(withBasePath('/title.svg'), '/title.svg');
			assert.equal(withBasePath('burger.png'), '/burger.png');
			assert.equal(withBasePath(''), '');
			assert.equal(withBasePath(null), '');
		}
	});

	it('prefixes local paths cleanly for /calorieguessr and /calorieguessr/ without double slashes or double prefixing', () => {
		for (const basePath of ['/calorieguessr', '/calorieguessr/', 'calorieguessr/']) {
			process.env.NEXT_PUBLIC_BASE_PATH = basePath;
			assert.equal(withBasePath('/title.svg'), '/calorieguessr/title.svg');
			assert.equal(withBasePath('burger.png'), '/calorieguessr/burger.png');
			assert.equal(withBasePath('/calorieguessr/title.svg'), '/calorieguessr/title.svg');
			assert.equal(withBasePath('/calorieguessr'), '/calorieguessr');
		}
	});

	it('leaves external and special-scheme URLs unchanged regardless of NEXT_PUBLIC_BASE_PATH', () => {
		const externalUrls = [
			'https://example.com/food.jpg',
			'http://example.com/food.jpg',
			'//cdn.example.com/food.jpg',
			'data:image/png;base64,AAAA',
			'blob:https://va-rau-jo.github.io/1234',
		];

		for (const basePath of [undefined, '/calorieguessr']) {
			if (basePath === undefined) {
				delete process.env.NEXT_PUBLIC_BASE_PATH;
			} else {
				process.env.NEXT_PUBLIC_BASE_PATH = basePath;
			}
			for (const url of externalUrls) {
				assert.equal(withBasePath(url), url);
			}
		}
	});
});

describe('GitHub Pages deployment configuration invariants', () => {
	it('configures .github/workflows/deploy-pages.yml with required permissions, basePath, .nojekyll, and expression-only Firebase vars', () => {
		const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'deploy-pages.yml');
		const workflow = fs.readFileSync(workflowPath, 'utf8');

		assert.match(workflow, /pages:\s*write/);
		assert.match(workflow, /id-token:\s*write/);
		assert.match(workflow, /GITHUB_PAGES:\s*['"]?true['"]?/);
		assert.match(workflow, /NEXT_PUBLIC_BASE_PATH:\s*['"]\/calorieguessr['"]/);
		assert.match(workflow, /out\/\.nojekyll/);

		const requiredFirebaseVars = [
			'NEXT_PUBLIC_FIREBASE_API_KEY',
			'NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN',
			'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
			'NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET',
			'NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
			'NEXT_PUBLIC_FIREBASE_APP_ID',
			'NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID',
		];

		for (const varName of requiredFirebaseVars) {
			const exprPattern = new RegExp(
				`${varName}:\\s*\\$\\{\\{\\s*(?:vars|secrets)\\.${varName}(?:\\s*\\|\\|\\s*(?:vars|secrets)\\.${varName})?\\s*\\}\\}`
			);
			assert.match(
				workflow,
				exprPattern,
				`Expected ${varName} to be injected only via GitHub Actions vars/secrets expressions`
			);
		}
	});

	it('gates Next.js static export in next.config.ts behind GITHUB_PAGES === "true"', () => {
		const nextConfigPath = path.join(REPO_ROOT, 'next.config.ts');
		const nextConfig = fs.readFileSync(nextConfigPath, 'utf8');

		assert.match(nextConfig, /process\.env\.GITHUB_PAGES\s*===\s*['"]true['"]/);
		assert.match(nextConfig, /output:\s*['"]export['"]/);
	});
});
