import { useEffect, useState, useCallback, useMemo } from 'react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';
import { formatDate } from '../utils/helpers';

interface Employee {
  id: number;
  employeeCode: string;
  position: string | null;
  salary: number | null;
  team?: { id: number; name: string } | null;
  user: {
    fullName: string;
    email: string;
  };
}

interface TimesheetLog {
  date: string;
  regular: number;
  overtime: number;
  clockIn: string | null;
  clockOut: string | null;
  notes: string;
  employeeId?: number;
  employeeName?: string;
}

interface TimesheetSummary {
  totalRegularHours: number;
  totalOvertimeHours: number;
  hourlyRate: number;
  otMultiplier: number;
  regularPay: number;
  overtimePay: number;
  grossPay: number;
  currency: string;
}

interface TimesheetPreview {
  employee: Employee;
  logs: TimesheetLog[];
  summary: TimesheetSummary;
}

export default function Timesheets() {
  const { user } = useAuth();
  const { showNotification } = useNotification();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('ALL');
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [startDate, setStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().split('T')[0];
  });
  const [endDate, setEndDate] = useState<string>(() => {
    const d = new Date();
    return d.toISOString().split('T')[0];
  });
  const [preview, setPreview] = useState<TimesheetPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [editingLog, setEditingLog] = useState<{
    employeeId: number;
    employeeName: string;
    date: string;
    clockIn: string;
    clockOut: string;
  } | null>(null);
  const [savingLog, setSavingLog] = useState(false);

  const isEmployee = user?.role === 'EMPLOYEE';
  const isAdmin = user?.role === 'ADMIN';
  // Admins, managers and team leaders may correct clock in/out; employees cannot.
  const canEdit = !isEmployee;

  const employeeTeams = useMemo(() => {
    const map = new Map<number, string>();
    employees.forEach((employee) => {
      if (employee.team) map.set(employee.team.id, employee.team.name);
    });
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [employees]);

  const hasUnassignedEmployees = useMemo(() => employees.some((e) => !e.team), [employees]);

  // Admin-only Team filter; managers already receive a pre-scoped list.
  const visibleEmployees = useMemo(() => {
    if (teamFilter === 'ALL') return employees;
    if (teamFilter === 'NONE') return employees.filter((e) => !e.team);
    return employees.filter((e) => e.team?.id === Number(teamFilter));
  }, [employees, teamFilter]);

  // Keep the employee selection valid when the team changes.
  useEffect(() => {
    if (selectedEmployeeId === 'ALL') return;
    if (!visibleEmployees.some((e) => String(e.id) === selectedEmployeeId)) {
      setSelectedEmployeeId('ALL');
    }
  }, [visibleEmployees, selectedEmployeeId]);

  useEffect(() => {
    if (isEmployee && user?.employee) {
      setSelectedEmployeeId(user.employee.id.toString());
    } else {
      fetchEmployees();
    }
  }, [isEmployee, user]);

  const fetchEmployees = async () => {
    try {
      // Scoped by the API: everyone for admins, own team for managers.
      const res = await api.get<Employee[]>('/timesheets/employees');
      setEmployees(res.data);
      // "All" stays the default; the preview aggregates the visible employees.
    } catch (err) {
      console.error('Failed to fetch employees', err);
    }
  };

  const fetchPreview = useCallback(async () => {
    if (!selectedEmployeeId || !startDate || !endDate) return;
    setLoading(true);
    try {
      if (selectedEmployeeId === 'ALL' && !isEmployee) {
        if (visibleEmployees.length === 0) {
          setPreview(null);
          return;
        }
        const results = await Promise.all(
          visibleEmployees.map((emp) =>
            api.get<TimesheetPreview>(
              `/timesheets/preview?employeeId=${emp.id}&startDate=${startDate}&endDate=${endDate}`,
            ),
          ),
        );
        const logs = results
          .flatMap((res) =>
            res.data.logs.map((log) => ({
              ...log,
              employeeId: res.data.employee.id,
              employeeName: res.data.employee.user.fullName,
            })),
          )
          .sort((a, b) => a.date.localeCompare(b.date));

        setPreview({
          employee: results[0].data.employee,
          logs,
          summary: {
            totalRegularHours: results.reduce((sum, r) => sum + r.data.summary.totalRegularHours, 0),
            totalOvertimeHours: results.reduce((sum, r) => sum + r.data.summary.totalOvertimeHours, 0),
            hourlyRate: 0,
            otMultiplier: 0,
            regularPay: 0,
            overtimePay: 0,
            grossPay: 0,
            currency: results[0].data.summary.currency,
          },
        });
      } else {
        const res = await api.get<TimesheetPreview>(
          `/timesheets/preview?employeeId=${selectedEmployeeId}&startDate=${startDate}&endDate=${endDate}`,
        );
        setPreview({
          ...res.data,
          logs: res.data.logs.map((log) => ({
            ...log,
            employeeId: res.data.employee.id,
          })),
        });
      }
    } catch (err: any) {
      showNotification(err.response?.data?.error || 'Failed to load preview', 'error');
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [selectedEmployeeId, startDate, endDate, showNotification, visibleEmployees, isEmployee]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  const handleExportCsv = () => {
    if (!preview) return;
    const header = ['Date', 'Name', 'Clock In', 'Clock Out', 'Regular Hrs', 'Overtime Hrs', 'Notes'];
    const rows = preview.logs.map((log) => [
      log.date.slice(0, 10),
      log.employeeName ?? preview.employee.user.fullName,
      log.clockIn ? new Date(log.clockIn).toISOString() : '',
      log.clockOut ? new Date(log.clockOut).toISOString() : '',
      log.regular.toFixed(2),
      log.overtime.toFixed(2),
      log.notes ?? '',
    ]);
    const cell = (value: string) => (/[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
    const csv = [header, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const scope = selectedEmployeeId === 'ALL' ? 'ALL' : preview.employee.employeeCode;
    link.download = `Timesheet_${scope}_${startDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const formatTime = (isoString: string | null) => {
    if (!isoString) return '—';
    return new Date(isoString).toLocaleTimeString('en-US', { 
      hour: '2-digit', 
      minute: '2-digit',
      hour12: true 
    });
  };

  // ISO timestamp -> value for <input type="datetime-local"> in local time.
  const toLocalInput = (isoString: string | null) => {
    if (!isoString) return '';
    const d = new Date(isoString);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  const openEdit = (log: TimesheetLog) => {
    const employeeId = log.employeeId ?? preview?.employee.id;
    if (!employeeId) return;
    setEditingLog({
      employeeId,
      employeeName: log.employeeName ?? preview?.employee.user.fullName ?? '',
      date: log.date.slice(0, 10),
      clockIn: toLocalInput(log.clockIn),
      clockOut: toLocalInput(log.clockOut),
    });
  };

  const handleSaveTimeLog = async () => {
    if (!editingLog) return;

    if (
      editingLog.clockIn &&
      editingLog.clockOut &&
      new Date(editingLog.clockOut) <= new Date(editingLog.clockIn)
    ) {
      showNotification('Clock out must be after clock in', 'error');
      return;
    }

    setSavingLog(true);
    try {
      await api.put('/timesheets/time-log', {
        employeeId: editingLog.employeeId,
        date: editingLog.date,
        clockIn: editingLog.clockIn ? new Date(editingLog.clockIn).toISOString() : null,
        clockOut: editingLog.clockOut ? new Date(editingLog.clockOut).toISOString() : null,
      });
      showNotification('Time log updated', 'success');
      setEditingLog(null);
      await fetchPreview();
    } catch (err: any) {
      showNotification(err.response?.data?.error || 'Failed to update time log', 'error');
    } finally {
      setSavingLog(false);
    }
  };

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
                    <h1 className="text-4xl md:text-5xl font-black text-on-surface tracking-tighter">
            Timesheets
          </h1>
          <p className="text-zinc-500 mt-1 whitespace-nowrap">
            {isEmployee
              ? 'Your timesheet, built from verified time logs.'
              : canEdit && user?.role !== 'ADMIN'
                ? 'Review and correct clock in/out for your team.'
                : 'Generate timesheets based on verified time logs.'}
          </p>
        </div>
      </div>

      {/* Configuration Bar */}
      <div className="bg-surface-container-lowest editorial-shadow rounded-xl p-4">
        <div className={`grid grid-cols-1 gap-3 ${isAdmin ? 'md:grid-cols-2 lg:grid-cols-4' : 'md:grid-cols-3'}`}>
          {isAdmin && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Team</label>
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="ALL">All teams</option>
                {employeeTeams.map(([id, name]) => (
                  <option key={id} value={id}>{name}</option>
                ))}
                {hasUnassignedEmployees && <option value="NONE">No team</option>}
              </select>
            </div>
          )}
          {!isEmployee && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Select Employee</label>
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="ALL">All</option>
                {visibleEmployees.map(emp => (
                  <option key={emp.id} value={emp.id}>{emp.user.fullName} ({emp.employeeCode})</option>
                ))}
              </select>
            </div>
          )}
          {isEmployee && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Employee</label>
              <div className="w-full bg-zinc-100 border-none rounded-lg text-sm font-bold py-2 px-3 text-zinc-600">
                {user?.fullName} ({user?.employee?.employeeCode})
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary"
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center h-64">
          <span className="material-symbols-outlined animate-spin text-primary text-4xl">progress_activity</span>
        </div>
      ) : preview ? (
        <>
          <div className="bg-surface-container-low p-1 rounded-xl">
            <div className="bg-surface-container-lowest editorial-shadow rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  {/* Totals sit above their own columns; Export shares the row and aligns to the bottom */}
                  <tr>
                    <th className="px-4 pt-4 align-bottom" colSpan={4} />
                    <th className="px-4 pt-4 align-bottom text-center">
                      <div className="mx-auto w-36 h-20 rounded-xl bg-surface-container-low border-b-4 border-primary/20 flex flex-col items-center justify-center">
                        <span className="text-[9px] font-black text-zinc-700 uppercase tracking-[0.1em] leading-tight text-center">
                          Total Regular Hrs
                        </span>
                        <span className="text-2xl font-black text-on-surface tracking-tighter">
                          {preview.summary.totalRegularHours.toFixed(2)}
                        </span>
                      </div>
                    </th>
                    <th className="px-4 pt-4 align-bottom text-center">
                      <div className="mx-auto w-36 h-20 rounded-xl bg-surface-container-low border-b-4 border-amber-200 flex flex-col items-center justify-center">
                        <span className="text-[9px] font-black text-zinc-700 uppercase tracking-[0.1em] leading-tight text-center">
                          Total Overtime Hrs
                        </span>
                        <span className="text-2xl font-black text-on-surface tracking-tighter">
                          {preview.summary.totalOvertimeHours.toFixed(2)}
                        </span>
                      </div>
                    </th>
                    <th className="px-4 pt-4 align-bottom text-right">
                      <button
                        type="button"
                        onClick={handleExportCsv}
                        className="btn-toolbar bg-violet-800 hover:bg-violet-900 text-white shadow-lg shadow-violet-900/20 active:scale-95"
                      >
                        Export CSV
                      </button>
                    </th>
                  </tr>
                  <tr className="bg-zinc-50">
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em]">Date</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em]">Name</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] text-center">Clock In</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] text-center">Clock Out</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] text-center">Regular Hrs</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] text-center">Overtime Hrs</th>
                    <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em]">Notes</th>
                    {canEdit && (
                      <th className="px-4 py-2 text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] text-center">Action</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {preview.logs.map((log) => (
                    <tr key={`${log.employeeName ?? ''}-${log.date}`} className="hover:bg-zinc-50/50 transition-colors duration-200">
                      <td className="px-4 py-2">
                        <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">{formatDate(log.date)}</span>
                      </td>
                      <td className="px-4 py-2">
                        <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">{log.employeeName ?? preview.employee.user.fullName}</span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">
                          {formatTime(log.clockIn)}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">
                          {formatTime(log.clockOut)}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className="text-xs font-medium text-zinc-600">{log.regular.toFixed(2)}</span>
                      </td>
                      <td className="px-4 py-2 text-center">
                        <span className="text-xs font-medium text-zinc-600">{log.overtime.toFixed(2)}</span>
                      </td>
                      <td className="px-4 py-2">
                        <p className="text-xs font-medium text-zinc-600 truncate max-w-xs">{log.notes || '—'}</p>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-2 text-center">
                          <button
                            onClick={() => openEdit(log)}
                            className="inline-flex items-center justify-center w-16 px-3 py-1 text-[10px] font-bold uppercase tracking-wider rounded bg-zinc-100 text-zinc-700 hover:bg-zinc-200 whitespace-nowrap transition-colors"
                          >
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {preview.logs.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 8 : 7} className="px-4 py-10 text-center text-zinc-400 text-sm font-medium italic">
                        No time records found for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        <div className="bg-zinc-100/50 rounded-xl border-2 border-dashed border-zinc-200 h-64 flex items-center justify-center">
          <p className="text-zinc-400 font-medium italic">
            {isEmployee ? 'Select a date range to preview your timesheet data.' : 'Select a employee and date range to preview timesheet data.'}
          </p>
        </div>
      )}

      {/* Edit clock in / out */}
      {editingLog && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-surface-container-lowest editorial-shadow-lg rounded-xl p-8 w-full max-w-md">
            <div className="mb-6">
              <span className="text-[10px] font-bold text-primary uppercase tracking-[0.2em] block mb-1">
                Correct Time Log
              </span>
              <h2 className="text-2xl font-black text-on-surface tracking-tighter">
                Edit Clock Times
              </h2>
              <p className="text-zinc-500 mt-2 text-sm truncate">
                {editingLog.employeeName}
              </p>
            </div>

            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    Date
                  </label>
                  <div className="w-full px-4 py-3 bg-surface-container-low rounded-lg text-sm font-medium text-zinc-600">
                    {formatDate(editingLog.date)}
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                    Employee
                  </label>
                  <div className="w-full px-4 py-3 bg-surface-container-low rounded-lg text-sm font-medium text-zinc-600 truncate">
                    {editingLog.employeeName}
                  </div>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                  Clock In
                </label>
                <input
                  type="datetime-local"
                  value={editingLog.clockIn}
                  onChange={(e) => setEditingLog({ ...editingLog, clockIn: e.target.value })}
                  className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <div>
                <label className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em] block mb-2">
                  Clock Out
                </label>
                <input
                  type="datetime-local"
                  value={editingLog.clockOut}
                  onChange={(e) => setEditingLog({ ...editingLog, clockOut: e.target.value })}
                  className="w-full px-4 py-3 bg-surface-container-low border-none rounded-lg text-sm font-medium focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </div>

              <p className="text-[10px] font-medium text-zinc-400 leading-relaxed">
                Leave a field empty to clear that time. Every change is written to the audit log.
              </p>
            </div>

            <div className="flex justify-end gap-3 pt-6">
              <button
                type="button"
                onClick={() => setEditingLog(null)}
                className="px-5 py-2.5 rounded-lg text-zinc-500 font-bold text-sm uppercase tracking-wider hover:bg-zinc-100 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveTimeLog}
                disabled={savingLog}
                className="primary-gradient text-white px-6 py-2.5 rounded-lg font-bold text-sm uppercase tracking-wider shadow-lg shadow-primary/20 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {savingLog ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
