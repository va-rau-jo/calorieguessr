import { test, expect } from '@playwright/test';

const ROUNDS = [
	{ name: 'Classic Cheeseburger', actual: 520, guess: 520, points: 1000, cumulative: 1000 },
	{ name: 'Pepperoni Pizza Slice', actual: 300, guess: 350, points: 950, cumulative: 1950 },
	{ name: 'Chocolate Layer Cake', actual: 450, guess: 2000, points: 0, cumulative: 1950 },
	{ name: 'Garden Caesar Salad', actual: 220, guess: 200, points: 980, cumulative: 2930 },
	{ name: 'Crispy Beef Taco', actual: 380, guess: 400, points: 980, cumulative: 3910 },
];

const EXPECTED_FINAL_SCORE = 3910;
const EXPECTED_ROUND_SCORES = ROUNDS.map((r) => String(r.points));

function getTodaysHyphenatedDateInLA(): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/Los_Angeles',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
	}).formatToParts(new Date());
	const year = parts.find((p) => p.type === 'year')?.value;
	const month = parts.find((p) => p.type === 'month')?.value;
	const day = parts.find((p) => p.type === 'day')?.value;
	return `${year}-${month}-${day}`;
}

test('primary end-to-end daily game flow, cookie persistence, and past games integration', async ({
	page,
	context,
}) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const pageErrors: string[] = [];
	const consoleErrors: string[] = [];

	page.on('pageerror', (err) => {
		pageErrors.push(err.message);
	});
	page.on('console', (msg) => {
		if (msg.type() === 'error') {
			consoleErrors.push(msg.text());
		}
	});

	// 1. Home Page (/)
	await page.goto('/');

	const titleImg = page.locator('img[src="/title.svg"]');
	await expect(titleImg).toBeVisible();
	expect(await titleImg.evaluate((img: HTMLImageElement) => img.naturalWidth > 0)).toBe(true);

	await expect(page.getByText('Looks can be deceiving')).toBeVisible();

	const signInButton = page.getByRole('button', { name: 'Sign In' });
	await expect(signInButton).toBeVisible();
	await expect(signInButton).toBeEnabled();
	// Verify Sign In button is not obscured by another element (e.g., <main>)
	await signInButton.click({ trial: true });
	const isSignInTopmost = await signInButton.evaluate((el) => {
		const rect = el.getBoundingClientRect();
		const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
		return topEl !== null && (el === topEl || el.contains(topEl));
	});
	expect(isSignInTopmost).toBe(true);

	const pastGamesButton = page.getByRole('button', { name: 'Past Games' });
	await expect(pastGamesButton).toBeVisible();
	await expect(pastGamesButton).toBeEnabled();

	const playDailyButton = page.getByRole('button', { name: 'Play Daily Game' });
	await expect(playDailyButton).toBeVisible();
	await expect(playDailyButton).toBeEnabled();

	// 2. Start Daily Game (/play)
	await playDailyButton.click();
	await expect(page).toHaveURL(/\/play$/);

	await expect(page.getByText('Question 1 / 5')).toBeVisible();
	await expect(page.getByText('Score: 0')).toBeVisible();

	// 3. Play All 5 Rounds
	for (let i = 0; i < ROUNDS.length; i++) {
		const round = ROUNDS[i];

		await expect(page.getByText(`Question ${i + 1} / 5`)).toBeVisible();
		await expect(page.getByRole('heading', { name: round.name })).toBeVisible();

		const foodImage = page.locator(`img[alt="${round.name}"]`);
		await expect(foodImage).toBeVisible();
		expect(await foodImage.evaluate((img: HTMLImageElement) => img.naturalWidth > 0)).toBe(true);

		const guessInput = page.getByPlaceholder('Enter your guess');
		await expect(guessInput).toBeVisible();
		await guessInput.fill(String(round.guess));

		const guessButton = page.getByRole('button', { name: 'Guess', exact: true });
		await guessButton.click();

		await expect(page.getByText(`Your Answer: ${round.guess}`)).toBeVisible();
		await expect(page.getByText(`Correct Answer: ${round.actual}`)).toBeVisible();

		const nextButton = page.getByRole('button', { name: 'Next', exact: true });
		await expect(nextButton).toBeEnabled({ timeout: 10_000 });
		await expect(page.getByText(`Score: ${round.cumulative}`)).toBeVisible();

		await nextButton.click();
	}

	// 4. Final Score Page & Cookie Persistence
	await expect(page.getByRole('heading', { name: 'Quiz Completed!' })).toBeVisible();
	await expect(page.getByText(`Your final score is: ${EXPECTED_FINAL_SCORE}`)).toBeVisible();

	const finalImages = page.locator('main img');
	await expect(finalImages).toHaveCount(5);
	for (let i = 0; i < 5; i++) {
		expect(
			await finalImages.nth(i).evaluate((img: HTMLImageElement) => img.naturalWidth > 0)
		).toBe(true);
	}

	const finalBubbles = page.locator('main span.rounded-\\[1vw\\]');
	await expect(finalBubbles).toHaveText(EXPECTED_ROUND_SCORES);

	// Verify personal stats and shareable daily result summary
	const finalStats = page.getByLabel('Personal stats');
	await expect(finalStats).toBeVisible();
	await expect(finalStats).toContainText('1d');
	await expect(finalStats).toContainText('78%');
	await expect(finalStats).toContainText('1');

	const todaysDate = getTodaysHyphenatedDateInLA();
	const shareButton = page.getByRole('button', { name: 'Share Result' });
	await expect(shareButton).toBeVisible();
	await shareButton.click();
	await expect(page.getByRole('button', { name: 'Copied!' })).toBeVisible();

	const clipboardText = await page.evaluate(() => navigator.clipboard.readText());
	expect(clipboardText.replace(/\r\n/g, '\n')).toBe(
		[
			`CalorieGuessr ${todaysDate}`,
			'Score: 3910/5000 (78%)',
			'🟩🟩🟥🟩🟩',
			'1000 · 950 · 0 · 980 · 980',
		].join('\n')
	);

	// Reload /play and verify cookie persistence resumes straight to Final Score Page without double-counting stats
	await page.reload();
	await expect(page.getByRole('heading', { name: 'Quiz Completed!' })).toBeVisible();
	await expect(page.getByText(`Your final score is: ${EXPECTED_FINAL_SCORE}`)).toBeVisible();
	await expect(page.locator('main span.rounded-\\[1vw\\]')).toHaveText(EXPECTED_ROUND_SCORES);
	await expect(page.getByLabel('Personal stats')).toContainText('78%');

	// 5. Home Page Personal Stats & Past Games Integration (/past-games)
	await page.goto('/');
	const homeStats = page.getByLabel('Personal stats');
	await expect(homeStats).toBeVisible();
	await expect(homeStats).toContainText('1d');
	await expect(homeStats).toContainText('78%');
	const storedGuestStats = await page.evaluate(() =>
		JSON.parse(window.localStorage.getItem('calorieGuessrPlayerStats') || 'null')
	);
	expect(storedGuestStats?.gamesPlayed).toBe(1);
	expect(storedGuestStats?.currentStreak).toBe(1);
	expect(storedGuestStats?.averageAccuracy).toBe(78);

	await page.getByRole('button', { name: 'Past Games' }).click();
	await expect(page).toHaveURL(/\/past-games$/);
	await expect(page.getByRole('heading', { name: 'Past Games' })).toBeVisible();

	const todayCard = page
		.locator('div.bg-white.rounded-lg')
		.filter({ hasText: todaysDate })
		.first();
	await expect(todayCard).toBeVisible();
	await expect(todayCard.getByText(`Total: ${EXPECTED_FINAL_SCORE}`)).toBeVisible();
	await expect(todayCard.locator('span.rounded-\\[1vw\\]')).toHaveText(EXPECTED_ROUND_SCORES);
	await expect(todayCard.getByRole('button', { name: 'Continue' })).toHaveCount(0);
	await expect(todayCard.getByRole('button', { name: 'Play!' })).toHaveCount(0);

	const pastCard = page
		.locator('div.bg-white.rounded-lg')
		.filter({ hasText: '2025-12-02' })
		.first();
	await expect(pastCard).toBeVisible();
	const pastPlayButton = pastCard.getByRole('button', { name: 'Play!' });
	await expect(pastPlayButton).toBeVisible();
	await expect(pastPlayButton).toBeEnabled();

	// Click <- Back and verify navigation returns cleanly to Home
	await page.getByRole('button', { name: '← Back' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByRole('button', { name: 'Play Daily Game' })).toBeVisible();

	expect(pageErrors).toEqual([]);
	expect(consoleErrors).toEqual([]);
});
