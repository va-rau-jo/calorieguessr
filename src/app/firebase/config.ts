import { initializeApp, getApps, getApp } from 'firebase/app';
import { getFirestore } from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { findMissingEnvVars, formatMissingFirebaseConfigError } from '../../envValidation.js';

const requiredFirebaseEnv = {
	NEXT_PUBLIC_FIREBASE_API_KEY: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
	NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
	NEXT_PUBLIC_FIREBASE_PROJECT_ID: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
	NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
	NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	NEXT_PUBLIC_FIREBASE_APP_ID: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

export const isE2EMockMode = process.env.NEXT_PUBLIC_E2E_MOCK === 'true';
export const missingFirebaseEnvVars: string[] = findMissingEnvVars(requiredFirebaseEnv);
export const isFirebaseConfigured = missingFirebaseEnvVars.length === 0;

export function getFirebaseConfigError(): string | null {
	if (isE2EMockMode || isFirebaseConfigured) {
		return null;
	}
	return formatMissingFirebaseConfigError(missingFirebaseEnvVars, {
		isProduction: process.env.NODE_ENV === 'production',
	});
}

export const firebaseConfig = {
	apiKey: requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_API_KEY || 'demo-api-key',
	authDomain: requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || 'demo-project.firebaseapp.com',
	projectId: requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_PROJECT_ID || 'demo-project',
	storageBucket:
		requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || 'demo-project.firebasestorage.app',
	messagingSenderId: requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
	appId: requiredFirebaseEnv.NEXT_PUBLIC_FIREBASE_APP_ID || '1:000000000000:web:0000000000000000000000',
	measurementId: process.env.NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID || 'G-0000000000',
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
