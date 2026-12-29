import type { NextConfig } from 'next';

const isGitHubPages = process.env.GITHUB_PAGES === 'true';
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

const remotePatterns = [
	{
		protocol: 'https' as const,
		hostname: '**',
	},
	{
		protocol: 'http' as const,
		hostname: '**',
	},
];

const nextConfig: NextConfig = isGitHubPages
	? {
			output: 'export',
			trailingSlash: true,
			...(basePath ? { basePath, assetPrefix: basePath } : {}),
			images: {
				unoptimized: true,
				remotePatterns,
			},
		}
	: {
			distDir: process.env.NEXT_DIST_DIR || '.next',
			images: {
				remotePatterns,
			},
		};

export default nextConfig;
