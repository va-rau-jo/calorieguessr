/* eslint-disable @next/next/no-img-element */
'use client';

import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import ScoreDisplay from '../components/ScoreDisplay';
import { FoodItem, PlayerStats } from '../types';
import { getGameFromCookie, setGameCookie } from '../components/CookieManager';
import { getTodaysDateAsUnderscoreString } from '../../utils';
import { fetchDailyFoodByDate } from '../firebase/dailyFoods';
import { saveCompletedGameStats } from '../firebase/playerStats';
import { useFirebase } from '../firebase/FirebaseProvider';
import { FinalScorePage } from '../components/FinalScorePage';
import Button, { ButtonColor, ButtonRound, ButtonSize } from '../components/Button';
import ThemeToggle from '../components/ThemeToggle';
import { useRouter, useSearchParams } from 'next/navigation';

const SCORE_ANIMATION_DURATION_MS = 1000;
const SLIDER_MAX_KCAL = 1200;
const DAILY_VALUE_KCAL = 2000;

function PlayPageContent() {
	const router = useRouter();
	const searchParams = useSearchParams();
	const { user, db, isLoading: authLoading } = useFirebase();

	const [gameStarted, setGameStarted] = useState(false);
	const [questions, setQuestions] = useState<FoodItem[]>([]);
	const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
	const [userGuess, setUserGuess] = useState('');
	const [score, setScore] = useState<number | null>(null);
	const [showAnswer, setShowAnswer] = useState(false);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [pointsGained, setPointsGained] = useState<number | null>(null);
	const [lastRoundPoints, setLastRoundPoints] = useState<number | null>(null);
	const [scores, setScores] = useState<number[]>([]);
	const [guesses, setGuesses] = useState<number[]>([]);
	const [showFinalScore, setShowFinalScore] = useState(false);
	const [gameDateString, setGameDateString] = useState('');
	const [playerStats, setPlayerStats] = useState<PlayerStats | null>(null);

	// Animation and timer refs
	const animFrameRef = useRef<number | null>(null);
	const animStartRef = useRef<number | null>(null);
	const animInitialPointsRef = useRef<number>(0);
	const animStartScoreRef = useRef<number>(0);
	const startPointsAnimationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
	const endPointsAnimationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	const clearAllTimers = useCallback(() => {
		if (animFrameRef.current !== null) {
			cancelAnimationFrame(animFrameRef.current);
			animFrameRef.current = null;
		}
		if (startPointsAnimationTimeoutRef.current !== null) {
			clearTimeout(startPointsAnimationTimeoutRef.current);
			startPointsAnimationTimeoutRef.current = null;
		}
		if (endPointsAnimationTimeoutRef.current !== null) {
			clearTimeout(endPointsAnimationTimeoutRef.current);
			endPointsAnimationTimeoutRef.current = null;
		}
	}, []);

	const navigateBack = useCallback(() => {
		if (typeof window !== 'undefined' && window.history.length > 1) {
			router.back();
		} else {
			router.push('/');
		}
	}, [router]);

	// Initialize game data on mount or when searchParams change
	useEffect(() => {
		let cancelled = false;
		clearAllTimers();

		const startGame = (resolvedDate: string, items: FoodItem[]) => {
			const savedGame = getGameFromCookie(resolvedDate);
			if (savedGame) {
				const clampedScores = savedGame.scores.slice(0, items.length);
				const clampedGuesses = Array.isArray(savedGame.guesses)
					? savedGame.guesses.slice(0, items.length)
					: [];
				setScore(clampedScores.reduce((sum: number, val: number) => sum + val, 0));
				setScores(clampedScores);
				setGuesses(clampedGuesses);
				if (clampedScores.length >= items.length) {
					setShowFinalScore(true);
					setGameStarted(false);
					return;
				}
				setCurrentQuestionIndex(clampedScores.length);
				setGameStarted(true);
				setShowFinalScore(false);
				return;
			}
			// No cookie, start a new game.
			setGameStarted(true);
			setShowFinalScore(false);
			setCurrentQuestionIndex(0);
			setScore(0);
			setScores([]);
			setGuesses([]);
		};

		const initializeGame = async () => {
			setLoading(true);
			setError(null);
			setShowAnswer(false);
			setPointsGained(null);
			setLastRoundPoints(null);
			setUserGuess('');

			try {
				const requestedDate = searchParams.get('date') || getTodaysDateAsUnderscoreString();
				const result = await fetchDailyFoodByDate(requestedDate);
				if (cancelled) return;

				if (!result || result.items.length === 0) {
					setError('No questions available for this date');
					return;
				}

				setGameDateString(result.resolvedDate);
				setQuestions(result.items);
				startGame(result.resolvedDate, result.items);
			} catch (err) {
				if (cancelled) return;
				setError(err instanceof Error ? err.message : 'Failed to load questions');
				console.error(err);
			} finally {
				if (!cancelled) {
					setLoading(false);
				}
			}
		};

		initializeGame();

		return () => {
			cancelled = true;
		};
	}, [searchParams, clearAllTimers]);

	// Preload all round images so transitions between questions are instantaneous
	useEffect(() => {
		if (typeof window === 'undefined' || questions.length === 0) return;
		questions.forEach((item) => {
			if (item.imageUrl) {
				const img = new window.Image();
				img.src = item.imageUrl;
			}
		});
	}, [questions]);

	// Clean up animation frames and timeouts on unmount
	useEffect(() => {
		return () => {
			clearAllTimers();
		};
	}, [clearAllTimers]);

	// Persist and sync completed game stats once all rounds are finished
	useEffect(() => {
		if (
			authLoading ||
			!gameDateString ||
			questions.length === 0 ||
			scores.length < questions.length
		) {
			return;
		}
		let cancelled = false;

		saveCompletedGameStats(user, db, gameDateString, scores).then(({ stats }) => {
			if (!cancelled) {
				setPlayerStats(stats);
			}
		});

		return () => {
			cancelled = true;
		};
	}, [authLoading, user, db, gameDateString, scores, questions.length]);

	// Start the points/score animation (1000ms linear)
	const startPointsAnimation = (initialPoints: number, baselineScore: number) => {
		if (initialPoints <= 0) {
			setPointsGained(null);
			return;
		}

		if (animFrameRef.current !== null) {
			cancelAnimationFrame(animFrameRef.current);
			animFrameRef.current = null;
		}

		animInitialPointsRef.current = initialPoints;
		animStartScoreRef.current = baselineScore;
		animStartRef.current = null;

		const tick = (now: number) => {
			if (animStartRef.current === null) animStartRef.current = now;
			const elapsed = now - animStartRef.current;
			const t = Math.min(elapsed / SCORE_ANIMATION_DURATION_MS, 1);

			const remaining = Math.round(animInitialPointsRef.current * (1 - t));
			const gained = animInitialPointsRef.current - remaining;

			setPointsGained(remaining);
			setScore(animStartScoreRef.current + gained);

			if (t < 1) {
				animFrameRef.current = requestAnimationFrame(tick);
			} else {
				setScore(animStartScoreRef.current + animInitialPointsRef.current);
				animFrameRef.current = null;
				endPointsAnimationTimeoutRef.current = setTimeout(() => {
					setPointsGained(null);
					endPointsAnimationTimeoutRef.current = null;
				}, 1000);
			}
		};

		animFrameRef.current = requestAnimationFrame(tick);
	};

	// Handle the user's guess
	const handleGuess = () => {
		if (showAnswer || !userGuess.trim()) {
			return;
		}
		const parsed = Number(userGuess.trim());
		if (!Number.isFinite(parsed) || parsed < 0) {
			return;
		}
		const guess = Math.round(parsed);

		const currentQuestion = questions[currentQuestionIndex];
		if (
			!currentQuestion ||
			currentQuestion.calories === null ||
			currentQuestion.calories === undefined
		) {
			return;
		}

		const actual = currentQuestion.calories;
		const points = Math.max(0, 1000 - Math.abs(actual - guess));
		const baselineScore = score ?? 0;

		clearAllTimers();
		setShowAnswer(true);

		const newScores = [...scores, points];
		const newGuesses = [...guesses, guess];
		setScores(newScores);
		setGuesses(newGuesses);
		const gameCompleted = currentQuestionIndex === questions.length - 1;
		setGameCookie(newScores, gameDateString, gameCompleted, newGuesses);

		// Initialize points (display starting value) and kick off animation
		setLastRoundPoints(points);
		setPointsGained(points);
		startPointsAnimationTimeoutRef.current = setTimeout(() => {
			startPointsAnimationTimeoutRef.current = null;
			startPointsAnimation(points, baselineScore);
		}, 1000);
	};

	const nextQuestion = () => {
		clearAllTimers();

		setShowAnswer(false);
		setUserGuess('');
		setScore(scores.reduce((sum, val) => sum + val, 0));
		setPointsGained(null);
		setLastRoundPoints(null);

		if (currentQuestionIndex < questions.length - 1) {
			setCurrentQuestionIndex(currentQuestionIndex + 1);
		} else {
			setShowFinalScore(true);
			setGameStarted(false);
		}
	};

	if (!loading && showFinalScore) {
		return (
			<FinalScorePage
				score={score ?? 0}
				scores={scores}
				guesses={guesses}
				questions={questions}
				gameDate={gameDateString}
				stats={playerStats}
				backCallback={navigateBack}
			/>
		);
	}

	if (error) {
		return (
			<main className='flex min-h-screen w-full flex-col items-center justify-center px-6'>
				<p role='alert' className='text-rose-600 dark:text-rose-400 max-w-xl text-center mb-5'>
					{error}
				</p>
				<Button onClick={navigateBack} size={ButtonSize.Large} round={ButtonRound.Full}>
					← Back
				</Button>
			</main>
		);
	}

	if ((!gameStarted && !showFinalScore) || loading || !questions[currentQuestionIndex]) {
		return (
			<main className='flex min-h-screen w-full flex-col items-center justify-center text-[#6B786F] dark:text-slate-400'>
				Loading...
			</main>
		);
	}

	const currentQuestion = questions[currentQuestionIndex];
	const nextButtonOpacity = pointsGained === null ? 1 : 0;
	const numericGuess = Number(userGuess);
	const hasNumericGuess = userGuess.trim() !== '' && Number.isFinite(numericGuess) && numericGuess >= 0;
	const sliderValue = hasNumericGuess ? Math.min(SLIDER_MAX_KCAL, Math.round(numericGuess)) : 0;
	const dvPercent = hasNumericGuess ? Math.round((numericGuess / DAILY_VALUE_KCAL) * 100) : null;

	return (
		<main className='flex min-h-screen w-full flex-col'>
			{/* Top bar */}
			<header className='grid grid-cols-3 items-center border-b border-[#E5E0D5] px-5 py-3.5 sm:px-10 dark:border-slate-800'>
				<div className='flex items-center justify-start'>
					<Button onClick={navigateBack} size={ButtonSize.Small} round={ButtonRound.Full}>
						← Back
					</Button>
				</div>

				<div className='flex flex-col items-center gap-1.5'>
					<div className='flex items-center gap-1.5' aria-hidden='true'>
						{questions.map((_, idx) => (
							<span
								key={idx}
								className={`h-1.5 w-6 sm:w-8 rounded-full transition-colors ${
									idx <= currentQuestionIndex
										? 'bg-[#275338] dark:bg-emerald-400'
										: 'bg-[#E3DDD1] dark:bg-slate-700'
								}`}
							/>
						))}
					</div>
					<span className='text-xs font-medium text-[#6B786F] dark:text-slate-400 tabular-nums'>
						Question {currentQuestionIndex + 1} / {questions.length}
					</span>
				</div>

				<div className='flex items-center justify-end gap-2.5'>
					<ScoreDisplay score={score ?? 0} pointsGained={pointsGained} scores={scores} />
					<ThemeToggle />
				</div>
			</header>

			{/* Centered Botanical Editorial Card */}
			<div className='flex flex-1 items-center justify-center px-4 py-6 sm:py-8'>
				<section className='w-full max-w-2xl rounded-3xl border border-[#E5E0D5] bg-[#FFFDF9] p-6 sm:p-8 shadow-[0_20px_50px_rgba(30,58,40,0.06)] dark:border-slate-700/80 dark:bg-slate-800 dark:shadow-2xl flex flex-col items-center'>
					<h2 className='font-serif text-2xl sm:text-3xl font-semibold tracking-tight text-center text-[#182C1F] dark:text-slate-100 mb-5'>
						{currentQuestion.name}
					</h2>

					<div className='w-full overflow-hidden rounded-2xl bg-[#EFECE4] dark:bg-slate-900 mb-6 aspect-[16/10] max-h-80 flex items-center justify-center'>
						{currentQuestion.imageUrl && (
							<img
								className='h-full w-full object-cover'
								src={currentQuestion.imageUrl}
								alt={currentQuestion.name}
							/>
						)}
					</div>

					{/* Input / Reveal Controls */}
					<div className='w-full max-w-md flex flex-col items-center'>
						{!showAnswer ? (
							<form
								onSubmit={(e) => {
									e.preventDefault();
									handleGuess();
								}}
								className='w-full flex flex-col items-center gap-4'
							>
								<div className='flex items-baseline justify-center gap-2'>
									<input
										type='number'
										min={0}
										value={userGuess}
										onChange={(e) => setUserGuess(e.target.value)}
										className='w-44 border-b-2 border-[#275338] dark:border-emerald-400 bg-transparent px-2 py-1 text-center font-serif text-4xl font-bold tabular-nums text-[#182C1F] dark:text-slate-100 placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:text-[#849087] dark:placeholder:text-slate-500 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
										placeholder='Enter your guess'
									/>
									<span className='text-sm font-medium text-[#6B786F] dark:text-slate-400'>
										kcal
									</span>
									{dvPercent !== null && (
										<span className='text-xs font-medium text-[#52735D] dark:text-emerald-400 tabular-nums'>
											{dvPercent}% DV
										</span>
									)}
								</div>

								<div className='w-full pt-1'>
									<input
										type='range'
										min={0}
										max={SLIDER_MAX_KCAL}
										step={10}
										value={sliderValue}
										aria-label='Calorie estimate slider'
										onChange={(e) => setUserGuess(e.target.value)}
										className='botanical-slider w-full'
									/>
									<div className='mt-1.5 flex justify-between text-xs text-[#849087] dark:text-slate-500 tabular-nums'>
										<span>0</span>
										<span>600</span>
										<span>1,200</span>
									</div>
								</div>

								<Button
									type='submit'
									color={ButtonColor.Blue}
									size={ButtonSize.Large}
									round={ButtonRound.Full}
									additionalClassNames='w-56 mt-1'
								>
									Guess
								</Button>
							</form>
						) : (
							<div className='w-full flex flex-col items-center gap-4'>
								<div className='flex flex-col items-center justify-center py-1'>
									<div className='flex items-baseline gap-3'>
										<span className='font-serif text-4xl font-bold tabular-nums text-[#182C1F] dark:text-slate-100'>
											{Math.round(score ?? 0).toLocaleString()}
										</span>
										{pointsGained !== null ? (
											<span
												className={`font-mono text-xl font-bold tabular-nums transition-opacity duration-300 ${
													pointsGained === 0
														? 'text-[#6B786F] dark:text-slate-400'
														: 'text-[#275338] dark:text-emerald-400'
												}`}
											>
												+{Math.round(pointsGained)}
											</span>
										) : lastRoundPoints !== null ? (
											<span
												className={`font-mono text-sm font-semibold tabular-nums ${
													lastRoundPoints === 0
														? 'text-[#6B786F] dark:text-slate-400'
														: 'text-[#275338] dark:text-emerald-400'
												}`}
											>
												+{lastRoundPoints} pts
											</span>
										) : null}
									</div>
								</div>

								<div className='grid w-full grid-cols-2 gap-3 rounded-2xl border border-[#E5E0D5] bg-[#F6F4EE]/80 p-4 text-center dark:border-slate-700 dark:bg-slate-900/60'>
									<div className='font-mono text-sm text-[#56645B] dark:text-slate-300'>
										<p>Your Answer: {userGuess}</p>
									</div>
									<div className='font-mono text-sm font-semibold text-[#1E3A28] dark:text-emerald-300'>
										<p>Correct Answer: {currentQuestion.calories}</p>
									</div>
								</div>
								{currentQuestion.sourceUrl && (
									<a
										href={currentQuestion.sourceUrl}
										target='_blank'
										rel='noopener noreferrer'
										className='text-xs font-medium text-[#52735D] hover:underline dark:text-emerald-400'
									>
										{currentQuestion.sourceUrl.includes('usda.gov')
											? 'USDA ↗'
											: currentQuestion.sourceUrl.includes('fatsecret.com')
												? 'FatSecret ↗'
												: 'Source ↗'}
									</a>
								)}
								<Button
									onClick={nextQuestion}
									style={{ opacity: nextButtonOpacity }}
									disabled={nextButtonOpacity === 0}
									color={ButtonColor.Green}
									size={ButtonSize.Large}
									round={ButtonRound.Full}
									additionalClassNames='w-56'
								>
									Next
								</Button>
							</div>
						)}
					</div>
				</section>
			</div>
		</main>
	);
}

export default function PlayPage() {
	return (
		<Suspense
			fallback={
				<main className='flex min-h-screen w-full flex-col items-center justify-center text-[#6B786F] dark:text-slate-400'>
					Loading...
				</main>
			}
		>
			<PlayPageContent />
		</Suspense>
	);
}
