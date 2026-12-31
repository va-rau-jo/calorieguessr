export interface FoodItem {
	name: string;
	calories: number | null;
	imageUrl?: string;
	sourceUrl?: string;
}

export const mapFirebaseFoodItem = (item: {
	name: string;
	calories: number;
	imageUrl: string;
	sourceUrl?: string;
}): FoodItem => {
	return {
		name: item.name,
		calories: item.calories,
		imageUrl: item.imageUrl,
		...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
	};
};

export interface DailyFood {
	date: string;
	items: FoodItem[];
	// Whether the daily food has been updated. Existing daily foods that are not
	// updated don't get saved to Firebase.
	hasBeenUpdated: boolean;
}

export interface Game {
	scores: number[];
	guesses?: number[];
	gameCompleted: boolean;
}

export interface CompletedGameRecord {
	date: string;
	scores: number[];
	totalScore: number;
	maxScore: number;
	accuracy: number;
	completedAt: string;
}

export interface PlayerStats {
	gamesPlayed: number;
	currentStreak: number;
	bestStreak: number;
	averageAccuracy: number;
	averageScore: number;
	bestScore: number;
	lastPlayedDate: string | null;
	gamesByDate: Record<string, CompletedGameRecord>;
}
