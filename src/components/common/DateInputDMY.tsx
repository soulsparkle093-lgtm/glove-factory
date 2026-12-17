import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { toPlainDateYMD } from '../../utils/factoryFormatters';

export interface DateInputDMYChangeEvent {
  target: {
    value: string;
    name?: string;
    id?: string;
  };
  currentTarget: {
    value: string;
    name?: string;
    id?: string;
  };
}

export interface DateInputDMYProps {
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
  className?: string;
  id?: string;
  name?: string;
  placeholder?: string;
  min?: string;
  max?: string;
  'aria-label'?: string;
  title?: string;
}

const ymdToDmy = (ymd?: string): string => {
  const clean = toPlainDateYMD(ymd);
  if (!clean) return '';
  const parts = clean.split('-');
  if (parts.length !== 3) return '';
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const parseStrictDmyToYmd = (raw: string): string | null => {
  const match = raw.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!match) return null;
  const dd = Number(match[1]);
  const mm = Number(match[2]);
  const yyyy = Number(match[3]);
  if (yyyy < 1900 || yyyy > 2100 || mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const dt = new Date(Date.UTC(yyyy, mm - 1, dd));
  if (
    dt.getUTCFullYear() !== yyyy ||
    dt.getUTCMonth() + 1 !== mm ||
    dt.getUTCDate() !== dd
  ) {
    return null;
  }
  return `${String(yyyy)}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
};

const formatTypedDigitsToDmy = (rawInput: string): string => {
  const digits = rawInput.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
};

/**
 * Unified DD/MM/YYYY date input backed by canonical YYYY-MM-DD value.
 * Supports typing DD/MM/YYYY directly AND picking from native calendar popup.
 */
export const DateInputDMY: React.FC<DateInputDMYProps> = ({
  value = '',
  onChange,
  required,
  disabled,
  className = '',
  id,
  name,
  placeholder = 'DD/MM/YYYY',
  min,
  max,
  'aria-label': ariaLabel,
  title
}) => {
  const canonicalYmd = toPlainDateYMD(value);
  const [text, setText] = useState<string>(() => ymdToDmy(canonicalYmd));
  const isEditingRef = useRef(false);
  const nativePickerRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isEditingRef.current) {
      setText(ymdToDmy(canonicalYmd));
    }
  }, [canonicalYmd]);

  const emitChange = (nextYmd: string) => {
    if (!onChange) return;
    onChange(nextYmd);
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!raw.trim()) {
      setText('');
      emitChange('');
      return;
    }
    const formatted = formatTypedDigitsToDmy(raw);
    setText(formatted);
    if (formatted.length === 10) {
      const parsed = parseStrictDmyToYmd(formatted);
      if (parsed) {
        emitChange(parsed);
      }
    }
  };

  const handleBlur = () => {
    isEditingRef.current = false;
    if (!text.trim()) {
      if (canonicalYmd) emitChange('');
      setText('');
      return;
    }
    const parsed = parseStrictDmyToYmd(text);
    if (parsed) {
      setText(ymdToDmy(parsed));
      if (parsed !== canonicalYmd) emitChange(parsed);
    } else {
      setText(ymdToDmy(canonicalYmd));
    }
  };

  const handlePickerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = toPlainDateYMD(e.target.value);
    isEditingRef.current = false;
    setText(ymdToDmy(picked));
    emitChange(picked);
  };

  const openNativePicker = () => {
    if (disabled) return;
    const el = nativePickerRef.current;
    if (!el) return;
    try {
      if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === 'function') {
        (el as HTMLInputElement & { showPicker?: () => void }).showPicker!();
        return;
      }
    } catch {
      // Fallback to focus/click below
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative inline-flex w-full items-center">
      <input
        type="text"
        id={id}
        name={name}
        required={required}
        disabled={disabled}
        value={text}
        inputMode="numeric"
        maxLength={10}
        pattern="\d{2}/\d{2}/\d{4}"
        placeholder={placeholder}
        aria-label={ariaLabel}
        title={title || 'Format: DD/MM/YYYY'}
        onFocus={() => {
          isEditingRef.current = true;
        }}
        onBlur={handleBlur}
        onChange={handleTextChange}
        className={`${className} pr-8 font-mono tabular-nums`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={openNativePicker}
        title="Open Calendar"
        aria-label="Open Calendar"
        tabIndex={-1}
        className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-slate-500 hover:text-blue-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
      >
        <Calendar className="w-3.5 h-3.5 pointer-events-none" />
        <input
          ref={nativePickerRef}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          disabled={disabled}
          min={min}
          max={max}
          value={canonicalYmd}
          onChange={handlePickerChange}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
      </button>
    </div>
  );
};
