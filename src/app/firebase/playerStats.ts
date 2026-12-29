import { doc, Firestore, getDoc, setDoc } from 'firebase/firestore';
import { User } from 'firebase/auth';
import { LOCAL_STORAGE_STATS_KEY } from '../constants';
import { CompletedGameRecord, PlayerStats } from '../types';
import { getFirebaseConfigError, isE2EMockMode } from './config';
import {
	computePlayerStats,
	mergeGamesByDate,
	recordCompletedGame,
	sanitizeGamesByDate,
} from '../../stats';

export type StatsStorageSource = 'firestore' | 'local';

export interface PlayerStatsResult {
	stats: PlayerStats;
	source: StatsStorageSource;
}

const USER_STATS_COLLECTION = 'userStats';

function readLocalGamesByDate(): Record<string, CompletedGameRecord> {
	if (typeof window === 'undefined' || !window.localStorage) {
		return {};
	}
	try {
		const raw = window.localStorage.getItem(LOCAL_STORAGE_STATS_KEY);
		if (!raw) {
			return {};
		}
		const parsed = JSON.parse(raw) as { gamesByDate?: unknown } | null;
		return sanitizeGamesByDate(parsed?.gamesByDate) as Record<string, CompletedGameRecord>;
	} catch {
		return {};
	}
}

function writeLocalStats(stats: PlayerStats): void {
	if (typeof window === 'undefined' || !window.localStorage) {
		return;
	}
	try {
		window.localStorage.setItem(
			LOCAL_STORAGE_STATS_KEY,
			JSON.stringify({
				gamesPlayed: stats.gamesPlayed,
				currentStreak: stats.currentStreak,
				bestStreak: stats.bestStreak,
				averageAccuracy: stats.averageAccuracy,
				averageScore: stats.averageScore,
				bestScore: stats.bestScore,
				lastPlayedDate: stats.lastPlayedDate,
				gamesByDate: stats.gamesByDate,
			})
		);
	} catch {
		// Ignore storage quota or private-mode errors
	}
}

function buildFirestorePayload(stats: PlayerStats) {
	return {
		gamesPlayed: stats.gamesPlayed,
		currentStreak: stats.currentStreak,
		bestStreak: stats.bestStreak,
		averageAccuracy: stats.averageAccuracy,
		averageScore: stats.averageScore,
		bestScore: stats.bestScore,
		lastPlayedDate: stats.lastPlayedDate,
		gamesByDate: stats.gamesByDate,
		updatedAt: new Date().toISOString(),
	};
}

function hasLocalDifferences(
	localGames: Record<string, CompletedGameRecord>,
	remoteGames: Record<string, CompletedGameRecord>
): boolean {
	for (const [date, localRecord] of Object.entries(localGames)) {
		const remoteRecord = remoteGames[date];
		if (!remoteRecord || localRecord.totalScore > remoteRecord.totalScore) {
			return true;
		}
	}
	return false;
}

function canUseFirestore(user: User | null, db: Firestore | null): boolean {
	return Boolean(user && db && !isE2EMockMode && !getFirebaseConfigError());
}

export async function loadPlayerStats(
	user: User | null,
	db: Firestore | null
): Promise<PlayerStatsResult> {
	const localGames = readLocalGamesByDate();

	if (!canUseFirestore(user, db) || !user || !db) {
		return {
			stats: computePlayerStats(localGames) as PlayerStats,
			source: 'local',
		};
	}

	try {
		const docRef = doc(db, USER_STATS_COLLECTION, user.uid);
		const snap = await getDoc(docRef);
		const remoteGames = (
			snap.exists() ? sanitizeGamesByDate(snap.data()?.gamesByDate) : {}
		) as Record<string, CompletedGameRecord>;

		const mergedGames = mergeGamesByDate(remoteGames, localGames) as Record<
			string,
			CompletedGameRecord
		>;
		const stats = computePlayerStats(mergedGames) as PlayerStats;

		writeLocalStats(stats);

		if (hasLocalDifferences(localGames, remoteGames)) {
			await setDoc(docRef, buildFirestorePayload(stats), { merge: true });
		}

		return { stats, source: 'firestore' };
	} catch (error) {
		console.warn('Failed to load player stats from Firestore, falling back to localStorage:', error);
		return {
			stats: computePlayerStats(localGames) as PlayerStats,
			source: 'local',
		};
	}
}

export async function saveCompletedGameStats(
	user: User | null,
	db: Firestore | null,
	dateString: string,
	scores: number[]
): Promise<PlayerStatsResult> {
	const localGames = readLocalGamesByDate();
	const localStats = recordCompletedGame(localGames, dateString, scores) as PlayerStats;
	writeLocalStats(localStats);

	if (!canUseFirestore(user, db) || !user || !db) {
		return { stats: localStats, source: 'local' };
	}

	try {
		const docRef = doc(db, USER_STATS_COLLECTION, user.uid);
		const snap = await getDoc(docRef);
		const remoteGames = (
			snap.exists() ? sanitizeGamesByDate(snap.data()?.gamesByDate) : {}
		) as Record<string, CompletedGameRecord>;

		const mergedGames = mergeGamesByDate(remoteGames, localStats.gamesByDate) as Record<
			string,
			CompletedGameRecord
		>;
		const stats = computePlayerStats(mergedGames) as PlayerStats;

		await setDoc(docRef, buildFirestorePayload(stats), { merge: true });
		writeLocalStats(stats);

		return { stats, source: 'firestore' };
	} catch (error) {
		console.warn('Failed to save player stats to Firestore, keeping localStorage copy:', error);
		return { stats: localStats, source: 'local' };
	}
}
