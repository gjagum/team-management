import { Hono } from 'hono';
import { authMiddleware, requirePermission, requireRole, auditLog } from '../middleware/auth.ts';
import { prisma } from '../db.ts';

const schedulesRouter = new Hono();

schedulesRouter.use('/*', authMiddleware);

/**
 * Employees whose schedules the caller may see/edit.
 *   ADMIN                  -> null (everyone)
 *   MANAGER / TEAM_LEADER  -> own record + members of teams they lead/alternate
 *   EMPLOYEE               -> only themselves
 */
async function visibleEmployeeIds(c: any): Promise<number[] | null> {
  const { userId, role } = c.user;
  if (role === 'ADMIN') return null;

  const me = await prisma.employee.findUnique({ where: { userId } });
  if (!me) return [];

  if (role === 'MANAGER' || role === 'TEAM_LEADER') {
    const teams = await prisma.team.findMany({
      where: { OR: [{ teamLeaderId: me.id }, { alternateApproverId: me.id }] },
      select: { id: true },
    });
    const teamIds = teams.map((team) => team.id);
    const members = teamIds.length
      ? await prisma.employee.findMany({
          where: { teamId: { in: teamIds } },
          select: { id: true },
        })
      : [];
    return [...new Set([me.id, ...members.map((member) => member.id)])];
  }

  return [me.id];
}

// Get all schedules (with optional date range filter)
schedulesRouter.get('/', requirePermission('schedules.read'), async (c) => {
  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');
  const employeeId = c.req.query('employeeId');

  const where: Record<string, any> = {};

  if (startDate && endDate) {
    where.date = {
      gte: new Date(startDate),
      lte: new Date(endDate),
    };
  } else if (startDate) {
    where.date = { gte: new Date(startDate) };
  }

  // Scope by role: admins see everyone, managers/team leaders their teams,
  // employees only themselves.
  const allowed = await visibleEmployeeIds(c);
  const requestedId = employeeId ? parseInt(employeeId) : null;
  if (allowed !== null) {
    if (requestedId && !allowed.includes(requestedId)) return c.json([]);
    where.employeeId = requestedId ?? { in: allowed };
  } else if (requestedId) {
    where.employeeId = requestedId;
  }

  const schedules = await prisma.schedule.findMany({
    where,
    include: {
      employee: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
            },
          },
        },
      },
    },
    orderBy: [{ date: 'asc' }, { startTime: 'asc' }],
  });

  return c.json(schedules);
});

// Employees visible to the caller (used by the grid, filters and CSV).
schedulesRouter.get('/employees', requirePermission('schedules.read'), async (c: any) => {
  const allowed = await visibleEmployeeIds(c);
  const employees = await prisma.employee.findMany({
    where: allowed === null ? {} : { id: { in: allowed } },
    include: {
      user: { select: { id: true, fullName: true, email: true, role: true } },
      team: { select: { id: true, name: true } },
    },
    orderBy: { employeeCode: 'asc' },
  });
  return c.json(employees);
});

// Get my schedule
schedulesRouter.get('/my-schedule', async (c) => {
  const user = (c as any).user;
  const employee = await prisma.employee.findUnique({
    where: { userId: user.userId }
  });

  if (!employee) {
    return c.json({ error: 'No employee profile found' }, 404);
  }

  const startDate = c.req.query('startDate');
  const endDate = c.req.query('endDate');

  const where: any = { employeeId: employee.id };

  if (startDate && endDate) {
    where.date = {
      gte: new Date(startDate),
      lte: new Date(endDate),
    };
  }

  const schedules = await prisma.schedule.findMany({
    where,
    orderBy: { date: 'asc' },
  });

  return c.json(schedules);
});

// ===================== DEFAULT SCHEDULES =====================

// Get default schedule for an employee
schedulesRouter.get('/defaults/:employeeId', requirePermission('schedules.read'), async (c) => {
  const employeeId = parseInt(c.req.param('employeeId'));
  const defaults = await prisma.defaultSchedule.findMany({
    where: { employeeId },
    orderBy: { dayOfWeek: 'asc' },
  });
  return c.json(defaults);
});

// Get all employees' default schedules
schedulesRouter.get('/defaults', requirePermission('schedules.read'), async (c) => {
  const defaults = await prisma.defaultSchedule.findMany({
    include: {
      employee: {
        include: {
          user: { select: { id: true, fullName: true } },
        },
      },
    },
    orderBy: [{ employeeId: 'asc' }, { dayOfWeek: 'asc' }],
  });
  return c.json(defaults);
});

// Set default schedule for an employee (bulk upsert all 7 days)
schedulesRouter.put('/defaults/:employeeId', requirePermission('schedules.update'), async (c) => {
  const employeeId = parseInt(c.req.param('employeeId'));
  const { days } = await c.req.json();

  // days: [{ dayOfWeek: 0, shiftType: 'MORNING', startTime: '06:00', endTime: '14:00', breakMinutes: 60, isOff: false }, ...]
  const results = await prisma.$transaction(
    days.map((day: any) =>
      prisma.defaultSchedule.upsert({
        where: {
          employeeId_dayOfWeek: {
            employeeId,
            dayOfWeek: day.dayOfWeek,
          },
        },
        update: {
          shiftType: day.shiftType || 'MORNING',
          startTime: day.startTime,
          endTime: day.endTime,
          breakMinutes: day.breakMinutes ?? 60,
          isOff: day.isOff ?? false,
        },
        create: {
          employeeId,
          dayOfWeek: day.dayOfWeek,
          shiftType: day.shiftType || 'MORNING',
          startTime: day.startTime,
          endTime: day.endTime,
          breakMinutes: day.breakMinutes ?? 60,
          isOff: day.isOff ?? false,
        },
      })
    )
  );

  await auditLog((c as any).user.userId, 'UPDATE', 'default_schedule', employeeId, null, results);
  return c.json(results);
});

// Auto-populate month from defaults
schedulesRouter.post('/auto-populate', requirePermission('schedules.create'), async (c) => {
  const { employeeId, year, month, overwrite } = await c.req.json();

  // Get defaults for this employee
  const defaults = await prisma.defaultSchedule.findMany({
    where: { employeeId },
  });

  if (defaults.length === 0) {
    return c.json({ error: 'No default schedule configured for this employee' }, 400);
  }

  // Build a map: dayOfWeek -> default
  const defaultMap = new Map(defaults.map((d) => [d.dayOfWeek, d]));

  // Get all dates in the month
  const startDate = new Date(year, month - 1, 1);
  const endDate = new Date(year, month, 0); // last day of month
  const dates: Date[] = [];
  for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
    dates.push(new Date(d));
  }

  const operations: any[] = [];

  for (const date of dates) {
    const dayOfWeek = date.getDay();
    const def = defaultMap.get(dayOfWeek);

    if (!def || def.isOff) {
      // If overwrite mode and day is off, delete any existing schedule
      if (overwrite) {
        operations.push(
          prisma.schedule.deleteMany({
            where: { employeeId, date },
          })
        );
      }
      continue;
    }

    const scheduleData = {
      shiftType: def.shiftType,
      startTime: def.startTime,
      endTime: def.endTime,
      breakMinutes: def.breakMinutes,
    };

    operations.push(
      prisma.schedule.upsert({
        where: {
          employeeId_date: { employeeId, date },
        },
        update: overwrite ? scheduleData : {},
        create: { employeeId, date, ...scheduleData },
      })
    );
  }

  await prisma.$transaction(operations);

  await auditLog((c as any).user.userId, overwrite ? 'UPDATE' : 'CREATE', 'schedule_auto_populate', employeeId, null, { month, year, overwrite });
  return c.json({ populated: operations.length, overwrite: !!overwrite });
});

// Auto-populate month for ALL employees
schedulesRouter.post('/auto-populate-all', requirePermission('schedules.create'), async (c) => {
  const { year, month, overwrite } = await c.req.json();

  // Get all employees with default schedules
  const employees = await prisma.employee.findMany({
    where: { defaultSchedules: { some: {} } },
    include: { defaultSchedules: true },
  });

  let totalOps = 0;

  for (const emp of employees) {
    const defaultMap = new Map(emp.defaultSchedules.map((d) => [d.dayOfWeek, d]));

    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0);
    const dates: Date[] = [];
    for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
      dates.push(new Date(d));
    }

    const operations: any[] = [];
    for (const date of dates) {
      const def = defaultMap.get(date.getDay());
      if (!def || def.isOff) {
        if (overwrite) {
          operations.push(prisma.schedule.deleteMany({ where: { employeeId: emp.id, date } }));
        }
        continue;
      }
      const scheduleData = {
        shiftType: def.shiftType,
        startTime: def.startTime,
        endTime: def.endTime,
        breakMinutes: def.breakMinutes,
      };
      operations.push(
        prisma.schedule.upsert({
          where: { employeeId_date: { employeeId: emp.id, date } },
          update: overwrite ? scheduleData : {},
          create: { employeeId: emp.id, date, ...scheduleData },
        })
      );
    }

    await prisma.$transaction(operations);
    totalOps += operations.length;
  }

  await auditLog((c as any).user.userId, overwrite ? 'UPDATE' : 'CREATE', 'schedule_auto_populate_all', null, null, { month, year, count: totalOps, overwrite });
  return c.json({ populated: totalOps, overwrite: !!overwrite });
});

// ===================== CRUD =====================

// Apply one shift to the filtered employees over a date range.
schedulesRouter.post('/autofill', requireRole('ADMIN', 'MANAGER', 'TEAM_LEADER'), async (c) => {
  const { employeeIds, startDate, endDate, shiftType, startTime, endTime, workDays, daysOff } =
    await c.req.json();

  const ids = Array.isArray(employeeIds)
    ? employeeIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)
    : [];
  if (ids.length === 0) return c.json({ error: 'Select at least one employee' }, 400);

  const allowed = await visibleEmployeeIds(c);
  const scopedIds = allowed === null ? ids : ids.filter((id) => allowed.includes(id));
  if (scopedIds.length === 0) {
    return c.json({ error: 'You can only schedule employees in your team' }, 403);
  }
  if (!startDate || !endDate) return c.json({ error: 'startDate and endDate are required' }, 400);

  const start = new Date(`${startDate}T00:00:00.000Z`);
  const end = new Date(`${endDate}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return c.json({ error: 'Invalid date range' }, 400);
  }

  const SHIFT_TYPES = ['MORNING', 'AFTERNOON', 'NIGHT', 'CUSTOM'] as const;
  if (!SHIFT_TYPES.includes(shiftType)) {
    return c.json({ error: 'shiftType must be MORNING, AFTERNOON, NIGHT or CUSTOM' }, 400);
  }
  if (!/^\d{2}:\d{2}$/.test(String(startTime)) || !/^\d{2}:\d{2}$/.test(String(endTime))) {
    return c.json({ error: 'startTime and endTime must be HH:mm' }, 400);
  }

  const dates: Date[] = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    dates.push(new Date(d));
  }
  if (dates.length > 366) return c.json({ error: 'Date range is too large' }, 400);

  // Working days come from the request (custom ranges) or, failing that, from
  // Settings → Schedule & Shifts.
  const parseDays = (value: unknown): number[] | null => {
    if (!Array.isArray(value)) return null;
    return [...new Set(value.map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))];
  };
  let requestedWorkDays = parseDays(workDays);
  let requestedDaysOff = parseDays(daysOff);

  if (!requestedWorkDays || !requestedDaysOff) {
    const settingRows = await (prisma as any).appSettings.findMany({
      where: { key: { in: ['schedule.work_days', 'schedule.days_off'] } },
    });
    const byKey = new Map<string, string>(settingRows.map((row: any) => [row.key, row.value]));
    const settingsWork = String(byKey.get('schedule.work_days') ?? '1,2,3,4,5')
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
    const settingsOff = String(byKey.get('schedule.days_off') ?? '0,6')
      .split(',')
      .map((value) => Number(value.trim()))
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
    requestedWorkDays = requestedWorkDays ?? settingsWork;
    requestedDaysOff = requestedDaysOff ?? settingsOff;
  }

  const workSet = new Set(requestedWorkDays);
  const offSet = new Set(requestedDaysOff);
  const workingDates = dates.filter(
    (date) => workSet.has(date.getUTCDay()) && !offSet.has(date.getUTCDay()),
  );

  const employees = await prisma.employee.findMany({
    where: { id: { in: scopedIds } },
    select: { id: true },
  });
  if (employees.length === 0) return c.json({ error: 'No matching employees' }, 404);

  const existing = await prisma.schedule.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, date: { gte: start, lte: end } },
    select: { id: true, employeeId: true, date: true },
  });
  const existingByCell = new Map(
    existing.map((row) => [`${row.employeeId}|${row.date.toISOString().slice(0, 10)}`, row.id]),
  );

  const type = shiftType as (typeof SHIFT_TYPES)[number];
  const updates: number[] = [];
  const creates: {
    employeeId: number;
    date: Date;
    shiftType: (typeof SHIFT_TYPES)[number];
    startTime: string;
    endTime: string;
    breakMinutes: number;
  }[] = [];

  // Rest days are non-working: clear any existing shift in the range.
  const restCells = new Set<string>();
  for (const employee of employees) {
    for (const date of dates) {
      if (offSet.has(date.getUTCDay())) {
        restCells.add(`${employee.id}|${date.toISOString().slice(0, 10)}`);
      }
    }
  }
  const clears = existing
    .filter((row) => restCells.has(`${row.employeeId}|${row.date.toISOString().slice(0, 10)}`))
    .map((row) => row.id);

  for (const employee of employees) {
    for (const date of workingDates) {
      const key = `${employee.id}|${date.toISOString().slice(0, 10)}`;
      const existingId = existingByCell.get(key);
      if (existingId) {
        updates.push(existingId);
      } else {
        creates.push({
          employeeId: employee.id,
          date,
          shiftType: type,
          startTime,
          endTime,
          breakMinutes: 60,
        });
      }
    }
  }

  await prisma.$transaction([
    ...updates.map((id) =>
      prisma.schedule.update({
        where: { id },
        data: { shiftType: type, startTime, endTime },
      }),
    ),
    ...(creates.length ? [prisma.schedule.createMany({ data: creates, skipDuplicates: true })] : []),
    ...(clears.length ? [prisma.schedule.deleteMany({ where: { id: { in: clears } } })] : []),
  ]);

  await auditLog((c as any).user.userId, 'UPDATE', 'schedule_autofill', null, null, {
    employeeIds: employees.map((e) => e.id),
    startDate,
    endDate,
    shiftType,
    startTime,
    endTime,
    created: creates.length,
    updated: updates.length,
    cleared: clears.length,
  });

  return c.json({ created: creates.length, updated: updates.length, cleared: clears.length });
});

// Bulk import of schedule cells (CSV import).
schedulesRouter.post('/import', requireRole('ADMIN', 'MANAGER', 'TEAM_LEADER'), async (c: any) => {
  const { rows } = await c.req.json();
  if (!Array.isArray(rows) || rows.length === 0) {
    return c.json({ error: 'No schedule rows to import' }, 400);
  }
  if (rows.length > 2000) {
    return c.json({ error: 'Too many rows (max 2000)' }, 400);
  }

  const allowed = await visibleEmployeeIds(c);

  const SHIFT_TYPES = ['MORNING', 'AFTERNOON', 'NIGHT', 'CUSTOM'] as const;
  type ShiftTypeValue = (typeof SHIFT_TYPES)[number];
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const timePattern = /^\d{2}:\d{2}$/;

  const entries: {
    employeeId: number;
    date: Date;
    shiftType?: ShiftTypeValue;
    startTime?: string;
    endTime?: string;
    notes?: string;
    clear?: boolean;
  }[] = [];
  let skipped = 0;

  for (const row of rows) {
    const employeeId = Number(row?.employeeId);
    const dateStr = String(row?.date ?? '');
    if (!Number.isInteger(employeeId) || employeeId <= 0 || !datePattern.test(dateStr)) {
      skipped++;
      continue;
    }

    const type = String(row?.shiftType ?? '').toUpperCase();
    const date = new Date(`${dateStr}T00:00:00.000Z`);

    if (type === 'OFF') {
      entries.push({ employeeId, date, clear: true });
      continue;
    }

    if (!SHIFT_TYPES.includes(type as ShiftTypeValue)) {
      skipped++;
      continue;
    }

    const startTime = String(row?.startTime ?? '');
    const endTime = String(row?.endTime ?? '');
    if (!timePattern.test(startTime) || !timePattern.test(endTime)) {
      skipped++;
      continue;
    }

    entries.push({
      employeeId,
      date,
      shiftType: type as ShiftTypeValue,
      startTime,
      endTime,
      notes: typeof row?.notes === 'string' && row.notes ? row.notes : undefined,
    });
  }

  if (entries.length === 0) {
    return c.json({ error: 'No valid schedule rows found' }, 400);
  }

  const scopedEntries =
    allowed === null ? entries : entries.filter((entry) => allowed.includes(entry.employeeId));
  if (scopedEntries.length === 0) {
    return c.json({ error: 'You can only import schedules for your team' }, 403);
  }

  let applied = 0;
  let cleared = 0;

  await prisma.$transaction(
    scopedEntries.map((entry) => {
      if (entry.clear) {
        cleared++;
        return prisma.schedule.deleteMany({
          where: { employeeId: entry.employeeId, date: entry.date },
        });
      }
      applied++;
      const data = {
        shiftType: entry.shiftType!,
        startTime: entry.startTime!,
        endTime: entry.endTime!,
        ...(entry.notes !== undefined ? { notes: entry.notes } : {}),
      };
      return prisma.schedule.upsert({
        where: { employeeId_date: { employeeId: entry.employeeId, date: entry.date } },
        update: data,
        create: { employeeId: entry.employeeId, date: entry.date, breakMinutes: 60, ...data },
      });
    }),
  );

  await auditLog(c.user.userId, 'UPDATE', 'schedule_import', null, null, {
    applied,
    cleared,
    skipped,
  });

  return c.json({ applied, cleared, skipped });
});

// Create schedule
schedulesRouter.post('/', requireRole('ADMIN', 'MANAGER', 'TEAM_LEADER'), async (c) => {
  const data = await c.req.json();

  const allowed = await visibleEmployeeIds(c);
  if (allowed !== null && !allowed.includes(Number(data.employeeId))) {
    return c.json({ error: 'You can only schedule employees in your team' }, 403);
  }

  const schedule = await prisma.schedule.create({
    data: {
      employeeId: data.employeeId,
      date: new Date(data.date),
      shiftType: data.shiftType || 'MORNING',
      startTime: data.startTime,
      endTime: data.endTime,
      breakMinutes: data.breakMinutes ?? 60,
      notes: data.notes,
    },
    include: {
      employee: {
        include: {
          user: { select: { id: true, fullName: true } },
        },
      },
    },
  });

  await auditLog((c as any).user.userId, 'CREATE', 'schedule', schedule.id, null, schedule);
  return c.json(schedule, 201);
});

// Update schedule
schedulesRouter.put('/:id', requireRole('ADMIN', 'MANAGER', 'TEAM_LEADER'), async (c) => {
  const id = parseInt(c.req.param('id'));
  const data = await c.req.json();

  const old = await prisma.schedule.findUnique({ where: { id } });
  if (!old) return c.json({ error: 'Schedule not found' }, 404);

  const allowed = await visibleEmployeeIds(c);
  if (allowed !== null && !allowed.includes(old.employeeId)) {
    return c.json({ error: 'You can only edit schedules for your team' }, 403);
  }

  const schedule = await prisma.schedule.update({
    where: { id },
    data: {
      shiftType: data.shiftType,
      startTime: data.startTime,
      endTime: data.endTime,
      breakMinutes: data.breakMinutes,
      notes: data.notes,
    },
    include: {
      employee: {
        include: {
          user: { select: { id: true, fullName: true } },
        },
      },
    },
  });

  await auditLog((c as any).user.userId, 'UPDATE', 'schedule', id, old, schedule);
  return c.json(schedule);
});

// Delete schedule
schedulesRouter.delete('/:id', requireRole('ADMIN', 'MANAGER', 'TEAM_LEADER'), async (c) => {
  const id = parseInt(c.req.param('id'));

  const old = await prisma.schedule.findUnique({ where: { id } });
  if (!old) return c.json({ error: 'Schedule not found' }, 404);

  const allowed = await visibleEmployeeIds(c);
  if (allowed !== null && !allowed.includes(old.employeeId)) {
    return c.json({ error: 'You can only delete schedules for your team' }, 403);
  }

  await prisma.schedule.delete({ where: { id } });
  await auditLog((c as any).user.userId, 'DELETE', 'schedule', id, old, null);

  return c.json({ message: 'Schedule deleted' });
});

export default schedulesRouter;
