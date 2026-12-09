/* eslint-disable @next/next/no-img-element */
import React from 'react';
import { FoodItem } from '../types';
import Button, { ButtonRound } from './Button';
import ScoreBubble from './ScoreBubble';

interface FinalScorePageProps {
	score: number;
	scores: number[];
	questions: FoodItem[];
	backCallback: () => void;
}

export class FinalScorePage extends React.Component<FinalScorePageProps> {
	render() {
		const { score, scores, questions, backCallback } = this.props;

		return (
			<main className='flex w-full flex-col items-center justify-center p-24'>
				<h1 className='text-4xl font-bold mb-8'>Quiz Completed!</h1>
				<h2 className='text-2xl mb-4'>Your final score is: {Math.round(score)}</h2>
				<div className='flex w-full justify-center space-x-8 font-mono'>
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
				<Button onClick={backCallback} round={ButtonRound.Large}>
					← Back
				</Button>
			</main>
		);
	}
}
