import React from 'react';
import ScoreBubble from './ScoreBubble';

interface ScoreDisplayProps {
	score: number;
	pointsGained?: number | null;
	scores: number[];
}

const ScoreDisplay: React.FC<ScoreDisplayProps> = ({ score, scores }) => {
	const shouldDisplayScores = scores.length > 0;

	return (
		<div className='flex flex-col items-end'>
			<span className='rounded-full border border-[#E5E0D5] bg-[#FFFDF9] px-3.5 py-1.5 text-sm font-semibold tabular-nums text-[#1E3A28] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'>
				Score: {Math.round(score)}
			</span>
			{shouldDisplayScores ? (
				<div className='mt-1.5 flex justify-end gap-1'>
					{scores.map((_, index) => (
						<ScoreBubble key={index} index={index} scores={scores} />
					))}
				</div>
			) : null}
		</div>
	);
};

export default ScoreDisplay;
