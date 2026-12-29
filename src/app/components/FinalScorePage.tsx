/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { FoodItem, PlayerStats } from '../types';
import Button, { ButtonColor, ButtonRound } from './Button';
import ScoreBubble from './ScoreBubble';
import StatsSummary from './StatsSummary';
import { formatShareSummary } from '../../stats';

interface FinalScorePageProps {
	score: number;
	scores: number[];
	questions: FoodItem[];
	gameDate: string;
	stats: PlayerStats | null;
	backCallback: () => void;
}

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

	return (
		<main className='flex w-full flex-col items-center justify-center p-24'>
			<h1 className='text-4xl font-bold mb-8'>Quiz Completed!</h1>
			<h2 className='text-2xl mb-6'>Your final score is: {Math.round(score)}</h2>
			<div className='flex w-full justify-center space-x-8 font-mono mb-8'>
				{scores.map((_, i) => {
					const question = questions[i];
					return (
						<div key={i} className='flex flex-col items-center mb-4'>
							{question?.imageUrl && (
								<img
									src={question.imageUrl}
									alt={question.name}
									className='w-32 h-32 object-cover rounded-lg mb-2'
								/>
							)}
							<ScoreBubble index={i} scores={scores} />
						</div>
					);
				})}
			</div>
			{stats && stats.gamesPlayed > 0 && (
				<StatsSummary stats={stats} className='w-full max-w-md mb-8' />
			)}
			<div className='flex items-center space-x-4'>
				<Button
					onClick={handleShare}
					color={copyState === 'copied' ? ButtonColor.Green : ButtonColor.Lime}
					round={ButtonRound.Large}
				>
					{shareLabel}
				</Button>
				<Button onClick={backCallback} round={ButtonRound.Large}>
					← Back
				</Button>
			</div>
		</main>
	);
}
