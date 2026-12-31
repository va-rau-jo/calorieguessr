import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	dateToHyphenated,
	dateToUnderscore,
	stringToUnderscore,
	getTodaysDateAsUnderscoreString,
	extractFatSecretUrl,
	parseCaloriesFromJson,
} from '../../src/utils.js';

describe('dateToHyphenated', () => {
	it('converts YYYY_MM_DD to YYYY-MM-DD', () => {
		assert.equal(dateToHyphenated('2025_12_02'), '2025-12-02');
	});

	it('zero-pads single-digit month and day segments', () => {
		assert.equal(dateToHyphenated('2025_12_1'), '2025-12-01');
		assert.equal(dateToHyphenated('2025_1_5'), '2025-01-05');
		assert.equal(dateToHyphenated('  2025-2-9  '), '2025-02-09');
	});

	it('replaces underscores in non-standard strings and handles non-strings safely', () => {
		assert.equal(dateToHyphenated('custom_date_key'), 'custom-date-key');
		assert.equal(dateToHyphenated(null), '');
		assert.equal(dateToHyphenated(undefined), '');
		assert.equal(dateToHyphenated(20251202), '');
	});
});

describe('dateToUnderscore and stringToUnderscore', () => {
	it('converts hyphenated dates to underscores and trims whitespace', () => {
		assert.equal(dateToUnderscore('2025-12-02'), '2025_12_02');
		assert.equal(dateToUnderscore(' 2025-01-05 '), '2025_01_05');
		assert.equal(stringToUnderscore('2025-12-02'), '2025_12_02');
	});

	it('handles non-string inputs safely', () => {
		assert.equal(dateToUnderscore(null), '');
		assert.equal(dateToUnderscore(undefined), '');
		assert.equal(stringToUnderscore(123), '');
	});
});

describe('getTodaysDateAsUnderscoreString', () => {
	it('returns today in America/Los_Angeles formatted as YYYY_MM_DD', () => {
		const result = getTodaysDateAsUnderscoreString();
		assert.match(result, /^\d{4}_\d{2}_\d{2}$/);

		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone: 'America/Los_Angeles',
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
		}).formatToParts(new Date());
		const expected = `${parts.find((p) => p.type === 'year')?.value}_${parts.find((p) => p.type === 'month')?.value}_${parts.find((p) => p.type === 'day')?.value}`;
		assert.equal(result, expected);
	});
});

describe('parseCaloriesFromJson', () => {
	it('parses integer calories from food_description', () => {
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 100g - Calories: 250kcal | Fat: 10.00g | Carbs: 20.00g',
			}),
			250
		);
	});

	it('rounds decimal calories', () => {
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 1 serving - Calories: 123.6kcal | Fat: 5g',
			}),
			124
		);
	});

	it('applies fractional Per 1/N serving multiplier', () => {
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 1/2 cup - Calories: 150kcal | Fat: 2g',
			}),
			300
		);
	});

	it('does not misinterpret unit slashes or non-unit fractions as 1/N multipliers', () => {
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 100g/3.5oz - Calories: 250kcal | Fat: 10g',
			}),
			250
		);
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 2/3 cup - Calories: 150kcal | Fat: 2g',
			}),
			150
		);
	});

	it('parses comma-formatted calorie values', () => {
		assert.equal(
			parseCaloriesFromJson({
				food_description: 'Per 1 serving - Calories: 1,200kcal | Fat: 50g',
			}),
			1200
		);
	});

	it('unwraps array responses and handles descriptions without Per', () => {
		assert.equal(
			parseCaloriesFromJson([{ food_description: 'Per 1 burger - Calories: 520kcal' }]),
			520
		);
		assert.equal(
			parseCaloriesFromJson({ food_description: 'Serving 100g - Calories: 180kcal' }),
			180
		);
	});

	it('scales countable piece servings when requested quantity differs from FatSecret serving count', () => {
		assert.equal(
			parseCaloriesFromJson(
				{
					food_name: 'Handcrafted Tenders',
					food_description: 'Per 1 tender - Calories: 170kcal | Fat: 6g',
				},
				'Popeyes 3-piece Handcrafted Tenders'
			),
			510
		);
		assert.equal(
			parseCaloriesFromJson(
				{
					food_name: 'Chicken McNuggets',
					food_description: 'Per 4 pieces - Calories: 170kcal | Fat: 10g',
				},
				"McDonald's 10-piece Chicken McNuggets"
			),
			425
		);
	});

	it('does not double-multiply when FatSecret food_name already includes the piece count or uses Per 1 serving', () => {
		assert.equal(
			parseCaloriesFromJson(
				{
					food_name: 'Tenders - Blackened - 3 Pieces',
					food_description: 'Per 1 serving - Calories: 170kcal | Fat: 6.00g | Carbs: 3.00g | Protein: 37.00g',
				},
				'Popeyes 3-piece Handcrafted Tenders'
			),
			170
		);
		assert.equal(
			parseCaloriesFromJson(
				{
					food_name: 'Turkey Breast Sub',
					food_description: 'Per 1 sandwich - Calories: 270kcal',
				},
				'Subway 6-inch Turkey Breast Sub'
			),
			270
		);
	});

	it('returns null on missing, malformed, or non-matching inputs', () => {
		assert.equal(parseCaloriesFromJson(null), null);
		assert.equal(parseCaloriesFromJson(undefined), null);
		assert.equal(parseCaloriesFromJson([]), null);
		assert.equal(parseCaloriesFromJson({}), null);
		assert.equal(parseCaloriesFromJson({ food_description: 400 }), null);
		assert.equal(parseCaloriesFromJson({ food_description: 'Fat: 10g | Protein: 5g' }), null);
	});
});

describe('extractFatSecretUrl', () => {
	it('extracts valid HTTP(S) food_url from object or array responses', () => {
		assert.equal(
			extractFatSecretUrl({
				food_url: 'https://foods.fatsecret.com/calories-nutrition/burger-king/whopper',
			}),
			'https://foods.fatsecret.com/calories-nutrition/burger-king/whopper'
		);
		assert.equal(
			extractFatSecretUrl([
				{ food_url: 'https://foods.fatsecret.com/calories-nutrition/popeyes/tenders' },
			]),
			'https://foods.fatsecret.com/calories-nutrition/popeyes/tenders'
		);
	});

	it('returns null for missing, invalid, or non-HTTP(S) URLs', () => {
		assert.equal(extractFatSecretUrl(null), null);
		assert.equal(extractFatSecretUrl({}), null);
		assert.equal(extractFatSecretUrl({ food_url: 'javascript:alert(1)' }), null);
		assert.equal(extractFatSecretUrl({ food_url: 'not-a-url' }), null);
	});
});
