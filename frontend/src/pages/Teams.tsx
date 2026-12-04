import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { Team, Employee } from '../types';
import Pagination from '../components/Pagination';

export default function Teams() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 6;
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editingTeam, setEditingTeam] = useState<Team | null>(null);
  const [showMembersModal, setShowMembersModal] = useState(false);
  const [memberTeam, setMemberTeam] = useState<Team | null>(null);
  const [selectedMemberIds, setSelectedMemberIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    teamLeaderId: '' as string,
    alternateApproverId: '' as string,
  });

  // Which team each employee already leads / alternates for.
  const assigned = React.useMemo(() => {
    const leader = new Map<number, string>();
    const alternate = new Map<number, string>();
    teams.forEach((team) => {
      if (team.teamLeaderId) leader.set(team.teamLeaderId, team.name);
      if (team.alternateApproverId) alternate.set(team.alternateApproverId, team.name);
    });
    return { leader, alternate };
  }, [teams]);

  useEffect(() => {
    fetchTeams();
    fetchEmployees();
  }, []);

  const fetchTeams = async () => {
    try {
      const response = await api.get<Team[]>('/teams');
      setTeams(response.data);
    } catch (error) {
      console.error('Failed to fetch teams:', error);
    } finally {
      setLoading(false);
    }
  };

  const fetchEmployees = async () => {
    try {
      const response = await api.get<Employee[]>('/employees');
      setEmployees(response.data);
    } catch (error) {
      console.error('Failed to fetch employees:', error);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: any = {
        name: formData.name,
        description: formData.description || null,
        teamLeaderId: formData.teamLeaderId ? parseInt(formData.teamLeaderId) : null,
        alternateApproverId: formData.alternateApproverId ? parseInt(formData.alternateApproverId) : null,
      };
      if (editingTeam) {
        await api.put(`/teams/${editingTeam.id}`, payload);
      } else {
        await api.post('/teams', payload);
      }
      setShowModal(false);
      setEditingTeam(null);
      setFormData({ name: '', description: '', teamLeaderId: '', alternateApproverId: '' });
      fetchTeams();
      fetchEmployees();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Failed to save team');
    }
  };

  const handleEdit = (team: Team) => {
    setEditingTeam(team);
    setFormData({
      name: team.name,
      description: team.description || '',
      teamLeaderId: team.teamLeaderId?.toString() || '',
      alternateApproverId: team.alternateApproverId?.toString() || '',
    });
    setShowModal(true);
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Are you sure you want to delete this team? Members will be unassigned.')) return;
    try {
      await api.delete(`/teams/${id}`);
      fetchTeams();
      fetchEmployees();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Failed to delete team');
    }
  };

  const handleManageMembers = (team: Team) => {
    setMemberTeam(team);
    setSelectedMemberIds(team.members.map((m) => m.id));
    setMemberSearch('');
    setShowMembersModal(true);
  };

  const handleSaveMembers = async () => {
    if (!memberTeam) return;
    try {
      await api.post(`/teams/${memberTeam.id}/members`, { employeeIds: selectedMemberIds });
      setShowMembersModal(false);
      setMemberTeam(null);
      setMemberSearch('');
      fetchTeams();
      fetchEmployees();
    } catch (error: any) {
      alert(error.response?.data?.error || 'Failed to update team members');
    }
  };

  const toggleMember = (employeeId: number) => {
    setSelectedMemberIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId]
    );
  };

  const memberTerm = memberSearch.trim().toLowerCase();
  const filteredMembers = employees.filter(
    (emp) =>
      !memberTerm ||
      emp.user.fullName.toLowerCase().includes(memberTerm) ||
      emp.employeeCode.toLowerCase().includes(memberTerm),
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <span className="material-symbols-outlined animate-spin text-primary text-4xl">progress_activity</span>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900">Teams</h1>
          <p className="text-zinc-500 text-sm">Manage teams, assign leaders and members</p>
        </div>
        <button
          onClick={() => {
            setEditingTeam(null);
            setFormData({ name: '', description: '', teamLeaderId: '', alternateApproverId: '' });
            setShowModal(true);
          }}
          className="flex items-center gap-2 bg-violet-700 text-white px-4 py-2 rounded-lg hover:bg-violet-800 transition-colors text-sm font-medium"
        >
          <span className="material-symbols-outlined text-sm">add</span>
          Create Team
        </button>
      </div>

      {/* Teams Grid */}
      {teams.length === 0 ? (
        <div className="bg-white rounded-xl border border-zinc-200 p-12 text-center">
          <span className="material-symbols-outlined text-5xl text-zinc-300 mb-4 block">group_work</span>
          <h3 className="text-lg font-semibold text-zinc-700 mb-2">No teams yet</h3>
          <p className="text-zinc-500">Create your first team to organize employees and manage approvals.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {teams.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((team) => (
            <div key={team.id} className="bg-white rounded-xl border border-zinc-200 overflow-hidden hover:shadow-md transition-shadow">
              <div className="p-6">
                <div className="flex justify-between items-start mb-4">
                  <div>
                    <h3 className="text-lg font-bold text-zinc-900">{team.name}</h3>
                    {team.description && <p className="text-zinc-500 text-sm mt-1">{team.description}</p>}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => handleManageMembers(team)}
                      className="p-1.5 hover:bg-zinc-100 rounded-lg transition-colors"
                      title="Manage members"
                    >
                      <span className="material-symbols-outlined text-zinc-500 text-lg">group</span>
                    </button>
                    <button
                      onClick={() => handleEdit(team)}
                      className="p-1.5 hover:bg-zinc-100 rounded-lg transition-colors"
                      title="Edit team"
                    >
                      <span className="material-symbols-outlined text-zinc-500 text-lg">edit</span>
                    </button>
                    <button
                      onClick={() => handleDelete(team.id)}
                      className="p-1.5 hover:bg-red-50 rounded-lg transition-colors"
                      title="Delete team"
                    >
                      <span className="material-symbols-outlined text-red-500 text-lg">delete</span>
                    </button>
                  </div>
                </div>

                {/* Team Leader & Alternate */}
                <div className="space-y-3 mb-4">
                  {team.teamLeader && (
                    <div className="flex items-center gap-3 bg-zinc-50 rounded-lg p-3">
                      <span className="material-symbols-outlined text-violet-700">badge</span>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Team Leader</span>
                        <p className="text-sm font-medium text-zinc-800">{team.teamLeader.user.fullName}</p>
                        <p className="text-xs text-zinc-500">{team.teamLeader.user.email}</p>
                      </div>
                    </div>
                  )}
                  {team.alternateApprover && (
                    <div className="flex items-center gap-3 bg-blue-50 rounded-lg p-3">
                      <span className="material-symbols-outlined text-blue-600">person_alt</span>
                      <div>
                        <span className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">Alternate Approver</span>
                        <p className="text-sm font-medium text-zinc-800">{team.alternateApprover.user.fullName}</p>
                        <p className="text-xs text-zinc-500">{team.alternateApprover.user.email}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Members */}
                <div>
                  <div className="flex items-center gap-2 mb-2">
                    <span className="material-symbols-outlined text-zinc-500 text-sm">people</span>
                    <span className="text-xs font-bold uppercase tracking-widest text-zinc-500">
                      Members ({team.members.length})
                    </span>
                  </div>
                  {team.members.length === 0 ? (
                    <p className="text-sm text-zinc-400 italic">No members assigned</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {team.members.slice(0, 5).map((member) => (
                        <span
                          key={member.id}
                          className="inline-flex items-center gap-1 bg-zinc-100 text-zinc-700 text-xs font-medium px-2.5 py-1 rounded-full"
                        >
                          {member.user.fullName}
                        </span>
                      ))}
                      {team.members.length > 5 && (
                        <span className="text-xs text-zinc-400 py-1">+{team.members.length - 5} more</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <Pagination page={page} pageSize={PAGE_SIZE} total={teams.length} onPageChange={setPage} />

      {/* Create/Edit Team Modal */}
      {showModal && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4">
            <div className="p-6 border-b border-zinc-200">
              <h2 className="text-lg font-bold text-zinc-900">{editingTeam ? 'Edit Team' : 'Create Team'}</h2>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              <div>
                <label className="block text-sm font-medium text-zinc-700 mb-1">Team Name *</label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="w-full border border-zinc-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-violet-700 focus:border-violet-700 outline-none"
                  placeholder="e.g., Engineering, Marketing"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="w-full border border-zinc-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-violet-700 focus:border-violet-700 outline-none resize-none"
                  placeholder="Optional team description"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 mb-1">Team Leader</label>
                <select
                  value={formData.teamLeaderId}
                  onChange={(e) => setFormData({ ...formData, teamLeaderId: e.target.value })}
                  className="w-full border border-zinc-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-violet-700 focus:border-violet-700 outline-none"
                >
                  <option value="">None</option>
                  {employees.map((emp) => {
                    const leads = assigned.leader.get(emp.id);
                    const isCurrent = editingTeam?.teamLeaderId === emp.id;
                    return (
                      <option key={emp.id} value={emp.id}>
                        {emp.user.fullName} ({emp.employeeCode})
                        {leads && !isCurrent ? ` — leads ${leads}` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-700 mb-1">Alternate Approver</label>
                <select
                  value={formData.alternateApproverId}
                  onChange={(e) => setFormData({ ...formData, alternateApproverId: e.target.value })}
                  className="w-full border border-zinc-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-violet-700 focus:border-violet-700 outline-none"
                >
                  <option value="">None</option>
                  {employees.map((emp) => {
                    const alternateFor = assigned.alternate.get(emp.id);
                    const isCurrent = editingTeam?.alternateApproverId === emp.id;
                    return (
                      <option key={emp.id} value={emp.id}>
                        {emp.user.fullName} ({emp.employeeCode})
                        {alternateFor && !isCurrent ? ` — alternate for ${alternateFor}` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowModal(false);
                    setEditingTeam(null);
                  }}
                  className="px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors"
                >
                  {editingTeam ? 'Update' : 'Create'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Manage Members Modal */}
      {showMembersModal && memberTeam && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4">
            <div className="p-6 border-b border-zinc-200">
              <h2 className="text-lg font-bold text-zinc-900">Manage Members - {memberTeam.name}</h2>
              <p className="text-sm text-zinc-500">Select employees to assign to this team</p>
            </div>
            <div className="px-6 pt-4">
              <div className="flex items-center gap-2 bg-zinc-100 rounded-lg px-3 py-2">
                <span className="material-symbols-outlined text-zinc-400 text-lg">search</span>
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search by name"
                  className="bg-transparent border-none focus:ring-0 focus:outline-none text-sm w-full placeholder:text-zinc-400"
                />
              </div>
            </div>
            <div className="p-6 max-h-80 overflow-y-auto space-y-2">
              {filteredMembers.length === 0 ? (
                <p className="text-sm text-zinc-400 text-center py-4">
                  {employees.length === 0 ? 'No employees available' : 'No employees match your search'}
                </p>
              ) : (
                filteredMembers.map((emp) => (
                  <label
                    key={emp.id}
                    className={`flex items-center gap-3 p-3 rounded-lg cursor-pointer transition-colors ${
                      selectedMemberIds.includes(emp.id) ? 'bg-violet-50 border border-violet-200' : 'hover:bg-zinc-50 border border-transparent'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={selectedMemberIds.includes(emp.id)}
                      onChange={() => toggleMember(emp.id)}
                      className="rounded border-zinc-300 text-violet-700 focus:ring-violet-700"
                    />
                    <div>
                      <p className="text-sm font-medium text-zinc-800">{emp.user.fullName}</p>
                      <p className="text-xs text-zinc-500">
                        {emp.employeeCode} · Dept: {emp.department || '—'} · {emp.position || 'No position'}
                      </p>
                      <p className="text-[11px] text-zinc-400">
                        Team: {emp.team?.name || 'None'}
                      </p>
                    </div>
                    {memberTeam.teamLeaderId === emp.id && (
                      <span className="ml-auto text-[10px] font-bold uppercase tracking-widest text-violet-700 bg-violet-100 px-2 py-0.5 rounded-full">
                        Leader
                      </span>
                    )}
                  </label>
                ))
              )}
            </div>
            <div className="p-6 border-t border-zinc-200 flex justify-between items-center">
              <span className="text-sm text-zinc-500">{selectedMemberIds.length} member(s) selected</span>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowMembersModal(false);
                    setMemberTeam(null);
                    setMemberSearch('');
                  }}
                  className="px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-100 rounded-lg transition-colors"
                >
                  Cancel
                </button>
                <button
                  onClick={handleSaveMembers}
                  className="px-4 py-2 text-sm font-medium text-white bg-violet-700 hover:bg-violet-800 rounded-lg transition-colors"
                >
                  Save Members
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
