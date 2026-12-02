import { Hono } from 'hono';
import { authMiddleware, requirePermission, requireRole, auditLog } from '../middleware/auth.ts';
import { prisma } from '../db.ts';
import bcrypt from 'bcryptjs';

const usersRouter = new Hono();

usersRouter.use('/*', authMiddleware);

usersRouter.get('/', requirePermission('users.read'), async (c) => {
  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true,
      createdAt: true,
      employee: {
        select: {
          employeeCode: true,
          department: true,
          position: true,
          hireDate: true,
          slackId: true,
          slackChannel: true,
          team: {
            select: {
              id: true,
              name: true,
              teamLeader: { select: { user: { select: { fullName: true } } } },
            },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });
  return c.json(users);
});

usersRouter.get('/:id', requirePermission('users.read'), async (c) => {
  const id = parseInt(c.req.param('id'));
  const user = await prisma.user.findUnique({
    where: { id },
    include: { employee: true },
  });
  if (!user) return c.json({ error: 'User not found' }, 404);
  return c.json(user);
});

usersRouter.post('/', requirePermission('users.create'), async (c) => {
  const data = await c.req.json();
  const passwordHash = await bcrypt.hash(data.password, 10);

  const result = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: data.email,
        passwordHash,
        fullName: data.fullName,
        role: data.role || 'EMPLOYEE',
        // One-time password change is required at the first sign-in.
        mustChangePassword: true,
      },
    });

    // Auto-generate employee code: EMP-<zero-padded user id>
    const employeeCode = data.employeeCode || `EMP-${String(user.id).padStart(5, '0')}`;

    const employee = await tx.employee.create({
      data: {
        userId: user.id,
        employeeCode,
        department: data.department || null,
        position: data.position || null,
        hireDate: data.hireDate ? new Date(data.hireDate) : new Date(),
        salary: data.salary || null,
        slackId: data.slackId || null,
        slackChannel: data.slackChannel || null,
      },
    });

    return { ...user, employee };
  });

  await auditLog(c.user!.userId, 'CREATE', 'user', result.id, null, result);

  return c.json(result, 201);
});

usersRouter.put('/:id', requirePermission('users.update'), async (c) => {
  const id = parseInt(c.req.param('id'));
  const data = await c.req.json();

  const oldUser = await prisma.user.findUnique({ where: { id }, include: { employee: true } });
  if (!oldUser) return c.json({ error: 'User not found' }, 404);

  // Slack ID lives on the employee profile
  if (data.slackId !== undefined) {
    const slackId = String(data.slackId || '').trim() || null;
    if (!oldUser.employee) {
      if (slackId) return c.json({ error: 'Activate an employee profile before setting a Slack ID' }, 400);
    } else if (slackId !== oldUser.employee.slackId) {
      const taken = slackId && (await prisma.employee.findUnique({ where: { slackId } }));
      if (taken && taken.id !== oldUser.employee.id) {
        return c.json({ error: 'That Slack ID is already linked to another employee' }, 409);
      }
      await prisma.employee.update({ where: { id: oldUser.employee.id }, data: { slackId } });
    }
  }

  // Other employee-profile fields edited from the Employees page
  const employeePatch: any = {};
  if (data.employeeCode !== undefined && data.employeeCode) employeePatch.employeeCode = data.employeeCode;
  if (data.position !== undefined) employeePatch.position = data.position || null;
  if (data.department !== undefined) employeePatch.department = data.department || null;
  if (data.slackChannel !== undefined) employeePatch.slackChannel = data.slackChannel || null;
  if (data.hireDate !== undefined && data.hireDate) employeePatch.hireDate = new Date(data.hireDate);
  if (data.salary !== undefined) {
    employeePatch.salary = data.salary === null || data.salary === '' ? null : Number(data.salary);
  }
  if (data.teamId !== undefined) employeePatch.teamId = data.teamId ? Number(data.teamId) : null;
  if (Object.keys(employeePatch).length > 0) {
    if (!oldUser.employee) {
      return c.json({ error: 'Activate an employee profile before editing employee details' }, 400);
    }
    try {
      await prisma.employee.update({ where: { id: oldUser.employee.id }, data: employeePatch });
    } catch (error: any) {
      if (error?.code === 'P2002') {
        return c.json({ error: 'That employee ID is already in use' }, 409);
      }
      throw error;
    }
  }

  const updateData: any = {};
  if (data.fullName) updateData.fullName = data.fullName;
  if (data.role) updateData.role = data.role;
  if (data.isActive !== undefined) updateData.isActive = data.isActive;
  if (data.password) {
    updateData.passwordHash = await bcrypt.hash(data.password, 10);
    // The temporary password must be replaced by the user at their next sign-in.
    updateData.mustChangePassword = true;
  }

  const user = await prisma.user.update({
    where: { id },
    data: updateData,
  });

  // A password set by an admin signs the account out everywhere; the next
  // sign-in uses the temporary password and forces a change.
  if (data.password) {
    await prisma.session.deleteMany({ where: { userId: id } });
  }

  await auditLog(c.user!.userId, 'UPDATE', 'user', id, oldUser, user);

  return c.json(user);
});

usersRouter.delete('/:id', requirePermission('users.delete'), async (c) => {
  const id = parseInt(c.req.param('id'));

  const oldUser = await prisma.user.findUnique({ where: { id }, include: { employee: true } });
  if (!oldUser) return c.json({ error: 'User not found' }, 404);

  // A user can't be deleted while an employee profile (and its records) reference it,
  // so clear the dependants in one transaction.
  await prisma.$transaction(async (tx) => {
    const employeeId = oldUser.employee?.id;
    if (employeeId) {
      await tx.team.updateMany({ where: { teamLeaderId: employeeId }, data: { teamLeaderId: null } });
      await tx.team.updateMany({ where: { alternateApproverId: employeeId }, data: { alternateApproverId: null } });
      await tx.leaveRequest.updateMany({ where: { reviewedBy: employeeId }, data: { reviewedBy: null } });
      await tx.overtimeRecord.updateMany({ where: { approvedBy: employeeId }, data: { approvedBy: null } });

      await tx.timeLog.deleteMany({ where: { employeeId } });
      await tx.leaveBalance.deleteMany({ where: { employeeId } });
      await tx.leaveRequest.deleteMany({ where: { employeeId } });
      await tx.overtimeRecord.deleteMany({ where: { employeeId } });
      await tx.schedule.deleteMany({ where: { employeeId } });
      await tx.defaultSchedule.deleteMany({ where: { employeeId } });
      await tx.employeeDocument.deleteMany({ where: { employeeId } });
      await tx.onboardingTask.deleteMany({ where: { employeeId } });
      await tx.employee.delete({ where: { id: employeeId } });
    }

    await tx.session.deleteMany({ where: { userId: id } });
    await tx.auditLog.deleteMany({ where: { userId: id } });
    await tx.user.delete({ where: { id } });
  });

  await auditLog(c.user!.userId, 'DELETE', 'user', id, oldUser, null);

  return c.json({ message: 'User deleted' });
});

// Create employee profile for an existing user who doesn't have one
usersRouter.post('/:id/activate-employee', requirePermission('employees.create'), async (c) => {
  const id = parseInt(c.req.param('id'));
  const data = await c.req.json();

  const user = await prisma.user.findUnique({
    where: { id },
    include: { employee: true },
  });

  if (!user) return c.json({ error: 'User not found' }, 404);
  if (user.employee) return c.json({ error: 'User already has an employee profile' }, 400);

  const employeeCode = data.employeeCode || `EMP-${String(user.id).padStart(5, '0')}`;

  const employee = await prisma.employee.create({
    data: {
      userId: user.id,
      employeeCode,
      department: data.department || null,
      position: data.position || null,
      hireDate: data.hireDate ? new Date(data.hireDate) : new Date(),
      salary: data.salary || null,
      slackId: data.slackId || null,
      slackChannel: data.slackChannel || null,
    },
  });

  await auditLog(c.user!.userId, 'CREATE', 'employee', employee.id, null, employee);

  return c.json(employee, 201);
});

export default usersRouter;

