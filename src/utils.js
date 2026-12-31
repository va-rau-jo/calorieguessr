export function dateToHyphenated(dateString) {
	if (typeof dateString !== 'string') {
		return '';
	}
	const trimmed = dateString.trim();
	if (/^\d{4}[_-]\d{1,2}[_-]\d{1,2}$/.test(trimmed)) {
		const [year, month, day] = trimmed.split(/[_-]/);
		return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
	}
	return trimmed.replace(/_/g, '-');
}

export function dateToUnderscore(dateString) {
	if (typeof dateString !== 'string') {
		return '';
	}
	return dateString.trim().replace(/-/g, '_');
}

export function stringToUnderscore(string) {
	return dateToUnderscore(string);
}

/**
 * Get today's date string in the format 'YYYY_MM_DD'
 * E.g. '2023_12_25'
 * @returns Today's date string
 */
export function getTodaysDateAsUnderscoreString() {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/Los_Angeles',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(new Date());
	const year = parts.find((p) => p.type === 'year')?.value;
	const month = parts.find((p) => p.type === 'month')?.value;
	const day = parts.find((p) => p.type === 'day')?.value;
	return `${year}_${month}_${day}`;
}

const COUNTABLE_UNIT_PATTERN =
	'(?:pieces?|pcs?|tenders?|nuggets?|mcnuggets?|wings?|strips?|slices?|sticks?|bites?|tacos?|sliders?|cookies?|donuts?|doughnuts?)';

function extractCountableQuantity(text) {
	if (typeof text !== 'string' || !text.trim()) {
		return null;
	}
	const hyphenOrSpacePattern = new RegExp(
		`\\b(\\d+)\\s*-?\\s*${COUNTABLE_UNIT_PATTERN}\\b`,
		'i'
	);
	const match = text.match(hyphenOrSpacePattern);
	if (!match) {
		return null;
	}
	const count = parseInt(match[1], 10);
	return Number.isFinite(count) && count > 0 ? count : null;
}

/**
 * Extract a validated HTTP(S) FatSecret food_url from a FatSecret API response object or array.
 * @param {object|object[]} jsonData
 * @returns {string|null}
 */
export function extractFatSecretUrl(jsonData) {
	const item = Array.isArray(jsonData) ? jsonData[0] : jsonData;
	if (!item || typeof item !== 'object') {
		return null;
	}
	const rawUrl = item['food_url'];
	if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
		return null;
	}
	try {
		const parsed = new URL(rawUrl.trim());
		if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
			return parsed.toString();
		}
	} catch {
		return null;
	}
	return null;
}

/**
 * Parse calories from FatSecret JSON data, adjusting for fractional servings (Per 1/N)
 * and countable piece-size mismatches (e.g. requested "3-piece Tenders" when FatSecret
 * returns "Per 1 tender" or "Per 1 piece").
 *
 * @param {object|object[]} jsonData - JSON data containing food description.
 * @param {string} [requestedFoodName] - Optional original food name queried from FatSecret.
 * @returns {number|null} Calories as a number, or null if unavailable
 */
export function parseCaloriesFromJson(jsonData, requestedFoodName = '') {
	const item = Array.isArray(jsonData) ? jsonData[0] : jsonData;
	if (!item || typeof item !== 'object') {
		return null;
	}
	const desc = item['food_description'];
	if (typeof desc !== 'string') {
		return null;
	}
	const match = desc.match(/Calories:\s*([\d,]+(?:\.\d+)?)/i);
	if (!match) {
		return null;
	}
	let calories = Math.round(parseFloat(match[1].replace(/,/g, '')));

	const serving = desc.split(/Calories/i)[0];
	if (serving && serving.includes('Per')) {
		const afterPer = serving.split('Per')[1].trim();
		const fractionMatch = afterPer.match(/^1\s*\/\s*(\d+)/);
		if (fractionMatch) {
			const multiplier = parseInt(fractionMatch[1], 10);
			if (!isNaN(multiplier) && multiplier > 0) {
				calories *= multiplier;
			}
		} else if (requestedFoodName) {
			const requestedCount = extractCountableQuantity(requestedFoodName);
			const foodNameCount = extractCountableQuantity(item['food_name'] || '');
			const servingCountMatch = afterPer.match(
				new RegExp(`^(\\d+)\\s*${COUNTABLE_UNIT_PATTERN}\\b`, 'i')
			);
			if (requestedCount && servingCountMatch && !foodNameCount) {
				const servingCount = parseInt(servingCountMatch[1], 10);
				if (servingCount > 0 && servingCount !== requestedCount) {
					calories = Math.round((calories * requestedCount) / servingCount);
				}
			}
		}
	}
	return calories;
}

/**
 * Prefix a root-relative asset path with NEXT_PUBLIC_BASE_PATH when configured.
 * External URLs (http://, https://, //, data:, blob:) are returned unchanged.
 * @param {string} path
 * @returns {string}
 */
export function withBasePath(path) {
	if (typeof path !== 'string' || path.length === 0) {
		return '';
	}
	if (/^(?:https?:)?\/\//i.test(path) || path.startsWith('data:') || path.startsWith('blob:')) {
		return path;
	}
	const rawBasePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').trim().replace(/\/+$/, '');
	const basePath = rawBasePath
		? rawBasePath.startsWith('/')
			? rawBasePath
			: `/${rawBasePath}`
		: '';
	const normalizedPath = path.startsWith('/') ? path : `/${path}`;
	if (!basePath) {
		return normalizedPath;
	}
	if (normalizedPath === basePath || normalizedPath.startsWith(`${basePath}/`)) {
		return normalizedPath;
	}
	return `${basePath}${normalizedPath}`;
}
