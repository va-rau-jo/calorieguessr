/* eslint-disable @next/next/no-img-element */
'use client';

import { Suspense, useState, useEffect, useRef, useCallback } from 'react';
import ScoreDisplay from '../components/ScoreDisplay';
import { FoodItem, PlayerStats } from '../types';
import { getScoresFromCookie, setGameCookie } from '../components/CookieManager';
import { getTodaysDateAsUnderscoreString } from '../../utils';
import { fetchDailyFoodByDate } from '../firebase/dailyFoods';
import { saveCompletedGameStats } from '../firebase/playerStats';
import { useFirebase } from '../firebase/FirebaseProvider';
import { FinalScorePage } from '../components/FinalScorePage';
import Button, { ButtonColor, ButtonRound, ButtonSize } from '../components/Button';
import { useRouter, useSearchParams } from 'next/navigation';

const SCORE_ANIMATION_DURATION_MS = 1000;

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
	const [scores, setScores] = useState<number[]>([]);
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
			const savedScores = getScoresFromCookie(resolvedDate);
			if (savedScores) {
				const clampedScores = savedScores.slice(0, items.length);
				setScore(clampedScores.reduce((sum: number, val: number) => sum + val, 0));
				setScores(clampedScores);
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
		};

		const initializeGame = async () => {
			setLoading(true);
			setError(null);
			setShowAnswer(false);
			setPointsGained(null);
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
		setScores(newScores);
		const gameCompleted = currentQuestionIndex === questions.length - 1;
		setGameCookie(newScores, gameDateString, gameCompleted);

		// Initialize points (display starting value) and kick off animation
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
				questions={questions}
				gameDate={gameDateString}
				stats={playerStats}
				backCallback={navigateBack}
			/>
		);
	}

	if (error) {
		return (
			<main className='flex w-full flex-col items-center justify-center p-24'>
				<p role='alert' className='text-red-400 max-w-xl text-center mb-4'>
					{error}
				</p>
				<Button onClick={navigateBack} size={ButtonSize.Large} round={ButtonRound.Large}>
					← Back
				</Button>
			</main>
		);
	}

	if ((!gameStarted && !showFinalScore) || loading || !questions[currentQuestionIndex]) {
		return (
			<main className='flex w-full flex-col items-center justify-center p-24'>Loading...</main>
		);
	}

	const currentQuestion = questions[currentQuestionIndex];
	const nextButtonOpacity = pointsGained === null ? 1 : 0;

	return (
		<main className='flex w-full flex-col items-center space-y-4 px-24'>
			{/* Top: Score & Question Number */}
			<div className='flex z-10 max-w-5xl w-full items-center justify-center'>
				<div className='text-2xl fixed right-4 flex justify-center pb-6 pt-8'>
					<ScoreDisplay score={score ?? 0} pointsGained={pointsGained} scores={scores} />
				</div>
				<div className='text-2xl fixed left-8 flex justify-center pb-6 pt-8'>
					<Button onClick={navigateBack} round={ButtonRound.Large}>
						← Back
					</Button>
				</div>
				<div className='text-3xl font-bold flex justify-center pb-6 pt-8'>
					Question {currentQuestionIndex + 1} / {questions.length}
				</div>
			</div>

			{/* Main: Question & Image */}
			<div className='relative flex flex-1 flex-col items-center w-full'>
				<h2 className='text-2xl font-semibold mb-4'>{currentQuestion.name}</h2>
				<div className='flex flex-1 relative xs:h-50 sm:h-100 md:h-70 w-1/2 justify-center'>
					{currentQuestion.imageUrl && (
						<img
							className='border-4 border-gray-400 rounded-lg object-contain'
							src={currentQuestion.imageUrl}
							alt={currentQuestion.name}
						/>
					)}
				</div>
			</div>

			{/* Bottom: Input / Controls */}
			<div className='mb-4 flex justify-center w-full'>
				<div className='flex flex-col items-center text-xl'>
					{!showAnswer ? (
						<>
							<input
								type='number'
								value={userGuess}
								onChange={(e) => setUserGuess(e.target.value)}
								className='px-4 py-2 mb-4 border rounded [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none'
								placeholder='Enter your guess'
							/>
							<Button
								onClick={handleGuess}
								color={ButtonColor.Blue}
								size={ButtonSize.Large}
								round={ButtonRound.Large}
							>
								Guess
							</Button>
						</>
					) : (
						<>
							<div className='font-mono'>
								<p>Your Answer: {userGuess}</p>
							</div>
							<div className='font-mono mb-4'>
								<p>Correct Answer: {currentQuestion.calories}</p>
							</div>
							<Button
								onClick={nextQuestion}
								style={{ opacity: nextButtonOpacity }}
								disabled={nextButtonOpacity === 0}
								color={ButtonColor.Green}
								size={ButtonSize.Large}
								round={ButtonRound.Large}
							>
								Next
							</Button>
						</>
					)}
				</div>
			</div>
		</main>
	);
}

export default function PlayPage() {
	return (
		<Suspense
			fallback={
				<main className='flex w-full flex-col items-center justify-center p-24'>Loading...</main>
			}
		>
			<PlayPageContent />
		</Suspense>
	);
}
