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

/**
 * Parse calories from JSON data
 * @param jsonData - JSON data containing food description.
 * @returns Calories as a number, or null if unavailable
 */
export function parseCaloriesFromJson(jsonData) {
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
