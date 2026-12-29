import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	findMissingEnvVars,
	formatMissingFirebaseConfigError,
	MissingConfigurationError,
} from '../../src/envValidation.js';

describe('findMissingEnvVars', () => {
	it('returns only keys with missing or blank values and never returns values', () => {
		const secretValue = 'super-secret-token-12345';
		const missing = findMissingEnvVars({
			PRESENT_KEY: secretValue,
			EMPTY_KEY: '',
			WHITESPACE_KEY: '   ',
			UNDEFINED_KEY: undefined,
		});

		assert.deepEqual(missing, ['EMPTY_KEY', 'WHITESPACE_KEY', 'UNDEFINED_KEY']);
		assert.equal(missing.join(',').includes(secretValue), false);
	});

	it('returns an empty array when all variables are set or input is invalid', () => {
		assert.deepEqual(findMissingEnvVars({ A: '1', B: '2' }), []);
		assert.deepEqual(findMissingEnvVars(null), []);
		assert.deepEqual(findMissingEnvVars(undefined), []);
	});
});

describe('formatMissingFirebaseConfigError', () => {
	it('returns null when no variables are missing', () => {
		assert.equal(formatMissingFirebaseConfigError([]), null);
		assert.equal(formatMissingFirebaseConfigError(null), null);
	});

	it('lists missing variable names in development without exposing values', () => {
		const msg = formatMissingFirebaseConfigError([
			'NEXT_PUBLIC_FIREBASE_API_KEY',
			'NEXT_PUBLIC_FIREBASE_PROJECT_ID',
		]);
		assert.match(msg, /Firebase is not configured/);
		assert.match(msg, /NEXT_PUBLIC_FIREBASE_API_KEY, NEXT_PUBLIC_FIREBASE_PROJECT_ID/);
		assert.match(msg, /\.env\.local/);
	});

	it('uses singular grammar when only one variable is missing', () => {
		const msg = formatMissingFirebaseConfigError(['NEXT_PUBLIC_FIREBASE_API_KEY']);
		assert.match(msg, /Missing environment variable: NEXT_PUBLIC_FIREBASE_API_KEY\./);
	});

	it('hides internal env variable names and file hints in production', () => {
		const msg = formatMissingFirebaseConfigError(
			['NEXT_PUBLIC_FIREBASE_API_KEY', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID'],
			{ isProduction: true }
		);
		assert.match(msg, /Firebase is not configured/);
		assert.equal(msg.includes('NEXT_PUBLIC_FIREBASE_API_KEY'), false);
		assert.equal(msg.includes('.env.local'), false);
	});
});

describe('MissingConfigurationError', () => {
	it('formats missing variable names safely and provides a generic publicMessage', () => {
		const err = new MissingConfigurationError('FatSecret API', [
			'FATSECRET_CLIENT_ID',
			'FATSECRET_CLIENT_SECRET',
		]);
		assert.equal(err.name, 'MissingConfigurationError');
		assert.match(err.message, /FatSecret API is not configured/);
		assert.match(err.message, /FATSECRET_CLIENT_ID, FATSECRET_CLIENT_SECRET/);
		assert.match(err.publicMessage, /FatSecret API is temporarily unavailable/);
		assert.equal(err.publicMessage.includes('FATSECRET_CLIENT_ID'), false);
	});
});
