import {
	generateDailyGame,
	parseCliArgs,
	publishStagedDailyGamesFile,
	validateStagedDailyGamesFile,
} from './generate_daily_game_lib.js';

let cliOptions;
try {
	cliOptions = parseCliArgs(process.argv.slice(2));
} catch (error) {
	console.error(
		'Invalid CLI arguments:',
		error instanceof Error ? error.message : error
	);
	process.exit(1);
}

let actionPromise;
if (cliOptions.validateStaged) {
	actionPromise = validateStagedDailyGamesFile(cliOptions.validateStaged);
} else if (cliOptions.publishStaged) {
	actionPromise = publishStagedDailyGamesFile(cliOptions.publishStaged, cliOptions);
} else {
	actionPromise = generateDailyGame(cliOptions);
}

actionPromise
	.then(() => {
		process.exit(0);
	})
	.catch((error) => {
		console.error(
			'Daily game generation failed:',
			error instanceof Error ? error.message : error
		);
		process.exit(1);
	});
