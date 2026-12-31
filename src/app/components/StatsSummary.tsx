'use client';

import React from 'react';
import { PlayerStats } from '../types';

interface StatsSummaryProps {
	stats: PlayerStats;
	className?: string;
}

export default function StatsSummary({ stats, className = '' }: StatsSummaryProps) {
	const streakUnit = stats.currentStreak === 1 ? 'day' : 'days';
	const items = [
		{ label: 'Streak', value: `${stats.currentStreak} ${streakUnit}` },
		{ label: 'Accuracy', value: `${stats.averageAccuracy}%` },
		{ label: 'Played', value: String(stats.gamesPlayed) },
	];

	return (
		<section
			aria-label='Personal stats'
			className={`grid grid-cols-3 gap-3 rounded-2xl border border-[#E5E0D5] bg-[#F6F4EE]/80 px-5 py-4 text-center dark:border-slate-700/80 dark:bg-slate-900/60 ${className}`}
		>
			{items.map((item) => (
				<div key={item.label} className='flex flex-col items-center'>
					<span className='font-serif text-2xl font-bold tabular-nums text-[#1E3A28] dark:text-slate-100'>
						{item.value}
					</span>
					<span className='mt-0.5 text-[11px] font-medium uppercase tracking-wider text-[#6B786F] dark:text-slate-400'>
						{item.label}
					</span>
				</div>
			))}
		</section>
	);
}
