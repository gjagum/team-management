import { Hono } from "hono";
import {
  authMiddleware,
  requirePermission,
  requireRole,
  auditLog,
} from "../middleware/auth.ts";
import { prisma } from "../db.ts";
import {
  PAID_LEAVE_TYPES,
  type PaidLeaveType,
  computePaidAllocation,
  configuredAllowance,
} from "../services/leaveAllocation.ts";

const leavesRouter = new Hono();

leavesRouter.use("/*", authMiddleware);

// Helper: get employee record from the authenticated user's ID
async function getEmployeeByUserId(userId: number) {
  return prisma.employee.findUnique({ where: { userId } });
}

/**
 * Employees whose leave records the caller may see/act on.
 *   ADMIN                  -> null (everyone)
 *   MANAGER / TEAM_LEADER  -> own record + members of teams they lead/alternate
 *   EMPLOYEE               -> only themselves
 */
async function visibleEmployeeIds(c: any): Promise<number[] | null> {
  const { userId, role } = c.user;
  if (role === "ADMIN") return null;

  const me = await prisma.employee.findUnique({ where: { userId } });
  if (!me) return [];

  if (role === "MANAGER" || role === "TEAM_LEADER") {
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

// Helper: compute accrued leave balance using incremental approach (Earn as you work)
function computeAccruedLeaves(hireDate: Date, annualAllowance: number): number {
  const now = new Date();
  const currentYear = now.getFullYear();
  const startOfYear = new Date(currentYear, 0, 1);

  // Effective start date for calculation (cannot be before Jan 1st of current year)
  const effectiveStartDate = hireDate > startOfYear ? hireDate : startOfYear;

  // If hired in the future, no accrual yet
  if (effectiveStartDate > now) return 0;

  // Calculate total days in current year
  const endOfYear = new Date(currentYear, 11, 31);
  const totalDaysInYear =
    Math.ceil(
      (endOfYear.getTime() - startOfYear.getTime()) / (1000 * 60 * 60 * 24),
    ) + 1;

  // Calculate days worked from effective start until today
  // We use Math.floor to ensure today's hire shows 0
  const msWorked = now.getTime() - effectiveStartDate.getTime();
  const daysWorked = Math.floor(msWorked / (1000 * 60 * 60 * 24));

  if (daysWorked <= 0) return 0;

  const accrued = (daysWorked / totalDaysInYear) * annualAllowance;

  // Return result with 2 decimal places precision
  return Math.round(accrued * 100) / 100;
}

const LEAVE_TYPE_LABELS: Record<string, string> = {
  VACATION: "Paid Vacation Leave",
  SICK: "Paid Sick Leave",
  UNPAID: "Unpaid Leave",
};

// Admin-configured leave policies (Settings → Leave Management).
async function getLeaveSetting(key: string): Promise<string | undefined> {
  const setting = await (prisma as any).appSettings.findUnique({ where: { key } });
  return setting?.value;
}

async function leaveRequiresApproval(): Promise<boolean> {
  return (await getLeaveSetting("leave.require_approval")) !== "false";
}

async function ensureBalance(employeeId: number, year: number, leaveType: PaidLeaveType) {
  const existing = await prisma.leaveBalance.findUnique({
    where: { employeeId_year_leaveType: { employeeId, year, leaveType } },
  });
  if (existing) return existing;
  return prisma.leaveBalance.create({
    data: {
      employeeId,
      year,
      leaveType,
      totalLeaves: await configuredAllowance(leaveType),
      usedLeaves: 0,
    },
  });
}

function normalizeLeaveType(value: unknown): string {
  const raw = String(value ?? "").toUpperCase().replace(/\s+/g, "_");
  if (["VACATION", "ANNUAL", "PAID_VACATION_LEAVE", "PAID_VACATION"].includes(raw)) return "VACATION";
  if (["SICK", "PAID_SICK_LEAVE", "PAID_SICK"].includes(raw)) return "SICK";
  if (["UNPAID", "UNPAID_LEAVE", "WITHOUT_PAY"].includes(raw)) return "UNPAID";
  return raw || "VACATION";
}

leavesRouter.get("/", requirePermission("leaves.read"), async (c) => {
  const employee = await getEmployeeByUserId(c.user!.userId);

  // Admins and managers see all; employees only see their own
  const where =
    c.user!.role === "ADMIN" || c.user!.role === "MANAGER"
      ? {}
      : { employeeId: employee?.id };

  const leaves = await prisma.leaveRequest.findMany({
    where,
    include: {
      employee: {
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
            },
          },
        },
      },
      approver: {
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
            },
          },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });
  return c.json(leaves);
});

// Scoped leave applications used by Company/Team Leave monitoring.
leavesRouter.get("/applications", requirePermission("leaves.read"), async (c) => {
  const allowed = await visibleEmployeeIds(c);

  const applications = await prisma.leaveRequest.findMany({
    where: allowed === null ? {} : { employeeId: { in: allowed } },
    include: {
      employee: {
        include: {
          user: { select: { id: true, fullName: true, email: true } },
          team: { select: { id: true, name: true } },
        },
      },
      approver: {
        include: {
          user: { select: { id: true, fullName: true } },
        },
      },
    },
    orderBy: { createdAt: "desc" },
  });

  return c.json(applications);
});

leavesRouter.get(
  "/my-requests",
  requirePermission("leaves.read"),
  async (c) => {
    const employee = await getEmployeeByUserId(c.user!.userId);
    if (!employee) return c.json({ error: "No employee profile found" }, 400);

    const leaves = await prisma.leaveRequest.findMany({
      where: { employeeId: employee.id },
      include: {
        approver: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return c.json(leaves);
  },
);

leavesRouter.get("/balance", requirePermission("leaves.read"), async (c) => {
  const employee = await getEmployeeByUserId(c.user!.userId);
  if (!employee) return c.json({ error: "No employee profile found" }, 400);

  const year = parseInt(
    c.req.query("year") || new Date().getFullYear().toString(),
  );

  const vacation = await ensureBalance(employee.id, year, "VACATION");
  const sick = await ensureBalance(employee.id, year, "SICK");

  const vacationTotal = computePaidAllocation(
    employee.hireDate,
    year,
    await configuredAllowance("VACATION"),
  );
  const sickTotal = computePaidAllocation(
    employee.hireDate,
    year,
    await configuredAllowance("SICK"),
  );

  const toSummary = (row: any, total: number) => ({
    id: row.id,
    leaveType: row.leaveType,
    year: row.year,
    totalLeaves: total,
    usedLeaves: Number(row.usedLeaves),
    availableLeaves: Math.max(0, total - Number(row.usedLeaves)),
  });

  return c.json({
    // Legacy shape (used by the dashboard cards) reflects the vacation allocation.
    ...toSummary(vacation, vacationTotal),
    types: {
      VACATION: toSummary(vacation, vacationTotal),
      SICK: toSummary(sick, sickTotal),
    },
  });
});

// Per-employee allocations for the Monitor Leaves matrix.
// Admins see everyone; managers/team leaders see only the teams they lead.
leavesRouter.get("/overview", requirePermission("leaves.read"), async (c) => {
  const year = parseInt(c.req.query("year") || new Date().getFullYear().toString());
  const role = c.user!.role;

  let where: any = {};
  if (role !== "ADMIN") {
    const me = await getEmployeeByUserId(c.user!.userId);
    if (!me) return c.json([]);
    const teams = await prisma.team.findMany({
      where: { OR: [{ teamLeaderId: me.id }, { alternateApproverId: me.id }] },
      select: { id: true },
    });
    const teamIds = teams.map((t) => t.id);
    if (teamIds.length === 0) return c.json([]);
    where = { teamId: { in: teamIds } };
  }

  const employees = await prisma.employee.findMany({
    where,
    include: {
      user: { select: { fullName: true, email: true, role: true } },
      team: { select: { id: true, name: true } },
    },
    orderBy: { employeeCode: "asc" },
  });

  const [vacationAllowance, sickAllowance] = await Promise.all([
    configuredAllowance("VACATION"),
    configuredAllowance("SICK"),
  ]);

  const rows = await Promise.all(
    employees.map(async (employee) => {
      const vacation = await ensureBalance(employee.id, year, "VACATION");
      const sick = await ensureBalance(employee.id, year, "SICK");
      const vacationTotal = computePaidAllocation(employee.hireDate, year, vacationAllowance);
      const sickTotal = computePaidAllocation(employee.hireDate, year, sickAllowance);
      const summary = (row: any, total: number) => ({
        totalLeaves: total,
        usedLeaves: Number(row.usedLeaves),
        availableLeaves: Math.max(0, total - Number(row.usedLeaves)),
      });
      return {
        employeeId: employee.id,
        employeeCode: employee.employeeCode,
        name: employee.user.fullName,
        email: employee.user.email,
        team: employee.team?.name ?? null,
        hireDate: employee.hireDate,
        year,
        vacation: summary(vacation, vacationTotal),
        sick: summary(sick, sickTotal),
      };
    }),
  );

  return c.json(rows);
});

// Set an employee's allocation for one paid leave type (used by CSV import).
leavesRouter.put("/allocations/:employeeId", requirePermission("leaves.manage_balances"), async (c) => {
  const employeeId = parseInt(c.req.param("employeeId"));
  const data = await c.req.json();
  const leaveType = normalizeLeaveType(data.leaveType) as PaidLeaveType;
  if (!PAID_LEAVE_TYPES.includes(leaveType)) {
    return c.json({ error: "leaveType must be VACATION or SICK" }, 400);
  }
  const year = Number(data.year) || new Date().getFullYear();
  const totalLeaves = Number(data.totalLeaves);
  if (!Number.isFinite(totalLeaves) || totalLeaves < 0) {
    return c.json({ error: "totalLeaves must be a non-negative number" }, 400);
  }

  const employee = await prisma.employee.findUnique({ where: { id: employeeId } });
  if (!employee) return c.json({ error: "Employee not found" }, 404);

  const balance = await prisma.leaveBalance.upsert({
    where: { employeeId_year_leaveType: { employeeId, year, leaveType } },
    update: { totalLeaves },
    create: { employeeId, year, leaveType, totalLeaves, usedLeaves: 0 },
  });

  await auditLog(c.user!.userId, "UPDATE", "leave_balance", balance.id, null, balance);
  return c.json(balance);
});

leavesRouter.post("/", requirePermission("leaves.create"), async (c) => {
  const employee = await getEmployeeByUserId(c.user!.userId);
  if (!employee)
    return c.json(
      {
        error:
          "No employee profile found. Please ask an admin to activate your employee profile.",
      },
      400,
    );

  const data = await c.req.json();

  if (!data.startDate || !data.endDate) {
    return c.json({ error: "Start date and end date are required" }, 400);
  }

  const startDate = new Date(data.startDate);
  const endDate = new Date(data.endDate);

  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    return c.json(
      { error: "Invalid date format. Please provide valid dates." },
      400,
    );
  }

  if (endDate < startDate) {
    return c.json({ error: "End date must be on or after start date" }, 400);
  }

  // Minimum advance notice configured by Admin (Settings → Leave Management).
  const minAdvanceSetting = await getLeaveSetting("leave.min_advance_days");
  const minAdvanceDays = parseInt(minAdvanceSetting ?? "", 10);
  if (Number.isFinite(minAdvanceDays) && minAdvanceDays > 0) {
    const now = new Date();
    const earliest = new Date(now.getFullYear(), now.getMonth(), now.getDate() + minAdvanceDays);
    const startDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    if (startDay.getTime() < earliest.getTime()) {
      return c.json(
        {
          error: `Leave requests must be submitted at least ${minAdvanceDays} day(s) in advance`,
        },
        400,
      );
    }
  }

  const days =
    Math.ceil(
      (endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24),
    ) + 1;

  // Paid vs unpaid depends on the requested leave type and its own allocation.
  const currentYear = new Date().getFullYear();
  const leaveType = normalizeLeaveType(data.leaveType);
  const isPaidType = PAID_LEAVE_TYPES.includes(leaveType as PaidLeaveType);

  let paidDays = 0;
  let unpaidDays = days;
  let paidBalanceId: number | null = null;
  if (isPaidType) {
    const balance = await ensureBalance(employee.id, currentYear, leaveType as PaidLeaveType);
    paidBalanceId = balance.id;
    const allowance = computePaidAllocation(
      employee.hireDate,
      currentYear,
      await configuredAllowance(leaveType as PaidLeaveType),
    );
    const available = Math.max(0, allowance - Number(balance.usedLeaves));
    paidDays = Math.max(0, Math.min(days, available));
    unpaidDays = days - paidDays;
  }

  // Check for overlapping requests (PENDING or APPROVED)
  const overlappingRequest = await prisma.leaveRequest.findFirst({
    where: {
      employeeId: employee.id,
      status: { in: ["PENDING", "APPROVED"] },
      OR: [
        {
          startDate: { lte: endDate },
          endDate: { gte: startDate },
        },
      ],
    },
  });

  if (overlappingRequest) {
    return c.json(
      {
        error:
          "You already have a pending or approved leave request for these dates",
      },
      400,
    );
  }

  const requireApproval = await leaveRequiresApproval();

  try {
    const leaveRequest = await prisma.leaveRequest.create({
      data: {
        employeeId: employee.id,
        leaveType,
        startDate,
        endDate,
        days,
        paidDays,
        unpaidDays,
        reason: data.reason,
        status: requireApproval ? "PENDING" : "APPROVED",
      },
    });

    // Auto-approved requests consume their paid allocation immediately,
    // mirroring the approve handler.
    if (!requireApproval && paidBalanceId !== null && paidDays > 0) {
      await prisma.leaveBalance.update({
        where: { id: paidBalanceId },
        data: { usedLeaves: { increment: paidDays } },
      });
    }

    return c.json(leaveRequest);
  } catch (error) {
    console.error("Failed to create leave request:", error);
    return c.json({ error: "Failed to create leave request" }, 500);
  }
});

leavesRouter.patch(
  "/:id/approve",
  requirePermission("leaves.approve"),
  async (c) => {
    const id = parseInt(c.req.param("id"));
    const data = await c.req.json();

    const employee = await getEmployeeByUserId(c.user!.userId);
    if (!employee) return c.json({ error: "No employee profile found" }, 400);

    const oldLeave = await prisma.leaveRequest.findUnique({
      where: { id },
      include: { employee: { select: { teamId: true } } },
    });
    if (!oldLeave) return c.json({ error: "Leave request not found" }, 404);

    // Admins can review anyone; managers/team leaders only their teams.
    const allowed = await visibleEmployeeIds(c);
    if (allowed !== null && !allowed.includes(oldLeave.employeeId)) {
      return c.json(
        { error: "You can only review leave requests from your team members" },
        403,
      );
    }
    if (oldLeave.status !== "PENDING") {
      return c.json({ error: "Only pending leave requests can be reviewed" }, 400);
    }

    const leave = await prisma.leaveRequest.update({
      where: { id },
      data: {
        status: data.status === "approved" ? "APPROVED" : "REJECTED",
        reviewedBy: employee.id,
        reviewedAt: new Date(),
        reviewNotes: data.reviewNotes,
      },
    });

    if (data.status === "approved") {
      const year = new Date(leave.startDate).getFullYear();
      const type = normalizeLeaveType(leave.leaveType) as PaidLeaveType;
      // Only paid categories consume an allocation.
      if (PAID_LEAVE_TYPES.includes(type)) {
        const balance = await ensureBalance(leave.employeeId, year, type);
        await prisma.leaveBalance.update({
          where: { id: balance.id },
          data: { usedLeaves: { increment: leave.paidDays } },
        });
      }
    }

    await auditLog(
      c.user!.userId,
      "APPROVE",
      "leave_request",
      id,
      oldLeave,
      leave,
    );

    return c.json(leave);
  },
);

leavesRouter.delete(
  "/:id",
  requireRole("ADMIN", "MANAGER", "TEAM_LEADER", "EMPLOYEE"),
  async (c) => {
    const id = parseInt(c.req.param("id"));

    const oldLeave = await prisma.leaveRequest.findUnique({ where: { id } });
    if (!oldLeave) return c.json({ error: "Leave request not found" }, 404);

    const allowed = await visibleEmployeeIds(c);
    if (allowed !== null && !allowed.includes(oldLeave.employeeId)) {
      return c.json({ error: "You can only cancel leave requests for your team" }, 403);
    }
    if (oldLeave.status !== "PENDING") {
      return c.json({ error: "Only pending leave requests can be cancelled" }, 400);
    }

    await prisma.leaveRequest.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await auditLog(c.user!.userId, "CANCEL", "leave_request", id, oldLeave, null);

    return c.json({ message: "Leave request cancelled" });
  },
);

export default leavesRouter;
