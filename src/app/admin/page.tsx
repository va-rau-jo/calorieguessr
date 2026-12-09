'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { db } from '../firebase/config';
import { collection, getDocs, setDoc, doc, getDoc, Firestore } from 'firebase/firestore';
import { useFirebase } from '../firebase/FirebaseProvider';
import { DailyFood, FoodItem, mapFirebaseFoodItem } from '../types';
import Button from '../components/Button';
import {
	dateToUnderscore,
	getTodaysDateAsUnderscoreString,
	parseCaloriesFromJson,
} from '../../utils';
import DailyFoodRowItem from '../components/DaillyFoodRowItem';

const ADMIN_EMAIL = 'victor@lunenetworks.com';

const createEmptyItems = (): FoodItem[] =>
	Array.from({ length: 10 }, () => ({ name: '', calories: null, imageUrl: '' }));

const padItemsToIndex = (items: FoodItem[], index: number): FoodItem[] => {
	const padded = [...items];
	while (padded.length <= index) {
		padded.push({ name: '', calories: null, imageUrl: '' });
	}
	return padded;
};

const toSafeFoodItemDocId = (foodName: string): string =>
	foodName.trim().toLowerCase().replace(/\//g, '-');

export default function AdminPage() {
	const router = useRouter();
	const [dailyFoods, setDailyFoods] = useState<DailyFood[]>([]);
	const [saveError, setSaveError] = useState<string | null>(null);
	const [newFood, setNewFood] = useState<DailyFood>({
		date: getTodaysDateAsUnderscoreString(),
		items: createEmptyItems(),
		hasBeenUpdated: true,
	});
	const { user, isLoading } = useFirebase();

	const fetchDailyFoods = useCallback(async () => {
		if (!user || user.email !== ADMIN_EMAIL) return;
		const dailyFoodsRef = collection(db, 'dailyFoods');
		const querySnapshot = await getDocs(dailyFoodsRef);
		const foods: DailyFood[] = [];
		querySnapshot.forEach((docSnap) => {
			const rawFoods = Array.isArray(docSnap.data()?.foods) ? docSnap.data().foods : [];
			foods.push({
				date: docSnap.id,
				items: rawFoods.map((item: { name?: string; calories?: number; imageUrl?: string }) =>
					mapFirebaseFoodItem({
						name: item?.name ?? '',
						calories: typeof item?.calories === 'number' ? item.calories : 0,
						imageUrl: item?.imageUrl ?? '',
					})
				),
				hasBeenUpdated: false,
			});
		});
		setDailyFoods(foods.sort((a, b) => b.date.localeCompare(a.date)));
	}, [user]);

	useEffect(() => {
		if (isLoading) return;
		if (!user || user.email !== ADMIN_EMAIL) {
			router.replace('/');
			return;
		}

		fetchDailyFoods();
	}, [fetchDailyFoods, isLoading, router, user]);

	if (isLoading || !user || user.email !== ADMIN_EMAIL) {
		return null;
	}

	const handleNewItemChange = (_date: string, index: number, name: string) => {
		setNewFood((prev) => {
			const items = padItemsToIndex(prev.items, index);
			items[index] = { ...items[index], name };
			return { ...prev, items };
		});
	};

	const handleExistingItemChange = (date: string, index: number, name: string) => {
		const formattedDate = dateToUnderscore(date);
		setDailyFoods((prev) =>
			prev.map((food) => {
				if (food.date !== formattedDate) return food;
				const items = padItemsToIndex(food.items, index);
				items[index] = { ...items[index], name };
				return {
					...food,
					hasBeenUpdated: true,
					items,
				};
			})
		);
	};

	const queryFoodsByName = async (firestoreDb: Firestore, foodName: string) => {
		const safeDocId = toSafeFoodItemDocId(foodName);
		if (!safeDocId) return null;
		const foodDocRef = doc(firestoreDb, 'foodItems', safeDocId);

		try {
			const docSnap = await getDoc(foodDocRef);

			if (docSnap.exists()) {
				return docSnap.data();
			} else {
				console.log(`No food item found with the name: ${foodName}`);
				return null;
			}
		} catch (error) {
			console.error('Error retrieving food item:', error);
			return null;
		}
	};

	const fetchCalories = async (itemName: string): Promise<number | null> => {
		const caloriesRes = await fetch(
			`http://localhost:3001/api/food/calories?query=${encodeURIComponent(itemName)}`
		);
		let calories = null;
		if (caloriesRes.ok) {
			const data = await caloriesRes.json();
			calories = parseCaloriesFromJson(data);
		}
		return calories;
	};

	const fetchImage = async (itemName: string): Promise<string> => {
		const imageRes = await fetch(
			`http://localhost:3001/api/food/image?query=${encodeURIComponent(itemName)}`
		);
		if (imageRes.ok) {
			const data = await imageRes.json();
			return data.imageUrl || '';
		}
		return '';
	};

	const handleNewFetchData = async (_date: string, index: number) => {
		const item = newFood.items[index];
		if (!item?.name.trim()) return;

		try {
			const existingFoodItem = await queryFoodsByName(db, item.name);

			if (existingFoodItem) {
				setNewFood((prev) => {
					const items = padItemsToIndex(prev.items, index);
					items[index] = {
						...items[index],
						calories: existingFoodItem.calories ?? null,
						imageUrl: existingFoodItem.imageUrl ?? '',
					};
					return { ...prev, items };
				});
				return;
			}

			const [calories, imageUrl] = await Promise.all([
				fetchCalories(item.name),
				fetchImage(item.name),
			]);

			if (calories === null) {
				console.log('Failed to fetch calories for item:', item.name);
				return;
			}

			setNewFood((prev) => {
				const items = padItemsToIndex(prev.items, index);
				items[index] = { ...items[index], calories, imageUrl };
				return { ...prev, items };
			});
		} catch (error) {
			console.error('Error fetching data:', error);
		}
	};

	const handleExistingFetchData = async (date: string, index: number) => {
		const formattedDate = dateToUnderscore(date);
		const foods = dailyFoods.find((f) => f.date === formattedDate);

		if (!foods) {
			console.log('No foods found for date:', formattedDate);
			return;
		}

		const item = foods.items[index];
		if (!item?.name.trim()) return;

		try {
			const existingFoodItem = await queryFoodsByName(db, item.name);

			if (existingFoodItem) {
				setDailyFoods((prev) =>
					prev.map((food) => {
						if (food.date !== formattedDate) return food;
						const items = padItemsToIndex(food.items, index);
						items[index] = {
							...items[index],
							calories: existingFoodItem.calories ?? null,
							imageUrl: existingFoodItem.imageUrl ?? '',
						};
						return {
							...food,
							hasBeenUpdated: true,
							items,
						};
					})
				);
				return;
			}

			const [calories, imageUrl] = await Promise.all([
				fetchCalories(item.name),
				fetchImage(item.name),
			]);

			if (calories === null) {
				console.log('Failed to fetch calories for item:', item.name);
				return;
			}

			setDailyFoods((prev) =>
				prev.map((food) => {
					if (food.date !== formattedDate) return food;
					const items = padItemsToIndex(food.items, index);
					items[index] = { ...items[index], calories, imageUrl };
					return {
						...food,
						hasBeenUpdated: true,
						items,
					};
				})
			);
		} catch (error) {
			console.error('Error fetching data:', error);
		}
	};

	const handleNewSave = async () => {
		const normalizedDate = dateToUnderscore(newFood.date);
		if (!normalizedDate || !/^\d{4}_\d{1,2}_\d{1,2}$/.test(normalizedDate)) {
			setSaveError('Please select a valid date before saving.');
			return;
		}
		setSaveError(null);

		const validItems = newFood.items.filter(
			(item) =>
				item.name.trim() !== '' && item.calories !== null && item.calories !== undefined
		);

		const firebaseData = {
			foods: validItems.map((item) => ({
				name: item.name.trim(),
				calories: item.calories,
				imageUrl: item.imageUrl ?? '',
			})),
		};

		for (const item of validItems) {
			const safeDocId = toSafeFoodItemDocId(item.name);
			if (!safeDocId) continue;
			const foodDocRef = doc(db, 'foodItems', safeDocId);
			await setDoc(foodDocRef, {
				name: item.name.trim(),
				calories: item.calories,
				imageUrl: item.imageUrl ?? '',
			});
			console.log(`Food item ${item.name} saved successfully`);
		}

		const docRef = doc(db, 'dailyFoods', normalizedDate);
		await setDoc(docRef, firebaseData);
		console.log(`Daily food ${normalizedDate} saved successfully`);
		await fetchDailyFoods();
	};

	const handleExistingSave = async () => {
		const updatedFoods = dailyFoods.filter((f) => f.hasBeenUpdated);
		for (const dailyFood of updatedFoods) {
			const normalizedDate = dateToUnderscore(dailyFood.date);
			if (!normalizedDate || !/^\d{4}_\d{1,2}_\d{1,2}$/.test(normalizedDate)) {
				setSaveError('Cannot save a daily food entry with an invalid date.');
				return;
			}
		}
		setSaveError(null);

		for (const dailyFood of updatedFoods) {
			const normalizedDate = dateToUnderscore(dailyFood.date);
			const validItems = dailyFood.items.filter(
				(item) =>
					item.name.trim() !== '' && item.calories !== null && item.calories !== undefined
			);
			const firebaseData = {
				foods: validItems.map((item) => ({
					name: item.name.trim(),
					calories: item.calories,
					imageUrl: item.imageUrl ?? '',
				})),
			};

			// Save individual food items to foodItems collection
			for (const item of validItems) {
				const safeDocId = toSafeFoodItemDocId(item.name);
				if (!safeDocId) continue;
				const foodDocRef = doc(db, 'foodItems', safeDocId);
				await setDoc(foodDocRef, {
					name: item.name.trim(),
					calories: item.calories,
					imageUrl: item.imageUrl ?? '',
				});
				console.log(`Food item ${item.name} saved successfully`);
			}

			// Save daily foods data
			const docRef = doc(db, 'dailyFoods', normalizedDate);
			await setDoc(docRef, firebaseData);
			console.log(`Daily food ${normalizedDate} saved successfully`);
		}

		setDailyFoods((prev) => prev.map((food) => ({ ...food, hasBeenUpdated: false })));
		await fetchDailyFoods();
	};

	return (
		<div className='w-full p-6'>
			<h2 className='text-2xl font-bold mb-6'>Admin Dashboard</h2>
			<Button onClick={() => router.push('/')}>Back to Home</Button>
			{saveError && <p className='text-red-400 mt-4 mb-2'>{saveError}</p>}

			{/* Add New Food Form */}
			<DailyFoodRowItem
				newFood={newFood}
				setNewFood={setNewFood}
				handleSave={handleNewSave}
				handleItemChange={handleNewItemChange}
				handleFetchData={handleNewFetchData}
			/>

			{/* Existing Daily Foods */}
			<div className='grid gap-6'>
				{dailyFoods.map(({ date, items }) => {
					const placeholders = Array.from({ length: Math.max(0, 10 - items.length) }, () => ({
						name: '',
						calories: null,
						imageUrl: '',
					}));
					const displayItems = [...items, ...placeholders];
					return (
						<DailyFoodRowItem
							key={date}
							date={date}
							items={displayItems}
							handleItemChange={handleExistingItemChange}
							handleFetchData={handleExistingFetchData}
							handleSave={handleExistingSave}
						/>
					);
				})}
			</div>
		</div>
	);
}
