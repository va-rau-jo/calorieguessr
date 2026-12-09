'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
	onAuthStateChanged,
	getAuth,
	User,
	signOut as firebaseSignOut,
	signInWithPopup,
	GoogleAuthProvider,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { firebaseConfig } from './config';

interface FirebaseContextType {
	auth: ReturnType<typeof getAuth> | null;
	db: ReturnType<typeof getFirestore> | null;
	firebaseConfig: typeof firebaseConfig;
	// Google Sign In Fields
	isLoading: boolean;
	user: User | null;
	signIn: () => Promise<void>;
	signOut: () => Promise<void>;
}

const googleProvider = new GoogleAuthProvider();
const FirebaseContext = createContext<FirebaseContextType | null>(null);

export function useFirebase() {
	const context = useContext(FirebaseContext);
	if (context === null) {
		throw new Error('useFirebase must be used within a FirebaseProvider');
	}
	return context;
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
	// Google Sign In
	const [user, setUser] = useState<User | null>(null);
	// Firebase Setup
	const [db, setDb] = useState<ReturnType<typeof getFirestore> | null>(null);
	const [auth, setAuth] = useState<ReturnType<typeof getAuth> | null>(null);
	const [isLoading, setIsLoading] = useState(true);

	const signIn = async () => {
		if (!auth) {
			console.error('Firebase Auth not initialized.');
			return;
		}

		try {
			const userCredential = await signInWithPopup(auth, googleProvider);
			setUser(userCredential.user);
		} catch (error: unknown) {
			if (error instanceof Error) {
				console.error('Error signing up:', error.message);
			}
		}
	};

	const signOut = async () => {
		if (!auth) {
			return;
		}
		await firebaseSignOut(auth);
	};

	// Firebase Initialization and Auth State Management
	useEffect(() => {
		try {
			const appInstance: FirebaseApp =
				getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

			setDb(getFirestore(appInstance));
			const firebaseAuth = getAuth(appInstance);
			setAuth(firebaseAuth);

			const unsubscribe = onAuthStateChanged(firebaseAuth, (authUser) => {
				setUser(authUser);
				setIsLoading(false);
			});

			return () => unsubscribe();
		} catch (error) {
			console.error('Failed to initialize Firebase or authentication:', error);
			setIsLoading(false);
		}
	}, []);

	const contextValue: FirebaseContextType = {
		db,
		auth,
		firebaseConfig,
		isLoading,
		user,
		signIn,
		signOut,
	};

	return <FirebaseContext.Provider value={contextValue}>{children}</FirebaseContext.Provider>;
}
