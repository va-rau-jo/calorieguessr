export class MissingConfigurationError extends Error {
	constructor(serviceName, missingVars) {
		const safeVars = Array.isArray(missingVars) ? missingVars : [];
		const varLabel = safeVars.length === 1 ? 'variable' : 'variables';
		super(
			`${serviceName} is not configured. Missing environment ${varLabel}: ${safeVars.join(', ')}.`
		);
		this.name = 'MissingConfigurationError';
		this.serviceName = serviceName;
		this.missingVars = safeVars;
		this.publicMessage = `${serviceName} is temporarily unavailable due to incomplete server configuration.`;
	}
}

/**
 * Return the names of any required environment variables that are unset or blank.
 * Never returns or logs variable values.
 * @param {Record<string, string | undefined>} envMap
 * @returns {string[]}
 */
export function findMissingEnvVars(envMap) {
	if (!envMap || typeof envMap !== 'object') {
		return [];
	}

	return Object.entries(envMap)
		.filter(([, value]) => typeof value !== 'string' || value.trim() === '')
		.map(([name]) => name);
}

/**
 * Format a clear, non-sensitive error message when Firebase client env vars are missing.
 * Lists missing variable names only in non-production environments; never includes values.
 * @param {string[]} missingVars
 * @param {{ isProduction?: boolean }} [options]
 * @returns {string | null}
 */
export function formatMissingFirebaseConfigError(missingVars, options = {}) {
	if (!Array.isArray(missingVars) || missingVars.length === 0) {
		return null;
	}

	if (options.isProduction) {
		return 'App configuration is incomplete: Firebase is not configured. Please check the deployment environment settings.';
	}

	const varLabel = missingVars.length === 1 ? 'variable' : 'variables';
	return `Firebase is not configured. Missing environment ${varLabel}: ${missingVars.join(', ')}. Add them to .env.local and restart the dev server (or set NEXT_PUBLIC_E2E_MOCK=true for local mock data).`;
}
