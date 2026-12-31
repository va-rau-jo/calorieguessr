'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FoodItem, Game } from '../types';
import { dateToHyphenated, getTodaysDateAsUnderscoreString } from '../../utils';
import { fetchAllDailyFoods } from '../firebase/dailyFoods';
import { getGameFromCookie } from '../components/CookieManager';
import Button, { ButtonRound, ButtonSize } from '../components/Button';
import ThemeToggle from '../components/ThemeToggle';

type PastGame = {
	date: string;
	hyphenatedDate: string;
	items: FoodItem[];
	game: Game | null;
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December',
];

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

function parseYearMonth(hyphenatedDate: string): { year: number; month: number } | null {
	const match = hyphenatedDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
	if (!match) return null;
	return { year: Number(match[1]), month: Number(match[2]) - 1 };
}

function formatHyphenatedDate(year: number, monthIndex: number, day: number): string {
	return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export default function PastGamesPage() {
	const router = useRouter();
	const todayHyphenated = useMemo(() => dateToHyphenated(getTodaysDateAsUnderscoreString()), []);
	const initialMonth = useMemo(() => {
		const parsed = parseYearMonth(todayHyphenated);
		if (parsed) return parsed;
		const now = new Date();
		return { year: now.getFullYear(), month: now.getMonth() };
	}, [todayHyphenated]);

	const [pastGames, setPastGames] = useState<PastGame[]>([]);
	const [error, setError] = useState<string | null>(null);
	const [viewYear, setViewYear] = useState(initialMonth.year);
	const [viewMonth, setViewMonth] = useState(initialMonth.month);

	useEffect(() => {
		let cancelled = false;

		const fetchDates = async () => {
			try {
				setError(null);
				const entries = await fetchAllDailyFoods();
				if (cancelled) return;

				const games: PastGame[] = entries.map((entry) => ({
					date: entry.date,
					hyphenatedDate: dateToHyphenated(entry.date),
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

	const gamesByHyphenatedDate = useMemo(() => {
		const map = new Map<string, PastGame>();
		for (const pg of pastGames) {
			if (!map.has(pg.hyphenatedDate)) {
				map.set(pg.hyphenatedDate, pg);
			}
		}
		return map;
	}, [pastGames]);

	const calendarCells = useMemo(() => {
		const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
		const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

		const cells: Array<{ day: number | null; hyphenatedDate: string | null }> = [];
		for (let i = 0; i < firstWeekday; i += 1) {
			cells.push({ day: null, hyphenatedDate: null });
		}
		for (let day = 1; day <= daysInMonth; day += 1) {
			cells.push({ day, hyphenatedDate: formatHyphenatedDate(viewYear, viewMonth, day) });
		}
		while (cells.length % 7 !== 0) {
			cells.push({ day: null, hyphenatedDate: null });
		}
		return cells;
	}, [viewYear, viewMonth]);

	const handlePrevMonth = () => {
		if (viewMonth === 0) {
			setViewYear((y) => y - 1);
			setViewMonth(11);
		} else {
			setViewMonth((m) => m - 1);
		}
	};

	const handleNextMonth = () => {
		if (viewMonth === 11) {
			setViewYear((y) => y + 1);
			setViewMonth(0);
		} else {
			setViewMonth((m) => m + 1);
		}
	};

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
		<div className='flex min-h-screen w-full flex-col'>
			<header className='flex h-16 w-full items-center justify-between border-b border-[#E5E0D5] px-5 sm:px-10 dark:border-slate-800'>
				<Button onClick={navigateBack} size={ButtonSize.Small} round={ButtonRound.Full}>
					← Back
				</Button>
				<ThemeToggle />
			</header>

			<main className='mx-auto flex w-full max-w-5xl flex-1 flex-col items-center px-4 py-5 sm:px-6'>
				<h1 className='font-serif text-3xl font-bold tracking-tight text-[#182C1F] dark:text-slate-100 mb-4'>
					Past Games
				</h1>

				{error && (
					<div className='flex justify-center mb-6 w-full'>
						<p
							role='alert'
							className='max-w-xl text-center rounded-xl border border-rose-400/50 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950/60 dark:text-rose-200'
						>
							{error}
						</p>
					</div>
				)}

				<section className='w-full rounded-3xl border border-[#E5E0D5] bg-[#FFFDF9] p-4 sm:p-6 shadow-[0_20px_50px_rgba(30,58,40,0.06)] dark:border-slate-700/80 dark:bg-slate-800 dark:shadow-2xl'>
					{/* Month navigation */}
					<div className='flex items-center justify-between mb-4'>
						<button
							type='button'
							onClick={handlePrevMonth}
							aria-label='Previous month'
							className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#D8D2C5] bg-[#F6F4EE] text-[#1F2922] hover:bg-[#EFECE4] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer'
						>
							←
						</button>

						<h2 className='font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-[#182C1F] dark:text-slate-100'>
							{MONTH_NAMES[viewMonth]} {viewYear}
						</h2>

						<button
							type='button'
							onClick={handleNextMonth}
							aria-label='Next month'
							className='inline-flex h-10 w-10 items-center justify-center rounded-full border border-[#D8D2C5] bg-[#F6F4EE] text-[#1F2922] hover:bg-[#EFECE4] dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer'
						>
							→
						</button>
					</div>

					{/* Weekday headers */}
					<div className='grid grid-cols-7 gap-2 sm:gap-3 mb-2 sm:mb-3'>
						{WEEKDAYS.map((dayName) => (
							<div
								key={dayName}
								className='text-center text-xs font-semibold uppercase tracking-wider text-[#6B786F] dark:text-slate-400 py-1'
							>
								{dayName}
							</div>
						))}
					</div>

					{/* Calendar grid */}
					<div className='grid grid-cols-7 gap-2 sm:gap-2.5'>
						{calendarCells.map((cell, index) => {
							if (cell.day === null || cell.hyphenatedDate === null) {
								return (
									<div
										key={`empty-${index}`}
										className='h-16 sm:h-20 rounded-2xl bg-transparent'
										aria-hidden='true'
									/>
								);
							}

							const pastGame = gamesByHyphenatedDate.get(cell.hyphenatedDate);
							const isToday = cell.hyphenatedDate === todayHyphenated;

							if (pastGame) {
								const totalScore = pastGame.game
									? pastGame.game.scores.reduce((acc, curr) => acc + curr, 0)
									: null;
								const isCompleted = Boolean(pastGame.game?.gameCompleted);

								return (
									<button
										key={cell.hyphenatedDate}
										type='button'
										data-date={cell.hyphenatedDate}
										data-has-game='true'
										onClick={() => handleDateClick(pastGame.date)}
										className={`group relative flex h-16 sm:h-20 flex-col items-start justify-between rounded-2xl border p-2.5 sm:p-3 text-left transition-all cursor-pointer ${
											isCompleted
												? 'border-[#275338] bg-[#275338] text-[#FDFBF7] hover:bg-[#1E422C] dark:border-emerald-500 dark:bg-[#2F7A52] dark:text-white dark:hover:bg-[#256442]'
												: 'border-[#9DC0A8] bg-[#E9F2EC] text-[#182C1F] hover:border-[#275338] hover:bg-[#DCEBE1] dark:border-emerald-500/50 dark:bg-emerald-950/50 dark:text-slate-100 dark:hover:border-emerald-400 dark:hover:bg-emerald-950/80'
										} ${isToday ? 'ring-2 ring-[#275338]/40 dark:ring-emerald-400/50' : ''}`}
									>
										<span className='font-serif text-lg sm:text-xl font-bold tabular-nums leading-none'>
											{cell.day}
										</span>
										{totalScore !== null ? (
											<span
												className={`text-xs font-semibold tabular-nums ${
													isCompleted
														? 'text-[#E9F2EC] dark:text-emerald-100'
														: 'text-[#275338] dark:text-emerald-300'
												}`}
											>
												{totalScore}
											</span>
										) : (
											<span className='h-2 w-2 rounded-full bg-[#275338] dark:bg-emerald-400' />
										)}
									</button>
								);
							}

							return (
								<div
									key={cell.hyphenatedDate}
									data-date={cell.hyphenatedDate}
									data-has-game='false'
									title='No game'
									className={`group relative flex h-16 sm:h-20 flex-col items-start justify-between rounded-2xl border border-[#ECE7DC] bg-[#F6F4EE]/60 p-2.5 sm:p-3 text-[#849087] dark:border-slate-700/60 dark:bg-slate-900/40 dark:text-slate-500 ${
										isToday ? 'ring-2 ring-[#C8C1B2] dark:ring-slate-600' : ''
									}`}
								>
									<span className='font-serif text-lg sm:text-xl font-medium tabular-nums leading-none'>
										{cell.day}
									</span>
									<span className='pointer-events-none text-[11px] font-medium text-[#6B786F] dark:text-slate-400 opacity-0 transition-opacity duration-150 group-hover:opacity-100'>
										No game
									</span>
								</div>
							);
						})}
					</div>
				</section>
			</main>
		</div>
	);
}
