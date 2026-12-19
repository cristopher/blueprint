import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
}

interface DropdownSelectProps {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  variant?: 'neutral' | 'pill' | 'warn' | 'compact';
  className?: string;
  fullWidth?: boolean;
}

export function DropdownSelect({
  value,
  options,
  onChange,
  disabled,
  ariaLabel,
  placeholder = 'Seleccionar...',
  variant = 'neutral',
  className = '',
  fullWidth = false,
}: DropdownSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const selected = options.find((o) => o.value === value);
  const displayText = selected?.label || placeholder;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (ev: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(ev.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const triggerClasses =
    variant === 'pill'
      ? 'h-8 px-2.5 rounded-[6px] bg-[#EBF0FA] hover:bg-[#DCE6F9] border border-[#C5D4F2] text-[#1C3D8C] font-medium text-[13.5px]'
      : variant === 'warn'
        ? 'h-8 px-2.5 rounded-[6px] bg-[#FDF3EC] hover:bg-[#FCE6D6] border border-[#F5CBB0] text-[#B84A0E] font-medium text-[13.5px]'
        : variant === 'compact'
          ? 'h-8 px-2.5 rounded-[6px] bg-white hover:border-[#1C3D8C] border border-[#C8C5BA] text-[#17191C] font-medium text-[12.5px]'
          : 'h-10 px-3 rounded-[6px] bg-white hover:border-[#1C3D8C] border border-[#C8C5BA] text-[#17191C] text-[14px]';

  const iconColor =
    variant === 'pill'
      ? 'text-[#1C3D8C]'
      : variant === 'warn'
        ? 'text-[#B84A0E]'
        : 'text-[#6B7280]';

  return (
    <div
      ref={rootRef}
      className={`relative ${fullWidth ? 'w-full block' : 'inline-block align-middle'} ${className}`}
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`${fullWidth ? 'w-full' : ''} inline-flex items-center justify-between gap-2 text-left leading-none transition-colors disabled:opacity-55 ${triggerClasses}`}
      >
        <span className="truncate">{displayText}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform ${iconColor} ${open ? 'rotate-180' : ''}`}
          strokeWidth={2}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute left-0 mt-1 z-50 min-w-full w-max max-w-[340px] max-h-64 overflow-y-auto rounded-[8px] bg-white border border-[#C8C5BA] shadow-[0_8px_24px_rgba(19,35,71,0.14)] py-1"
        >
          {options.map((opt) => {
            const isSelected = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-[13px] flex items-center justify-between gap-2.5 transition-colors ${
                  isSelected
                    ? 'bg-[#EBF0FA] text-[#1C3D8C] font-semibold'
                    : 'text-[#17191C] hover:bg-[#F6F5F1]'
                }`}
              >
                <span className="leading-snug">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 shrink-0 text-[#1C3D8C]" strokeWidth={2.25} />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
