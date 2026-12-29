import { dateToHyphenated, dateToUnderscore, getTodaysDateAsUnderscoreString } from './utils.js';

export const MAX_POINTS_PER_ROUND = 1000;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Normalize a date string to zero-padded YYYY_MM_DD format.
 * Returns empty string if invalid.
 * @param {string} dateString
 * @returns {string}
 */
export function normalizeStatsDate(dateString) {
	if (typeof dateString !== 'string') {
		return '';
	}
	const underscored = dateToUnderscore(dateString);
	const match = underscored.match(/^(\d{4})_(\d{1,2})_(\d{1,2})$/);
	if (!match) {
		return '';
	}
	const year = Number(match[1]);
	const month = Number(match[2]);
	const day = Number(match[3]);
	const utc = new Date(Date.UTC(year, month - 1, day));
	if (
		utc.getUTCFullYear() !== year ||
		utc.getUTCMonth() !== month - 1 ||
		utc.getUTCDate() !== day
	) {
		return '';
	}
	return `${String(year).padStart(4, '0')}_${String(month).padStart(2, '0')}_${String(day).padStart(2, '0')}`;
}

/**
 * Parse a normalized YYYY_MM_DD string into UTC midnight timestamp (ms).
 * @param {string} normalizedDate
 * @returns {number | null}
 */
function parseNormalizedDateToUtcMs(normalizedDate) {
	const normalized = normalizeStatsDate(normalizedDate);
	if (!normalized) {
		return null;
	}
	const [year, month, day] = normalized.split('_').map(Number);
	return Date.UTC(year, month - 1, day);
}

/**
 * Format a UTC timestamp (ms) back into YYYY_MM_DD.
 * @param {number} utcMs
 * @returns {string}
 */
function formatUtcMsToNormalizedDate(utcMs) {
	const d = new Date(utcMs);
	const year = String(d.getUTCFullYear()).padStart(4, '0');
	const month = String(d.getUTCMonth() + 1).padStart(2, '0');
	const day = String(d.getUTCDate()).padStart(2, '0');
	return `${year}_${month}_${day}`;
}

/**
 * Get the previous calendar day for a normalized YYYY_MM_DD date string.
 * @param {string} normalizedDate
 * @returns {string}
 */
export function getPreviousDateString(normalizedDate) {
	const utcMs = parseNormalizedDateToUtcMs(normalizedDate);
	if (utcMs === null) {
		return '';
	}
	return formatUtcMsToNormalizedDate(utcMs - MS_PER_DAY);
}

/**
 * Sanitize a raw scores array into finite non-negative numbers.
 * @param {unknown} scores
 * @returns {number[]}
 */
export function sanitizeScores(scores) {
	if (!Array.isArray(scores)) {
		return [];
	}
	return scores
		.filter((s) => typeof s === 'number' && Number.isFinite(s) && s >= 0)
		.map((s) => Math.round(Math.min(MAX_POINTS_PER_ROUND, s)));
}

/**
 * Build a CompletedGameRecord from a date and round scores.
 * @param {string} dateString
 * @param {number[]} rawScores
 * @param {string} [completedAt]
 */
export function createCompletedGameRecord(dateString, rawScores, completedAt) {
	const date = normalizeStatsDate(dateString);
	const scores = sanitizeScores(rawScores);
	if (!date || scores.length === 0) {
		return null;
	}
	const totalScore = scores.reduce((sum, val) => sum + val, 0);
	const maxScore = scores.length * MAX_POINTS_PER_ROUND;
	const accuracy = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;

	return {
		date,
		scores,
		totalScore,
		maxScore,
		accuracy,
		completedAt: typeof completedAt === 'string' && completedAt ? completedAt : new Date().toISOString(),
	};
}

/**
 * Sanitize an arbitrary gamesByDate map (e.g. from localStorage or Firestore).
 * @param {unknown} rawMap
 */
export function sanitizeGamesByDate(rawMap) {
	const cleaned = {};
	if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) {
		return cleaned;
	}
	for (const [key, value] of Object.entries(rawMap)) {
		if (!value || typeof value !== 'object') {
			continue;
		}
		const record = createCompletedGameRecord(
			typeof value.date === 'string' ? value.date : key,
			value.scores,
			typeof value.completedAt === 'string' ? value.completedAt : undefined
		);
		if (record) {
			cleaned[record.date] = record;
		}
	}
	return cleaned;
}

/**
 * Merge two gamesByDate maps. When both contain the same date, keep the entry
 * with the higher totalScore (or the primary/remote entry on ties).
 * @param {Record<string, any>} primary
 * @param {Record<string, any>} secondary
 */
export function mergeGamesByDate(primary, secondary) {
	const cleanPrimary = sanitizeGamesByDate(primary);
	const cleanSecondary = sanitizeGamesByDate(secondary);
	const merged = { ...cleanSecondary };

	for (const [date, record] of Object.entries(cleanPrimary)) {
		const existing = merged[date];
		if (!existing || record.totalScore >= existing.totalScore) {
			merged[date] = record;
		}
	}
	return merged;
}

/**
 * Compute aggregate personal streak and accuracy stats from a gamesByDate map.
 * @param {Record<string, any>} rawGamesByDate
 * @param {string} [todayDateString]
 */
export function computePlayerStats(rawGamesByDate, todayDateString) {
	const gamesByDate = sanitizeGamesByDate(rawGamesByDate);
	const sortedDates = Object.keys(gamesByDate).sort();
	const gamesPlayed = sortedDates.length;

	if (gamesPlayed === 0) {
		return {
			gamesPlayed: 0,
			currentStreak: 0,
			bestStreak: 0,
			averageAccuracy: 0,
			averageScore: 0,
			bestScore: 0,
			lastPlayedDate: null,
			gamesByDate,
		};
	}

	let totalEarned = 0;
	let totalPossible = 0;
	let bestScore = 0;
	let bestStreak = 0;
	let runningStreak = 0;
	let prevUtcMs = null;

	for (const date of sortedDates) {
		const record = gamesByDate[date];
		totalEarned += record.totalScore;
		totalPossible += record.maxScore;
		if (record.totalScore > bestScore) {
			bestScore = record.totalScore;
		}

		const utcMs = parseNormalizedDateToUtcMs(date);
		if (prevUtcMs !== null && utcMs !== null && utcMs - prevUtcMs === MS_PER_DAY) {
			runningStreak += 1;
		} else {
			runningStreak = 1;
		}
		if (runningStreak > bestStreak) {
			bestStreak = runningStreak;
		}
		prevUtcMs = utcMs;
	}

	const normalizedToday = normalizeStatsDate(
		todayDateString || getTodaysDateAsUnderscoreString()
	);
	let currentStreak = 0;
	if (normalizedToday) {
		const yesterday = getPreviousDateString(normalizedToday);
		let cursor = '';
		if (gamesByDate[normalizedToday]) {
			cursor = normalizedToday;
		} else if (yesterday && gamesByDate[yesterday]) {
			cursor = yesterday;
		}

		while (cursor && gamesByDate[cursor]) {
			currentStreak += 1;
			cursor = getPreviousDateString(cursor);
		}
	}

	const averageAccuracy = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;
	const averageScore = Math.round(totalEarned / gamesPlayed);

	return {
		gamesPlayed,
		currentStreak,
		bestStreak,
		averageAccuracy,
		averageScore,
		bestScore,
		lastPlayedDate: sortedDates[sortedDates.length - 1],
		gamesByDate,
	};
}

/**
 * Record a completed game into an existing gamesByDate map (idempotent per date)
 * and return the recomputed PlayerStats.
 * @param {Record<string, any>} rawGamesByDate
 * @param {string} dateString
 * @param {number[]} rawScores
 * @param {{ todayDateString?: string, completedAt?: string }} [options]
 */
export function recordCompletedGame(rawGamesByDate, dateString, rawScores, options = {}) {
	const gamesByDate = sanitizeGamesByDate(rawGamesByDate);
	const record = createCompletedGameRecord(dateString, rawScores, options.completedAt);
	if (!record) {
		return computePlayerStats(gamesByDate, options.todayDateString);
	}

	const existing = gamesByDate[record.date];
	if (!existing || record.totalScore > existing.totalScore) {
		gamesByDate[record.date] = record;
	}

	return computePlayerStats(gamesByDate, options.todayDateString);
}

/**
 * Map a single round score (0..1000) to a shareable emoji square.
 * @param {number} score
 * @returns {string}
 */
export function getScoreEmoji(score) {
	const safe = typeof score === 'number' && Number.isFinite(score) ? score : 0;
	if (safe >= 900) return '🟩';
	if (safe >= 700) return '🟨';
	if (safe >= 400) return '🟧';
	return '🟥';
}

/**
 * Build a shareable plain-text daily result summary for clipboard copying.
 * @param {{ date?: string, scores: number[] }} params
 * @returns {string}
 */
export function formatShareSummary({ date, scores }) {
	const cleanScores = sanitizeScores(scores);
	const totalScore = cleanScores.reduce((sum, val) => sum + val, 0);
	const maxScore = cleanScores.length * MAX_POINTS_PER_ROUND;
	const accuracy = maxScore > 0 ? Math.round((totalScore / maxScore) * 100) : 0;
	const formattedDate = date ? dateToHyphenated(date) : '';
	const header = formattedDate ? `CalorieGuessr ${formattedDate}` : 'CalorieGuessr';
	const emojiRow = cleanScores.map(getScoreEmoji).join('');
	const breakdownRow = cleanScores.join(' · ');

	return [header, `Score: ${totalScore}/${maxScore} (${accuracy}%)`, emojiRow, breakdownRow]
		.filter(Boolean)
		.join('\n');
}
