'use client';

import React from 'react';
import { PlayerStats } from '../types';

interface StatsSummaryProps {
	stats: PlayerStats;
	className?: string;
}

export default function StatsSummary({ stats, className = '' }: StatsSummaryProps) {
	const items = [
		{ label: 'Streak', value: `${stats.currentStreak}d` },
		{ label: 'Best', value: `${stats.bestStreak}d` },
		{ label: 'Accuracy', value: `${stats.averageAccuracy}%` },
		{ label: 'Played', value: String(stats.gamesPlayed) },
	];

	return (
		<section
			aria-label='Personal stats'
			className={`grid grid-cols-4 gap-4 rounded-2xl border border-slate-700/80 bg-slate-900/60 px-6 py-4 text-center ${className}`}
		>
			{items.map((item) => (
				<div key={item.label} className='flex flex-col items-center'>
					<span className='text-2xl font-bold font-mono text-white'>{item.value}</span>
					<span className='text-xs uppercase tracking-wider text-slate-400'>{item.label}</span>
				</div>
			))}
		</section>
	);
}
