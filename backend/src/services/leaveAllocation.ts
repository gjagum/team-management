import { prisma } from '../db.ts';

/**
 * Paid leave allocation rules.
 *
 * Entitlement is derived from the employee's hire date instead of a flat
 * default:
 *   - less than six months of service today  -> 0
 *   - employed before the year started       -> full configured allowance
 *   - hired during the year                  -> pro-rated by the months of
 *                                               service left until 31 Dec
 */

export const PAID_LEAVE_TYPES = ['VACATION', 'SICK'] as const;
export type PaidLeaveType = (typeof PAID_LEAVE_TYPES)[number];

const DEFAULT_ALLOWANCE = 5;

export function roundDays(value: number): number {
  // Leave credits are whole days: any fraction rounds up to the next day.
  return Math.ceil(value - 1e-9);
}

/** Fractional months from `start` to `end` (day part approximated). */
export function monthsBetween(start: Date, end: Date): number {
  if (end <= start) return 0;
  const whole =
    (end.getFullYear() - start.getFullYear()) * 12 +
    (end.getMonth() - start.getMonth());
  const days = (end.getDate() - start.getDate()) / 30;
  return Math.max(0, whole + days);
}

/** Add months, clamping the day to the target month's length. */
export function addMonths(date: Date, months: number): Date {
  const result = new Date(date);
  const day = result.getDate();
  result.setDate(1);
  result.setMonth(result.getMonth() + months);
  const daysInTargetMonth = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
  result.setDate(Math.min(day, daysInTargetMonth));
  return result;
}

export function computePaidAllocation(
  hireDate: Date,
  year: number,
  fullAllowance: number,
  today: Date = new Date(),
): number {
  const hire = new Date(hireDate);
  const startOfYear = new Date(year, 0, 1);
  const endOfYear = new Date(year, 11, 31, 23, 59, 59, 999);
  // For the current year the six-month test is measured against today;
  // for any other year it is measured against that year's end.
  const reference = year === today.getFullYear() ? today : endOfYear;

  if (hire > reference) return 0;
  if (monthsBetween(hire, reference) < 6) return 0;

  // More than six months of service when this year began: full entitlement.
  if (hire <= addMonths(startOfYear, -6)) return roundDays(fullAllowance);

  // Otherwise the pro-rata window opens on the effective 6th month of service.
  const sixthMonth = addMonths(hire, 6);
  const months = Math.max(0, Math.min(12, monthsBetween(sixthMonth, endOfYear)));
  return roundDays((fullAllowance * months) / 12);
}

/** Full-year allowance configured in Settings → Leave Management. */
export async function configuredAllowance(type: PaidLeaveType): Promise<number> {
  const key =
    type === 'VACATION'
      ? 'leave.annual_vacation_allowance'
      : 'leave.annual_sick_allowance';
  const setting = await (prisma as any).appSettings.findUnique({ where: { key } });
  const parsed = Number(setting?.value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : DEFAULT_ALLOWANCE;
}

/** Entitlement for one employee, leave type and year. */
export async function paidAllocationFor(
  hireDate: Date,
  year: number,
  type: PaidLeaveType,
): Promise<number> {
  return computePaidAllocation(hireDate, year, await configuredAllowance(type));
}
