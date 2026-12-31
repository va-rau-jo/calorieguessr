import { collection, doc, getDoc, getDocs, orderBy, query } from 'firebase/firestore';
import { db, getFirebaseConfigError, isE2EMockMode } from './config';
import { FoodItem, mapFirebaseFoodItem } from '../types';
import { dateToUnderscore, getTodaysDateAsUnderscoreString, withBasePath } from '../../utils';

export interface DailyFoodLookupResult {
	items: FoodItem[];
	resolvedDate: string;
}

export interface DailyFoodEntry {
	date: string;
	items: FoodItem[];
}

const E2E_MOCK_FOODS_TODAY: FoodItem[] = [
	{ name: 'Classic Cheeseburger', calories: 520, imageUrl: withBasePath('/burger.png') },
	{ name: 'Pepperoni Pizza Slice', calories: 300, imageUrl: withBasePath('/pizza.png') },
	{ name: 'Chocolate Layer Cake', calories: 450, imageUrl: withBasePath('/cake.png') },
	{ name: 'Garden Caesar Salad', calories: 220, imageUrl: withBasePath('/salad.png') },
	{ name: 'Crispy Beef Taco', calories: 380, imageUrl: withBasePath('/taco.png') },
];

const E2E_MOCK_PAST_DATE = '2025_12_02';
const E2E_MOCK_FOODS_PAST: FoodItem[] = [
	{ name: 'Grilled Chicken Breast', calories: 520, imageUrl: withBasePath('/chicken_breast.png') },
	{ name: 'Berry Fruit Bowl', calories: 300, imageUrl: withBasePath('/fruit_bowl.png') },
	{ name: 'Vanilla Milkshake', calories: 450, imageUrl: withBasePath('/milkshake.png') },
	{ name: 'Tonkotsu Ramen Bowl', calories: 220, imageUrl: withBasePath('/ramen.png') },
	{ name: 'Street Style Taco', calories: 380, imageUrl: withBasePath('/taco.png') },
];

function getDateCandidates(dateString: string): string[] {
	const normalized = dateToUnderscore(dateString);
	const candidates = [normalized];

	if (/^\d{4}_\d{1,2}_\d{1,2}$/.test(normalized)) {
		const [year, month, day] = normalized.split('_');
		const padded = `${year}_${month.padStart(2, '0')}_${day.padStart(2, '0')}`;
		const unpadded = `${year}_${parseInt(month, 10)}_${parseInt(day, 10)}`;
		if (!candidates.includes(padded)) {
			candidates.push(padded);
		}
		if (!candidates.includes(unpadded)) {
			candidates.push(unpadded);
		}
	}

	return candidates;
}

function getMockDailyFoodsMap(): Map<string, FoodItem[]> {
	const today = getTodaysDateAsUnderscoreString();
	return new Map<string, FoodItem[]>([
		[today, E2E_MOCK_FOODS_TODAY],
		[E2E_MOCK_PAST_DATE, E2E_MOCK_FOODS_PAST],
	]);
}

export async function fetchDailyFoodByDate(
	dateString: string
): Promise<DailyFoodLookupResult | null> {
	const candidates = getDateCandidates(dateString);

	if (isE2EMockMode) {
		const mockMap = getMockDailyFoodsMap();
		for (const candidate of candidates) {
			const items = mockMap.get(candidate);
			if (items) {
				return { items: items.map((item) => ({ ...item })), resolvedDate: candidate };
			}
		}
		return null;
	}

	const configError = getFirebaseConfigError();
	if (configError) {
		throw new Error(configError);
	}

	for (const candidate of candidates) {
		const docRef = doc(db, 'dailyFoods', candidate);
		const docSnap = await getDoc(docRef);
		if (docSnap.exists()) {
			const data = docSnap.data();
			const rawFoods = Array.isArray(data?.foods) ? data.foods : [];
			const items = rawFoods.map(
				(item: { name?: string; calories?: number; imageUrl?: string; sourceUrl?: string }) =>
					mapFirebaseFoodItem({
						name: item?.name ?? '',
						calories: typeof item?.calories === 'number' ? item.calories : 0,
						imageUrl: item?.imageUrl ?? '',
						sourceUrl: typeof item?.sourceUrl === 'string' ? item.sourceUrl : undefined,
					})
			);
			return { items, resolvedDate: docSnap.id };
		}
	}

	return null;
}

export async function fetchAllDailyFoods(): Promise<DailyFoodEntry[]> {
	if (isE2EMockMode) {
		const mockMap = getMockDailyFoodsMap();
		return Array.from(mockMap.entries())
			.map(([date, items]) => ({
				date,
				items: items.map((item) => ({ ...item })),
			}))
			.sort((a, b) => b.date.localeCompare(a.date));
	}

	const configError = getFirebaseConfigError();
	if (configError) {
		throw new Error(configError);
	}

	const dailyFoodsRef = collection(db, 'dailyFoods');
	const q = query(dailyFoodsRef, orderBy('__name__', 'desc'));
	const querySnapshot = await getDocs(q);

	const entries: DailyFoodEntry[] = [];
	querySnapshot.forEach((docSnap) => {
		const data = docSnap.data();
		const rawFoods = Array.isArray(data?.foods) ? data.foods : [];
		entries.push({
			date: docSnap.id,
			items: rawFoods.map(
				(item: { name?: string; calories?: number; imageUrl?: string; sourceUrl?: string }) =>
					mapFirebaseFoodItem({
						name: item?.name ?? '',
						calories: typeof item?.calories === 'number' ? item.calories : 0,
						imageUrl: item?.imageUrl ?? '',
						sourceUrl: typeof item?.sourceUrl === 'string' ? item.sourceUrl : undefined,
					})
			),
		});
	});

	return entries;
}
