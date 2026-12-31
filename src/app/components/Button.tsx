import React from 'react';

export enum ButtonSize {
	Small = 'small',
	Medium = 'medium',
	Large = 'large',
	ExtraLarge = 'extraLarge',
}

export enum ButtonColor {
	Lime = 'lime',
	Green = 'green',
	Blue = 'blue',
	Secondary = 'secondary',
	Danger = 'danger',
}

export enum ButtonRound {
	Large = 'large',
	Full = 'full',
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
	color?: ButtonColor;
	size?: ButtonSize;
	round?: ButtonRound;
	additionalClassNames?: string;
}

const Button: React.FC<ButtonProps> = ({
	color = ButtonColor.Secondary,
	size = ButtonSize.Medium,
	round = ButtonRound.Full,
	disabled = false,
	additionalClassNames = '',
	onClick,
	children,
	...props
}) => {
	const baseClasses =
		'inline-flex items-center justify-center font-semibold tracking-tight transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#275338] dark:focus-visible:ring-emerald-400';

	const sizeClasses = {
		[ButtonSize.Small]: 'text-sm py-2 px-4',
		[ButtonSize.Medium]: 'text-sm py-2.5 px-5',
		[ButtonSize.Large]: 'text-base py-3 px-7',
		[ButtonSize.ExtraLarge]: 'text-base py-3.5 px-9',
	};

	const colorClasses = {
		[ButtonColor.Lime]: {
			base: 'bg-[#275338] text-[#FDFBF7] shadow-sm dark:bg-[#2F7A52] dark:text-slate-50',
			hover: 'hover:bg-[#1E422C] dark:hover:bg-[#256442]',
			disabled: 'opacity-50 cursor-not-allowed',
		},
		[ButtonColor.Green]: {
			base: 'bg-[#275338] text-[#FDFBF7] shadow-sm dark:bg-emerald-600 dark:text-white',
			hover: 'hover:bg-[#1E422C] dark:hover:bg-emerald-500',
			disabled: 'opacity-50 cursor-not-allowed',
		},
		[ButtonColor.Blue]: {
			base: 'bg-[#275338] text-[#FDFBF7] shadow-sm dark:bg-[#2F7A52] dark:text-slate-50',
			hover: 'hover:bg-[#1E422C] dark:hover:bg-[#256442]',
			disabled: 'opacity-50 cursor-not-allowed',
		},
		[ButtonColor.Secondary]: {
			base: 'border border-[#D5CFC2] bg-[#FFFDF9] text-[#1F2922] dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100',
			hover: 'hover:bg-[#EFECE4] dark:hover:bg-slate-700',
			disabled: 'opacity-50 cursor-not-allowed',
		},
		[ButtonColor.Danger]: {
			base: 'bg-rose-600 text-white shadow-sm',
			hover: 'hover:bg-rose-700',
			disabled: 'opacity-50 cursor-not-allowed',
		},
	};

	const roundClasses = {
		[ButtonRound.Large]: 'rounded-full',
		[ButtonRound.Full]: 'rounded-full',
	};

	const disabledClasses = disabled ? colorClasses[color].disabled : colorClasses[color].hover;

	const className = [
		baseClasses,
		sizeClasses[size],
		colorClasses[color].base,
		roundClasses[round],
		disabledClasses,
		additionalClassNames,
	]
		.filter(Boolean)
		.join(' ');

	return (
		<button className={className} onClick={onClick} disabled={disabled} {...props}>
			{children}
		</button>
	);
};

export default Button;
