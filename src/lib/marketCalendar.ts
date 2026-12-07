/**
 * Shared Official NSE Equity / Derivatives Market Calendar (IST)
 * Used identically on both server (`server/marketProvenance.ts`) and client (`src/contexts/AppContext.tsx`)
 * so weekend, holiday, and special-session classification never diverges.
 */

export interface IstClockInfo {
  year: number;
  month: number;
  day: number;
  dateKeyIst: string; // YYYY-MM-DD in Asia/Kolkata
  dayOfWeek: number; // 0=Sun..6=Sat
  minuteOfDay: number;
  isoIst: string;
}

export interface NseSessionStatus {
  isOpen: boolean;
  isWeekend: boolean;
  isHoliday: boolean;
  holidayName: string | null;
  specialSessionName: string | null;
  reason: string;
  clock: IstClockInfo;
}

// Official NSE Equity / F&O Trading Holidays (2025 & 2026)
export const NSE_TRADING_HOLIDAYS: Record<string, string> = {
  // 2025
  '2025-02-26': 'Mahashivratri',
  '2025-03-14': 'Holi',
  '2025-03-31': 'Id-Ul-Fitr (Ramzan Id)',
  '2025-04-10': 'Shri Mahavir Jayanti',
  '2025-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2025-04-18': 'Good Friday',
  '2025-05-01': 'Maharashtra Day',
  '2025-08-15': 'Independence Day',
  '2025-08-27': 'Ganesh Chaturthi',
  '2025-10-02': 'Mahatma Gandhi Jayanti / Dussehra',
  '2025-10-21': 'Diwali Laxmi Pujan',
  '2025-10-22': 'Diwali Balipratipada',
  '2025-11-05': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2025-12-25': 'Christmas',

  // 2026
  '2026-01-15': 'Municipal Corporation Election (Maharashtra)',
  '2026-01-26': 'Republic Day',
  '2026-03-03': 'Holi',
  '2026-03-26': 'Shri Ram Navami',
  '2026-03-31': 'Shri Mahavir Jayanti',
  '2026-04-03': 'Good Friday',
  '2026-04-14': 'Dr. Baba Saheb Ambedkar Jayanti',
  '2026-05-01': 'Maharashtra Day',
  '2026-05-28': 'Bakri Id',
  '2026-06-26': 'Muharram',
  '2026-09-14': 'Ganesh Chaturthi',
  '2026-10-02': 'Mahatma Gandhi Jayanti',
  '2026-10-20': 'Dussehra',
  '2026-11-08': 'Diwali Laxmi Pujan (Sunday)',
  '2026-11-10': 'Diwali Balipratipada',
  '2026-11-24': 'Prakash Gurpurb Sri Guru Nanak Dev',
  '2026-12-25': 'Christmas',
};

// Special NSE trading sessions on holidays/weekends (startMinute..endMinute IST)
export const NSE_SPECIAL_TRADING_SESSIONS: Record<
  string,
  { name: string; startMinute: number; endMinute: number }
> = {
  '2025-02-01': { name: 'Union Budget Special Session', startMinute: 9 * 60 + 15, endMinute: 15 * 60 + 30 },
  '2025-10-21': { name: 'Diwali Muhurat Trading Session', startMinute: 13 * 60 + 45, endMinute: 14 * 60 + 45 },
  '2026-02-01': { name: 'Union Budget Special Session', startMinute: 9 * 60 + 15, endMinute: 15 * 60 + 30 },
  '2026-11-08': { name: 'Diwali Muhurat Trading Session', startMinute: 18 * 60 + 15, endMinute: 19 * 60 + 15 },
};

export function getIstClockInfo(nowMs = Date.now()): IstClockInfo {
  const istMs = nowMs + 5.5 * 60 * 60 * 1000;
  const d = new Date(istMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const dayOfWeek = d.getUTCDay();
  const minuteOfDay = d.getUTCHours() * 60 + d.getUTCMinutes();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mi = String(d.getUTCMinutes()).padStart(2, '0');
  const dateKeyIst = `${year}-${mm}-${dd}`;
  return {
    year,
    month,
    day,
    dateKeyIst,
    dayOfWeek,
    minuteOfDay,
    isoIst: `${dateKeyIst} ${hh}:${mi} IST`,
  };
}

export function getNseSessionStatus(nowMs = Date.now()): NseSessionStatus {
  const clock = getIstClockInfo(nowMs);
  const special = NSE_SPECIAL_TRADING_SESSIONS[clock.dateKeyIst];
  const holidayName = NSE_TRADING_HOLIDAYS[clock.dateKeyIst] ?? null;
  const isWeekend = clock.dayOfWeek === 0 || clock.dayOfWeek === 6;

  if (special) {
    const withinSpecial =
      clock.minuteOfDay >= special.startMinute && clock.minuteOfDay <= special.endMinute;
    return {
      isOpen: withinSpecial,
      isWeekend,
      isHoliday: Boolean(holidayName),
      holidayName,
      specialSessionName: special.name,
      reason: withinSpecial
        ? `${special.name} currently active (${clock.isoIst}).`
        : `${special.name} outside session window (${clock.isoIst}).`,
      clock,
    };
  }

  if (isWeekend) {
    return {
      isOpen: false,
      isWeekend: true,
      isHoliday: Boolean(holidayName),
      holidayName,
      specialSessionName: null,
      reason: `Weekend market closure (${clock.isoIst}).`,
      clock,
    };
  }

  if (holidayName) {
    return {
      isOpen: false,
      isWeekend: false,
      isHoliday: true,
      holidayName,
      specialSessionName: null,
      reason: `NSE/NFO Holiday: ${holidayName} (${clock.dateKeyIst}).`,
      clock,
    };
  }

  const regularOpen = clock.minuteOfDay >= 9 * 60 + 15 && clock.minuteOfDay <= 15 * 60 + 30;
  return {
    isOpen: regularOpen,
    isWeekend: false,
    isHoliday: false,
    holidayName: null,
    specialSessionName: null,
    reason: regularOpen
      ? `Regular NSE/NFO session active (${clock.isoIst}).`
      : `Outside NSE/NFO trading hours 09:15–15:30 IST (${clock.isoIst}).`,
    clock,
  };
}

export function isNseMarketOpen(nowMs = Date.now()): boolean {
  return getNseSessionStatus(nowMs).isOpen;
}
