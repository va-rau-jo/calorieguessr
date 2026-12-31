/**
 * Generate daily game data and upload to Firebase
 *
 * To run this script:
 * 1. Set up the Gemini API key in the .env file
 * 2. Run the script: node src/server/generate_daily_game.js
 */

import { initializeApp, getApps } from 'firebase/app';
import { collection, getFirestore, getDocs } from 'firebase/firestore';
import {
	initFatSecretApi,
	getFoodDataWithFallback,
	getImageCandidatesFromGoogle,
} from './api_utils.js';
import { generateContent } from './gemini_server.js';
import {
	dateToUnderscore,
	extractFatSecretUrl,
	getTodaysDateAsUnderscoreString,
	parseCaloriesFromJson,
} from '../utils.js';
import admin from 'firebase-admin';
import * as fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// Firebase configuration (copied from src/app/firebase/config.ts)
const firebaseConfig = {
	apiKey: 'AIzaSyDboXwOVHlMhnmWL-T9KxiFelc1mUOqTOs',
	authDomain: 'calorieguessr-cb8c0.firebaseapp.com',
	projectId: 'calorieguessr-cb8c0',
	storageBucket: 'calorieguessr-cb8c0.firebasestorage.app',
	messagingSenderId: '445502022369',
	appId: '1:445502022369:web:de96714d352bb4c3398da0',
	measurementId: 'G-S1W7K59ZT2',
};

// Number of food items to generate per game
export const FOODS_PER_GAME = 5;
export const DEFAULT_LOOKAHEAD_DAYS = 7;
export const MAX_LOOKAHEAD_DAYS = 30;
export const MAX_DATE_GENERATION_ATTEMPTS = 3;
export const MIN_VALID_CALORIES = 1;
export const MAX_VALID_CALORIES = 10_000;
const CLIENT_APP_NAME = 'generate-daily-game';
const DEFAULT_IMAGE_CHECK_TIMEOUT_MS = 10_000;
const DEFAULT_IMAGE_RETRY_DELAY_MS = 1_500;
const MAX_IMAGE_429_RETRIES = 2;
const STAGED_VALIDATION_TTL_MS = 10 * 60 * 1000;
const IMAGE_CHECK_USER_AGENT =
	'CalorieGuessrBot/1.0 (https://github.com/va-rau-jo/calorieguessr)';

/**
 * Parse a boolean flag from a boolean or string value.
 *
 * @param {boolean | string | undefined | null} value
 * @param {boolean} [defaultValue=false]
 * @returns {boolean}
 */
export function parseBooleanFlag(value, defaultValue = false) {
	if (value === undefined || value === null) {
		return defaultValue;
	}
	if (typeof value === 'boolean') {
		return value;
	}
	if (typeof value === 'string') {
		const normalized = value.trim().toLowerCase();
		if (normalized === '') {
			return defaultValue;
		}
		if (['true', '1', 'yes', 'on'].includes(normalized)) {
			return true;
		}
		if (['false', '0', 'no', 'off'].includes(normalized)) {
			return false;
		}
	}
	throw new Error(`Invalid boolean flag value: ${String(value)}`);
}

/**
 * Parse a non-negative integer lookahead day count.
 *
 * @param {number | string | undefined | null} value
 * @param {number} [defaultValue=DEFAULT_LOOKAHEAD_DAYS]
 * @returns {number}
 */
export function parseLookaheadDays(value, defaultValue = DEFAULT_LOOKAHEAD_DAYS) {
	if (value === undefined || value === null) {
		return defaultValue;
	}
	if (typeof value === 'string' && value.trim() === '') {
		return defaultValue;
	}
	const parsed = typeof value === 'number' ? value : Number(String(value).trim());
	if (!Number.isInteger(parsed) || parsed < 0 || parsed > MAX_LOOKAHEAD_DAYS) {
		throw new Error(
			`Lookahead days must be an integer between 0 and ${MAX_LOOKAHEAD_DAYS}, got: ${String(value)}`
		);
	}
	return parsed;
}

/**
 * Normalize and validate a date string into 'YYYY_MM_DD' format.
 *
 * @param {string} dateString
 * @returns {string}
 */
export function normalizeUnderscoreDate(dateString) {
	if (typeof dateString !== 'string' || !dateString.trim()) {
		throw new Error('Date string must be a non-empty string in YYYY_MM_DD or YYYY-MM-DD format.');
	}
	const underscored = dateToUnderscore(dateString);
	const match = underscored.match(/^(\d{4})_(\d{1,2})_(\d{1,2})$/);
	if (!match) {
		throw new Error(
			`Invalid date format "${dateString}". Expected YYYY_MM_DD or YYYY-MM-DD.`
		);
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const utcDate = new Date(Date.UTC(year, month - 1, day));
	if (
		utcDate.getUTCFullYear() !== year ||
		utcDate.getUTCMonth() !== month - 1 ||
		utcDate.getUTCDate() !== day
	) {
		throw new Error(`Invalid calendar date: "${dateString}".`);
	}
	return `${String(year).padStart(4, '0')}_${String(month).padStart(2, '0')}_${String(day).padStart(2, '0')}`;
}

/**
 * Add an integer number of calendar days to a 'YYYY_MM_DD' (or 'YYYY-MM-DD') date string.
 *
 * @param {string} dateString
 * @param {number} offsetDays
 * @returns {string}
 */
export function addDaysToUnderscoreDate(dateString, offsetDays) {
	if (!Number.isInteger(offsetDays)) {
		throw new Error(`Day offset must be an integer, got: ${String(offsetDays)}`);
	}
	const normalized = normalizeUnderscoreDate(dateString);
	const [year, month, day] = normalized.split('_').map(Number);
	const utcDate = new Date(Date.UTC(year, month - 1, day + offsetDays));
	return `${String(utcDate.getUTCFullYear()).padStart(4, '0')}_${String(utcDate.getUTCMonth() + 1).padStart(2, '0')}_${String(utcDate.getUTCDate()).padStart(2, '0')}`;
}

/**
 * Compute the ordered list of target 'YYYY_MM_DD' dates to ensure exist.
 * When an explicit date is provided and lookaheadDays is omitted, defaults to 0 (single date).
 * Otherwise defaults to DEFAULT_LOOKAHEAD_DAYS starting from today (America/Los_Angeles).
 *
 * @param {{ date?: string, lookaheadDays?: number | string, todayFn?: () => string }} [options]
 * @returns {string[]}
 */
export function getTargetDates(options = {}) {
	const { date, lookaheadDays, todayFn = getTodaysDateAsUnderscoreString } = options;
	const hasExplicitDate = typeof date === 'string' && date.trim().length > 0;
	const startDate = hasExplicitDate
		? normalizeUnderscoreDate(date)
		: normalizeUnderscoreDate(todayFn());
	const defaultLookahead = hasExplicitDate ? 0 : DEFAULT_LOOKAHEAD_DAYS;
	const resolvedLookahead = parseLookaheadDays(lookaheadDays, defaultLookahead);

	const dates = [];
	for (let offset = 0; offset <= resolvedLookahead; offset += 1) {
		dates.push(addDaysToUnderscoreDate(startDate, offset));
	}
	return dates;
}

/**
 * Parse CLI arguments for generate_daily_game.js.
 * Supports:
 * - --date <YYYY_MM_DD>
 * - --lookahead <N> / --lookahead-days <N>
 * - --force[=true|false]
 * - --stage <file>
 * - --validate-staged <file>
 * - --publish-staged <file>
 *
 * @param {string[]} argv
 * @returns {{
 *   date?: string,
 *   lookaheadDays?: string,
 *   force?: boolean | string,
 *   stage?: string,
 *   validateStaged?: string,
 *   publishStaged?: string,
 * }}
 */
export function parseCliArgs(argv = []) {
	const parsed = {};
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === '--force') {
			parsed.force = true;
		} else if (arg.startsWith('--force=')) {
			parsed.force = arg.slice('--force='.length);
		} else if (arg === '--date') {
			const next = argv[index + 1];
			if (!next || next.startsWith('--')) {
				throw new Error('Missing value for --date');
			}
			parsed.date = next;
			index += 1;
		} else if (arg.startsWith('--date=')) {
			parsed.date = arg.slice('--date='.length);
		} else if (arg === '--lookahead' || arg === '--lookahead-days') {
			const next = argv[index + 1];
			if (!next || next.startsWith('--')) {
				throw new Error(`Missing value for ${arg}`);
			}
			parsed.lookaheadDays = next;
			index += 1;
		} else if (arg.startsWith('--lookahead=')) {
			parsed.lookaheadDays = arg.slice('--lookahead='.length);
		} else if (arg.startsWith('--lookahead-days=')) {
			parsed.lookaheadDays = arg.slice('--lookahead-days='.length);
		} else if (arg === '--stage') {
			const next = argv[index + 1];
			if (!next || next.startsWith('--')) {
				throw new Error('Missing value for --stage');
			}
			parsed.stage = next;
			index += 1;
		} else if (arg.startsWith('--stage=')) {
			parsed.stage = arg.slice('--stage='.length);
		} else if (arg === '--validate-staged') {
			const next = argv[index + 1];
			if (!next || next.startsWith('--')) {
				throw new Error('Missing value for --validate-staged');
			}
			parsed.validateStaged = next;
			index += 1;
		} else if (arg.startsWith('--validate-staged=')) {
			parsed.validateStaged = arg.slice('--validate-staged='.length);
		} else if (arg === '--publish-staged') {
			const next = argv[index + 1];
			if (!next || next.startsWith('--')) {
				throw new Error('Missing value for --publish-staged');
			}
			parsed.publishStaged = next;
			index += 1;
		} else if (arg.startsWith('--publish-staged=')) {
			parsed.publishStaged = arg.slice('--publish-staged='.length);
		} else {
			throw new Error(`Unknown CLI argument: ${arg}`);
		}
	}

	const modeFlags = [parsed.stage, parsed.validateStaged, parsed.publishStaged].filter(Boolean);
	if (modeFlags.length > 1) {
		throw new Error('Cannot combine --stage, --validate-staged, and --publish-staged.');
	}

	return parsed;
}

/**
 * Check whether a daily game document already exists in Firestore for the given date.
 *
 * @param {admin.firestore.Firestore} db
 * @param {string} date - Date in 'YYYY_MM_DD' format.
 * @returns {Promise<boolean>}
 */
export async function dailyGameExists(db, date) {
	const docSnap = await db.collection('dailyFoods').doc(date).get();
	return Boolean(docSnap?.exists);
}

// Dummy processed foods for testing
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const DUMMY_PROCESSED_FOODS_FOR_UPLOAD = [
	{
		name: "McDonald's Quarter Pounder with Cheese",
		calories: 670,
		imageUrl:
			'https://upload.wikimedia.org/wikipedia/commons/c/ce/McDonald%27s_Quarter_Pounder_with_Cheese%2C_United_States.jpg',
	},
	{
		name: 'Burger King Whopper',
		calories: 670,
		imageUrl:
			'https://cdn.prod.website-files.com/631b4b4e277091ef01450237/65947cd2a2c28c35b5ca6fb1_Whopper%20w%20Cheese.png',
	},
	{
		name: 'Taco Bell Crunchwrap Supreme',
		calories: 670,
		imageUrl: 'https://www.tacobell.com/images/22362_crunchwrap_supreme_640x650.jpg',
	},
	{
		name: 'Chick-fil-A Chicken Sandwich',
		calories: 670,
		imageUrl: 'https://www.cfacdn.com/img/order/menu/Online/Entrees/Jul19_CFASandwich_pdp.png',
	},
	{
		name: 'Starbucks Bacon, Gouda & Egg Breakfast Sandwich',
		calories: 670,
		imageUrl:
			'https://www.stetted.com/wp-content/uploads/2014/04/Starbucks-Breakfast-Sandwich-Image.jpg',
	},
];

/**
 * Generate food names using an LLM
 * @param {number} count - Number of food names to generate
 * @param {string[]} foodNames - List of previously generated food names to avoid duplicates
 * @returns {Promise<string[]>} - Array of generated food names
 */
async function generateFoodNames(count, foodNames) {
	console.log(`Generating ${count} food names, skipping ${foodNames.length} previous foods.`);

	const foodListPlaceholder = '{food_list}';

	let prompt = `Your task is to generate a list of ${count} different food items from random fast food restaurants.
    This will be used for a calorie guessing game. Ensure the food name is specific enough to have accurate calorie estimates.
	Examples: "Domino's Medium Pepperoni Pizza", "McDonald's Big Mac", "Wendy's Frosty".
	Do not include any other text or formatting.
	You should not use any previously named foods in this list: "{food_list}"
	Return only the food names, one per line, without any additional text or formatting.`;

	prompt = prompt.replace(foodListPlaceholder, foodNames.join(', '));
	const modelOutput = await generateContent(prompt);
	const foods = modelOutput
		.trim()
		.split('\n')
		.map((line) => line.trim())
		.filter(Boolean);
	if (foods.length !== count) {
		throw new Error(`Expected ${count} food items, got ${foods.length}`);
	}
	return foods;
}

/**
 * Validate that a single image URL returns HTTP 200.
 * Tries HEAD first and falls back to GET if HEAD does not return HTTP 200
 * (some CDNs/servers return 403 or 405 for HEAD requests).
 *
 * @param {string} imageUrl
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ ok: boolean, status: number | null, method: string | null, url: string, error?: string }>}
 */
export async function validateImageUrl(imageUrl, options = {}) {
	const {
		fetchImpl = globalThis.fetch,
		timeoutMs = DEFAULT_IMAGE_CHECK_TIMEOUT_MS,
		retryDelayMs = DEFAULT_IMAGE_RETRY_DELAY_MS,
		max429Retries = MAX_IMAGE_429_RETRIES,
	} = options;

	if (typeof imageUrl !== 'string' || !imageUrl.trim()) {
		return {
			ok: false,
			status: null,
			method: null,
			url: '',
			error: 'Missing or empty image URL',
		};
	}

	const trimmedUrl = imageUrl.trim();
	let parsedUrl;
	try {
		parsedUrl = new URL(trimmedUrl);
	} catch {
		return {
			ok: false,
			status: null,
			method: null,
			url: trimmedUrl,
			error: 'Invalid URL format',
		};
	}

	if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
		return {
			ok: false,
			status: null,
			method: null,
			url: trimmedUrl,
			error: `Unsupported URL protocol: ${parsedUrl.protocol}`,
		};
	}

	const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

	const getRetryAfterMs = (response, attempt) => {
		const raw =
			typeof response?.headers?.get === 'function'
				? response.headers.get('retry-after')
				: null;
		if (raw) {
			const seconds = Number(raw);
			if (Number.isFinite(seconds) && seconds > 0) {
				return Math.min(seconds * 1000, 10_000);
			}
		}
		return retryDelayMs * (attempt + 1);
	};

	const probe = async (method) => {
		let lastResult = { status: null, error: null };
		for (let attempt = 0; attempt <= max429Retries; attempt += 1) {
			const controller = new AbortController();
			const timer = setTimeout(() => controller.abort(), timeoutMs);
			try {
				const response = await fetchImpl(trimmedUrl, {
					method,
					redirect: 'follow',
					signal: controller.signal,
					headers: {
						Accept: 'image/*,*/*;q=0.8',
						'User-Agent': IMAGE_CHECK_USER_AGENT,
					},
				});
				// Avoid downloading the full image body on GET checks
				if (method === 'GET' && response?.body && typeof response.body.cancel === 'function') {
					try {
						await response.body.cancel();
					} catch {
						// Ignore stream cancellation errors
					}
				}
				lastResult = { status: response.status, error: null };
				if (response.status === 429 && attempt < max429Retries) {
					const waitMs = getRetryAfterMs(response, attempt);
					if (waitMs > 0) {
						await sleep(waitMs);
					}
					continue;
				}
				return lastResult;
			} catch (error) {
				lastResult = {
					status: null,
					error: error instanceof Error ? error.message : String(error),
				};
				return lastResult;
			} finally {
				clearTimeout(timer);
			}
		}
		return lastResult;
	};

	const headResult = await probe('HEAD');
	if (headResult.status === 200) {
		return { ok: true, status: 200, method: 'HEAD', url: trimmedUrl };
	}

	// If HEAD was rate-limited (429) even after retries, wait briefly before attempting GET
	if (headResult.status === 429 && retryDelayMs > 0) {
		await sleep(retryDelayMs);
	}

	const getResult = await probe('GET');
	if (getResult.status === 200) {
		return { ok: true, status: 200, method: 'GET', url: trimmedUrl };
	}

	return {
		ok: false,
		status: getResult.status ?? headResult.status,
		method: getResult.status !== null ? 'GET' : headResult.status !== null ? 'HEAD' : 'GET',
		url: trimmedUrl,
		error:
			getResult.error ||
			headResult.error ||
			`Expected HTTP 200, received HTTP ${getResult.status ?? headResult.status}`,
	};
}

/**
 * Validate a single calorie value.
 * Must be a finite positive integer within [MIN_VALID_CALORIES, MAX_VALID_CALORIES].
 *
 * @param {unknown} calories
 * @returns {{ ok: boolean, value: unknown, error?: string }}
 */
export function validateCalorieValue(calories) {
	if (typeof calories !== 'number' || !Number.isFinite(calories)) {
		return {
			ok: false,
			value: calories,
			error: 'Missing or non-finite numeric calorie value',
		};
	}

	if (!Number.isInteger(calories)) {
		return {
			ok: false,
			value: calories,
			error: 'Calorie value must be a whole integer',
		};
	}

	if (calories < MIN_VALID_CALORIES || calories > MAX_VALID_CALORIES) {
		return {
			ok: false,
			value: calories,
			error: `Calorie value must be between ${MIN_VALID_CALORIES} and ${MAX_VALID_CALORIES}`,
		};
	}

	return { ok: true, value: calories };
}

/**
 * Validate that all five food items are present with valid names and calorie values.
 * Throws an error if fewer than expectedCount foods are provided or if any item has invalid calories.
 *
 * @param {object[]} foods
 * @param {{ expectedCount?: number }} [options]
 * @returns {Array<{ food: object, result: { ok: boolean, value: unknown, error?: string } }>}
 */
export function validateFoodCalories(foods, options = {}) {
	const { expectedCount = FOODS_PER_GAME } = options;

	if (!Array.isArray(foods) || foods.length !== expectedCount) {
		const actualCount = Array.isArray(foods) ? foods.length : 0;
		throw new Error(
			`Expected ${expectedCount} valid food items before writing to Firestore, got ${actualCount}.`
		);
	}

	const checks = foods.map((food, index) => {
		if (!food || typeof food !== 'object') {
			return {
				food,
				result: {
					ok: false,
					value: null,
					error: `Food item at index ${index} is missing or invalid`,
				},
			};
		}

		if (typeof food.name !== 'string' || !food.name.trim()) {
			return {
				food,
				result: {
					ok: false,
					value: food.calories,
					error: `Food item at index ${index} has a missing or empty name`,
				},
			};
		}

		const result = validateCalorieValue(food.calories);
		return { food, result };
	});

	const failures = checks.filter(({ result }) => !result.ok);
	if (failures.length > 0) {
		const details = failures
			.map(({ food, result }) => {
				const name = food?.name || '<unknown>';
				return `${name} (${String(result.value)} -> ${result.error})`;
			})
			.join('; ');
		throw new Error(
			`Calorie validation failed before writing to Firestore (${failures.length}/${expectedCount} failed): ${details}`
		);
	}

	return checks;
}

/**
 * Run the full pre-publish validation suite for a daily game's food list:
 * 1. Exact count of expectedCount (5) food items with valid names
 * 2. Every food item has a valid calorie value
 * 3. Every food image URL returns HTTP 200
 *
 * @param {object[]} foods
 * @param {{ expectedCount?: number, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ foods: object[], calorieChecks: Array<object>, imageChecks: Array<object> }>}
 */
export async function validateDailyGameFoods(foods, options = {}) {
	const calorieChecks = validateFoodCalories(foods, options);
	const imageChecks = await validateFoodImageUrls(foods, options);
	return {
		foods,
		calorieChecks,
		imageChecks,
	};
}

/**
 * Validate that all five food items are present and every food image URL returns HTTP 200.
 * Throws an error if fewer than expectedCount foods are valid or if any image URL does not return HTTP 200.
 *
 * @param {object[]} foods
 * @param {{ expectedCount?: number, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<Array<{ food: object, result: object }>>}
 */
export async function validateFoodImageUrls(foods, options = {}) {
	const {
		expectedCount = FOODS_PER_GAME,
		fetchImpl = globalThis.fetch,
		timeoutMs = DEFAULT_IMAGE_CHECK_TIMEOUT_MS,
	} = options;

	if (!Array.isArray(foods) || foods.length !== expectedCount) {
		const actualCount = Array.isArray(foods) ? foods.length : 0;
		throw new Error(
			`Expected ${expectedCount} valid food items before writing to Firestore, got ${actualCount}.`
		);
	}

	const checks = await Promise.all(
		foods.map(async (food, index) => {
			if (!food || typeof food !== 'object') {
				return {
					food,
					result: {
						ok: false,
						status: null,
						method: null,
						url: '',
						error: `Food item at index ${index} is invalid`,
					},
				};
			}
			const result = await validateImageUrl(food.imageUrl, { fetchImpl, timeoutMs });
			return { food, result };
		})
	);

	const failures = checks.filter(({ result }) => !result.ok);
	if (failures.length > 0) {
		const details = failures
			.map(({ food, result }) => {
				const name = food?.name || '<unknown>';
				const statusText = result.status !== null ? `HTTP ${result.status}` : result.error;
				return `${name} (${result.url || '<missing URL>'} -> ${statusText})`;
			})
			.join('; ');
		throw new Error(
			`Image URL validation failed before writing to Firestore (${failures.length}/${expectedCount} failed): ${details}`
		);
	}

	return checks;
}

/**
 * Parse Firebase service account credentials from a JSON string or base64-encoded JSON string.
 * Never includes secret contents in thrown error messages.
 *
 * @param {string} rawValue
 * @returns {object}
 */
export function parseServiceAccountJson(rawValue) {
	if (typeof rawValue !== 'string' || !rawValue.trim()) {
		throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is empty.');
	}

	const trimmed = rawValue.trim();
	let parsed = null;

	try {
		parsed = JSON.parse(trimmed);
	} catch {
		try {
			const decoded = Buffer.from(trimmed, 'base64').toString('utf8');
			parsed = JSON.parse(decoded);
		} catch {
			throw new Error(
				'FIREBASE_SERVICE_ACCOUNT_JSON must be valid JSON or base64-encoded JSON.'
			);
		}
	}

	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON must decode to a JSON object.');
	}

	return parsed;
}

/**
 * Process a single food item: get calories and image
 * @param {string} foodName - Name of the food item to process
 * @param {{ fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<object|null>} - Object containing food name, calories, and image URL, or null if failed
 */
async function processFoodItem(foodName, options = {}) {
	try {
		const foodData = await getFoodDataWithFallback(foodName);
		if (foodData === null) {
			console.log(`Failed to get calories for ${foodName}, skipping...`);
			return null;
		}
		const calories = parseCaloriesFromJson(foodData, foodName);
		const sourceUrl = extractFatSecretUrl(foodData);
		const calorieCheck = validateCalorieValue(calories);
		if (!calorieCheck.ok) {
			console.log(
				`Invalid calorie value for ${foodName} (${String(calories)} -> ${calorieCheck.error}), skipping...`
			);
			return null;
		}

		// Get image candidates from Google and prefer the first one returning HTTP 200
		console.log(`Fetching image for: ${foodName}`);
		const imageCandidates = await getImageCandidatesFromGoogle(foodName);
		let selectedImageUrl = '';

		for (const candidateUrl of imageCandidates) {
			const check = await validateImageUrl(candidateUrl, options);
			if (check.ok) {
				selectedImageUrl = candidateUrl;
				break;
			}
			console.log(
				`Skipping image candidate for ${foodName} (${candidateUrl} -> ${check.status ?? check.error})`
			);
		}

		if (!selectedImageUrl) {
			console.log(`Warning: No valid HTTP 200 image found for ${foodName}, skipping...`);
			return null;
		}

		return {
			name: foodName,
			calories: calories,
			imageUrl: selectedImageUrl,
			...(sourceUrl ? { sourceUrl } : {}),
		};
	} catch (error) {
		console.error(`Error processing food item "${foodName}":`, error);
		return null;
	}
}

/**
 * Upload daily game data to Firebase after validating all 5 food calorie values and
 * verifying all 5 food image URLs return HTTP 200.
 * Skips writing if dailyFoods/{date} already exists unless options.force is true.
 *
 * @param {admin.firestore.Firestore} db - The Firestore database instance.
 * @param {object[]} foods - Array of food items to upload, containing name,
 *  calories, and imageUrl.
 * @param {string} date - The date for the daily game in 'YYYY_MM_DD' format.
 * @param {{ expectedCount?: number, fetchImpl?: typeof fetch, timeoutMs?: number, force?: boolean }} [options]
 * @returns {Promise<{ written: boolean, skipped: boolean, date: string }>}
 */
export async function uploadToFirebase(db, foods, date, options = {}) {
	const { force = false, skipImageValidation = false } = options;
	console.log(
		skipImageValidation
			? 'Validating calorie values (image URLs already pre-validated) before uploading to Firebase for date:'
			: 'Validating calorie values and food image URLs before uploading to Firebase for date:',
		date
	);
	try {
		// Hard gate: all five foods must have valid calories (and HTTP 200 image URLs unless already pre-validated in this run)
		if (skipImageValidation) {
			validateFoodCalories(foods, options);
		} else {
			await validateDailyGameFoods(foods, options);
		}

		// Idempotency guard: do not overwrite an existing daily game unless forced
		if (!force && (await dailyGameExists(db, date))) {
			console.log(
				`Daily game for ${date} already exists in Firebase; skipping write (pass force to overwrite).`
			);
			return { written: false, skipped: true, date };
		}

		console.log(
			`All ${foods.length} foods passed calorie and HTTP 200 image URL validation. Uploading to Firebase for date: ${date}`
		);

		const foodItemsBatch = db.batch();
		// Add each food item to the batch
		await Promise.all(
			foods.map(async (item) => {
				const itemName = item.name.toLowerCase();
				const foodDocRef = db.collection('foodItems').doc(itemName);

				// Check if item exists already
				const docSnapshot = await foodDocRef.get();
				if (!docSnapshot.exists) {
					foodItemsBatch.set(foodDocRef, item);
				} else {
					console.log(`Food item ${itemName} already exists in Firebase, skipping...`);
				}
			})
		);

		// Daily food data will use the same firebase food objects
		const dailyFoodData = { foods };
		const docRef = db.collection('dailyFoods').doc(date);

		// Commit changes
		await Promise.all([foodItemsBatch.commit(), docRef.set(dailyFoodData)]);
		console.log(`\nSuccessfully uploaded daily game for ${date} with ${foods.length} foods`);
		return { written: true, skipped: false, date };
	} catch (error) {
		console.error('Error uploading to Firebase:', error);
		throw error;
	}
}

/**
 * Fetch all food items from Firebase.
 *
 * @param {import('firebase/firestore').Firestore} db - The Firestore database instance.
 * @returns {Promise<string[]>} - Array of food item names.
 */
async function fetchFirebaseFoods(db) {
	const foodItemsSnapshot = await getDocs(collection(db, 'foodItems'));
	const firebaseFoods = [];
	foodItemsSnapshot.forEach((docSnap) => {
		const data = docSnap.data();
		if (data?.name) {
			firebaseFoods.push(data.name);
		}
	});
	return firebaseFoods;
}

/**
 * Initialize Firebase Admin SDK.
 * Uses FIREBASE_SERVICE_ACCOUNT_JSON when set (e.g. GitHub Actions),
 * otherwise falls back to src/server/serviceAccountKey.json for local runs.
 *
 * @returns {Promise<admin.firestore.Firestore>} - Firestore database instance.
 */
async function initFirebaseApi() {
	if (admin.apps.length > 0) {
		return admin.firestore();
	}

	const envServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
	if (typeof envServiceAccount === 'string' && envServiceAccount.trim()) {
		try {
			const serviceAccount = parseServiceAccountJson(envServiceAccount);
			admin.initializeApp({
				credential: admin.credential.cert(serviceAccount),
			});
			console.log(
				'Firebase Admin SDK initialized successfully from FIREBASE_SERVICE_ACCOUNT_JSON.'
			);
			return admin.firestore();
		} catch (error) {
			console.error(
				'Failed to initialize Firebase Admin SDK from FIREBASE_SERVICE_ACCOUNT_JSON:',
				error instanceof Error ? error.message : error
			);
			throw error;
		}
	}

	// Service account path for Firebase Admin SDK
	const __filename = fileURLToPath(import.meta.url);
	const __dirname = path.dirname(__filename);
	const serviceAccountPath = path.join(__dirname, '../server/serviceAccountKey.json');
	try {
		if (!fs.existsSync(serviceAccountPath)) {
			throw new Error(
				`Service account file not found at: ${serviceAccountPath}. Set FIREBASE_SERVICE_ACCOUNT_JSON or download serviceAccountKey.json from the Firebase Console.`
			);
		}
		const serviceAccount = JSON.parse(fs.readFileSync(serviceAccountPath, 'utf8'));

		admin.initializeApp({
			credential: admin.credential.cert(serviceAccount),
		});

		console.log('Firebase Admin SDK initialized successfully.');
		return admin.firestore();
	} catch (error) {
		console.error(
			'Failed to initialize Firebase Admin SDK:',
			error instanceof Error ? error.message : error
		);
		throw error;
	}
}

/**
 * Main function to generate daily games for a target date and optional lookahead buffer.
 * Existing dailyGames in Firestore are skipped unless force is enabled.
 *
 * @param {{
 *   date?: string,
 *   lookaheadDays?: number | string,
 *   force?: boolean | string,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   todayFn?: () => string,
 *   adminDb?: admin.firestore.Firestore,
 *   initFatSecretImpl?: () => Promise<any>,
 *   fetchExistingFoodNamesImpl?: () => Promise<string[]>,
 *   generateFoodNamesImpl?: (count: number, previousFoods: string[]) => Promise<string[]>,
 *   processFoodItemImpl?: (foodName: string, options?: object) => Promise<object|null>,
 *   uploadToFirebaseImpl?: typeof uploadToFirebase,
 * }} [options]
 * @returns {Promise<{ targetDates: string[], generatedDates: string[], skippedDates: string[], force: boolean }>}
 */
export async function generateDailyGame(options = {}) {
	console.log('Starting daily game generation...\n');

	const rawDate =
		options.date !== undefined ? options.date : process.env.DAILY_GAME_DATE || '';
	const rawLookahead =
		options.lookaheadDays !== undefined
			? options.lookaheadDays
			: process.env.DAILY_GAME_LOOKAHEAD_DAYS;
	const rawForce =
		options.force !== undefined ? options.force : process.env.DAILY_GAME_FORCE;

	const force = parseBooleanFlag(rawForce, false);
	const targetDates = getTargetDates({
		date: rawDate,
		lookaheadDays: rawLookahead,
		todayFn: options.todayFn,
	});

	console.log(
		`Target dates (${targetDates.length}): ${targetDates.join(', ')} (force=${force})`
	);

	// Step 1: Initialize Firebase Admin SDK so we can perform idempotency checks before any API calls
	const adminDb = options.adminDb || (await initFirebaseApi());

	// Step 2: Filter out dates that already exist in Firestore unless forced
	const datesToGenerate = [];
	const skippedDates = [];
	for (const date of targetDates) {
		if (!force && (await dailyGameExists(adminDb, date))) {
			console.log(`Daily game for ${date} already exists; skipping.`);
			skippedDates.push(date);
		} else {
			datesToGenerate.push(date);
		}
	}

	if (datesToGenerate.length === 0) {
		console.log('All target daily games already exist; nothing to generate.');
		if (options.stage) {
			const stagedPayload = {
				targetDates,
				skippedDates,
				force,
				games: [],
			};
			fs.mkdirSync(path.dirname(path.resolve(options.stage)), { recursive: true });
			fs.writeFileSync(options.stage, JSON.stringify(stagedPayload, null, 2), 'utf8');
			console.log(`Wrote empty staged payload to ${options.stage}`);
		}
		return {
			targetDates,
			generatedDates: [],
			skippedDates,
			force,
		};
	}

	const initFatSecretImpl = options.initFatSecretImpl || initFatSecretApi;
	const fetchExistingFoodNamesImpl =
		options.fetchExistingFoodNamesImpl ||
		(async () => {
			const existingApp = getApps().find((existing) => existing.name === CLIENT_APP_NAME);
			const app = existingApp || initializeApp(firebaseConfig, CLIENT_APP_NAME);
			const readOnlyDb = getFirestore(app);
			return fetchFirebaseFoods(readOnlyDb);
		});
	const generateFoodNamesImpl = options.generateFoodNamesImpl || generateFoodNames;
	const processFoodItemImpl = options.processFoodItemImpl || processFoodItem;
	const uploadToFirebaseImpl = options.uploadToFirebaseImpl || uploadToFirebase;

	// Step 3: Initialize FatSecret API (best-effort; USDA fallback handles IP-blocked runners) and fetch existing foods
	const [, firebaseFoods] = await Promise.all([
		Promise.resolve()
			.then(() => initFatSecretImpl())
			.catch((error) => {
				console.warn(
					'FatSecret API initialization failed; will use USDA FoodData Central fallback:',
					error instanceof Error ? error.message : error
				);
			}),
		fetchExistingFoodNamesImpl(),
	]);
	const knownFoodNames = [...firebaseFoods];
	console.log(`Fetched ${knownFoodNames.length} foods from Firebase`);

	// Step 4: Generate, process (with replacement retries for any failed items), and stage or upload each date
	const maxAttempts =
		Number.isInteger(options.maxAttempts) && options.maxAttempts > 0
			? options.maxAttempts
			: MAX_DATE_GENERATION_ATTEMPTS;
	const generatedDates = [];
	const stagedGames = [];
	for (const date of datesToGenerate) {
		console.log(`\nGenerating daily game for ${date}...`);

		const collectedFoods = [];
		const attemptedNames = new Set();

		for (
			let attempt = 1;
			attempt <= maxAttempts && collectedFoods.length < FOODS_PER_GAME;
			attempt += 1
		) {
			const needed = FOODS_PER_GAME - collectedFoods.length;
			const exclusionList = [...knownFoodNames, ...attemptedNames];
			const foodNames = await generateFoodNamesImpl(needed, exclusionList);
			console.log(
				`Attempt ${attempt}/${maxAttempts}: generated ${foodNames.length} food name(s): ${foodNames.join(', ')}`
			);

			for (const name of foodNames) {
				attemptedNames.add(name);
			}

			const batchResults = await Promise.all(
				foodNames.map((foodName) => processFoodItemImpl(foodName, options))
			);

			for (const food of batchResults) {
				if (
					food &&
					typeof food === 'object' &&
					validateCalorieValue(food.calories).ok &&
					typeof food.imageUrl === 'string' &&
					food.imageUrl.trim() &&
					collectedFoods.length < FOODS_PER_GAME
				) {
					collectedFoods.push(food);
				}
			}
		}

		if (collectedFoods.length < FOODS_PER_GAME) {
			throw new Error(
				`Failed to generate ${FOODS_PER_GAME} valid foods for ${date} after ${maxAttempts} attempt(s) (got ${collectedFoods.length}).`
			);
		}

		const processedFoods = collectedFoods;
		console.log(processedFoods);

		if (options.stage) {
			stagedGames.push({ date, foods: processedFoods });
			generatedDates.push(date);
			for (const food of processedFoods) {
				if (food?.name) {
					knownFoodNames.push(food.name);
				}
			}
			continue;
		}

		const uploadResult = await uploadToFirebaseImpl(adminDb, processedFoods, date, {
			...options,
			force,
		});

		if (uploadResult?.skipped) {
			skippedDates.push(date);
		} else {
			generatedDates.push(date);
			for (const food of processedFoods) {
				if (food?.name) {
					knownFoodNames.push(food.name);
				}
			}
		}
	}

	if (options.stage) {
		const stagedPayload = {
			targetDates,
			skippedDates,
			force,
			games: stagedGames,
		};
		fs.mkdirSync(path.dirname(path.resolve(options.stage)), { recursive: true });
		fs.writeFileSync(options.stage, JSON.stringify(stagedPayload, null, 2), 'utf8');
		console.log(
			`\nStaged ${stagedGames.length} daily game(s) to ${options.stage} without writing to Firestore.`
		);
		return {
			targetDates,
			generatedDates,
			skippedDates,
			force,
			stagedFile: options.stage,
		};
	}

	console.log(
		`\nDaily game generation complete. Generated: ${generatedDates.length} (${generatedDates.join(', ') || 'none'}), Skipped: ${skippedDates.length} (${skippedDates.join(', ') || 'none'}).`
	);

	return {
		targetDates,
		generatedDates,
		skippedDates,
		force,
	};
}

/**
 * Validate a staged daily games payload (all dates, calorie values, and HTTP 200 image URLs).
 *
 * @param {{ games?: Array<{ date: string, foods: object[] }>, force?: boolean }} payload
 * @param {{ expectedCount?: number, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ validatedDates: string[] }>}
 */
export async function validateStagedDailyGames(payload, options = {}) {
	if (!payload || typeof payload !== 'object' || !Array.isArray(payload.games)) {
		throw new Error('Invalid staged daily games payload: expected an object with a games array.');
	}

	if (payload.games.length === 0) {
		console.log('No staged daily games to validate (all target dates already exist).');
		return { validatedDates: [] };
	}

	const validatedDates = [];
	for (const game of payload.games) {
		if (!game || typeof game !== 'object') {
			throw new Error('Invalid staged game entry: expected an object with date and foods.');
		}
		const normalizedDate = normalizeUnderscoreDate(game.date);
		console.log(`Pre-publish validating daily game for ${normalizedDate}...`);
		await validateDailyGameFoods(game.foods, options);
		console.log(
			`Pre-publish validation passed for ${normalizedDate}: all ${game.foods.length} calorie values are valid and all image URLs returned HTTP 200.`
		);
		validatedDates.push(normalizedDate);
	}

	return { validatedDates };
}

/**
 * Read and pre-publish validate a staged daily games JSON file from disk.
 *
 * @param {string} filePath
 * @param {{ expectedCount?: number, fetchImpl?: typeof fetch, timeoutMs?: number }} [options]
 * @returns {Promise<{ validatedDates: string[] }>}
 */
export async function validateStagedDailyGamesFile(filePath, options = {}) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const payload = JSON.parse(raw);
	const result = await validateStagedDailyGames(payload, options);
	const updatedPayload = {
		...payload,
		validatedAt: new Date().toISOString(),
	};
	fs.writeFileSync(filePath, JSON.stringify(updatedPayload, null, 2), 'utf8');
	return result;
}

/**
 * Read a staged daily games JSON file and publish each validated game to Firestore.
 *
 * @param {string} filePath
 * @param {{
 *   force?: boolean | string,
 *   expectedCount?: number,
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   adminDb?: admin.firestore.Firestore,
 *   uploadToFirebaseImpl?: typeof uploadToFirebase,
 * }} [options]
 * @returns {Promise<{ publishedDates: string[], skippedDates: string[], force: boolean }>}
 */
export async function publishStagedDailyGamesFile(filePath, options = {}) {
	const raw = fs.readFileSync(filePath, 'utf8');
	const payload = JSON.parse(raw);

	if (!payload || typeof payload !== 'object' || !Array.isArray(payload.games)) {
		throw new Error('Invalid staged daily games payload: expected an object with a games array.');
	}

	const force =
		options.force !== undefined
			? parseBooleanFlag(options.force, false)
			: parseBooleanFlag(payload.force, false);

	if (payload.games.length === 0) {
		console.log('No staged daily games to publish.');
		return { publishedDates: [], skippedDates: [], force };
	}

	const adminDb = options.adminDb || (await initFirebaseApi());
	const uploadToFirebaseImpl = options.uploadToFirebaseImpl || uploadToFirebase;

	const publishedDates = [];
	const skippedDates = [];

	const validatedAtMs =
		typeof payload.validatedAt === 'string' ? Date.parse(payload.validatedAt) : NaN;
	const hasFreshValidation =
		Number.isFinite(validatedAtMs) &&
		Date.now() - validatedAtMs >= 0 &&
		Date.now() - validatedAtMs <= STAGED_VALIDATION_TTL_MS;

	for (const game of payload.games) {
		const normalizedDate = normalizeUnderscoreDate(game.date);
		const uploadResult = await uploadToFirebaseImpl(adminDb, game.foods, normalizedDate, {
			...options,
			force,
			skipImageValidation:
				options.skipImageValidation !== undefined
					? options.skipImageValidation
					: hasFreshValidation,
		});
		if (uploadResult?.skipped) {
			skippedDates.push(normalizedDate);
		} else {
			publishedDates.push(normalizedDate);
		}
	}

	console.log(
		`\nStaged publish complete. Published: ${publishedDates.length} (${publishedDates.join(', ') || 'none'}), Skipped: ${skippedDates.length} (${skippedDates.join(', ') || 'none'}).`
	);

	return {
		publishedDates,
		skippedDates,
		force,
	};
}
