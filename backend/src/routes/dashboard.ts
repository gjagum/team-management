import { Hono } from 'hono';
import { authMiddleware, requireRole } from '../middleware/auth.ts';
import { prisma } from '../db.ts';
import {
  PAID_LEAVE_TYPES,
  computePaidAllocation,
  configuredAllowance,
  roundDays,
} from '../services/leaveAllocation.ts';

const dashboardRouter = new Hono();
dashboardRouter.use('/*', authMiddleware);

const LEAVE_ENTITIES = ['leave_request', 'leave_balance'];
const OVERTIME_ENTITIES = ['overtime_record'];
const PEOPLE_ENTITIES = ['user', 'employee'];

function categoryOf(entityType: string): 'leave' | 'overtime' | 'employees' | 'system' {
  if (LEAVE_ENTITIES.includes(entityType)) return 'leave';
  if (OVERTIME_ENTITIES.includes(entityType)) return 'overtime';
  if (PEOPLE_ENTITIES.includes(entityType)) return 'employees';
  return 'system';
}

function summaryOf(action: string, entityType: string): string {
  const verb: Record<string, string> = {
    CREATE: 'created',
    UPDATE: 'updated',
    DELETE: 'deleted',
    APPROVE: 'approved',
    REJECT: 'declined',
    CANCEL: 'cancelled',
    GENERATE: 'generated',
    LOGIN: 'signed in',
  };
  const noun: Record<string, string> = {
    leave_request: 'a leave request',
    leave_balance: 'leave balances',
    overtime_record: 'an overtime record',
    user: 'a user account',
    employee: 'an employee profile',
    timesheet: 'a timesheet',
  };
  const v = verb[action] || action.toLowerCase();
  const n = noun[entityType] || entityType.replace(/_/g, ' ');
  return `${v.charAt(0).toUpperCase() + v.slice(1)} ${n}`;
}

/** Headline numbers for the admin dashboard. */
dashboardRouter.get('/stats', requireRole('ADMIN', 'MANAGER'), async (c) => {
  const now = new Date();
  const year = now.getFullYear();

  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(now);
  endOfDay.setHours(23, 59, 59, 999);
  const startOfMonth = new Date(year, now.getMonth(), 1);
  const startOfNextMonth = new Date(year, now.getMonth() + 1, 1);

  const [
    activeEmployees,
    onLeaveRows,
    pendingLeaves,
    pendingOvertime,
    balanceEmployees,
    usedBalances,
    vacationAllowance,
    sickAllowance,
    monthOvertime,
  ] = await Promise.all([
      prisma.employee.count({ where: { user: { isActive: true } } }),
      prisma.leaveRequest.findMany({
        where: { status: 'APPROVED', startDate: { lte: endOfDay }, endDate: { gte: startOfDay } },
        select: { employeeId: true },
      }),
      prisma.leaveRequest.count({ where: { status: 'PENDING' } }),
      prisma.overtimeRecord.count({ where: { status: 'PENDING' } }),
      prisma.employee.findMany({ select: { id: true, hireDate: true } }),
      prisma.leaveBalance.findMany({
        where: { year, leaveType: { in: [...PAID_LEAVE_TYPES] } },
        select: { usedLeaves: true },
      }),
      configuredAllowance('VACATION'),
      configuredAllowance('SICK'),
      prisma.overtimeRecord.findMany({
        where: { status: 'APPROVED', date: { gte: startOfMonth, lt: startOfNextMonth } },
        select: { hours: true },
      }),
    ]);

  const onLeaveToday = new Set(onLeaveRows.map((r) => r.employeeId)).size;

  const used = usedBalances.reduce((sum, b) => sum + Number(b.usedLeaves), 0);
  const total = roundDays(
    balanceEmployees.reduce(
      (sum, employee) =>
        sum +
        computePaidAllocation(employee.hireDate, year, vacationAllowance, now) +
        computePaidAllocation(employee.hireDate, year, sickAllowance, now),
      0,
    ),
  );
  const overtimeHours = monthOvertime.reduce((sum, r) => sum + Number(r.hours), 0);

  return c.json({
    activeEmployees,
    onLeaveToday,
    pendingLeaves,
    leaveUtilization: {
      used,
      total,
      percent: total > 0 ? Math.round((used / total) * 100) : 0,
    },
    pendingOvertime,
    overtimeThisMonth: {
      hours: Math.round(overtimeHours * 100) / 100,
      average: activeEmployees > 0 ? Math.round((overtimeHours / activeEmployees) * 100) / 100 : 0,
    },
  });
});

/** Recent activity feed built from the audit log, scoped by role. */
dashboardRouter.get('/activity', async (c) => {
  const category = (c.req.query('category') || 'all').toLowerCase();
  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(c.req.query('pageSize') || '10', 10) || 10));
  const actorUserId = c.user!.userId;
  const role = c.user!.role;

  const categoryWhere =
    category === 'leave'
      ? { entityType: { in: LEAVE_ENTITIES } }
      : category === 'overtime'
        ? { entityType: { in: OVERTIME_ENTITIES } }
        : category === 'employees'
          ? { entityType: { in: PEOPLE_ENTITIES } }
          : category === 'system'
            ? { entityType: { notIn: [...LEAVE_ENTITIES, ...OVERTIME_ENTITIES, ...PEOPLE_ENTITIES] } }
            : {};

  // Admin sees everything; managers/team leaders see themselves plus the
  // members of the teams they lead; employees see only their own actions.
  let visibility: any = {};
  if (role === 'MANAGER' || role === 'TEAM_LEADER') {
    const me = await prisma.employee.findUnique({ where: { userId: actorUserId } });
    const teams = me
      ? await prisma.team.findMany({
          where: { OR: [{ teamLeaderId: me.id }, { alternateApproverId: me.id }] },
          select: { id: true },
        })
      : [];
    const teamIds = teams.map((team) => team.id);
    const members = teamIds.length
      ? await prisma.employee.findMany({
          where: { teamId: { in: teamIds } },
          select: { userId: true },
        })
      : [];
    visibility = { userId: { in: [actorUserId, ...members.map((m) => m.userId)] } };
  } else if (role !== 'ADMIN') {
    visibility = { userId: actorUserId };
  }

  const where = { AND: [categoryWhere, visibility] };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { user: { select: { fullName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return c.json({
    total,
    page,
    pageSize,
    items: rows.map((row) => ({
      id: row.id,
      at: row.createdAt,
      actor: row.user.fullName,
      actorEmail: row.user.email,
      action: row.action,
      entityType: row.entityType,
      entityId: row.entityId,
      category: categoryOf(row.entityType),
      summary: summaryOf(row.action, row.entityType),
    })),
  });
});

export default dashboardRouter;
