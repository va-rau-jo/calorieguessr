import { GoogleGenAI } from '@google/genai';
import { findMissingEnvVars, MissingConfigurationError } from '../envValidation.js';

let aiClient = null;

function getAiClient() {
	const missing = findMissingEnvVars({ GEMINI_API_KEY: process.env.GEMINI_API_KEY });
	if (missing.length > 0) {
		throw new MissingConfigurationError('Gemini API', missing);
	}
	if (!aiClient) {
		// The SDK automatically uses the GEMINI_API_KEY environment variable.
		aiClient = new GoogleGenAI({});
	}
	return aiClient;
}

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/**
 * Generates content using the Gemini model.
 * @param {string} prompt - The text prompt to send to the model.
 * @returns {Promise<string>}
 */
async function generateContent(prompt) {
	const ai = getAiClient();
	const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
	console.log(`Sending prompt to Gemini (${model}):\n"${prompt}"`);

	try {
		// 1. Call the model
		const response = await ai.models.generateContent({
			model,
			contents: prompt,
		});

		// 2. Extract and display the response text
		const responseText = response?.text;
		if (typeof responseText !== 'string' || !responseText.trim()) {
			throw new Error('Empty response received from Gemini API');
		}

		console.log('\n--- Gemini Response ---');
		console.log(responseText);
		console.log('-----------------------\n');

		return responseText;
	} catch (error) {
		console.error('ERROR making Gemini API call:', error instanceof Error ? error.message : error);
		throw error;
	}
}

export { generateContent };
