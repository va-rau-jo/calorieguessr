/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useState } from 'react';
import { useFirebase } from '../firebase/FirebaseProvider';
import { loadPlayerStats } from '../firebase/playerStats';
import { PlayerStats } from '../types';
import { deleteAllCookies } from './CookieManager';
import { useRouter } from 'next/navigation';
import Button, { ButtonColor, ButtonRound, ButtonSize } from './Button';
import MovingBackground from './MovingBackground';
import StatsSummary from './StatsSummary';
import { withBasePath } from '../../utils';

interface HomePageProps {
	loading: boolean;
	startGameCallback: () => void;
}

export default function HomePage({ loading, startGameCallback }: HomePageProps) {
	const { user, db, isLoading: authLoading, signIn, signOut, configError } = useFirebase();
	const router = useRouter();
	const [playerStats, setPlayerStats] = useState<PlayerStats | null>(null);

	useEffect(() => {
		if (authLoading) {
			return;
		}
		let cancelled = false;
		loadPlayerStats(user, db).then(({ stats }) => {
			if (!cancelled) {
				setPlayerStats(stats);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [authLoading, user, db]);

	const isAdmin = user?.email === 'victor@lunenetworks.com';

	return (
		<div className='flex w-full items-center justify-center p-4 font-inter'>
			<MovingBackground />

			{user ? (
				<div className='flex absolute top-4 right-4 z-20 space-x-2'>
					<Button
						onClick={signOut}
						color={ButtonColor.Secondary}
						size={ButtonSize.Large}
						round={ButtonRound.Large}
					>
						Sign Out
					</Button>
					{isAdmin && (
						<Button
							onClick={() => router.push('/admin')}
							color={ButtonColor.Secondary}
							size={ButtonSize.Small}
							round={ButtonRound.Large}
						>
							Admin
						</Button>
					)}
					{isAdmin && (
						<Button
							onClick={() => {
								deleteAllCookies();
								window.location.reload();
							}}
							color={ButtonColor.Secondary}
							size={ButtonSize.Small}
							round={ButtonRound.Large}
						>
							Clear Cookies
						</Button>
					)}
				</div>
			) : (
				<div className='flex absolute top-4 right-4 z-20'>
					<Button
						onClick={signIn}
						disabled={Boolean(configError)}
						title={configError ?? undefined}
						color={ButtonColor.Secondary}
						size={ButtonSize.Small}
						round={ButtonRound.Large}
					>
						Sign In
					</Button>
				</div>
			)}

			{/* Main container for the landing page content */}
			<main className='select-none z-10 absolute w-full max-w-2xl bg-slate-800 pt-8 pb-16 rounded-3xl shadow-2xl flex flex-col items-center text-center space-y-8'>
				<div className='flex flex-col items-center space-y-4'>
					<img src={withBasePath('/title.svg')} alt='CalorieGuessr logo' />
					<p className='text-lg text-slate-300 max-w-lg leading-relaxed'>
						Guess calories of fast foods. Looks can be deceiving 👀
					</p>
				</div>
				{playerStats && playerStats.gamesPlayed > 0 && (
					<StatsSummary stats={playerStats} className='w-3/4' />
				)}
				{configError && (
					<div
						role='alert'
						className='max-w-lg mx-4 rounded-lg border border-red-400/50 bg-red-950/60 px-4 py-3 text-sm text-red-200 select-text'
					>
						{configError}
					</div>
				)}
				{/* Buttons container */}
				<div className='w-full flex flex-col justify-center items-center space-y-4'>
					<div className='flex w-3/4 justify-center items-center'>
						<Button
							onClick={startGameCallback}
							disabled={loading}
							color={ButtonColor.Lime}
							size={ButtonSize.ExtraLarge}
							round={ButtonRound.Large}
						>
							Play Daily Game
						</Button>
					</div>
					<div className='flex w-full justify-center items-center space-x-4'>
						<Button
							onClick={() => router.push('/past-games')}
							color={ButtonColor.Secondary}
							size={ButtonSize.Large}
							round={ButtonRound.Large}
						>
							Past Games
						</Button>
					</div>
				</div>
				<footer className='text-white absolute bottom-4 text-center text-sm'>
					Game by{' '}
					<a className='font-bold' href='https://github.com/va-rau-jo'>
						Victor Araujo
					</a>
				</footer>
			</main>
		</div>
	);
}
