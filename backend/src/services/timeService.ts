import { prisma } from '../db.ts';

/**
 * Single source of truth for daily timekeeping.
 *
 * Both the web app (`source: 'WEB'`) and Slack (`source: 'SLACK'`) go through
 * these helpers, so the rules live in one place:
 *   - one row per employee per day,
 *   - the first check-in of the day wins (repeat calls are no-ops),
 *   - the latest check-out wins,
 *   - incomplete days are reported so they can be closed by a manager.
 */
export type TimeSource = 'WEB' | 'SLACK';
export type TimeState = 'NOT_STARTED' | 'WORKING' | 'FINISHED';

export interface TimeLogSummary {
  id: number | null;
  date: string;
  clockIn: string | null;
  clockOut: string | null;
  source: string | null;
  state: TimeState;
  /** True when check-in was called but the day already had a clock-in. */
  alreadyRecorded: boolean;
  /** Previous days with a clock-in but no clock-out. */
  unclosedDays: number;
}

function startOfToday(): Date {
  // Store the *local* calendar date as a UTC-midnight Date so the @db.Date
  // column matches the 'YYYY-MM-DD' strings used by timesheets/filters.
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function stateOf(clockIn: Date | null, clockOut: Date | null): TimeState {
  if (clockOut) return 'FINISHED';
  if (clockIn) return 'WORKING';
  return 'NOT_STARTED';
}

async function unclosedCount(employeeId: number): Promise<number> {
  return prisma.timeLog.count({
    where: {
      employeeId,
      clockIn: { not: null },
      clockOut: null,
      date: { lt: startOfToday() },
    },
  });
}

function toSummary(log: any, unclosed: number): TimeLogSummary {
  return {
    id: log?.id ?? null,
    date: (log?.date ?? startOfToday()).toISOString().slice(0, 10),
    clockIn: log?.clockIn ? log.clockIn.toISOString() : null,
    clockOut: log?.clockOut ? log.clockOut.toISOString() : null,
    source: log?.source ?? null,
    state: stateOf(log?.clockIn ?? null, log?.clockOut ?? null),
    alreadyRecorded: false,
    unclosedDays: unclosed,
  };
}

export async function getToday(employeeId: number): Promise<TimeLogSummary> {
  const date = startOfToday();
  const [log, unclosed] = await Promise.all([
    prisma.timeLog.findUnique({
      where: { employeeId_date: { employeeId, date } },
    }),
    unclosedCount(employeeId),
  ]);
  return toSummary(log, unclosed);
}

export async function checkIn(employeeId: number, source: TimeSource): Promise<TimeLogSummary> {
  const date = startOfToday();
  const now = new Date();
  const existing = await prisma.timeLog.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  let log = existing;
  let alreadyRecorded = false;

  if (!log) {
    log = await prisma.timeLog.create({
      data: { employeeId, date, clockIn: now, source },
    });
  } else if (!log.clockIn) {
    log = await prisma.timeLog.update({
      where: { id: log.id },
      data: { clockIn: now, source },
    });
  } else {
    alreadyRecorded = true;
  }

  const summary = toSummary(log, await unclosedCount(employeeId));
  summary.alreadyRecorded = alreadyRecorded;
  return summary;
}

export async function checkOut(employeeId: number, source: TimeSource): Promise<TimeLogSummary> {
  const date = startOfToday();
  const now = new Date();
  const existing = await prisma.timeLog.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  const log = existing
    ? await prisma.timeLog.update({
        where: { id: existing.id },
        data: { clockOut: now, source },
      })
    : await prisma.timeLog.create({
        data: { employeeId, date, clockOut: now, source },
      });

  return toSummary(log, await unclosedCount(employeeId));
}

/**
 * Closes past days that never got a check-out (end of that day), optionally for
 * one employee. Returns how many rows were fixed.
 */
export async function closeUnclosed(employeeId?: number): Promise<number> {
  const logs = await prisma.timeLog.findMany({
    where: {
      ...(employeeId ? { employeeId } : {}),
      clockIn: { not: null },
      clockOut: null,
      date: { lt: startOfToday() },
    },
  });

  for (const log of logs) {
    const endOfDay = new Date(log.date.getTime() + 86_400_000 - 1);
    await prisma.timeLog.update({
      where: { id: log.id },
      data: { clockOut: endOfDay },
    });
  }

  return logs.length;
}
