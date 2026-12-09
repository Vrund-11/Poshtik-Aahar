'use client';

import React from 'react';
import Link from 'next/link';

/**
 * Shared FoodMart UI Primitives
 * Follows design-system/references/component-specs.md + ui-styling + taste-skill rules.
 */

type ButtonVariant = 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive';
type ButtonSize = 'sm' | 'default' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  href?: string;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  default: 'bg-[#B02F00] text-white hover:bg-[#962800] active:bg-[#7D2100] border border-transparent',
  secondary: 'bg-[#F6F0E4] text-[#1F1B10] hover:bg-[#EFE7D8] border border-[#E7DDD0]',
  outline: 'bg-white text-[#1F1B10] border border-[#DDD2C3] hover:border-[#B02F00] hover:text-[#B02F00]',
  ghost: 'bg-transparent text-[#5B4B41] hover:bg-[#F6F0E4] hover:text-[#1F1B10] border border-transparent',
  destructive: 'bg-[#B91C1C] text-white hover:bg-[#991B1B] border border-transparent',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs rounded-md',
  default: 'h-9 px-4 text-xs rounded-lg',
  lg: 'h-11 px-5 text-sm rounded-lg',
};

export function Button({
  variant = 'default',
  size = 'default',
  className = '',
  href,
  children,
  ...props
}: ButtonProps) {
  const cls = `fm-btn inline-flex items-center justify-center gap-1.5 font-semibold whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B02F00]/25 disabled:opacity-50 disabled:cursor-not-allowed ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`;
  if (href) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <button className={cls} {...props}>
      {children}
    </button>
  );
}

type BadgeTone = 'neutral' | 'primary' | 'success' | 'warning' | 'danger' | 'info';

const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'bg-[#F6F0E4] text-[#5B4B41] border border-[#E7DDD0]',
  primary: 'bg-[#FFF1EB] text-[#B02F00] border border-[#FAD4C5]',
  success: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
  warning: 'bg-amber-50 text-amber-800 border border-amber-200',
  danger: 'bg-red-50 text-red-700 border border-red-200',
  info: 'bg-blue-50 text-blue-700 border border-blue-200',
};

export function Badge({
  tone = 'neutral',
  className = '',
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold leading-tight ${BADGE_TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Card({
  interactive = false,
  className = '',
  children,
}: {
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`${interactive ? 'fm-card-interactive' : 'fm-card'} ${className}`}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  delta,
  deltaPositive,
  valueClassName = 'text-[#1F1B10]',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: string;
  delta?: string | null;
  deltaPositive?: boolean;
  valueClassName?: string;
}) {
  return (
    <div className="fm-card p-4 flex flex-col justify-between gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#7C665B]">{label}</span>
        {icon && (
          <span className="w-7 h-7 rounded-lg bg-[#FBF7EF] border border-[#EFE7D8] flex items-center justify-center text-[#7C665B]">
            <span className="material-symbols-outlined text-[16px]">{icon}</span>
          </span>
        )}
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <span className={`text-2xl font-bold tracking-tight tabular-nums ${valueClassName}`}>
          {value}
        </span>
        {delta && (
          <span
            className={`text-[11px] font-semibold tabular-nums whitespace-nowrap px-1.5 py-0.5 rounded shrink-0 ${
              deltaPositive
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-red-50 text-red-700'
            }`}
          >
            {delta}
          </span>
        )}
      </div>
      {hint && <p className="text-[11px] text-[#7C665B] leading-snug">{hint}</p>}
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-1">
      <div className="space-y-0.5">
        {eyebrow && <p className="text-xs font-medium text-[#7C665B]">{eyebrow}</p>}
        <h1 className="text-2xl font-bold tracking-tight text-[#1F1B10]">{title}</h1>
        {subtitle && <p className="text-xs text-[#5B4B41]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function formatInr(amount: number): string {
  const num = Number(amount || 0);
  const hasDecimals = Math.round(num * 100) % 100 !== 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: hasDecimals ? 2 : 0,
  })}`;
}

export function EmptyState({
  icon = 'inbox',
  title,
  description,
  action,
}: {
  icon?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="fm-card p-8 text-center flex flex-col items-center gap-2.5">
      <span className="w-10 h-10 rounded-full bg-[#FBF7EF] border border-[#E7DDD0] flex items-center justify-center text-[#7C665B]">
        <span className="material-symbols-outlined text-[20px]">{icon}</span>
      </span>
      <div className="space-y-0.5 max-w-sm">
        <p className="text-sm font-semibold text-[#1F1B10]">{title}</p>
        {description && <p className="text-xs text-[#7C665B]">{description}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}
