import { COOKIE_NAME_SCORE } from '../constants';
import { Game } from '../types';

// Function to set a cookie
function _setCookie(name: string, value: string, days: number) {
	if (typeof document === 'undefined') {
		return;
	}
	let expires = '';
	if (days) {
		const date = new Date();
		date.setTime(date.getTime() + days * 24 * 60 * 60 * 1000);
		expires = '; expires=' + date.toUTCString();
	}
	document.cookie = name + '=' + encodeURIComponent(value || '') + expires + '; path=/';
}

// Function to get a cookie
function _getCookie(name: string): string | null {
	if (typeof document === 'undefined') {
		return null;
	}
	const nameEQ = name + '=';
	const ca = document.cookie.split(';');
	for (let i = 0; i < ca.length; i++) {
		let c = ca[i];
		while (c.charAt(0) === ' ') c = c.substring(1, c.length);
		if (c.indexOf(nameEQ) === 0) {
			const rawValue = c.substring(nameEQ.length, c.length);
			try {
				return decodeURIComponent(rawValue);
			} catch {
				return rawValue;
			}
		}
	}
	return null;
}

/**
 * Prints all accessible cookies to the console as key/value pairs.
 * Note: Will not show HttpOnly cookies.
 */
export function printAllCookies(): void {
	if (typeof document === 'undefined') {
		return;
	}
	const cookieString: string = document.cookie;

	if (!cookieString) {
		console.log('No cookies found for the current page/path.');
		return;
	}
	const cookies: string[] = cookieString.split(';');

	cookies.forEach((cookie) => {
		const trimmedCookie = cookie.trim();
		const eqPos = trimmedCookie.indexOf('=');
		const name = eqPos > -1 ? trimmedCookie.substring(0, eqPos) : trimmedCookie;
		const value = eqPos > -1 ? trimmedCookie.substring(eqPos + 1) : '';
		console.log(`Cookie Name: ${name.trim()} | Value: ${value ? value.trim() : ''}`);
	});
}

/**
 * Deletes all non-HttpOnly cookies accessible on the current path and domain.
 * NOTE: This function may not delete cookies set with a specific sub-path or domain.
 */
export function deleteAllCookies(): void {
	if (typeof document === 'undefined') {
		return;
	}
	const cookies = document.cookie.split(';');

	for (let i = 0; i < cookies.length; i++) {
		const cookie = cookies[i].trim();
		const eqPos = cookie.indexOf('=');
		const name = eqPos > -1 ? cookie.substring(0, eqPos) : cookie;
		if (name) {
			document.cookie = `${name}=; Max-Age=0; path=/;`;
		}
	}
}

/**
 * Sets a cookie with the game data for the given date string.
 * @param scores - The array of scores to be stored in the cookie.
 * @param dateString - The date string in the format 'YYYY_MM_DD'.
 * @param gameCompleted - Whether the game has been completed.
 */
export function setGameCookie(
	scores: number[],
	dateString: string,
	gameCompleted: boolean,
	guesses?: number[]
) {
	const cookieValue = JSON.stringify({
		scores: scores,
		...(Array.isArray(guesses) ? { guesses } : {}),
		date: dateString,
		gameCompleted: gameCompleted,
	});
	const cookieName = COOKIE_NAME_SCORE + '_' + dateString;
	_setCookie(cookieName, cookieValue, 1);
}

/**
 * Retrieves the game data for the given date string from the cookie.
 * @param underscoreDate - The date string in the format 'YYYY_MM_DD'.
 * @returns The game data if the cookie exists and is valid for the given date, otherwise null.
 */
export function getGameFromCookie(underscoreDate: string): Game | null {
	const cookieName = COOKIE_NAME_SCORE + '_' + underscoreDate;
	const cookieValue = _getCookie(cookieName);
	if (!cookieValue) {
		return null;
	}
	try {
		const parsed = JSON.parse(cookieValue) as Partial<Game>;
		if (
			!parsed ||
			typeof parsed !== 'object' ||
			!Array.isArray(parsed.scores) ||
			!parsed.scores.every((s) => typeof s === 'number' && Number.isFinite(s))
		) {
			return null;
		}
		const validGuesses =
			Array.isArray(parsed.guesses) &&
			parsed.guesses.every((g) => typeof g === 'number' && Number.isFinite(g))
				? parsed.guesses
				: undefined;
		return {
			scores: parsed.scores,
			...(validGuesses ? { guesses: validGuesses } : {}),
			gameCompleted: Boolean(parsed.gameCompleted),
		};
	} catch {
		return null;
	}
}

/**
 * Retrieves the scores for the given date string from the cookie.
 * @param underscoreDate - The date string in the format 'YYYY_MM_DD'.
 * @returns The array of scores if the cookie exists for the given date, otherwise null.
 */
export function getScoresFromCookie(underscoreDate: string): number[] | null {
	const game = getGameFromCookie(underscoreDate);
	if (game) {
		return game.scores;
	}
	return null;
}
