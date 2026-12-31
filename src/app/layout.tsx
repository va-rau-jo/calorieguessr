import type { Metadata } from 'next';
import { Fraunces, Inter } from 'next/font/google';
import './globals.css';
import { FirebaseProvider } from './firebase/FirebaseProvider';

const inter = Inter({
	subsets: ['latin'],
	display: 'swap',
	variable: '--font-inter',
});

const fraunces = Fraunces({
	subsets: ['latin'],
	display: 'swap',
	variable: '--font-fraunces',
});

export const metadata: Metadata = {
	title: 'CalorieGuessr',
	description: 'Guess calories of fast foods. Looks can be deceiving!',
};

const THEME_INIT_SCRIPT = `
(function() {
  try {
    var stored = localStorage.getItem('calorieguessr-theme');
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    if (stored === 'dark' || (!stored && prefersDark)) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  } catch (e) {}
})();
`;

export default function RootLayout({
	children,
}: Readonly<{
	children: React.ReactNode;
}>) {
	return (
		<html lang='en' suppressHydrationWarning>
			<head>
				<script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
			</head>
			<body className={`${inter.variable} ${fraunces.variable} font-sans antialiased`}>
				<FirebaseProvider>
					<div className='flex w-full min-h-screen bg-[#F6F4EE] text-[#182C1F] dark:bg-slate-900 dark:text-slate-100 transition-colors'>
						{children}
					</div>
				</FirebaseProvider>
			</body>
		</html>
	);
}
