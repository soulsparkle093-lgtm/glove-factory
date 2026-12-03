import {
  formatCurrency as formatCurrencyBase,
  formatDate as formatDateBase,
  toPlainDateYMD
} from './factoryFormatters';

export const formatCurrency = formatCurrencyBase;

export const formatDate = (dateString?: string): string => {
  return formatDateBase(dateString);
};

export const formatDateTime = (dateString?: string): string => {
  if (!dateString) return '';
  const datePart = formatDateBase(dateString);
  if (!dateString.includes('T')) return datePart;
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return datePart || dateString;
    const timePart = d.toLocaleTimeString('en-US', {
      timeZone: 'Asia/Karachi',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
    return `${datePart}, ${timePart}`;
  } catch {
    return datePart || toPlainDateYMD(dateString) || dateString;
  }
};

export const generateWhatsAppReminder = (
  partyName: string, 
  balance: number, 
  businessName: string, 
  currency: string = 'Rs.'
): string => {
  const absBalance = Math.abs(balance);
  const formattedAmount = `${currency} ${new Intl.NumberFormat('en-IN').format(absBalance)}`;

  if (balance > 0) {
    // Customer owes us
    return `Dear ${partyName},\nThis is a polite reminder from ${businessName} that your outstanding balance is ${formattedAmount}. Kindly arrange the payment at your earliest convenience.\nThank you!`;
  } else if (balance < 0) {
    // We owe supplier
    return `Dear ${partyName},\nGreetings from ${businessName}. As per our ledger records, our payable balance to you is ${formattedAmount}. Please verify.\nThank you!`;
  } else {
    return `Dear ${partyName},\nGreetings from ${businessName}. Your account balance is completely cleared. Thank you for your business!`;
  }
};

export const openWhatsApp = (phone: string, text: string) => {
  // Clean phone number (remove dashes, spaces)
  let cleanPhone = phone.replace(/[^0-9]/g, '');
  // If starts with 03..., replace with 923...
  if (cleanPhone.startsWith('0')) {
    cleanPhone = '92' + cleanPhone.substring(1);
  }
  const encodedText = encodeURIComponent(text);
  const url = `https://wa.me/${cleanPhone}?text=${encodedText}`;
  window.open(url, '_blank');
};
