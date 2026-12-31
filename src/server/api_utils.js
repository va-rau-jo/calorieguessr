import dotenv from 'dotenv';
import fetch from 'node-fetch';
import { findMissingEnvVars, MissingConfigurationError } from '../envValidation.js';
dotenv.config();

const FATSECRET_CLIENT_ID = process.env.FATSECRET_CLIENT_ID;
const FATSECRET_CLIENT_SECRET = process.env.FATSECRET_CLIENT_SECRET;
const FATSECRET_INIT_URL = 'https://oauth.fatsecret.com/connect/token';
const USDA_FDC_API_URL = 'https://api.nal.usda.gov/fdc/v1';
const GOOGLE_SEARCH_API_KEY = process.env.GOOGLE_SEARCH_API_KEY;
const GOOGLE_SEARCH_ENGINE_ID = process.env.GOOGLE_SEARCH_ENGINE_ID;
const GOOGLE_SEARCH_API_URL = 'https://www.googleapis.com/customsearch/v1';

let FATSECRET_IP_BLOCKED = false;

export function isFatSecretIpError(errorOrPayload) {
	const code = errorOrPayload?.code ?? errorOrPayload?.error?.code;
	if (Number(code) === 21) {
		return true;
	}
	const message =
		typeof errorOrPayload === 'string'
			? errorOrPayload
			: errorOrPayload?.message || errorOrPayload?.error?.message || '';
	return /invalid ip address/i.test(String(message));
}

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

		// Refresh token and retry once on auth/HTTP failure or non-IP FatSecret error payload
		if (!response.ok || data?.error) {
			if (isFatSecretIpError(data?.error)) {
				FATSECRET_IP_BLOCKED = true;
				throw new Error(data.error.message || 'FatSecret API rejected runner IP (code 21)');
			}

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
			if (isFatSecretIpError(data.error)) {
				FATSECRET_IP_BLOCKED = true;
			}
			throw new Error(data.error.message || `FatSecret API error (code ${data.error.code})`);
		}

		return data?.foods?.food || null;
	} catch (error) {
		console.error(`Error fetching food data for ${foodName}:`, error);
		throw error;
	}
}

/**
 * Compute per-serving calories from a USDA FoodData Central detail record.
 * Prefers labelNutrients.calories.value, otherwise scales kcal/100g by servingSize or foodPortions[0].gramWeight.
 *
 * @param {object} detail
 * @returns {number|null}
 */
export function extractUsdaServingCalories(detail) {
	if (!detail || typeof detail !== 'object') {
		return null;
	}

	const labelCalories = detail?.labelNutrients?.calories?.value;
	if (typeof labelCalories === 'number' && Number.isFinite(labelCalories) && labelCalories > 0) {
		return Math.round(labelCalories);
	}

	const energyNutrient = Array.isArray(detail.foodNutrients)
		? detail.foodNutrients.find((n) => {
				const name = n?.nutrient?.name || n?.nutrientName || '';
				const unit = (n?.nutrient?.unitName || n?.unitName || '').toLowerCase();
				return name === 'Energy' && unit === 'kcal';
			})
		: null;
	const kcalPer100g = energyNutrient?.amount ?? energyNutrient?.value;
	if (typeof kcalPer100g !== 'number' || !Number.isFinite(kcalPer100g) || kcalPer100g <= 0) {
		return null;
	}

	const servingGrams =
		typeof detail.servingSize === 'number' &&
		detail.servingSize > 0 &&
		String(detail.servingSizeUnit || '').toLowerCase() === 'g'
			? detail.servingSize
			: Array.isArray(detail.foodPortions) &&
				  typeof detail.foodPortions[0]?.gramWeight === 'number' &&
				  detail.foodPortions[0].gramWeight > 0
				? detail.foodPortions[0].gramWeight
				: null;

	if (servingGrams !== null) {
		return Math.round((kcalPer100g * servingGrams) / 100);
	}

	return Math.round(kcalPer100g);
}

/**
 * Fallback nutrition lookup via USDA FoodData Central (no IP allowlisting required).
 * Returns a FatSecret-compatible object with food_name, food_description, and food_url.
 *
 * @param {string} foodName
 * @param {{ fetchImpl?: typeof fetch }} [options]
 * @returns {Promise<object|null>}
 */
async function getFoodDataFromUsda(foodName, options = {}) {
	const fetchImpl = options.fetchImpl || fetch;
	const apiKey = (process.env.USDA_FDC_API_KEY || 'DEMO_KEY').trim();

	try {
		const searchUrl = `${USDA_FDC_API_URL}/foods/search?api_key=${encodeURIComponent(apiKey)}&query=${encodeURIComponent(foodName)}&pageSize=3`;
		const searchRes = await fetchImpl(searchUrl);
		if (!searchRes.ok) {
			throw new Error(`USDA FDC search failed (HTTP ${searchRes.status})`);
		}
		const searchData = await searchRes.json();
		const candidates = Array.isArray(searchData?.foods) ? searchData.foods : [];
		if (candidates.length === 0) {
			return null;
		}

		for (const candidate of candidates) {
			if (!candidate?.fdcId) continue;
			const detailUrl = `${USDA_FDC_API_URL}/food/${candidate.fdcId}?api_key=${encodeURIComponent(apiKey)}`;
			const detailRes = await fetchImpl(detailUrl);
			if (!detailRes.ok) continue;
			const detail = await detailRes.json();
			const calories = extractUsdaServingCalories(detail);
			if (calories !== null && calories > 0) {
				const servingModifier = detail?.foodPortions?.[0]?.modifier
					? `1 ${detail.foodPortions[0].modifier}`
					: '1 serving';
				return {
					food_name: detail.description || candidate.description || foodName,
					food_description: `Per ${servingModifier} - Calories: ${calories}kcal`,
					food_url: `https://fdc.nal.usda.gov/food-details/${candidate.fdcId}/nutrients`,
					source: 'usda',
				};
			}
		}

		return null;
	} catch (error) {
		console.error(
			`Error fetching USDA fallback data for ${foodName}:`,
			error instanceof Error ? error.message : error
		);
		return null;
	}
}

/**
 * Fetch nutrition data from FatSecret first, automatically falling back to USDA FoodData Central
 * if FatSecret is IP-blocked (e.g. GitHub Actions dynamic runner IP) or returns no match.
 *
 * @param {string} foodName
 * @returns {Promise<object|null>}
 */
async function getFoodDataWithFallback(foodName) {
	if (!FATSECRET_IP_BLOCKED) {
		try {
			const fatSecretData = await getFoodDataFromFatSecret(foodName);
			if (fatSecretData !== null) {
				return fatSecretData;
			}
		} catch (error) {
			if (isFatSecretIpError(error)) {
				console.warn(
					'FatSecret API blocked this runner IP (code 21); switching to USDA FoodData Central fallback for remaining items.'
				);
			} else {
				console.warn(
					`FatSecret lookup failed for "${foodName}", falling back to USDA FoodData Central.`
				);
			}
		}
	}

	return getFoodDataFromUsda(foodName);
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
	getFoodDataFromUsda,
	getFoodDataWithFallback,
	getImageCandidatesFromGoogle,
	getImageFromGoogle,
};
