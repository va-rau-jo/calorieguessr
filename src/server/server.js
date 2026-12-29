import express, { json } from 'express';
import cors from 'cors';
import { initFatSecretApi, getFoodDataFromFatSecret, getImageFromGoogle } from './api_utils.js';
import schedule from 'node-schedule';
import { generateDailyGame } from './generate_daily_game_lib.js';
import { findMissingEnvVars, MissingConfigurationError } from '../envValidation.js';

const app = express();
const port = 3001;
const isProduction = process.env.NODE_ENV === 'production';

const missingServerVars = findMissingEnvVars({
	FATSECRET_CLIENT_ID: process.env.FATSECRET_CLIENT_ID,
	FATSECRET_CLIENT_SECRET: process.env.FATSECRET_CLIENT_SECRET,
	GOOGLE_SEARCH_API_KEY: process.env.GOOGLE_SEARCH_API_KEY,
	GOOGLE_SEARCH_ENGINE_ID: process.env.GOOGLE_SEARCH_ENGINE_ID,
	GEMINI_API_KEY: process.env.GEMINI_API_KEY,
});
if (missingServerVars.length > 0) {
	console.warn(
		`Server configuration warning: missing environment variables: ${missingServerVars.join(', ')}`
	);
}

function sendSafeError(res, error, fallbackMessage) {
	if (error instanceof MissingConfigurationError) {
		return res.status(503).json({
			error: isProduction ? error.publicMessage : error.message,
		});
	}
	return res.status(500).json({ error: fallbackMessage });
}

app.use(
	cors({
		origin: 'http://localhost:3000',
		optionsSuccessStatus: 200,
	})
);

app.use(json());

// Initialize API on server start
initFatSecretApi()
	.then(() => {
		console.log('FatSecret API initialized');
	})
	.catch((error) => {
		console.error(
			'Failed to initialize FatSecret API on startup:',
			error instanceof Error ? error.message : 'Unknown error'
		);
	});

app.get('/api/init', async (_, res) => {
	try {
		const jsonResult = await initFatSecretApi();
		res.status(200).json({ initialized: true, expires_in: jsonResult.expires_in });
	} catch (error) {
		sendSafeError(res, error, 'Failed to initialize FatSecret API');
	}
});

app.get('/api/food/calories', async (req, res) => {
	const foodName = req.query.query;
	if (typeof foodName !== 'string' || !foodName.trim()) {
		return res.status(400).json({ error: 'Missing query parameter' });
	}

	try {
		console.log('Fetching calories for ', foodName);
		const foodData = await getFoodDataFromFatSecret(foodName);
		res.json(foodData);
	} catch (error) {
		console.error(
			'Error fetching calories:',
			error instanceof Error ? error.message : 'Unknown error'
		);
		sendSafeError(res, error, 'Failed to fetch calories');
	}
});

app.get('/api/food/image', async (req, res) => {
	const foodName = req.query.query;
	if (typeof foodName !== 'string' || !foodName.trim()) {
		return res.status(400).json({ error: 'Missing query parameter' });
	}

	try {
		console.log('Fetching image for ', foodName);
		const imageUrl = await getImageFromGoogle(foodName);
		res.json({ imageUrl });
	} catch (error) {
		sendSafeError(res, error, 'Failed to fetch food image');
	}
});

app.listen(port, () => {
	console.log(`Server listening at http://localhost:${port}`);

	// Runs at the start of every day.
	schedule.scheduleJob('0 0 0 * * *', function () {
		// second, minute, hour, day, week, year
		// Schedule with '* * * * * *' to run every second
		generateDailyGame().catch((error) => {
			console.error('Scheduled daily game generation failed:', error);
		});
	});
});
