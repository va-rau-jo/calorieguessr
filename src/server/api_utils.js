import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { findMissingEnvVars, MissingConfigurationError } from '../envValidation.js';
dotenv.config();

const FATSECRET_CLIENT_ID = process.env.FATSECRET_CLIENT_ID;
const FATSECRET_CLIENT_SECRET = process.env.FATSECRET_CLIENT_SECRET;
const FATSECRET_INIT_URL = 'https://oauth.fatsecret.com/connect/token';
const GOOGLE_SEARCH_API_KEY = process.env.GOOGLE_SEARCH_API_KEY;
const GOOGLE_SEARCH_ENGINE_ID = process.env.GOOGLE_SEARCH_ENGINE_ID;
const GOOGLE_SEARCH_API_URL = 'https://www.googleapis.com/customsearch/v1';

function assertFatSecretConfig() {
	const missing = findMissingEnvVars({
		FATSECRET_CLIENT_ID,
		FATSECRET_CLIENT_SECRET,
	});
	if (missing.length > 0) {
		throw new MissingConfigurationError('FatSecret API', missing);
	}
}

function assertGoogleSearchConfig() {
	const missing = findMissingEnvVars({
		GOOGLE_SEARCH_API_KEY,
		GOOGLE_SEARCH_ENGINE_ID,
	});
	if (missing.length > 0) {
		throw new MissingConfigurationError('Google Search API', missing);
	}
}

// Dummy response for testing
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const DUMMY_FAT_SECRET_RESPONSE = JSON.parse(`{
		"brand_name": "Burger King",
		"food_description": "Per 1 serving - Calories: 670kcal | Fat: 41.00g | Carbs: 54.00g | Protein: 31.50g",
		"food_id": "68444864",
		"food_name": "Whopper",
		"food_type": "Brand",
		"food_url": "https://foods.fatsecret.com/calories-nutrition/burger-king/whopper"
	}`);

let FATSECRET_ACCESS_TOKEN = null;

/**
 * Initialize FatSecret API and get access token
 * @returns {Promise<object>} - Object containing access token and expires_in
 */
async function initFatSecretApi() {
	assertFatSecretConfig();

	const requestBody = 'grant_type=client_credentials&scope=basic';
	const credentials = Buffer.from(`${FATSECRET_CLIENT_ID}:${FATSECRET_CLIENT_SECRET}`).toString(
		'base64'
	);

	try {
		const response = await fetch(`${FATSECRET_INIT_URL}`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Authorization: `Basic ${credentials}`,
			},
			body: requestBody,
		});

		if (!response.ok) {
			throw new Error(`Failed to fetch access token from FatSecret API (status ${response.status})`);
		}
		const data = await response.json();
		FATSECRET_ACCESS_TOKEN = data.access_token;
		return {
			access_token: data.access_token,
			expires_in: data.expires_in,
		};
	} catch (error) {
		console.error(
			'Error initializing FatSecret API:',
			error instanceof Error ? error.message : 'Unknown error'
		);
		throw error;
	}
}

/**
 * Get raw food data from FatSecret API (used by server.js)
 * @param {string} foodName - Name of the food to search for
 * @returns {Promise<object|null>} - Raw food data object, or null if not found
 */
async function getFoodDataFromFatSecret(foodName) {
	if (!FATSECRET_ACCESS_TOKEN) {
		await initFatSecretApi();
	}

	const executeSearch = async () => {
		const body = new URLSearchParams({
			method: 'foods.search',
			search_expression: foodName,
			max_results: '1',
			format: 'json',
		}).toString();

		const response = await fetch('https://platform.fatsecret.com/rest/server.api', {
			method: 'POST',
			headers: {
				'Content-Type': 'application/x-www-form-urlencoded',
				Authorization: `Bearer ${FATSECRET_ACCESS_TOKEN}`,
			},
			body: body,
		});

		let data = null;
		const contentType = response.headers.get('content-type') || '';
		if (contentType.includes('application/json')) {
			data = await response.json();
		} else if (response.ok) {
			data = await response.json();
		}

		return { response, data };
	};

	try {
		let { response, data } = await executeSearch();

		// Refresh token and retry once on auth/HTTP failure or FatSecret error payload
		if (!response.ok || data?.error) {
			const shouldRetry =
				response.status === 401 ||
				!response.ok ||
				Boolean(data?.error);

			if (shouldRetry) {
				await initFatSecretApi();
				({ response, data } = await executeSearch());
			}
		}

		if (!response.ok) {
			throw new Error(`HTTP error! status: ${response.status}`);
		}

		if (data?.error) {
			throw new Error(data.error.message || `FatSecret API error (code ${data.error.code})`);
		}

		return data?.foods?.food || null;
	} catch (error) {
		console.error(`Error fetching food data for ${foodName}:`, error);
		throw error;
	}
}

/**
 * Get ordered candidate image URLs for a food item from Google Search API.
 * Prioritizes direct image file extensions (.jpg, .png, .jpeg, .webp).
 * @param {string} foodName - Name of the food to search for
 * @returns {Promise<string[]>} - Array of candidate image URLs
 */
async function getImageCandidatesFromGoogle(foodName) {
	assertGoogleSearchConfig();

	try {
		const response = await fetch(
			`${GOOGLE_SEARCH_API_URL}?key=${GOOGLE_SEARCH_API_KEY}&cx=${GOOGLE_SEARCH_ENGINE_ID}&q=${encodeURIComponent(
				foodName
			)}&searchType=image&num=5`
		);

		if (!response.ok) {
			throw new Error(`Failed to fetch image from Google Search API (status ${response.status})`);
		}

		const data = await response.json();
		const links = (data.items || [])
			.map((item) => item?.link)
			.filter((link) => typeof link === 'string' && link.trim().length > 0);

		const directImageLinks = links.filter((link) => /\.(jpg|png|jpeg|webp)(?:$|\?)/i.test(link));
		const otherLinks = links.filter((link) => !/\.(jpg|png|jpeg|webp)(?:$|\?)/i.test(link));

		return [...new Set([...directImageLinks, ...otherLinks])];
	} catch (error) {
		console.error(
			`Error fetching image for ${foodName}:`,
			error instanceof Error ? error.message : 'Unknown error'
		);
		return [];
	}
}

/**
 * Get image URL for a food item from Google Search API
 * @param {string} foodName - Name of the food to search for
 * @returns {Promise<string|null>} - Image URL, or null if not found
 */
async function getImageFromGoogle(foodName) {
	const candidates = await getImageCandidatesFromGoogle(foodName);
	return candidates[0] || null;
}

export {
	initFatSecretApi,
	getFoodDataFromFatSecret,
	getImageCandidatesFromGoogle,
	getImageFromGoogle,
};
