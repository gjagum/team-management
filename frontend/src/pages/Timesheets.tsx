import { useEffect, useState, useCallback } from 'react';
import api from '../services/api';
import { useAuth } from '../contexts/AuthContext';
import { useNotification } from '../contexts/NotificationContext';

interface Employee {
  id: number;
  employeeCode: string;
  position: string | null;
  salary: number | null;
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

  const isEmployee = user?.role === 'EMPLOYEE';

  useEffect(() => {
    if (isEmployee && user?.employee) {
      setSelectedEmployeeId(user.employee.id.toString());
    } else {
      fetchEmployees();
    }
  }, [isEmployee, user]);

  const fetchEmployees = async () => {
    try {
      const res = await api.get<Employee[]>('/employees');
      setEmployees(res.data);
      // "All" stays the default; the preview aggregates every employee.
    } catch (err) {
      console.error('Failed to fetch employees', err);
    }
  };

  const fetchPreview = useCallback(async () => {
    if (!selectedEmployeeId || !startDate || !endDate) return;
    setLoading(true);
    try {
      if (selectedEmployeeId === 'ALL' && !isEmployee) {
        if (employees.length === 0) {
          setPreview(null);
          return;
        }
        const results = await Promise.all(
          employees.map((emp) =>
            api.get<TimesheetPreview>(
              `/timesheets/preview?employeeId=${emp.id}&startDate=${startDate}&endDate=${endDate}`,
            ),
          ),
        );
        const logs = results
          .flatMap((res) =>
            res.data.logs.map((log) => ({
              ...log,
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
        setPreview(res.data);
      }
    } catch (err: any) {
      showNotification(err.response?.data?.error || 'Failed to load preview', 'error');
      setPreview(null);
    } finally {
      setLoading(false);
    }
  }, [selectedEmployeeId, startDate, endDate, showNotification, employees, isEmployee]);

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

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
                    <h1 className="text-4xl md:text-5xl font-black text-on-surface tracking-tighter">
            Timesheets
          </h1>
          <p className="text-zinc-500 mt-1 whitespace-nowrap">
            Generate timesheets based on verified time logs.
          </p>
        </div>
      </div>

      {/* Configuration Bar */}
      <div className="bg-surface-container-lowest editorial-shadow rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {!isEmployee && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-zinc-700 uppercase tracking-[0.15em] block">Select Employee</label>
              <select
                value={selectedEmployeeId}
                onChange={(e) => setSelectedEmployeeId(e.target.value)}
                className="w-full bg-zinc-50 border-none rounded-lg text-sm font-bold py-2 px-3 focus:ring-1 focus:ring-primary cursor-pointer"
              >
                <option value="ALL">All</option>
                {employees.map(emp => (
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
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {preview.logs.map((log) => (
                    <tr key={`${log.employeeName ?? ''}-${log.date}`} className="hover:bg-zinc-50/50 transition-colors duration-200">
                      <td className="px-4 py-2">
                        <span className="text-xs font-medium text-zinc-600 whitespace-nowrap">{new Date(log.date).toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' })}</span>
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
                    </tr>
                  ))}
                  {preview.logs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-zinc-400 text-sm font-medium italic">
                        No time records found for this period.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          
          <div className="flex items-center justify-between px-2">
            <p className="text-[10px] font-bold text-zinc-400 uppercase tracking-[0.2em]">
              Draft Reference Preview Only
            </p>
          </div>
        </>
      ) : (
        <div className="bg-zinc-100/50 rounded-xl border-2 border-dashed border-zinc-200 h-64 flex items-center justify-center">
          <p className="text-zinc-400 font-medium italic">
            {isEmployee ? 'Select a date range to preview your timesheet data.' : 'Select a employee and date range to preview timesheet data.'}
          </p>
        </div>
      )}
    </div>
  );
}
