import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import api from '../services/api.ts';
import { LeaveRequest, LeaveBalance, LeaveOverviewRow } from '../types/index.ts';
import { formatDate, getStatusColor } from '../utils/helpers.tsx';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useNotification } from '../contexts/NotificationContext.tsx';
import Pagination from '../components/Pagination.tsx';

type LeaveView = 'apply' | 'monitor';

const LEAVE_TYPE_LABEL: Record<string, string> = {
  VACATION: 'Paid Vacation Leave',
  ANNUAL: 'Paid Vacation Leave',
  SICK: 'Paid Sick Leave',
  UNPAID: 'Unpaid Leave',
  PERSONAL: 'Personal Leave',
};

const labelFor = (type: string) => LEAVE_TYPE_LABEL[String(type).toUpperCase()] || type;

interface LeaveApplicationRow {
  id: number;
  employeeId: number;
  leaveType: string;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  employee: {
    user: { fullName: string; email?: string };
    team?: { id: number; name: string } | null;
  };
}

export default function Leaves() {
  const { showNotification } = useNotification();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [balance, setBalance] = useState<LeaveBalance | null>(null);
  const [overview, setOverview] = useState<LeaveOverviewRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [personalPage, setPersonalPage] = useState(1);
  const [companyPage, setCompanyPage] = useState(1);
  const [applicationPage, setApplicationPage] = useState(1);
  const [teamFilter, setTeamFilter] = useState('ALL');
  const [nameFilters, setNameFilters] = useState<number[]>([]);
  const [nameMenuOpen, setNameMenuOpen] = useState(false);
  const [nameSearch, setNameSearch] = useState('');
  const [appStartDate, setAppStartDate] = useState('');
  const [appEndDate, setAppEndDate] = useState('');
  const [appType, setAppType] = useState<'ALL' | 'VACATION' | 'SICK' | 'UNPAID'>('ALL');
  const [appStatus, setAppStatus] = useState<'ALL' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED'>('PENDING');
  const [applications, setApplications] = useState<LeaveApplicationRow[]>([]);
  const PAGE_SIZE = 10;
  const [formData, setFormData] = useState({
    leaveType: 'VACATION',
    startDate: '',
    endDate: '',
    reason: '',
  });

  // The sidebar drives the view: /leaves = Apply, /leaves/monitor = Monitor.
  const view: LeaveView = location.pathname.replace(/\/+$/, '').endsWith('/leaves/monitor')
    ? 'monitor'
    : 'apply';

  const canMonitor = user?.role === 'ADMIN' || user?.role === 'MANAGER' || user?.role === 'TEAM_LEADER';

  const fetchData = React.useCallback(async (signal?: AbortSignal) => {
    try {
      const currentYear = new Date().getFullYear();
      const [leavesRes, balanceRes] = await Promise.all([
        api.get<LeaveRequest[]>('/leaves', { signal }),
        api.get<LeaveBalance>(`/leaves/balance?year=${currentYear}`, { signal }).catch(() => ({ data: null })),
      ]);
      setLeaves(leavesRes.data);
      setBalance(balanceRes.data);
    } catch (error: any) {
      if (error.name === 'CanceledError' || error.name === 'AbortError') return;
      console.error('Failed to fetch leaves:', error);
      showNotification('Failed to load leave records', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchOverview = React.useCallback(async (signal?: AbortSignal) => {
    if (!canMonitor) return;
    try {
      const res = await api.get<LeaveOverviewRow[]>('/leaves/overview', { signal });
      setOverview(res.data);
    } catch (error: any) {
      if (error?.name === 'CanceledError' || error?.name === 'AbortError') return;
      console.error('Failed to fetch leave overview:', error);
    }
  }, [canMonitor]);

  const fetchApplications = React.useCallback(async (signal?: AbortSignal) => {
    if (!canMonitor) return;
    try {
      const res = await api.get<LeaveApplicationRow[]>('/leaves/applications', { signal });
      setApplications(res.data);
    } catch (error: any) {
      if (error?.name === 'CanceledError' || error?.name === 'AbortError') return;
      console.error('Failed to fetch leave applications:', error);
    }
  }, [canMonitor]);

  useEffect(() => {
    const controller = new AbortController();
    fetchData(controller.signal);
    fetchOverview(controller.signal);
    fetchApplications(controller.signal);
    return () => controller.abort();
  }, [fetchData, fetchOverview, fetchApplications]);

  useEffect(() => {
    if ((location.state as { openNew?: boolean } | null)?.openNew) {
      setShowModal(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.state, location.pathname, navigate]);

  const vacation = balance?.types?.VACATION;
  const sick = balance?.types?.SICK;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/leaves', formData);
      setShowModal(false);
      setFormData({ leaveType: 'VACATION', startDate: '', endDate: '', reason: '' });
      showNotification('Leave request submitted successfully', 'success');
      fetchData();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to create leave request', 'error');
    }
  };

  const handleApproveReject = async (id: number, status: 'approved' | 'rejected') => {
    try {
      await api.patch(`/leaves/${id}/approve`, { status });
      showNotification(`Leave request ${status} successfully`, 'success');
      fetchData();
      fetchOverview();
      fetchApplications();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to update leave request', 'error');
    }
  };

  const handleCancel = async (id: number) => {
    if (!confirm('Are you sure you want to cancel this leave request?')) return;
    try {
      await api.delete(`/leaves/${id}`);
      showNotification('Leave request cancelled', 'success');
      fetchData();
      fetchOverview();
      fetchApplications();
    } catch (error: any) {
      showNotification(error.response?.data?.error || 'Failed to cancel leave request', 'error');
    }
  };

  const handleExport = () => {
    const header = ['Team', 'Name', 'Type', 'Total Allocation', 'Used Days', 'Available Days'];
    const rows = balanceRows.map((row) => [
      row.team || '',
      row.name,
      row.type,
      row.total.toFixed(1),
      row.used.toFixed(1),
      row.available.toFixed(1),
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `leave-balances-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const myLeaves = useMemo(
    () =>
      canMonitor
        ? leaves
        : leaves.filter((l) => l.employeeId === user?.employee?.id),
    [leaves, canMonitor, user?.employee?.id],
  );

  const pagedLeaves = myLeaves.slice((personalPage - 1) * PAGE_SIZE, personalPage * PAGE_SIZE);

  const handleExportPersonal = () => {
    const header = ['Type', 'Start Date', 'End Date', 'Duration', 'Reason', 'Status'];
    const rows = myLeaves.map((l) => [
      labelFor(l.leaveType),
      l.startDate.slice(0, 10),
      l.endDate.slice(0, 10),
      Number(l.days).toFixed(2),
      l.reason ?? '',
      l.status,
    ]);
    const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const csv = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `personal-leave-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const isAdmin = user?.role === 'ADMIN';
  const monitorTitle = isAdmin ? 'Company Leave' : 'Team Leave';
  const monitorCaption = isAdmin
    ? 'Pending leave applications and leave balances of all employees.'
    : 'Pending leave applications and leave balances of your team.';

  const teamNames = useMemo(() => {
    const names = new Set<string>();
    overview.forEach((row) => {
      if (row.team) names.add(row.team);
    });
    applications.forEach((app) => {
      if (app.employee.team?.name) names.add(app.employee.team.name);
    });
    return [...names].sort();
  }, [overview, applications]);

  const hasUnassigned = useMemo(
    () => overview.some((row) => !row.team) || applications.some((app) => !app.employee.team),
    [overview, applications],
  );

  const teamScopedOverview = useMemo(() => {
    if (teamFilter === 'ALL') return overview;
    if (teamFilter === 'NONE') return overview.filter((row) => !row.team);
    return overview.filter((row) => row.team === teamFilter);
  }, [overview, teamFilter]);

  const nameOptions = useMemo(() => {
    const map = new Map<number, string>();
    teamScopedOverview.forEach((row) => map.set(row.employeeId, row.name));
    applications.forEach((app) => {
      const matchesTeam =
        teamFilter === 'ALL' ||
        (teamFilter === 'NONE' ? !app.employee.team : app.employee.team?.name === teamFilter);
      if (matchesTeam && !map.has(app.employeeId)) {
        map.set(app.employeeId, app.employee.user.fullName);
      }
    });
    return [...map.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [teamScopedOverview, applications, teamFilter]);

  // Drop name selections that no longer match the team filter.
  useEffect(() => {
    setNameFilters((prev) => prev.filter((id) => nameOptions.some((option) => option.id === id)));
  }, [nameOptions]);

  const filteredApplications = useMemo(() => {
    const typeOf = (value: string) => {
      const raw = String(value).toUpperCase();
      if (['ANNUAL', 'PAID_VACATION_LEAVE', 'PAID_VACATION'].includes(raw)) return 'VACATION';
      return raw;
    };

    return applications.filter((app) => {
      if (appStatus !== 'ALL' && app.status !== appStatus) return false;
      if (appType !== 'ALL' && typeOf(app.leaveType) !== appType) return false;
      if (teamFilter === 'NONE') {
        if (app.employee.team) return false;
      } else if (teamFilter !== 'ALL') {
        if (app.employee.team?.name !== teamFilter) return false;
      }
      if (nameFilters.length > 0 && !nameFilters.includes(app.employeeId)) return false;
      if (appStartDate && app.endDate.slice(0, 10) < appStartDate) return false;
      if (appEndDate && app.startDate.slice(0, 10) > appEndDate) return false;
      return true;
    });
  }, [applications, appStatus, appType, teamFilter, nameFilters, appStartDate, appEndDate]);

  const pagedApplications = filteredApplications.slice(
    (applicationPage - 1) * PAGE_SIZE,
    applicationPage * PAGE_SIZE,
  );

  const balanceRows = useMemo(() => {
    return teamScopedOverview
      .filter((row) => nameFilters.length === 0 || nameFilters.includes(row.employeeId))
      .flatMap((row) => {
        const rows: {
          key: string;
          team: string | null | undefined;
          name: string;
          type: string;
          total: number;
          used: number;
          available: number;
        }[] = [];

        if (appType === 'ALL' || appType === 'VACATION') {
          rows.push({
            key: `${row.employeeId}-VACATION`,
            team: row.team,
            name: row.name,
            type: 'Paid Vacation Leave',
            total: Number(row.vacation.totalLeaves),
            used: Number(row.vacation.usedLeaves),
            available: Number(row.vacation.availableLeaves),
          });
        }

        if (appType === 'ALL' || appType === 'SICK') {
          rows.push({
            key: `${row.employeeId}-SICK`,
            team: row.team,
            name: row.name,
            type: 'Paid Sick Leave',
            total: Number(row.sick.totalLeaves),
            used: Number(row.sick.usedLeaves),
            available: Number(row.sick.availableLeaves),
          });
        }

        return rows;
      });
  }, [teamScopedOverview, nameFilters, appType]);

  const pagedBalanceRows = balanceRows.slice((companyPage - 1) * PAGE_SIZE, companyPage * PAGE_SIZE);

  const balanceCardEmployees = useMemo(
    () =>
      teamScopedOverview.filter(
        (row) => nameFilters.length === 0 || nameFilters.includes(row.employeeId),
      ),
    [teamScopedOverview, nameFilters],
  );

  const balanceCardTotals = useMemo(
    () =>
      balanceCardEmployees.reduce(
        (acc, row) => ({
          vacation: {
            total: acc.vacation.total + Number(row.vacation.totalLeaves),
            used: acc.vacation.used + Number(row.vacation.usedLeaves),
            available: acc.vacation.available + Number(row.vacation.availableLeaves),
          },
          sick: {
            total: acc.sick.total + Number(row.sick.totalLeaves),
            used: acc.sick.used + Number(row.sick.usedLeaves),
            available: acc.sick.available + Number(row.sick.availableLeaves),
          },
        }),
        {
          vacation: { total: 0, used: 0, available: 0 },
          sick: { total: 0, used: 0, available: 0 },
        },
      ),
    [balanceCardEmployees],
  );

  useEffect(() => {
    setApplicationPage(1);
  }, [teamFilter, nameFilters, appType, appStartDate, appEndDate, appStatus]);

  useEffect(() => {
    setCompanyPage(1);
  }, [teamFilter, nameFilters, appType]);

  const toggleNameFilter = (id: number) => {
    setNameFilters((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id],
    );
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <span className="material-symbols-outlined animate-spin text-primary text-4xl">progress_activity</span>
      </div>
    );
  }

  // Employees can't open the allocation matrix.
  if (view === 'monitor' && !canMonitor) {
    return <Navigate to="/leaves" replace />;
  }

  const th = 'px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] whitespace-nowrap';
  const td = 'px-4 py-1.5 text-xs text-zinc-600 align-middle';
  // Company/Team Leave tables are denser still.
  const mth = 'px-3 py-1.5 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] whitespace-nowrap';
  const mtd = 'px-3 py-1 text-xs text-zinc-600';
  // Same footprint for the toolbar buttons; only the purple shade differs.
  const actionButton = 'btn-toolbar active:scale-95';

  const summaryCard = (label: string, value: string, accent: string) => (
    <div className={`bg-surface-container-low px-3 py-3 rounded-lg flex flex-col justify-between h-24 border-b-4 ${accent}`}>
      <span className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] leading-tight">{label}</span>
      <h3 className="text-2xl font-black text-on-surface tracking-tighter">{value}</h3>
    </div>
  );

  // Compact variant used by the Company/Team Leave summary cards.
  const compactSummaryCard = (label: string, value: string, accent: string) => (
    <div className={`bg-surface-container-low px-2 py-2 rounded-lg flex flex-col justify-between h-20 border-b-4 ${accent}`}>
      <span className="text-[8px] font-black text-zinc-700 uppercase tracking-[0.05em] leading-tight whitespace-nowrap">{label}</span>
      <h3 className="text-xl font-black text-on-surface tracking-tighter">{value}</h3>
    </div>
  );

  const allocationSection = (
    title: string,
    data: { totalLeaves: number; usedLeaves: number; availableLeaves: number } | undefined,
  ) => (
    <div className="border border-zinc-200 rounded-xl p-5 bg-surface-container-lowest">
      <h2 className="text-base font-black text-on-surface tracking-tight mb-3">{title}</h2>
      <div className="grid grid-cols-3 gap-3">
        {summaryCard('Total Allocation', Number(data?.totalLeaves ?? 0).toFixed(1), 'border-primary/20')}
        {summaryCard('Used Days', Number(data?.usedLeaves ?? 0).toFixed(1), 'border-amber-200')}
        {summaryCard('Available Days', Number(data?.availableLeaves ?? 0).toFixed(1), 'border-emerald-200')}
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
          <h1 className="text-4xl md:text-5xl font-black text-on-surface tracking-tighter">
            {view === 'monitor' ? monitorTitle : 'Personal Leave'}
          </h1>
          <p className="text-zinc-500 mt-1 whitespace-nowrap">
            {view === 'monitor'
              ? monitorCaption
              : 'Leave application, balances and records.'}
          </p>
        </div>
        {view === 'apply' && (
          <button
            onClick={() => setShowModal(true)}
            className={`${actionButton} primary-gradient text-white shadow-lg shadow-primary/20`}
          >
            <span className="material-symbols-outlined text-lg">add</span>
            <span>Apply Leave</span>
          </button>
        )}
      </div>

      {/* Sub-menu lives in the sidebar under Leave */}

      {view === 'apply' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {allocationSection('Paid Vacation Leave', vacation)}
            {allocationSection('Paid Sick Leave', sick)}
          </div>

          {/* Applied leaves */}
          <div className="flex items-center justify-end">
            <button
              onClick={handleExportPersonal}
              className={`${actionButton} bg-violet-800 hover:bg-violet-900 text-white shadow-lg shadow-violet-900/20`}
            >
              Export CSV
            </button>
          </div>

          <div className="bg-surface-container-low p-1 rounded-xl">
            <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-hidden">
              <div className="max-h-[28rem] overflow-y-auto">
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 z-10">
                    <tr className="bg-zinc-50">
                      <th className={th}>Type</th>
                      <th className={th}>Start Date</th>
                      <th className={th}>End Date</th>
                      <th className={th}>Duration</th>
                      <th className={th}>Reason</th>
                      <th className={th}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {pagedLeaves.map((leave) => (
                      <tr key={leave.id} className="hover:bg-zinc-50 transition-colors duration-200">
                        <td className={`${td} whitespace-nowrap font-medium text-on-surface`}>
                          {labelFor(leave.leaveType)}
                        </td>
                        <td className={`${td} whitespace-nowrap`}>{formatDate(leave.startDate)}</td>
                        <td className={`${td} whitespace-nowrap`}>{formatDate(leave.endDate)}</td>
                        <td className={`${td} whitespace-nowrap`}>
                          {Number(leave.days).toFixed(2)} day{Number(leave.days) !== 1 ? 's' : ''}
                        </td>
                        <td className={`${td} max-w-[16rem] truncate`} title={leave.reason || ''}>
                          {leave.reason || '—'}
                        </td>
                        <td className={td}>
                          <span className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded whitespace-nowrap ${getStatusColor(leave.status)}`}>
                            {leave.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                    {myLeaves.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-8 text-center text-zinc-400 font-medium">
                          No leave requests yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination page={personalPage} pageSize={PAGE_SIZE} total={myLeaves.length} onPageChange={setPersonalPage} />
            </div>
          </div>

          <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest">
            Displaying {myLeaves.length} Request{myLeaves.length !== 1 ? 's' : ''}
          </p>
        </div>
      )}

      {view === 'monitor' && canMonitor && (
        <div className="space-y-8">
          {/* Company/Team leave summary cards */}
          <div className="grid grid-cols-1 xl:grid-cols-8 gap-3 items-stretch">
            <div className="border border-zinc-200 rounded-xl p-4 bg-surface-container-lowest flex flex-col xl:col-span-2">
              <h2 className="text-sm font-black text-on-surface tracking-tight mb-2 whitespace-nowrap">
                {isAdmin ? 'No. of Employees' : 'No. of Team Members'}
              </h2>
              <div className="flex-1 flex items-center justify-center">
                <span className="text-3xl font-black text-on-surface tracking-tighter">
                  {balanceCardEmployees.length}
                </span>
              </div>
            </div>

            <div className="border border-zinc-200 rounded-xl p-4 bg-surface-container-lowest xl:col-span-3">
              <h2 className="text-sm font-black text-on-surface tracking-tight mb-2 whitespace-nowrap">
                Paid Vacation Leave
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {compactSummaryCard('Total Allocation', balanceCardTotals.vacation.total.toFixed(1), 'border-primary/20')}
                {compactSummaryCard('Used Days', balanceCardTotals.vacation.used.toFixed(1), 'border-amber-200')}
                {compactSummaryCard('Available Days', balanceCardTotals.vacation.available.toFixed(1), 'border-emerald-200')}
              </div>
            </div>

            <div className="border border-zinc-200 rounded-xl p-4 bg-surface-container-lowest xl:col-span-3">
              <h2 className="text-sm font-black text-on-surface tracking-tight mb-2 whitespace-nowrap">
                Paid Sick Leave
              </h2>
              <div className="grid grid-cols-3 gap-2">
                {compactSummaryCard('Total Allocation', balanceCardTotals.sick.total.toFixed(1), 'border-primary/20')}
                {compactSummaryCard('Used Days', balanceCardTotals.sick.used.toFixed(1), 'border-amber-200')}
                {compactSummaryCard('Available Days', balanceCardTotals.sick.available.toFixed(1), 'border-emerald-200')}
              </div>
            </div>
          </div>

          {/* Pending leave applications */}
          <section className="space-y-4">
            <h2 className="text-lg font-black text-on-surface tracking-tight">
              Pending Leave Applications
            </h2>

            <div className="bg-surface-container-lowest editorial-shadow rounded-xl p-4">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Team</label>
                  <select
                    value={teamFilter}
                    onChange={(e) => setTeamFilter(e.target.value)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="ALL">All teams</option>
                    {teamNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                    {hasUnassigned && <option value="NONE">No team</option>}
                  </select>
                </div>

                <div className="space-y-1.5 relative">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Name</label>
                  <button
                    type="button"
                    onClick={() => setNameMenuOpen((open) => !open)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary flex items-center justify-between gap-2"
                  >
                    <span className="truncate">
                      {nameFilters.length === 0
                        ? 'All employees'
                        : nameFilters.length === 1
                          ? nameOptions.find((option) => option.id === nameFilters[0])?.name ?? '1 selected'
                          : `${nameFilters.length} selected`}
                    </span>
                    <span className="material-symbols-outlined text-zinc-400 text-base">expand_more</span>
                  </button>

                  {nameMenuOpen && (
                    <>
                      <div className="fixed inset-0 z-20" onClick={() => { setNameMenuOpen(false); setNameSearch(''); }} />
                      <div className="absolute z-30 mt-1 w-full max-h-60 overflow-y-auto bg-white rounded-lg shadow-xl border border-zinc-200 p-1.5">
                        <div className="px-1 pb-1.5">
                          <div className="flex items-center gap-1.5 bg-zinc-100 rounded-md px-2 py-1.5">
                            <span className="material-symbols-outlined text-zinc-400 text-sm">search</span>
                            <input
                              type="search"
                              value={nameSearch}
                              onChange={(e) => setNameSearch(e.target.value)}
                              placeholder="Type a name"
                              className="bg-transparent border-none focus:ring-0 focus:outline-none text-xs w-full placeholder:text-zinc-400"
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setNameFilters([])}
                          className="w-full text-left px-2 py-1.5 rounded text-[10px] font-bold uppercase tracking-wider text-zinc-500 hover:bg-zinc-50"
                        >
                          All employees
                        </button>
                        {nameOptions
                          .filter((option) =>
                            option.name.toLowerCase().includes(nameSearch.trim().toLowerCase()),
                          )
                          .map((option) => (
                          <label
                            key={option.id}
                            className="flex items-center gap-2 px-2 py-1.5 rounded hover:bg-zinc-50 cursor-pointer text-sm"
                          >
                            <input
                              type="checkbox"
                              checked={nameFilters.includes(option.id)}
                              onChange={() => toggleNameFilter(option.id)}
                              className="rounded border-zinc-300 text-primary focus:ring-primary"
                            />
                            <span className="truncate">{option.name}</span>
                          </label>
                        ))}
                        {nameOptions.filter((option) =>
                          option.name.toLowerCase().includes(nameSearch.trim().toLowerCase()),
                        ).length === 0 && (
                          <p className="px-2 py-2 text-xs text-zinc-400">No employees match</p>
                        )}
                      </div>
                    </>
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Type</label>
                  <select
                    value={appType}
                    onChange={(e) => setAppType(e.target.value as typeof appType)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="ALL">All types</option>
                    <option value="VACATION">Paid Vacation Leave</option>
                    <option value="SICK">Paid Sick Leave</option>
                    <option value="UNPAID">Unpaid Leave</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Start Date</label>
                  <input
                    type="date"
                    value={appStartDate}
                    onChange={(e) => setAppStartDate(e.target.value)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">End Date</label>
                  <input
                    type="date"
                    value={appEndDate}
                    onChange={(e) => setAppEndDate(e.target.value)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Status</label>
                  <select
                    value={appStatus}
                    onChange={(e) => setAppStatus(e.target.value as typeof appStatus)}
                    className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
                  >
                    <option value="PENDING">Pending</option>
                    <option value="APPROVED">Approved</option>
                    <option value="REJECTED">Rejected</option>
                    <option value="CANCELLED">Cancelled</option>
                    <option value="ALL">All statuses</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-low p-1 rounded-xl">
              <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-zinc-50">
                      <th className={mth}>Team</th>
                      <th className={mth}>Name</th>
                      <th className={mth}>Type</th>
                      <th className={mth}>Start Date</th>
                      <th className={mth}>End Date</th>
                      <th className={`${mth} text-center`}>Duration</th>
                      <th className={mth}>Reason</th>
                      <th className={mth}>Status</th>
                      <th className={`${mth} text-center`}>Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {pagedApplications.map((app) => (
                      <tr key={app.id} className="hover:bg-zinc-50 transition-colors duration-200">
                        <td className={`${mtd} whitespace-nowrap`}>{app.employee.team?.name || '—'}</td>
                        <td className={`${mtd} font-bold text-on-surface whitespace-nowrap`}>
                          {app.employee.user.fullName}
                        </td>
                        <td className={`${mtd} whitespace-nowrap`}>{labelFor(app.leaveType)}</td>
                        <td className={`${mtd} whitespace-nowrap`}>{formatDate(app.startDate)}</td>
                        <td className={`${mtd} whitespace-nowrap`}>{formatDate(app.endDate)}</td>
                        <td className={`${mtd} text-center`}>{Number(app.days).toFixed(1)}</td>
                        <td className={`${mtd} max-w-[14rem] truncate`} title={app.reason || ''}>
                          {app.reason || '—'}
                        </td>
                        <td className={mtd}>
                          <span
                            className={`px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider rounded whitespace-nowrap ${getStatusColor(
                              app.status,
                            )}`}
                          >
                            {app.status}
                          </span>
                        </td>
                        <td className={`${mtd} text-center whitespace-nowrap`}>
                          {app.status === 'PENDING' ? (
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                onClick={() => handleApproveReject(app.id, 'approved')}
                                className="inline-flex items-center justify-center px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 whitespace-nowrap transition-colors"
                              >
                                Approve
                              </button>
                              <button
                                onClick={() => handleApproveReject(app.id, 'rejected')}
                                className="inline-flex items-center justify-center px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded bg-red-50 text-red-600 hover:bg-red-100 whitespace-nowrap transition-colors"
                              >
                                Reject
                              </button>
                              <button
                                onClick={() => handleCancel(app.id)}
                                className="inline-flex items-center justify-center px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded bg-zinc-100 text-zinc-600 hover:bg-zinc-200 whitespace-nowrap transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span className="text-zinc-300">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filteredApplications.length === 0 && (
                      <tr>
                        <td colSpan={9} className="px-6 py-6 text-center text-zinc-400 font-medium">
                          No leave applications match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={applicationPage}
                pageSize={PAGE_SIZE}
                total={filteredApplications.length}
                onPageChange={setApplicationPage}
              />
            </div>
          </section>

          {/* Leave balances */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-black text-on-surface tracking-tight">
                Leave Balances
              </h2>
              <button
                onClick={handleExport}
                className={`${actionButton} bg-violet-800 hover:bg-violet-900 text-white shadow-lg shadow-violet-900/20`}
              >
                Export CSV
              </button>
            </div>

            <div className="bg-surface-container-low p-1 rounded-xl">
              <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-zinc-50">
                      <th className={mth}>Team</th>
                      <th className={mth}>Name</th>
                      <th className={mth}>Type</th>
                      <th className={`${mth} text-center`}>Total Allocation</th>
                      <th className={`${mth} text-center`}>Used Days</th>
                      <th className={`${mth} text-center`}>Available Days</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {pagedBalanceRows.map((row) => (
                      <tr key={row.key} className="hover:bg-zinc-50 transition-colors duration-200">
                        <td className={`${mtd} whitespace-nowrap`}>{row.team || '—'}</td>
                        <td className={`${mtd} font-bold text-on-surface whitespace-nowrap`}>{row.name}</td>
                        <td className={`${mtd} whitespace-nowrap`}>{row.type}</td>
                        <td className={`${mtd} text-center`}>{row.total.toFixed(1)}</td>
                        <td className={`${mtd} text-center`}>{row.used.toFixed(1)}</td>
                        <td className={`${mtd} text-center`}>{row.available.toFixed(1)}</td>
                      </tr>
                    ))}
                    {balanceRows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-6 py-6 text-center text-zinc-400 font-medium">
                          No leave balances match these filters.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              <Pagination
                page={companyPage}
                pageSize={PAGE_SIZE}
                total={balanceRows.length}
                onPageChange={setCompanyPage}
              />
            </div>
          </section>
        </div>
      )}

      {/* Apply Leave modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-surface-container-lowest editorial-shadow-lg rounded-xl p-8 w-full max-w-md">
            <div className="mb-6">
              <h2 className="text-2xl font-black text-on-surface tracking-tighter">
                Apply Leave
              </h2>
            </div>
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                  Type
                </label>
                <select
                  value={formData.leaveType}
                  onChange={(e) => setFormData({ ...formData, leaveType: e.target.value })}
                  className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                >
                  <option value="VACATION">Paid Vacation Leave</option>
                  <option value="SICK">Paid Sick Leave</option>
                  <option value="UNPAID">Unpaid Leave</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    Start Date
                  </label>
                  <input
                    type="date"
                    value={formData.startDate}
                    onChange={(e) => setFormData({ ...formData, startDate: e.target.value })}
                    required
                    className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    End Date
                  </label>
                  <input
                    type="date"
                    value={formData.endDate}
                    onChange={(e) => setFormData({ ...formData, endDate: e.target.value })}
                    required
                    className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                  Reason
                </label>
                <textarea
                  value={formData.reason}
                  onChange={(e) => setFormData({ ...formData, reason: e.target.value })}
                  rows={3}
                  className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none resize-none"
                />
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-6 py-2.5 bg-surface-container-low text-zinc-600 rounded-lg font-bold text-sm uppercase tracking-wider hover:bg-surface-container-high transition-all"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="primary-gradient text-white px-6 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider transition-all active:scale-95 shadow-lg shadow-primary/20"
                >
                  Submit
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
