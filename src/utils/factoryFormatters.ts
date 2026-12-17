const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const formatDateInKarachi = (d: Date): string => {
  if (isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);
  const year = parts.find(p => p.type === 'year')?.value;
  const month = parts.find(p => p.type === 'month')?.value;
  const day = parts.find(p => p.type === 'day')?.value;
  if (!year || !month || !day) return '';
  return `${year}-${month}-${day}`;
};

export const getTodayKarachiDate = (): string => {
  return formatDateInKarachi(new Date());
};

export const addDaysToYMD = (ymd: string, days: number): string => {
  const clean = toPlainDateYMD(ymd) || getTodayKarachiDate();
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return clean;
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  const yy = utc.getUTCFullYear();
  const mm = String(utc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(utc.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
};

export const toPlainDateYMD = (value?: unknown): string => {
  if (value === null || value === undefined || value === '') return '';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '';
    // Direct YYYY-MM-DD or YYYY/MM/DD prefix (never parse via local Date constructor)
    const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    if (ymdMatch) {
      const y = ymdMatch[1];
      const m = ymdMatch[2].padStart(2, '0');
      const d = ymdMatch[3].padStart(2, '0');
      return `${y}-${m}-${d}`;
    }
    // DD/MM/YYYY or DD-MM-YYYY (also safely handle legacy MM/DD/YYYY when second token > 12)
    const dmyMatch = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
    if (dmyMatch) {
      const p1 = Number(dmyMatch[1]);
      const p2 = Number(dmyMatch[2]);
      const isLegacyUsMdy = p2 > 12 && p1 >= 1 && p1 <= 12;
      const d = String(isLegacyUsMdy ? p2 : p1).padStart(2, '0');
      const m = String(isLegacyUsMdy ? p1 : p2).padStart(2, '0');
      const rawY = dmyMatch[3];
      const y = rawY.length === 2 ? `20${rawY}` : rawY;
      return `${y}-${m}-${d}`;
    }
    const parsed = new Date(trimmed);
    return isNaN(parsed.getTime()) ? '' : formatDateInKarachi(parsed);
  }
  if (value instanceof Date) {
    return formatDateInKarachi(value);
  }
  if (typeof value === 'number') {
    return formatDateInKarachi(new Date(value));
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        return formatDateInKarachi(obj.toDate());
      } catch {
        // fallback
      }
    }
    if (typeof obj.toMillis === 'function') {
      try {
        return formatDateInKarachi(new Date(obj.toMillis()));
      } catch {
        // fallback
      }
    }
    if (typeof obj.seconds === 'number') {
      return formatDateInKarachi(new Date(obj.seconds * 1000));
    }
  }
  return '';
};

export const formatCurrency = (amount: number, currency: string = 'Rs.'): string => {
  const isNegative = amount < 0;
  const abs = Math.abs(amount);
  const formatted = new Intl.NumberFormat('en-IN', {
    maximumFractionDigits: 2,
    minimumFractionDigits: 0
  }).format(abs);

  return `${isNegative ? '-' : ''}${currency} ${formatted}`;
};

export const toComparableString = (value: unknown): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return String(value);
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? '' : value.toISOString();
  }
  if (typeof value === 'object') {
    const obj = value as { toDate?: () => Date; toMillis?: () => number; seconds?: number };
    if (typeof obj.toDate === 'function') {
      try {
        const d = obj.toDate();
        return isNaN(d.getTime()) ? '' : d.toISOString();
      } catch {
        // fallback
      }
    }
    if (typeof obj.toMillis === 'function') {
      try {
        const d = new Date(obj.toMillis());
        return isNaN(d.getTime()) ? '' : d.toISOString();
      } catch {
        // fallback
      }
    }
    if (typeof obj.seconds === 'number') {
      const d = new Date(obj.seconds * 1000);
      return isNaN(d.getTime()) ? '' : d.toISOString();
    }
  }
  return String(value);
};

export const safeStringCompare = (a: unknown, b: unknown): number => {
  return toComparableString(a).localeCompare(toComparableString(b));
};

export const formatDate = (dateString?: unknown): string => {
  if (!dateString) return '';
  const ymd = toPlainDateYMD(dateString);
  if (ymd) {
    const [year, month, day] = ymd.split('-');
    if (year && month && day) {
      return `${day}/${month}/${year}`;
    }
  }
  return toComparableString(dateString);
};

export const formatStockInDateTime = (
  dateString?: string,
  createdAt?: unknown
): { dateFormatted: string; timeFormatted: string; fullFormatted: string } => {
  const ymd = toPlainDateYMD(dateString) || toPlainDateYMD(createdAt) || getTodayKarachiDate();
  const [y, m, dayNum] = ymd.split('-').map(Number);
  const dd = String(dayNum || 1).padStart(2, '0');
  const mm = String(m || 1).padStart(2, '0');
  const yyyy = String(y || new Date().getFullYear());
  const dateFormatted = `${dd}/${mm}/${yyyy}`;

  let timeFormatted = '';
  if (createdAt) {
    const cStr = toComparableString(createdAt);
    if (cStr.includes('T')) {
      const cDate = new Date(cStr);
      if (!isNaN(cDate.getTime())) {
        timeFormatted = cDate.toLocaleTimeString('en-US', {
          timeZone: 'Asia/Karachi',
          hour: 'numeric',
          minute: '2-digit',
          hour12: true
        });
      }
    }
  }

  const fullFormatted = timeFormatted ? `${dateFormatted} • ${timeFormatted}` : dateFormatted;

  return { dateFormatted, timeFormatted, fullFormatted };
};

export const isOrderClosedStatus = (status?: string): boolean => {
  const norm = (status || '').trim().toLowerCase();
  return norm === 'closed' || norm === 'closed - force closed' || norm === 'close order';
};

export const isOrderInactiveStatus = (status?: string): boolean => {
  if (isOrderClosedStatus(status)) return true;
  const norm = (status || '').trim().toLowerCase();
  return norm === 'completed' || norm === 'order completed';
};

export const getOrderStatusBadge = (status: string) => {
  switch (status) {
    case 'Pending':
      return {
        bg: 'bg-slate-100 text-slate-800 border-slate-200',
        label: 'Pending',
        color: 'slate'
      };
    case 'Cutting-Given':
      return {
        bg: 'bg-amber-100 text-amber-900 border-amber-300',
        label: 'Cutting Given',
        color: 'amber'
      };
    case 'In-Production':
      return {
        bg: 'bg-blue-100 text-blue-900 border-blue-300',
        label: 'In Production',
        color: 'blue'
      };
    case 'Stock-Ready':
      return {
        bg: 'bg-emerald-100 text-emerald-900 border-emerald-300',
        label: 'Stock Ready',
        color: 'emerald'
      };
    case 'Partial-Billed':
      return {
        bg: 'bg-purple-100 text-purple-900 border-purple-300',
        label: 'Partial Billed',
        color: 'purple'
      };
    case 'Completed':
      return {
        bg: 'bg-teal-100 text-teal-900 border-teal-300',
        label: 'Completed',
        color: 'teal'
      };
    case 'Closed':
      return {
        bg: 'bg-slate-200 text-slate-800 border-slate-300',
        label: 'Closed',
        color: 'slate'
      };
    case 'Closed - Force Closed':
      return {
        bg: 'bg-amber-100 text-amber-950 border-amber-400',
        label: 'Closed (Force Closed)',
        color: 'amber'
      };
    default:
      return {
        bg: 'bg-slate-100 text-slate-800 border-slate-200',
        label: status,
        color: 'slate'
      };
  }
};
