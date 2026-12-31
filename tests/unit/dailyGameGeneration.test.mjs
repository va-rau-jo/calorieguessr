import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
	extractUsdaServingCalories,
	isFatSecretIpError,
} from '../../src/server/api_utils.js';
import {
	DEFAULT_LOOKAHEAD_DAYS,
	FOODS_PER_GAME,
	MAX_VALID_CALORIES,
	MIN_VALID_CALORIES,
	addDaysToUnderscoreDate,
	dailyGameExists,
	generateDailyGame,
	getTargetDates,
	normalizeUnderscoreDate,
	parseBooleanFlag,
	parseCliArgs,
	parseLookaheadDays,
	parseServiceAccountJson,
	publishStagedDailyGamesFile,
	uploadToFirebase,
	validateCalorieValue,
	validateDailyGameFoods,
	validateFoodCalories,
	validateFoodImageUrls,
	validateImageUrl,
	validateStagedDailyGamesFile,
} from '../../src/server/generate_daily_game_lib.js';

const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');

function makeSampleFoods(count = FOODS_PER_GAME) {
	return Array.from({ length: count }, (_, index) => ({
		name: `Sample Food ${index + 1}`,
		calories: 300 + index * 50,
		imageUrl: `https://images.example.com/food-${index + 1}.jpg`,
	}));
}

function createMockFirestore({ existingDailyDates = [], existingFoodItems = [] } = {}) {
	const existingDailySet = new Set(existingDailyDates);
	const existingFoodSet = new Set(existingFoodItems.map((name) => name.toLowerCase()));
	const batchSetCalls = [];
	const dailySetCalls = [];
	let batchCommitCalls = 0;
	let batchCreated = false;
	let collectionAccessed = false;

	const db = {
		batch() {
			batchCreated = true;
			return {
				set(ref, data) {
					batchSetCalls.push({ ref, data });
				},
				async commit() {
					batchCommitCalls += 1;
				},
			};
		},
		collection(collectionName) {
			collectionAccessed = true;
			return {
				doc(docId) {
					return {
						collectionName,
						docId,
						async get() {
							if (collectionName === 'dailyFoods') {
								return { exists: existingDailySet.has(docId) };
							}
							if (collectionName === 'foodItems') {
								return { exists: existingFoodSet.has(docId) };
							}
							return { exists: false };
						},
						async set(data) {
							dailySetCalls.push({ collectionName, docId, data });
							if (collectionName === 'dailyFoods') {
								existingDailySet.add(docId);
							}
						},
					};
				},
			};
		},
	};

	return {
		db,
		getState: () => ({
			batchCreated,
			collectionAccessed,
			batchCommitCalls,
			batchSetCalls,
			dailySetCalls,
		}),
	};
}

describe('validateImageUrl', () => {
	it('returns ok when HEAD responds with HTTP 200 without falling back to GET', async () => {
		const methods = [];
		const fetchImpl = async (_url, init) => {
			methods.push(init.method);
			return { status: 200 };
		};

		const result = await validateImageUrl('https://images.example.com/burger.jpg', {
			fetchImpl,
		});
		assert.equal(result.ok, true);
		assert.equal(result.status, 200);
		assert.equal(result.method, 'HEAD');
		assert.deepEqual(methods, ['HEAD']);
	});

	it('falls back to GET when HEAD returns non-200 and cancels response body on HTTP 200', async () => {
		const methods = [];
		let bodyCancelled = false;
		const fetchImpl = async (_url, init) => {
			methods.push(init.method);
			if (init.method === 'HEAD') {
				return { status: 405 };
			}
			return {
				status: 200,
				body: {
					async cancel() {
						bodyCancelled = true;
					},
				},
			};
		};

		const result = await validateImageUrl('https://images.example.com/pizza.png', {
			fetchImpl,
		});
		assert.equal(result.ok, true);
		assert.equal(result.status, 200);
		assert.equal(result.method, 'GET');
		assert.equal(bodyCancelled, true);
		assert.deepEqual(methods, ['HEAD', 'GET']);
	});

	it('returns ok: false when both HEAD and GET return non-200 or fail', async () => {
		const notFoundResult = await validateImageUrl('https://images.example.com/missing.jpg', {
			fetchImpl: async () => ({ status: 404 }),
		});
		assert.equal(notFoundResult.ok, false);
		assert.equal(notFoundResult.status, 404);

		const networkErrorResult = await validateImageUrl('https://images.example.com/down.jpg', {
			fetchImpl: async () => {
				throw new Error('ECONNREFUSED');
			},
		});
		assert.equal(networkErrorResult.ok, false);
		assert.equal(networkErrorResult.status, null);
		assert.match(networkErrorResult.error, /ECONNREFUSED/);
	});

	it('rejects missing, malformed, or non-HTTP(S) URLs', async () => {
		for (const badUrl of ['', '   ', null, 'not-a-url', 'file:///etc/passwd', 'javascript:alert(1)']) {
			const result = await validateImageUrl(badUrl, {
				fetchImpl: async () => {
					throw new Error('fetch should not be called');
				},
			});
			assert.equal(result.ok, false);
		}
	});
});

describe('validateFoodImageUrls', () => {
	it('passes when all five foods are present and every image URL returns HTTP 200', async () => {
		const foods = makeSampleFoods(5);
		const results = await validateFoodImageUrls(foods, {
			fetchImpl: async () => ({ status: 200 }),
		});
		assert.equal(results.length, 5);
		assert.ok(results.every(({ result }) => result.ok && result.status === 200));
	});

	it('throws when fewer than five foods are provided', async () => {
		await assert.rejects(
			() =>
				validateFoodImageUrls(makeSampleFoods(4), {
					fetchImpl: async () => ({ status: 200 }),
				}),
			/Expected 5 valid food items before writing to Firestore, got 4/
		);
	});

	it('throws when any one of the five image URLs returns non-200', async () => {
		const foods = makeSampleFoods(5);
		const failingUrl = foods[3].imageUrl;
		await assert.rejects(
			() =>
				validateFoodImageUrls(foods, {
					fetchImpl: async (url) => ({ status: url === failingUrl ? 403 : 200 }),
				}),
			/Image URL validation failed before writing to Firestore \(1\/5 failed\).*Sample Food 4.*HTTP 403/
		);
	});
});

describe('validateCalorieValue and validateFoodCalories', () => {
	it('accepts valid positive whole-number calorie values within bounds', () => {
		for (const valid of [MIN_VALID_CALORIES, 150, 670, 2400, MAX_VALID_CALORIES]) {
			const result = validateCalorieValue(valid);
			assert.equal(result.ok, true);
			assert.equal(result.value, valid);
		}
	});

	it('rejects zero, negative, non-integer, non-finite, out-of-range, and non-numeric calorie values', () => {
		for (const invalid of [
			0,
			-50,
			12.5,
			NaN,
			Infinity,
			-Infinity,
			MAX_VALID_CALORIES + 1,
			null,
			undefined,
			'500',
		]) {
			const result = validateCalorieValue(invalid);
			assert.equal(result.ok, false, `Expected ${String(invalid)} to be rejected`);
		}
	});

	it('validates all five food items have valid names and calories', () => {
		const foods = makeSampleFoods(5);
		const checks = validateFoodCalories(foods);
		assert.equal(checks.length, 5);
		assert.ok(checks.every(({ result }) => result.ok));

		const badCalorieFoods = makeSampleFoods(5);
		badCalorieFoods[1].calories = 0;
		assert.throws(
			() => validateFoodCalories(badCalorieFoods),
			/Calorie validation failed before writing to Firestore \(1\/5 failed\).*Sample Food 2/
		);

		const badNameFoods = makeSampleFoods(5);
		badNameFoods[0].name = '   ';
		assert.throws(
			() => validateFoodCalories(badNameFoods),
			/Calorie validation failed before writing to Firestore \(1\/5 failed\).*missing or empty name/
		);
	});
});

describe('validateDailyGameFoods', () => {
	it('passes when all five foods have valid calories and HTTP 200 image URLs', async () => {
		const foods = makeSampleFoods(5);
		const result = await validateDailyGameFoods(foods, {
			fetchImpl: async () => ({ status: 200 }),
		});
		assert.equal(result.calorieChecks.length, 5);
		assert.equal(result.imageChecks.length, 5);
	});

	it('fails fast on invalid calories without issuing image HTTP requests', async () => {
		const foods = makeSampleFoods(5);
		foods[4].calories = -10;
		let fetchCalls = 0;

		await assert.rejects(
			() =>
				validateDailyGameFoods(foods, {
					fetchImpl: async () => {
						fetchCalls += 1;
						return { status: 200 };
					},
				}),
			/Calorie validation failed before writing to Firestore/
		);
		assert.equal(fetchCalls, 0);
	});
});

describe('uploadToFirebase pre-write validation gate', () => {
	it('does not write to Firestore when any food has invalid calories', async () => {
		const { db, getState } = createMockFirestore();
		const foods = makeSampleFoods(5);
		foods[1].calories = 0;

		await assert.rejects(
			() =>
				uploadToFirebase(db, foods, '2026_12_30', {
					fetchImpl: async () => ({ status: 200 }),
				}),
			/Calorie validation failed before writing to Firestore/
		);

		const state = getState();
		assert.equal(state.batchCreated, false);
		assert.equal(state.collectionAccessed, false);
		assert.equal(state.batchCommitCalls, 0);
		assert.equal(state.dailySetCalls.length, 0);
	});

	it('does not write to Firestore when any image URL fails HTTP 200 validation', async () => {
		const { db, getState } = createMockFirestore();
		const foods = makeSampleFoods(5);
		const brokenUrl = foods[2].imageUrl;

		await assert.rejects(
			() =>
				uploadToFirebase(db, foods, '2026_12_30', {
					fetchImpl: async (url) => ({ status: url === brokenUrl ? 404 : 200 }),
				}),
			/Image URL validation failed before writing to Firestore/
		);

		const state = getState();
		assert.equal(state.batchCreated, false);
		assert.equal(state.collectionAccessed, false);
		assert.equal(state.batchCommitCalls, 0);
		assert.equal(state.dailySetCalls.length, 0);
	});

	it('writes foodItems and dailyFoods when all five image URLs return HTTP 200', async () => {
		const { db, getState } = createMockFirestore();
		const foods = makeSampleFoods(5);

		const result = await uploadToFirebase(db, foods, '2026_12_30', {
			fetchImpl: async () => ({ status: 200 }),
		});

		const state = getState();
		assert.deepEqual(result, { written: true, skipped: false, date: '2026_12_30' });
		assert.equal(state.batchCreated, true);
		assert.equal(state.batchCommitCalls, 1);
		assert.equal(state.batchSetCalls.length, 5);
		assert.equal(state.dailySetCalls.length, 1);
		assert.equal(state.dailySetCalls[0].collectionName, 'dailyFoods');
		assert.equal(state.dailySetCalls[0].docId, '2026_12_30');
		assert.equal(state.dailySetCalls[0].data.foods.length, 5);
	});

	it('skips writing when dailyFoods/{date} already exists and force is false', async () => {
		const { db, getState } = createMockFirestore({
			existingDailyDates: ['2026_12_30'],
		});
		const foods = makeSampleFoods(5);

		const result = await uploadToFirebase(db, foods, '2026_12_30', {
			fetchImpl: async () => ({ status: 200 }),
		});

		const state = getState();
		assert.deepEqual(result, { written: false, skipped: true, date: '2026_12_30' });
		assert.equal(state.batchCreated, false);
		assert.equal(state.batchCommitCalls, 0);
		assert.equal(state.dailySetCalls.length, 0);
	});

	it('overwrites existing dailyFoods/{date} when force is true', async () => {
		const { db, getState } = createMockFirestore({
			existingDailyDates: ['2026_12_30'],
		});
		const foods = makeSampleFoods(5);

		const result = await uploadToFirebase(db, foods, '2026_12_30', {
			fetchImpl: async () => ({ status: 200 }),
			force: true,
		});

		const state = getState();
		assert.deepEqual(result, { written: true, skipped: false, date: '2026_12_30' });
		assert.equal(state.batchCommitCalls, 1);
		assert.equal(state.dailySetCalls.length, 1);
		assert.equal(state.dailySetCalls[0].docId, '2026_12_30');
	});
});

describe('date lookahead and CLI/flag parsing helpers', () => {
	it('normalizes and adds calendar days across month, year, and leap-year boundaries', () => {
		assert.equal(normalizeUnderscoreDate('2026-1-5'), '2026_01_05');
		assert.equal(addDaysToUnderscoreDate('2026_12_30', 2), '2027_01_01');
		assert.equal(addDaysToUnderscoreDate('2028_02_28', 1), '2028_02_29');
		assert.equal(addDaysToUnderscoreDate('2028_02_28', 2), '2028_03_01');
		assert.throws(() => normalizeUnderscoreDate('2026_02_30'), /Invalid calendar date/);
	});

	it('defaults to DEFAULT_LOOKAHEAD_DAYS when date is unset and 0 when date is explicitly set', () => {
		const defaultDates = getTargetDates({ todayFn: () => '2026_12_30' });
		assert.equal(defaultDates.length, DEFAULT_LOOKAHEAD_DAYS + 1);
		assert.equal(defaultDates[0], '2026_12_30');
		assert.equal(defaultDates[defaultDates.length - 1], '2027_01_06');

		const singleExplicitDate = getTargetDates({ date: '2026_12_30' });
		assert.deepEqual(singleExplicitDate, ['2026_12_30']);

		const explicitWithLookahead = getTargetDates({ date: '2026-12-30', lookaheadDays: '2' });
		assert.deepEqual(explicitWithLookahead, ['2026_12_30', '2026_12_31', '2027_01_01']);
	});

	it('parses boolean flags, lookahead counts, and CLI arguments strictly', () => {
		assert.equal(parseBooleanFlag(undefined, false), false);
		assert.equal(parseBooleanFlag('', false), false);
		assert.equal(parseBooleanFlag('true'), true);
		assert.equal(parseBooleanFlag('1'), true);
		assert.equal(parseBooleanFlag('false'), false);
		assert.throws(() => parseBooleanFlag('maybe'), /Invalid boolean flag/);

		assert.equal(parseLookaheadDays('', 7), 7);
		assert.equal(parseLookaheadDays('0', 7), 0);
		assert.equal(parseLookaheadDays('3', 7), 3);
		assert.throws(() => parseLookaheadDays('-1'), /Lookahead days must be an integer/);
		assert.throws(() => parseLookaheadDays('31'), /Lookahead days must be an integer/);

		assert.deepEqual(
			parseCliArgs(['--date', '2026_12_30', '--lookahead-days=3', '--force']),
			{ date: '2026_12_30', lookaheadDays: '3', force: true }
		);
		assert.deepEqual(parseCliArgs(['--stage', 'tmp/staged.json']), {
			stage: 'tmp/staged.json',
		});
		assert.deepEqual(parseCliArgs(['--validate-staged=tmp/staged.json']), {
			validateStaged: 'tmp/staged.json',
		});
		assert.deepEqual(parseCliArgs(['--publish-staged', 'tmp/staged.json']), {
			publishStaged: 'tmp/staged.json',
		});
		assert.throws(
			() => parseCliArgs(['--stage', 'a.json', '--validate-staged', 'a.json']),
			/Cannot combine --stage, --validate-staged, and --publish-staged/
		);
		assert.throws(() => parseCliArgs(['--unknown']), /Unknown CLI argument/);
	});
});

describe('staged pre-publish validation workflow', () => {
	it('stages generated games without writing to Firestore, validates them, and publishes on pass', async () => {
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorieguessr-stage-'));
		const stageFile = path.join(tempDir, 'staged-daily-games.json');
		try {
			const { db, getState } = createMockFirestore();

			const stageSummary = await generateDailyGame({
				date: '2026_12_30',
				stage: stageFile,
				adminDb: db,
				initFatSecretImpl: async () => {},
				fetchExistingFoodNamesImpl: async () => [],
				generateFoodNamesImpl: async (count) =>
					Array.from({ length: count }, (_, idx) => `Staged Food ${idx + 1}`),
				processFoodItemImpl: async (foodName) => ({
					name: foodName,
					calories: 450,
					imageUrl: `https://images.example.com/${encodeURIComponent(foodName)}.jpg`,
				}),
			});

			assert.equal(stageSummary.stagedFile, stageFile);
			assert.deepEqual(stageSummary.generatedDates, ['2026_12_30']);
			assert.equal(getState().batchCommitCalls, 0);
			assert.equal(getState().dailySetCalls.length, 0);

			const validationSummary = await validateStagedDailyGamesFile(stageFile, {
				fetchImpl: async () => ({ status: 200 }),
			});
			assert.deepEqual(validationSummary, { validatedDates: ['2026_12_30'] });

			const publishSummary = await publishStagedDailyGamesFile(stageFile, {
				adminDb: db,
				fetchImpl: async () => ({ status: 200 }),
			});
			assert.deepEqual(publishSummary, {
				publishedDates: ['2026_12_30'],
				skippedDates: [],
				force: false,
			});
			assert.equal(getState().dailySetCalls.length, 1);
			assert.equal(getState().dailySetCalls[0].docId, '2026_12_30');
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('blocks pre-publish validation when a staged game has invalid calories or a non-200 image URL', async () => {
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorieguessr-stage-fail-'));
		const badCalorieFile = path.join(tempDir, 'bad-calories.json');
		const badImageFile = path.join(tempDir, 'bad-image.json');
		try {
			const badCalorieFoods = makeSampleFoods(5);
			badCalorieFoods[0].calories = -5;
			fs.writeFileSync(
				badCalorieFile,
				JSON.stringify({ games: [{ date: '2026_12_30', foods: badCalorieFoods }] }),
				'utf8'
			);
			await assert.rejects(
				() =>
					validateStagedDailyGamesFile(badCalorieFile, {
						fetchImpl: async () => ({ status: 200 }),
					}),
				/Calorie validation failed before writing to Firestore/
			);

			const badImageFoods = makeSampleFoods(5);
			const failingUrl = badImageFoods[2].imageUrl;
			fs.writeFileSync(
				badImageFile,
				JSON.stringify({ games: [{ date: '2026_12_30', foods: badImageFoods }] }),
				'utf8'
			);
			await assert.rejects(
				() =>
					validateStagedDailyGamesFile(badImageFile, {
						fetchImpl: async (url) => ({ status: url === failingUrl ? 500 : 200 }),
					}),
				/Image URL validation failed before writing to Firestore/
			);
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});

	it('handles empty staged payloads cleanly when all target dates already exist', async () => {
		const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorieguessr-stage-empty-'));
		const stageFile = path.join(tempDir, 'empty.json');
		try {
			const { db, getState } = createMockFirestore({
				existingDailyDates: ['2026_12_30'],
			});

			await generateDailyGame({
				date: '2026_12_30',
				stage: stageFile,
				adminDb: db,
			});

			const validationSummary = await validateStagedDailyGamesFile(stageFile, {
				fetchImpl: async () => {
					throw new Error('fetch should not be called for empty staged payload');
				},
			});
			assert.deepEqual(validationSummary, { validatedDates: [] });

			const publishSummary = await publishStagedDailyGamesFile(stageFile, {
				adminDb: db,
			});
			assert.deepEqual(publishSummary, {
				publishedDates: [],
				skippedDates: [],
				force: false,
			});
			assert.equal(getState().dailySetCalls.length, 0);
		} finally {
			fs.rmSync(tempDir, { recursive: true, force: true });
		}
	});
});

describe('generateDailyGame idempotency and multi-day lookahead buffer', () => {
	it('skips all dates without calling FatSecret or LLM when every buffered date already exists', async () => {
		const { db, getState } = createMockFirestore({
			existingDailyDates: ['2026_12_30', '2026_12_31', '2027_01_01'],
		});
		let fatSecretCalls = 0;
		let llmCalls = 0;

		assert.equal(await dailyGameExists(db, '2026_12_30'), true);
		assert.equal(await dailyGameExists(db, '2027_01_02'), false);

		const summary = await generateDailyGame({
			todayFn: () => '2026_12_30',
			lookaheadDays: 2,
			adminDb: db,
			initFatSecretImpl: async () => {
				fatSecretCalls += 1;
			},
			fetchExistingFoodNamesImpl: async () => {
				throw new Error('Should not fetch foodItems when all target dates exist');
			},
			generateFoodNamesImpl: async () => {
				llmCalls += 1;
				return [];
			},
		});

		assert.deepEqual(summary, {
			targetDates: ['2026_12_30', '2026_12_31', '2027_01_01'],
			generatedDates: [],
			skippedDates: ['2026_12_30', '2026_12_31', '2027_01_01'],
			force: false,
		});
		assert.equal(fatSecretCalls, 0);
		assert.equal(llmCalls, 0);
		assert.equal(getState().dailySetCalls.length, 0);
	});

	it('generates only missing dates in the lookahead window and excludes newly generated foods from later dates', async () => {
		const { db, getState } = createMockFirestore({
			existingDailyDates: ['2026_12_30', '2027_01_01'],
		});
		const seenExclusionSnapshots = [];
		let generationRun = 0;

		const summary = await generateDailyGame({
			todayFn: () => '2026_12_30',
			lookaheadDays: 3,
			adminDb: db,
			fetchImpl: async () => ({ status: 200 }),
			initFatSecretImpl: async () => {},
			fetchExistingFoodNamesImpl: async () => ['Existing Burger'],
			generateFoodNamesImpl: async (count, previousFoods) => {
				seenExclusionSnapshots.push([...previousFoods]);
				generationRun += 1;
				return Array.from({ length: count }, (_, idx) => `Day${generationRun} Food ${idx + 1}`);
			},
			processFoodItemImpl: async (foodName) => ({
				name: foodName,
				calories: 400,
				imageUrl: `https://images.example.com/${encodeURIComponent(foodName)}.jpg`,
			}),
		});

		assert.deepEqual(summary, {
			targetDates: ['2026_12_30', '2026_12_31', '2027_01_01', '2027_01_02'],
			generatedDates: ['2026_12_31', '2027_01_02'],
			skippedDates: ['2026_12_30', '2027_01_01'],
			force: false,
		});
		assert.deepEqual(
			getState().dailySetCalls.map((call) => call.docId),
			['2026_12_31', '2027_01_02']
		);
		assert.deepEqual(seenExclusionSnapshots[0], ['Existing Burger']);
		assert.ok(seenExclusionSnapshots[1].includes('Day1 Food 1'));
		assert.equal(seenExclusionSnapshots[1].length, 1 + FOODS_PER_GAME);
	});

	it('overwrites existing dates when force is true and only targets one date when date is set without lookaheadDays', async () => {
		const { db, getState } = createMockFirestore({
			existingDailyDates: ['2026_12_30'],
		});

		const summary = await generateDailyGame({
			date: '2026_12_30',
			force: true,
			adminDb: db,
			fetchImpl: async () => ({ status: 200 }),
			initFatSecretImpl: async () => {},
			fetchExistingFoodNamesImpl: async () => [],
			generateFoodNamesImpl: async (count) =>
				Array.from({ length: count }, (_, idx) => `Forced Food ${idx + 1}`),
			processFoodItemImpl: async (foodName) => ({
				name: foodName,
				calories: 500,
				imageUrl: `https://images.example.com/${encodeURIComponent(foodName)}.jpg`,
			}),
		});

		assert.deepEqual(summary, {
			targetDates: ['2026_12_30'],
			generatedDates: ['2026_12_30'],
			skippedDates: [],
			force: true,
		});
		assert.deepEqual(
			getState().dailySetCalls.map((call) => call.docId),
			['2026_12_30']
		);
	});
});

describe('parseServiceAccountJson', () => {
	it('parses raw JSON and base64-encoded JSON service account credentials', () => {
		const sample = {
			project_id: 'calorieguessr-test',
			client_email: 'bot@calorieguessr-test.iam.gserviceaccount.com',
			private_key: '-----BEGIN PRIVATE KEY-----\nfake\n-----END PRIVATE KEY-----\n',
		};
		const rawJson = JSON.stringify(sample);
		const base64Json = Buffer.from(rawJson, 'utf8').toString('base64');

		assert.deepEqual(parseServiceAccountJson(rawJson), sample);
		assert.deepEqual(parseServiceAccountJson(base64Json), sample);
	});

	it('throws without leaking raw secret content on invalid values', () => {
		const secretSentinel = 'SUPER_SECRET_KEY_DO_NOT_LEAK';
		assert.throws(
			() => parseServiceAccountJson(secretSentinel),
			(error) => {
				assert.ok(error instanceof Error);
				assert.ok(!error.message.includes(secretSentinel));
				return true;
			}
		);
	});
});

describe('GitHub Actions daily game generator workflow invariants', () => {
	it('schedules the generator before UTC midnight and injects required secrets safely', () => {
		const workflowPath = path.join(REPO_ROOT, '.github', 'workflows', 'generate-daily-game.yml');
		const workflow = fs.readFileSync(workflowPath, 'utf8');

		const cronMatch = workflow.match(/cron:\s*['"](\d+)\s+(\d+)\s+\*\s+\*\s+\*['"]/);
		assert.ok(cronMatch, 'Expected a daily UTC cron schedule');
		const minute = Number(cronMatch[1]);
		const hour = Number(cronMatch[2]);
		assert.equal(hour, 23, 'Expected cron to run in the 23:xx UTC hour before UTC midnight');
		assert.ok(minute >= 0 && minute <= 59, 'Expected valid cron minute');

		assert.match(workflow, /workflow_dispatch:/);
		assert.match(workflow, /lookahead_days:/);
		assert.match(workflow, /force:/);
		assert.match(workflow, /DAILY_GAME_LOOKAHEAD_DAYS:\s*\$\{\{\s*inputs\.lookahead_days\s*\}\}/);
		assert.match(workflow, /DAILY_GAME_FORCE:\s*\$\{\{\s*inputs\.force\s*\}\}/);
		assert.match(workflow, /node src\/server\/generate_daily_game\.js/);

		const stageIdx = workflow.indexOf('node src/server/generate_daily_game.js --stage');
		const validateIdx = workflow.indexOf(
			'node src/server/generate_daily_game.js --validate-staged'
		);
		const publishIdx = workflow.indexOf(
			'node src/server/generate_daily_game.js --publish-staged'
		);
		assert.ok(stageIdx !== -1, 'Expected workflow to stage generated daily games before publishing');
		assert.ok(
			validateIdx > stageIdx,
			'Expected pre-publish validation step to run after staging'
		);
		assert.ok(
			publishIdx > validateIdx,
			'Expected Firestore publish step to run only after pre-publish validation passes'
		);

		const requiredSecrets = [
			'GEMINI_API_KEY',
			'FATSECRET_CLIENT_ID',
			'FATSECRET_CLIENT_SECRET',
			'GOOGLE_SEARCH_API_KEY',
			'GOOGLE_SEARCH_ENGINE_ID',
			'FIREBASE_SERVICE_ACCOUNT_JSON',
		];

		for (const secretName of requiredSecrets) {
			const pattern = new RegExp(
				`${secretName}:\\s*\\$\\{\\{\\s*secrets\\.${secretName}\\s*\\}\\}`
			);
			assert.match(
				workflow,
				pattern,
				`Expected ${secretName} to be injected via GitHub Actions secrets`
			);
		}
	});
});

describe('FatSecret IP error detection and USDA fallback helpers', () => {
	it('detects FatSecret error code 21 and Invalid IP address messages', () => {
		assert.equal(isFatSecretIpError({ code: 21, message: 'Invalid IP address detected' }), true);
		assert.equal(isFatSecretIpError(new Error("Invalid IP address detected: '20.1.2.3'")), true);
		assert.equal(isFatSecretIpError({ code: 2, message: 'Invalid token' }), false);
	});

	it('extracts per-serving calories from USDA labelNutrients, servingSize, or foodPortions', () => {
		assert.equal(
			extractUsdaServingCalories({
				labelNutrients: { calories: { value: 540.4 } },
			}),
			540
		);
		assert.equal(
			extractUsdaServingCalories({
				foodNutrients: [{ nutrient: { name: 'Energy', unitName: 'kcal' }, amount: 257 }],
				foodPortions: [{ gramWeight: 219 }],
			}),
			563
		);
		assert.equal(
			extractUsdaServingCalories({
				foodNutrients: [{ nutrient: { name: 'Energy', unitName: 'kcal' }, amount: 300 }],
				servingSize: 150,
				servingSizeUnit: 'g',
			}),
			450
		);
		assert.equal(extractUsdaServingCalories({}), null);
	});
});

describe('generateDailyGame replacement retries and fail-fast behavior', () => {
	it('retries missing items when some processFoodItem calls return null', async () => {
		const { db } = createMockFirestore();
		const requestedCounts = [];
		let callIndex = 0;

		const summary = await generateDailyGame({
			date: '2026_12_31',
			adminDb: db,
			fetchImpl: async () => ({ status: 200 }),
			initFatSecretImpl: async () => {},
			fetchExistingFoodNamesImpl: async () => [],
			generateFoodNamesImpl: async (count) => {
				requestedCounts.push(count);
				callIndex += 1;
				return Array.from({ length: count }, (_, idx) => `Batch${callIndex} Food ${idx + 1}`);
			},
			processFoodItemImpl: async (foodName) => {
				if (foodName === 'Batch1 Food 2' || foodName === 'Batch1 Food 4') {
					return null;
				}
				return {
					name: foodName,
					calories: 400,
					imageUrl: `https://images.example.com/${encodeURIComponent(foodName)}.jpg`,
				};
			},
		});

		assert.deepEqual(requestedCounts, [5, 2]);
		assert.deepEqual(summary.generatedDates, ['2026_12_31']);
	});

	it('fails fast instead of staging null items when retries cannot produce 5 valid foods', async () => {
		const { db } = createMockFirestore();
		const tmpStage = path.join(os.tmpdir(), `calorieguessr-failfast-${Date.now()}.json`);

		await assert.rejects(
			() =>
				generateDailyGame({
					date: '2026_12_31',
					stage: tmpStage,
					maxAttempts: 2,
					adminDb: db,
					initFatSecretImpl: async () => {},
					fetchExistingFoodNamesImpl: async () => [],
					generateFoodNamesImpl: async (count) =>
						Array.from({ length: count }, (_, idx) => `Broken Food ${idx + 1}`),
					processFoodItemImpl: async () => null,
				}),
			/Failed to generate 5 valid foods for 2026_12_31 after 2 attempt\(s\) \(got 0\)/
		);

		assert.equal(fs.existsSync(tmpStage), false);
	});
});

describe('validateImageUrl 429 retry and User-Agent header', () => {
	it('sends a descriptive User-Agent header and retries on HTTP 429', async () => {
		let attempts = 0;
		let capturedUserAgent = '';
		const fetchImpl = async (_url, init) => {
			attempts += 1;
			capturedUserAgent = init?.headers?.['User-Agent'] || '';
			if (attempts === 1) {
				return { status: 429 };
			}
			return { status: 200 };
		};

		const result = await validateImageUrl(
			'https://upload.wikimedia.org/wikipedia/commons/sample.jpg',
			{ fetchImpl, retryDelayMs: 1 }
		);
		assert.equal(result.ok, true);
		assert.equal(result.status, 200);
		assert.equal(result.method, 'HEAD');
		assert.equal(attempts, 2);
		assert.match(capturedUserAgent, /CalorieGuessrBot/);
	});

	it('skips redundant image re-probing in publishStagedDailyGamesFile after validateStagedDailyGamesFile', async () => {
		const { db, getState } = createMockFirestore();
		const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'calorieguessr-validated-'));
		const stagePath = path.join(tmpDir, 'staged.json');

		try {
			fs.writeFileSync(
				stagePath,
				JSON.stringify({
					targetDates: ['2026_12_31'],
					skippedDates: [],
					force: false,
					games: [{ date: '2026_12_31', foods: makeSampleFoods(5) }],
				}),
				'utf8'
			);

			let validateFetches = 0;
			await validateStagedDailyGamesFile(stagePath, {
				fetchImpl: async () => {
					validateFetches += 1;
					return { status: 200 };
				},
			});
			assert.equal(validateFetches, 5);

			let publishFetches = 0;
			const publishResult = await publishStagedDailyGamesFile(stagePath, {
				adminDb: db,
				fetchImpl: async () => {
					publishFetches += 1;
					return { status: 429 };
				},
			});

			assert.equal(publishFetches, 0);
			assert.deepEqual(publishResult.publishedDates, ['2026_12_31']);
			assert.equal(getState().dailySetCalls.length, 1);
		} finally {
			fs.rmSync(tmpDir, { recursive: true, force: true });
		}
	});
});
