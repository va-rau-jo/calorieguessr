interface ScoreBubbleProps {
	scores: number[];
	index: number;
}

const getScoreColor = (score: number) => {
	const safeScore = Number.isFinite(score) ? Math.max(0, Math.min(1000, score)) : 0;
	if (safeScore >= 850) {
		return '#275338';
	}
	if (safeScore >= 600) {
		return '#4D7C5B';
	}
	if (safeScore >= 300) {
		return '#A16207';
	}
	return '#64748B';
};

export default function ScoreBubble({ scores, index }: ScoreBubbleProps) {
	const score = scores[index] ?? 0;
	const backgroundColor = getScoreColor(score);
	return (
		<span
			className='inline-block px-2 py-0.5 rounded-[1vw] min-w-12 text-center text-xs font-semibold tabular-nums text-white'
			style={{ backgroundColor }}
		>
			{score}
		</span>
	);
}
