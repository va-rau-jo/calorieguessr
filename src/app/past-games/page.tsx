/* eslint-disable @next/next/no-img-element */
'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FoodItem, Game } from '../types';
import { dateToHyphenated } from '../../utils';
import { fetchAllDailyFoods } from '../firebase/dailyFoods';
import { getGameFromCookie } from '../components/CookieManager';
import Button, { ButtonColor, ButtonRound } from '../components/Button';
import ScoreBubble from '../components/ScoreBubble';

// Represents a past game with its date, items, and scores (if available).
type PastGame = {
	date: string;
	items: FoodItem[];
	game: Game | null;
};

function getCookieForDate(dateString: string): Game | null {
	const direct = getGameFromCookie(dateString);
	if (direct) return direct;

	if (/^\d{4}_\d{1,2}_\d{1,2}$/.test(dateString)) {
		const [year, month, day] = dateString.split('_');
		const padded = `${year}_${month.padStart(2, '0')}_${day.padStart(2, '0')}`;
		if (padded !== dateString) {
			const paddedGame = getGameFromCookie(padded);
			if (paddedGame) return paddedGame;
		}
		const unpadded = `${year}_${parseInt(month, 10)}_${parseInt(day, 10)}`;
		if (unpadded !== dateString) {
			const unpaddedGame = getGameFromCookie(unpadded);
			if (unpaddedGame) return unpaddedGame;
		}
	}

	return null;
}

export default function PastGamesPage() {
	const [pastGames, setPastGames] = useState<PastGame[]>([]);
	const [error, setError] = useState<string | null>(null);
	const router = useRouter();

	useEffect(() => {
		let cancelled = false;

		const fetchDates = async () => {
			try {
				setError(null);
				const entries = await fetchAllDailyFoods();
				if (cancelled) return;

				const games: PastGame[] = entries.map((entry) => ({
					date: entry.date,
					items: entry.items,
					game: getCookieForDate(entry.date),
				}));
				setPastGames(games);
			} catch (err) {
				if (cancelled) return;
				setError(err instanceof Error ? err.message : 'Failed to load past games');
				console.error('Error fetching past games:', err);
			}
		};

		fetchDates();

		return () => {
			cancelled = true;
		};
	}, []);

	const handleDateClick = (date: string) => {
		router.push(`/play?date=${date}`);
	};

	const navigateBack = () => {
		if (typeof window !== 'undefined' && window.history.length > 1) {
			router.back();
		} else {
			router.push('/');
		}
	};

	return (
		<div className='container mx-auto px-4 py-8'>
			<Button
				onClick={navigateBack}
				round={ButtonRound.Large}
				additionalClassNames='absolute top-4 left-4'
			>
				← Back
			</Button>
			<h1 className='text-3xl text-center font-bold mb-6'>Past Games</h1>
			{error && (
				<div className='flex justify-center mb-6'>
					<p
						role='alert'
						className='max-w-xl text-center rounded-lg border border-red-400/50 bg-red-950/60 px-4 py-3 text-sm text-red-200'
					>
						{error}
					</p>
				</div>
			)}
			<div className='flex flex-col items-center space-y-2'>
				{pastGames.map((pastGame) => (
					<div
						key={pastGame.date}
						className='w-1/2 flex p-4 bg-white rounded-lg shadow hover:bg-gray-50 transition-colors'
					>
						<div className='flex flex-col space-y-2 justify-center'>
							<div className='w-40'>
								<p className='text-black text-lg'>{dateToHyphenated(pastGame.date)}</p>
							</div>
							{pastGame.game && (
								<p className='text-lg text-gray-500'>
									Total: {pastGame.game.scores.reduce((acc, curr) => acc + curr, 0)}
								</p>
							)}
							{pastGame.game && !pastGame.game.gameCompleted ? (
								<Button onClick={() => handleDateClick(pastGame.date)}>Continue</Button>
							) : null}
						</div>
						<div className='flex flex-1 space-x-4 items-center justify-center'>
							{pastGame.game ? (
								pastGame.game.scores.map((_, i) => {
									const foodItem = pastGame.items[i];
									return (
										<div key={i} className='flex flex-col items-center'>
											{foodItem?.imageUrl && (
												<img
													src={foodItem.imageUrl}
													alt={foodItem.name}
													className='border border-black border-2 w-24 h-24 object-cover rounded-lg mb-2'
												/>
											)}
											<ScoreBubble index={i} scores={pastGame.game!.scores} />
										</div>
									);
								})
							) : (
								<div>
									<Button color={ButtonColor.Blue} onClick={() => handleDateClick(pastGame.date)}>
										Play!
									</Button>
								</div>
							)}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
