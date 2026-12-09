export type BalanceDirection = 'get' | 'give' | 'settled';

export interface BalanceColorSpec {
  direction: BalanceDirection;
  hex: string;
  textClass: string;
  mutedTextClass: string;
  bgClass: string;
  borderClass: string;
  badgeClass: string;
  boxClass: string;
  pillClass: string;
  shortHint: 'Lena Hai' | 'Dena Hai' | 'Settled';
  englishShort: "You'll Get" | "You'll Give" | 'Settled';
  englishFull: 'You will get' | 'You will give' | 'Settled';
}

/**
 * Single Source of Truth for Ledger Balance Colors across ALL Ledger screens:
 * - balance > 0 (You Will Get / Mujhe Lena Hai)  => RED (#DC2626), text + light red background
 * - balance < 0 (You Will Give / Mujhe Dena Hai) => GREEN (#16A34A), text + light green background
 * - balance == 0 (Settled / Cleared)             => GREY
 */
export const getBalanceColor = (balance: number): BalanceColorSpec => {
  const num = Number(balance) || 0;
  const clean = Math.abs(num) < 0.005 ? 0 : num;

  if (clean > 0) {
    return {
      direction: 'get',
      hex: '#DC2626',
      textClass: 'text-[#DC2626]',
      mutedTextClass: 'text-red-600',
      bgClass: 'bg-red-50',
      borderClass: 'border-red-200',
      badgeClass: 'bg-red-50 text-[#DC2626] border border-red-200',
      boxClass: 'bg-red-50/80 text-[#DC2626] border border-red-200',
      pillClass: 'bg-red-100 text-[#DC2626] border border-red-200',
      shortHint: 'Lena Hai',
      englishShort: "You'll Get",
      englishFull: 'You will get'
    };
  }

  if (clean < 0) {
    return {
      direction: 'give',
      hex: '#16A34A',
      textClass: 'text-[#16A34A]',
      mutedTextClass: 'text-green-600',
      bgClass: 'bg-green-50',
      borderClass: 'border-green-200',
      badgeClass: 'bg-green-50 text-[#16A34A] border border-green-200',
      boxClass: 'bg-green-50/80 text-[#16A34A] border border-green-200',
      pillClass: 'bg-green-100 text-[#16A34A] border border-green-200',
      shortHint: 'Dena Hai',
      englishShort: "You'll Give",
      englishFull: 'You will give'
    };
  }

  return {
    direction: 'settled',
    hex: '#64748B',
    textClass: 'text-slate-600',
    mutedTextClass: 'text-slate-500',
    bgClass: 'bg-slate-100',
    borderClass: 'border-slate-200',
    badgeClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    boxClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    pillClass: 'bg-slate-100 text-slate-600 border border-slate-200',
    shortHint: 'Settled',
    englishShort: 'Settled',
    englishFull: 'Settled'
  };
};

export const YOU_GAVE_TEXT_CLASS = 'text-[#DC2626]';
export const YOU_GOT_TEXT_CLASS = 'text-[#16A34A]';
export const YOU_GAVE_BTN_CLASS = 'bg-[#DC2626] hover:bg-red-700 text-white';
export const YOU_GOT_BTN_CLASS = 'bg-[#16A34A] hover:bg-green-700 text-white';
