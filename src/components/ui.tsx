import React from 'react';
import { X } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  icon?: React.ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  type = 'button',
  className = '',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`nc-btn nc-btn-${variant} nc-btn-${size} ${className}`.trim()}
      {...rest}
    >
      {icon && <span className="nc-btn-icon" aria-hidden="true">{icon}</span>}
      {children}
    </button>
  );
}

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'sm' | 'md';
  active?: boolean;
}

export function IconButton({
  size = 'md',
  active = false,
  type = 'button',
  className = '',
  children,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`nc-ic-btn nc-ic-btn-${size}${active ? ' is-active' : ''} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}

export interface SurfaceCardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

export function SurfaceCard({
  padding = 'none',
  className = '',
  children,
  ...rest
}: SurfaceCardProps) {
  const padClass = padding === 'none' ? '' : `nc-card-p-${padding}`;
  return (
    <div className={`nc-card ${padClass} ${className}`.trim()} {...rest}>
      {children}
    </div>
  );
}

export interface TextInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size' | 'value' | 'onChange'> {
  value: string;
  onValueChange: (val: string) => void;
  start?: React.ReactNode;
  clearable?: boolean;
  clearLabel?: string;
  size?: 'sm' | 'md' | 'lg';
}

export function TextInput({
  value,
  onValueChange,
  start,
  clearable = true,
  clearLabel = '清除',
  size = 'md',
  className = '',
  type = 'text',
  ...rest
}: TextInputProps) {
  const showClear = clearable && value.length > 0 && !rest.disabled;
  return (
    <div className={`nc-input-box nc-input-${size} ${className}`.trim()}>
      {start && <span className="nc-input-start" aria-hidden="true">{start}</span>}
      <input
        type={type}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className="nc-input-native"
        {...rest}
      />
      {showClear && (
        <button
          type="button"
          className="nc-input-clear"
          onClick={() => onValueChange('')}
          aria-label={clearLabel}
          tabIndex={-1}
        >
          <X size={13} />
        </button>
      )}
    </div>
  );
}

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: React.ReactNode;
  icon?: React.ReactNode;
}

export interface SegmentedTabsProps<T extends string> {
  value: T;
  onValueChange: (val: T) => void;
  options: SegmentedTabOption<T>[];
  variant?: 'segmented' | 'pills';
  className?: string;
  'aria-label'?: string;
}

export function SegmentedTabs<T extends string>({
  value,
  onValueChange,
  options,
  variant = 'segmented',
  className = '',
  'aria-label': ariaLabel,
}: SegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`nc-seg nc-seg-${variant} ${className}`.trim()}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`nc-seg-item${active ? ' is-active' : ''}`}
            onClick={() => onValueChange(opt.value)}
          >
            {opt.icon && <span className="nc-seg-icon" aria-hidden="true">{opt.icon}</span>}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export interface ToggleSwitchProps {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}

export function ToggleSwitch({
  label,
  checked,
  onChange,
  disabled = false,
}: ToggleSwitchProps) {
  return (
    <div className={`nc-toggle-row${disabled ? ' is-disabled' : ''}`}>
      <span className="nc-toggle-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={`nc-toggle${checked ? ' is-on' : ''}`}
        onClick={() => onChange(!checked)}
      >
        <span className="nc-toggle-thumb" />
      </button>
    </div>
  );
}
