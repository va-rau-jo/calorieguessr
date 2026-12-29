import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	normalizeStatsDate,
	getPreviousDateString,
	sanitizeScores,
	createCompletedGameRecord,
	computePlayerStats,
	recordCompletedGame,
	mergeGamesByDate,
	getScoreEmoji,
	formatShareSummary,
} from '../../src/stats.js';

describe('normalizeStatsDate and getPreviousDateString', () => {
	it('normalizes hyphenated and unpadded dates to YYYY_MM_DD', () => {
		assert.equal(normalizeStatsDate('2026-1-5'), '2026_01_05');
		assert.equal(normalizeStatsDate('2026_12_29'), '2026_12_29');
		assert.equal(normalizeStatsDate(' 2026-2-9 '), '2026_02_09');
	});

	it('rejects invalid calendar dates and non-strings', () => {
		assert.equal(normalizeStatsDate('2026_02_30'), '');
		assert.equal(normalizeStatsDate('2026_13_01'), '');
		assert.equal(normalizeStatsDate('not-a-date'), '');
		assert.equal(normalizeStatsDate(null), '');
	});

	it('computes previous calendar day across month, year, and leap year boundaries', () => {
		assert.equal(getPreviousDateString('2026_01_01'), '2025_12_31');
		assert.equal(getPreviousDateString('2024_03_01'), '2024_02_29');
		assert.equal(getPreviousDateString('2026_03_01'), '2026_02_28');
	});
});

describe('sanitizeScores and createCompletedGameRecord', () => {
	it('clamps, rounds, and filters invalid score entries', () => {
		assert.deepEqual(sanitizeScores([1000, 949.6, -10, 1500, NaN, '500']), [1000, 950, 1000]);
	});

	it('creates a game record with totalScore, maxScore, and accuracy', () => {
		const rec = createCompletedGameRecord('2026-12-29', [1000, 950, 0, 980, 980], '2026-12-29T12:00:00.000Z');
		assert.deepEqual(rec, {
			date: '2026_12_29',
			scores: [1000, 950, 0, 980, 980],
			totalScore: 3910,
			maxScore: 5000,
			accuracy: 78,
			completedAt: '2026-12-29T12:00:00.000Z',
		});
	});
});

describe('computePlayerStats and recordCompletedGame', () => {
	it('returns zeroed stats when no games have been played', () => {
		const stats = computePlayerStats({}, '2026_12_29');
		assert.equal(stats.gamesPlayed, 0);
		assert.equal(stats.currentStreak, 0);
		assert.equal(stats.bestStreak, 0);
		assert.equal(stats.averageAccuracy, 0);
		assert.equal(stats.bestScore, 0);
		assert.equal(stats.lastPlayedDate, null);
	});

	it('tracks multi-day current and best streaks and overall accuracy', () => {
		let stats = recordCompletedGame({}, '2026_12_27', [800, 800, 800, 800, 800], {
			todayDateString: '2026_12_29',
		});
		stats = recordCompletedGame(stats.gamesByDate, '2026_12_28', [900, 900, 900, 900, 900], {
			todayDateString: '2026_12_29',
		});
		stats = recordCompletedGame(stats.gamesByDate, '2026_12_29', [1000, 1000, 1000, 1000, 1000], {
			todayDateString: '2026_12_29',
		});

		assert.equal(stats.gamesPlayed, 3);
		assert.equal(stats.currentStreak, 3);
		assert.equal(stats.bestStreak, 3);
		assert.equal(stats.averageAccuracy, 90);
		assert.equal(stats.averageScore, 4500);
		assert.equal(stats.bestScore, 5000);
		assert.equal(stats.lastPlayedDate, '2026_12_29');
	});

	it('keeps currentStreak alive when yesterday was played but today is not yet played', () => {
		let stats = recordCompletedGame({}, '2026_12_27', [800, 800, 800, 800, 800], {
			todayDateString: '2026_12_29',
		});
		stats = recordCompletedGame(stats.gamesByDate, '2026_12_28', [900, 900, 900, 900, 900], {
			todayDateString: '2026_12_29',
		});

		assert.equal(stats.currentStreak, 2);
		assert.equal(stats.bestStreak, 2);
	});

	it('resets currentStreak to 0 after a gap while preserving bestStreak', () => {
		let stats = recordCompletedGame({}, '2026_12_20', [900, 900, 900, 900, 900], {
			todayDateString: '2026_12_29',
		});
		stats = recordCompletedGame(stats.gamesByDate, '2026_12_21', [900, 900, 900, 900, 900], {
			todayDateString: '2026_12_29',
		});
		stats = recordCompletedGame(stats.gamesByDate, '2026_12_22', [900, 900, 900, 900, 900], {
			todayDateString: '2026_12_29',
		});

		assert.equal(stats.currentStreak, 0);
		assert.equal(stats.bestStreak, 3);
	});

	it('is idempotent when recording the same date repeatedly', () => {
		const first = recordCompletedGame({}, '2026_12_29', [1000, 950, 0, 980, 980], {
			todayDateString: '2026_12_29',
		});
		const second = recordCompletedGame(first.gamesByDate, '2026_12_29', [1000, 950, 0, 980, 980], {
			todayDateString: '2026_12_29',
		});

		assert.equal(second.gamesPlayed, 1);
		assert.equal(second.currentStreak, 1);
		assert.equal(second.averageAccuracy, 78);
	});
});

describe('mergeGamesByDate', () => {
	it('merges remote and local games without losing distinct dates and prefers higher score', () => {
		const remote = {
			'2026_12_28': createCompletedGameRecord('2026_12_28', [700, 700, 700, 700, 700]),
			'2026_12_29': createCompletedGameRecord('2026_12_29', [800, 800, 800, 800, 800]),
		};
		const local = {
			'2026_12_27': createCompletedGameRecord('2026_12_27', [900, 900, 900, 900, 900]),
			'2026_12_29': createCompletedGameRecord('2026_12_29', [950, 950, 950, 950, 950]),
		};

		const merged = mergeGamesByDate(remote, local);
		assert.deepEqual(Object.keys(merged).sort(), ['2026_12_27', '2026_12_28', '2026_12_29']);
		assert.equal(merged['2026_12_29'].totalScore, 4750);
	});
});

describe('getScoreEmoji and formatShareSummary', () => {
	it('maps round scores to emoji tiers', () => {
		assert.equal(getScoreEmoji(1000), '🟩');
		assert.equal(getScoreEmoji(900), '🟩');
		assert.equal(getScoreEmoji(899), '🟨');
		assert.equal(getScoreEmoji(700), '🟨');
		assert.equal(getScoreEmoji(699), '🟧');
		assert.equal(getScoreEmoji(400), '🟧');
		assert.equal(getScoreEmoji(399), '🟥');
		assert.equal(getScoreEmoji(0), '🟥');
	});

	it('formats a complete copy-to-clipboard daily result summary', () => {
		const summary = formatShareSummary({
			date: '2026_12_29',
			scores: [1000, 950, 0, 980, 980],
		});
		assert.equal(
			summary,
			[
				'CalorieGuessr 2026-12-29',
				'Score: 3910/5000 (78%)',
				'🟩🟩🟥🟩🟩',
				'1000 · 950 · 0 · 980 · 980',
			].join('\n')
		);
	});
});
