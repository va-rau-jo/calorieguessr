/* eslint-disable @next/next/no-img-element */
import React, { useEffect, useState } from 'react';
import { useFirebase } from '../firebase/FirebaseProvider';
import { loadPlayerStats } from '../firebase/playerStats';
import { PlayerStats } from '../types';
import { deleteAllCookies } from './CookieManager';
import { useRouter } from 'next/navigation';
import Button, { ButtonColor, ButtonRound, ButtonSize } from './Button';
import StatsSummary from './StatsSummary';
import ThemeToggle from './ThemeToggle';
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
		<div className='flex min-h-screen w-full flex-col'>
			<header className='relative z-20 flex h-16 w-full items-center justify-end gap-2 border-b border-[#E5E0D5] px-5 sm:px-10 dark:border-slate-800'>
				<ThemeToggle />
				{user ? (
					<div className='flex items-center gap-2'>
						<Button
							onClick={signOut}
							color={ButtonColor.Secondary}
							size={ButtonSize.Small}
							round={ButtonRound.Full}
						>
							Sign Out
						</Button>
						{isAdmin && (
							<Button
								onClick={() => router.push('/admin')}
								color={ButtonColor.Secondary}
								size={ButtonSize.Small}
								round={ButtonRound.Full}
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
								round={ButtonRound.Full}
							>
								Clear Cookies
							</Button>
						)}
					</div>
				) : (
					<Button
						onClick={signIn}
						disabled={Boolean(configError)}
						title={configError ?? undefined}
						color={ButtonColor.Secondary}
						size={ButtonSize.Small}
						round={ButtonRound.Full}
					>
						Sign In
					</Button>
				)}
			</header>

			<div className='flex flex-1 items-center justify-center px-4 py-10'>
				<main className='select-none w-full max-w-xl rounded-3xl border border-[#E5E0D5] bg-[#FFFDF9] px-8 pt-12 pb-8 text-center shadow-[0_20px_50px_rgba(30,58,40,0.06)] dark:border-slate-700/80 dark:bg-slate-800 dark:shadow-2xl flex flex-col items-center space-y-7'>
					<div className='flex flex-col items-center space-y-4'>
						<img
							src={withBasePath('/title.svg')}
							alt='CalorieGuessr logo'
							className='brand-logo-svg w-64 sm:w-72 h-auto'
						/>
						<p className='text-base text-[#56645B] dark:text-slate-300 max-w-md leading-relaxed'>
							Guess calories of fast foods. Looks can be deceiving 👀
						</p>
					</div>

					{playerStats && playerStats.gamesPlayed > 0 && (
						<StatsSummary stats={playerStats} className='w-full max-w-md' />
					)}

					{configError && (
						<div
							role='alert'
							className='w-full max-w-md rounded-xl border border-rose-400/50 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950/60 dark:text-rose-200 select-text'
						>
							{configError}
						</div>
					)}

					<div className='flex w-full max-w-xs flex-col items-center gap-3 pt-1'>
						<Button
							onClick={startGameCallback}
							disabled={loading}
							color={ButtonColor.Lime}
							size={ButtonSize.ExtraLarge}
							round={ButtonRound.Full}
							additionalClassNames='w-full'
						>
							Play Daily Game
						</Button>
						<Button
							onClick={() => router.push('/past-games')}
							color={ButtonColor.Secondary}
							size={ButtonSize.Large}
							round={ButtonRound.Full}
							additionalClassNames='w-full'
						>
							Past Games
						</Button>
					</div>

					<footer className='w-full border-t border-[#ECE7DC] pt-5 text-center text-xs text-[#6B786F] dark:border-slate-700/80 dark:text-slate-400'>
						Game by{' '}
						<a
							className='font-semibold text-[#1E3A28] hover:underline dark:text-slate-200'
							href='https://github.com/va-rau-jo'
							target='_blank'
							rel='noreferrer'
						>
							Victor Araujo
						</a>
					</footer>
				</main>
			</div>
		</div>
	);
}
