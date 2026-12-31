/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FoodItem, PlayerStats } from '../types';
import Button, { ButtonColor, ButtonRound, ButtonSize } from './Button';
import ScoreBubble from './ScoreBubble';
import StatsSummary from './StatsSummary';
import ThemeToggle from './ThemeToggle';
import { formatShareSummary } from '../../stats';
import { dateToHyphenated } from '../../utils';

interface FinalScorePageProps {
	score: number;
	scores: number[];
	guesses?: number[];
	questions: FoodItem[];
	gameDate: string;
	stats: PlayerStats | null;
	backCallback: () => void;
}

const DAILY_VALUE_KCAL = 2000;

async function copyTextToClipboard(text: string): Promise<boolean> {
	if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			// Fall through to legacy textarea copy
		}
	}

	if (typeof document === 'undefined') {
		return false;
	}

	const textarea = document.createElement('textarea');
	textarea.value = text;
	textarea.setAttribute('readonly', '');
	textarea.style.position = 'fixed';
	textarea.style.opacity = '0';
	document.body.appendChild(textarea);
	textarea.select();

	let copied = false;
	try {
		copied = document.execCommand('copy');
	} catch {
		copied = false;
	} finally {
		document.body.removeChild(textarea);
	}
	return copied;
}

export function FinalScorePage({
	score,
	scores,
	guesses = [],
	questions,
	gameDate,
	stats,
	backCallback,
}: FinalScorePageProps) {
	const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');
	const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

	useEffect(() => {
		return () => {
			if (resetTimerRef.current !== null) {
				clearTimeout(resetTimerRef.current);
			}
		};
	}, []);

	const handleShare = async () => {
		const summary = formatShareSummary({ date: gameDate, scores });
		const copied = await copyTextToClipboard(summary);

		if (resetTimerRef.current !== null) {
			clearTimeout(resetTimerRef.current);
		}
		setCopyState(copied ? 'copied' : 'failed');
		resetTimerRef.current = setTimeout(() => {
			setCopyState('idle');
			resetTimerRef.current = null;
		}, 2000);
	};

	const shareLabel =
		copyState === 'copied' ? 'Copied!' : copyState === 'failed' ? 'Copy Failed' : 'Share Result';

	const totalKcal = questions.reduce(
		(sum, item) => sum + (typeof item?.calories === 'number' ? item.calories : 0),
		0
	);
	const dvPercent = Math.round((totalKcal / DAILY_VALUE_KCAL) * 100);
	const barWidthPercent = Math.min(100, Math.max(0, dvPercent));

	return (
		<div className='flex min-h-screen w-full flex-col'>
			<header className='flex h-16 w-full items-center justify-between border-b border-[#E5E0D5] px-5 sm:px-10 dark:border-slate-800'>
				<span className='font-serif text-lg font-bold tracking-tight text-[#1E3A28] dark:text-slate-100'>
					CalorieGuessr
				</span>
				<div className='flex items-center gap-3'>
					{gameDate && (
						<span className='text-xs font-medium text-[#6B786F] dark:text-slate-400 tabular-nums'>
							{dateToHyphenated(gameDate)}
						</span>
					)}
					<ThemeToggle />
				</div>
			</header>

			<main className='flex flex-1 flex-col items-center justify-center px-4 py-8'>
				<section className='w-full max-w-4xl rounded-3xl border border-[#E5E0D5] bg-[#FFFDF9] p-6 sm:p-10 shadow-[0_20px_50px_rgba(30,58,40,0.06)] dark:border-slate-700/80 dark:bg-slate-800 dark:shadow-2xl'>
					<div className='flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-[#ECE7DC] pb-6 mb-7 dark:border-slate-700/80'>
						<div>
							<h1 className='font-serif text-3xl sm:text-4xl font-bold tracking-tight text-[#182C1F] dark:text-slate-100'>
								Quiz Completed!
							</h1>
							<h2 className='mt-1.5 text-lg text-[#56645B] dark:text-slate-300 tabular-nums'>
								Your final score is:{' '}
								<span className='font-serif font-bold text-[#1E3A28] dark:text-emerald-300'>
									{Math.round(score)}
								</span>
							</h2>
						</div>
					</div>

					<div className='grid grid-cols-2 sm:grid-cols-5 gap-3.5 mb-7'>
						{scores.map((_, i) => {
							const question = questions[i];
							const playerGuess = guesses[i];
							return (
								<div
									key={i}
									className='flex flex-col overflow-hidden rounded-2xl border border-[#E8E3D8] bg-[#F6F4EE] dark:border-slate-700 dark:bg-slate-900/70'
								>
									{question?.imageUrl && (
										<img
											src={question.imageUrl}
											alt={question.name}
											className='h-24 w-full object-cover'
										/>
									)}
									<div className='flex flex-1 flex-col items-center justify-between gap-2 p-2.5 text-center'>
										<p className='line-clamp-2 text-xs font-medium text-[#1F2922] dark:text-slate-200'>
											{question?.name}
										</p>
										<div className='w-full space-y-0.5 text-[11px] tabular-nums'>
											{typeof playerGuess === 'number' && (
												<div className='flex items-center justify-between px-1 text-[#6B786F] dark:text-slate-400'>
													<span>Guess</span>
													<span className='font-medium text-[#1F2922] dark:text-slate-200'>
														{playerGuess}
													</span>
												</div>
											)}
											{typeof question?.calories === 'number' && (
												<div className='flex items-center justify-between px-1 text-[#6B786F] dark:text-slate-400'>
													<span>Actual</span>
													<span className='font-semibold text-[#1E3A28] dark:text-emerald-300'>
														{question.calories}
													</span>
												</div>
											)}
										</div>
										<ScoreBubble index={i} scores={scores} />
										{question?.sourceUrl && (
											<a
												href={question.sourceUrl}
												target='_blank'
												rel='noopener noreferrer'
												className='text-[11px] font-medium text-[#52735D] hover:underline dark:text-emerald-400'
											>
												{question.sourceUrl.includes('usda.gov')
													? 'USDA ↗'
													: question.sourceUrl.includes('fatsecret.com')
														? 'FatSecret ↗'
														: 'Source ↗'}
											</a>
										)}
									</div>
								</div>
							);
						})}
					</div>

					{totalKcal > 0 && (
						<div className='mb-7'>
							<div className='mb-1.5 flex items-center justify-between text-xs text-[#56645B] dark:text-slate-300 tabular-nums'>
								<span>Today&apos;s {questions.length} foods</span>
								<span>
									<strong>{totalKcal.toLocaleString()} kcal</strong> · {dvPercent}% of 2,000
								</span>
							</div>
							<div className='h-2.5 w-full overflow-hidden rounded-full bg-[#EAE5D9] dark:bg-slate-700'>
								<div
									className='h-full rounded-full bg-gradient-to-r from-[#4D8B63] to-[#275338] dark:from-emerald-500 dark:to-emerald-400 transition-all'
									style={{ width: `${barWidthPercent}%` }}
								/>
							</div>
						</div>
					)}

					{stats && stats.gamesPlayed > 0 && (
						<StatsSummary stats={stats} className='w-full max-w-md mx-auto mb-7' />
					)}

					<div className='flex items-center justify-center gap-3'>
						<Button
							onClick={handleShare}
							color={copyState === 'copied' ? ButtonColor.Green : ButtonColor.Lime}
							size={ButtonSize.Large}
							round={ButtonRound.Full}
						>
							{shareLabel}
						</Button>
						<Button onClick={backCallback} size={ButtonSize.Large} round={ButtonRound.Full}>
							← Back
						</Button>
					</div>
				</section>
			</main>
		</div>
	);
}
