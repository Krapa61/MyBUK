import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Plus,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  computeBusinessManagerPulse,
  computeEffectiveComplianceStatus,
  type BusinessTask,
  type ComplianceCategory,
  type ComplianceFrequency,
  type ComplianceItem,
  type TaskCategory,
  type TaskPriority,
  type TaskStatus,
} from '../lib/businessManagerPure';
import {
  mybukApi,
  type AgeingReport,
  type FinancialStatementsReport,
  type Organization,
} from '../services/mybukApi';
import { Modal } from './Modal';
import { ConfirmActionModal, formatMoney } from './Formatters';
import type { NavSection } from './DashboardAndAiView';
import { ensureWorkspaceAccessToken, getWorkspaceAccessToken, getWorkspaceProvider } from '../lib/firebase';
import { sendWorkspaceEmail } from '../lib/workspaceClient';

type ManagerTab = 'tasks' | 'compliance' | 'operations';

const TASK_CATEGORIES: Array<{ value: TaskCategory; label: string }> = [
  { value: 'operations', label: 'Operations' },
  { value: 'finance', label: 'Finance' },
  { value: 'compliance', label: 'Compliance' },
  { value: 'people', label: 'People' },
  { value: 'sales', label: 'Sales & Clients' },
  { value: 'property', label: 'Property' },
];

const TASK_PRIORITIES: Array<{ value: TaskPriority; label: string }> = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'urgent', label: 'Urgent' },
];

const COMPLIANCE_CATEGORIES: Array<{ value: ComplianceCategory; label: string }> = [
  { value: 'tax', label: 'Taxation (IRC)' },
  { value: 'corporate', label: 'Corporate (IPA)' },
  { value: 'payroll', label: 'Payroll & PAYE' },
  { value: 'superannuation', label: 'Superannuation' },
  { value: 'licensing', label: 'Internal Control & Licensing' },
];

const COMPLIANCE_FREQUENCIES: Array<{ value: ComplianceFrequency; label: string }> = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annual', label: 'Annual' },
  { value: 'one_time', label: 'One-Time' },
];

const LINKED_MODULES: Array<{ value: string; label: string }> = [
  { value: '', label: 'General (No module link)' },
  { value: 'sales', label: 'Quotes & Billing' },
  { value: 'purchases', label: 'Purchasing & Expenses' },
  { value: 'banking', label: 'Bank & Cash' },
  { value: 'payroll', label: 'Team & Payroll' },
  { value: 'inventory', label: 'Inventory & Stock' },
  { value: 'taxation', label: 'Compliance & Tax' },
  { value: 'budgets', label: 'Plans & Budgets' },
  { value: 'journals', label: 'General Ledger' },
  { value: 'documents', label: 'File Manager (Google Drive)' },
];

export function BusinessManagerView({
  org,
  tasks,
  complianceItems,
  statements,
  arAgeing,
  apAgeing,
  bankTransactions,
  inventoryItems,
  journals,
  employees,
  payrollRuns,
  contacts,
  taxFilings,
  budgets,
  onNavigate,
  onRefresh,
  onAskJasper,
}: {
  org: Organization;
  tasks: BusinessTask[];
  complianceItems: ComplianceItem[];
  statements: FinancialStatementsReport | null;
  arAgeing: AgeingReport | null;
  apAgeing: AgeingReport | null;
  bankTransactions: any[];
  inventoryItems: any[];
  journals: any[];
  employees: any[];
  payrollRuns: any[];
  contacts: any[];
  taxFilings: any[];
  budgets: any[];
  onNavigate: (tab: NavSection) => void;
  onRefresh: () => void;
  onAskJasper?: () => void;
}) {
  const [tab, setTab] = useState<ManagerTab>('tasks');
  const autoReminderAttemptedRef = useRef(false);
  const [taskStatusFilter, setTaskStatusFilter] = useState<'open' | 'all' | 'urgent' | 'done'>('open');
  const [taskCategoryFilter, setTaskCategoryFilter] = useState<string>('all');
  const [busyId, setBusyId] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // New Task Modal
  const [showTaskModal, setShowTaskModal] = useState(false);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskCategory, setTaskCategory] = useState<TaskCategory>('operations');
  const [taskPriority, setTaskPriority] = useState<TaskPriority>('medium');
  const [taskDueDate, setTaskDueDate] = useState('');
  const [taskAssignee, setTaskAssignee] = useState('');
  const [taskLinkedModule, setTaskLinkedModule] = useState('');
  const [taskNotes, setTaskNotes] = useState('');
  const [savingTask, setSavingTask] = useState(false);

  // New Compliance Modal
  const [showComplianceModal, setShowComplianceModal] = useState(false);
  const [compTitle, setCompTitle] = useState('');
  const [compAuthority, setCompAuthority] = useState('Internal Revenue Commission (IRC)');
  const [compCategory, setCompCategory] = useState<ComplianceCategory>('tax');
  const [compFrequency, setCompFrequency] = useState<ComplianceFrequency>('monthly');
  const [compDueDate, setCompDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [compRef, setCompRef] = useState('');
  const [compNotes, setCompNotes] = useState('');
  const [compReminderEmail, setCompReminderEmail] = useState(org.driveConnectedEmail || '');
  const [compReminderDays, setCompReminderDays] = useState(30);
  const [savingComp, setSavingComp] = useState(false);

  // Admin delete confirmation
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'task' | 'compliance'; id: number; title: string } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const isAdmin = org.memberRole === 'owner' || org.memberRole === 'admin';
  const canWrite = ['owner', 'admin', 'accountant', 'bookkeeper', 'finance_officer'].includes(
    org.memberRole
  );
  const today = new Date().toISOString().slice(0, 10);

  const pulse = useMemo(
    () =>
      computeBusinessManagerPulse({
        tasks,
        complianceItems,
        arAgeing,
        apAgeing,
        bankTransactions,
        inventoryItems,
        journals,
        employees,
        payrollRuns,
        contacts,
        taxFilings,
        budgets,
        statements,
        today,
      }),
    [
      tasks,
      complianceItems,
      arAgeing,
      apAgeing,
      bankTransactions,
      inventoryItems,
      journals,
      employees,
      payrollRuns,
      contacts,
      taxFilings,
      budgets,
      statements,
      today,
    ]
  );

  useEffect(() => {
    if (autoReminderAttemptedRef.current) return;
    autoReminderAttemptedRef.current = true;

    const todayDate = new Date(`${today}T00:00:00.000Z`);
    const dueReminders = complianceItems.filter((item) => {
      if (item.status === 'completed') return false;
      if (item.reminderSentAt) return false;
      const dueDate = new Date(`${String(item.dueDate).slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(dueDate.valueOf())) return false;
      const daysUntilDue = Math.ceil((dueDate.valueOf() - todayDate.valueOf()) / 86400000);
      const reminderDays = Math.min(90, Math.max(7, Number(item.reminderDays || 30)));
      return daysUntilDue >= 0 && daysUntilDue <= reminderDays;
    });

    if (!dueReminders.length) return;
    let token = getWorkspaceAccessToken();
    if (!token) return;

    void (async () => {
      for (const item of dueReminders) {
        const recipient =
          String(item.reminderEmail || org.driveConnectedEmail || '').trim();
        if (!recipient) continue;
        try {
          const due = String(item.dueDate).slice(0, 10);
          await sendWorkspaceEmail({
            accessToken: token as string,
            toEmail: recipient,
            subject: `MyBUK reminder: ${item.title} due ${due}`,
            bodyText:
              `Dear ${org.name} owner,\n\n` +
              `This is a reminder that "${item.title}" is due on ${due}.\n` +
              `${item.authority ? `Authority / issuer: ${item.authority}\n` : ''}` +
              `${item.referenceNumber ? `Reference: ${item.referenceNumber}\n` : ''}` +
              `${item.notes ? `Notes: ${item.notes}\n` : ''}` +
              `\nPlease prepare and file or renew this document before its expiry date.\n\nMyBUK`,
            provider: getWorkspaceProvider(),
          });
          await mybukApi.markComplianceReminderSent(org.id, item.id);
        } catch {
          // Reminder delivery is non-blocking; the item remains visible in the compliance calendar.
        }
      }
    })();
  }, [complianceItems, org.id, org.name, org.driveConnectedEmail, today]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (taskStatusFilter === 'open' && t.status === 'done') return false;
      if (taskStatusFilter === 'done' && t.status !== 'done') return false;
      if (
        taskStatusFilter === 'urgent' &&
        (t.status === 'done' || !['urgent', 'high'].includes(t.priority))
      ) {
        return false;
      }
      if (taskCategoryFilter !== 'all' && t.category !== taskCategoryFilter) return false;
      return true;
    });
  }, [tasks, taskStatusFilter, taskCategoryFilter]);

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingTask(true);
    setError('');
    setNotice('');
    try {
      await mybukApi.createBusinessTask(org.id, {
        title: taskTitle,
        category: taskCategory,
        priority: taskPriority,
        dueDate: taskDueDate || null,
        assignedToName: taskAssignee,
        linkedModule: taskLinkedModule,
        notes: taskNotes,
      });
      setShowTaskModal(false);
      setTaskTitle('');
      setTaskDueDate('');
      setTaskAssignee('');
      setTaskLinkedModule('');
      setTaskNotes('');
      setNotice('Action item added to your Business Manager queue.');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save task.');
    } finally {
      setSavingTask(false);
    }
  };

  const handleTaskStatusChange = async (task: BusinessTask, nextStatus: TaskStatus) => {
    setBusyId(`task-${task.id}`);
    setError('');
    try {
      await mybukApi.updateBusinessTask(org.id, task.id, { status: nextStatus });
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not update task status.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreateTaskFromAlert = async (alert: (typeof pulse.actionAlerts)[number]) => {
    setBusyId(`alert-${alert.id}`);
    setError('');
    setNotice('');
    try {
      await mybukApi.createBusinessTask(org.id, {
        title: alert.title,
        category:
          alert.pillar === 'growth'
            ? 'sales'
            : alert.pillar === 'people'
              ? 'people'
              : alert.pillar === 'compliance'
                ? 'compliance'
                : alert.pillar === 'finance'
                  ? 'finance'
                  : 'operations',
        priority: alert.severity === 'urgent' ? 'urgent' : 'high',
        dueDate: alert.dueDate || today,
        linkedModule: alert.targetModule,
        notes: alert.detail,
      });
      setNotice(`Added "${alert.title}" to Action Queue & Tasks.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not create task from alert.');
    } finally {
      setBusyId('');
    }
  };

  const handleCreateCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingComp(true);
    setError('');
    setNotice('');
    try {
      await mybukApi.createComplianceItem(org.id, {
        title: compTitle,
        authority: compAuthority,
        category: compCategory,
        frequency: compFrequency,
        dueDate: compDueDate,
        referenceNumber: compRef,
        notes: compNotes,
        reminderEmail: compReminderEmail,
        reminderDays: compReminderDays,
      });
      setShowComplianceModal(false);
      setCompTitle('');
      setCompRef('');
      setCompNotes('');
      setCompReminderEmail(org.driveConnectedEmail || '');
      setCompReminderDays(30);
      setNotice('Statutory compliance obligation added.');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save compliance obligation.');
    } finally {
      setSavingComp(false);
    }
  };

  const handleSeedCompliance = async () => {
    setBusyId('seed-compliance');
    setError('');
    setNotice('');
    try {
      const res = await mybukApi.seedDefaultComplianceItems(org.id);
      setNotice(
        res.addedCount > 0
          ? `Added ${res.addedCount} statutory compliance tracking obligation(s). Verify exact due dates with IRC/IPA.`
          : 'All standard statutory compliance items are already tracked in your calendar.'
      );
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to load default compliance calendar.');
    } finally {
      setBusyId('');
    }
  };

  const handleToggleComplianceComplete = async (item: ComplianceItem) => {
    setBusyId(`comp-${item.id}`);
    setError('');
    try {
      const nextStatus = item.status === 'completed' ? 'upcoming' : 'completed';
      await mybukApi.updateComplianceItem(org.id, item.id, { status: nextStatus });
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not update compliance item.');
    } finally {
      setBusyId('');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    try {
      if (deleteTarget.kind === 'task') {
        await mybukApi.deleteBusinessTask(org.id, deleteTarget.id);
      } else {
        await mybukApi.deleteComplianceItem(org.id, deleteTarget.id);
      }
      setDeleteTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Could not delete item.');
    } finally {
      setDeleting(false);
    }
  };

  const pnl = statements?.profitAndLoss;
  const cf = statements?.cashFlow;

  const activeEmployees = employees.filter((e) => e.status === 'active');
  const openAlertsUrgentCount = pulse.actionAlerts.filter((a) => a.severity === 'urgent').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Business Manager</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {org.name} · Operations, compliance, people & financial oversight
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onAskJasper && (
            <button
              type="button"
              onClick={onAskJasper}
              className="px-3.5 py-2 text-xs font-medium text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 rounded-xl whitespace-nowrap shrink-0 transition"
            >
              Briefing with Jasper
            </button>
          )}
          {canWrite && (
            <>
              <button
                type="button"
                onClick={() => setShowComplianceModal(true)}
                className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
              >
                <CalendarClock className="w-3.5 h-3.5 text-[#f5a623]" /> Add Compliance Deadline
              </button>
              <button
                type="button"
                onClick={() => setShowTaskModal(true)}
                className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
              >
                <Plus className="w-3.5 h-3.5" /> New Action Task
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">
          {notice}
        </div>
      )}
      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      {/* 5-Pillar Business Manager Pulse Strip */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <button
          type="button"
          onClick={() => setTab('tasks')}
          className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1"
        >
          <div className="text-xs font-medium text-gray-400">Operations & Tasks</div>
          <div className="font-ledger text-xl font-semibold text-white tabular-nums">
            {pulse.openTasksCount} open
          </div>
          <div className="text-xs text-gray-400 tabular-nums">
            {pulse.overdueTasksCount > 0 ? (
              <span className="text-red-400 font-medium">{pulse.overdueTasksCount} overdue</span>
            ) : (
              'On schedule'
            )}{' '}
            · {pulse.lowStockCount} low stock
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('reports')}
          className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1"
        >
          <div className="text-xs font-medium text-gray-400">Financial Control</div>
          <div className="font-ledger text-xl font-semibold text-white tabular-nums">
            {formatMoney(cf?.closingCashCents || 0, org.currency)}
          </div>
          <div className="text-xs text-gray-400 tabular-nums">
            Cash · {pulse.unreconciledBankCount} unreconciled · {pulse.draftJournalsCount} drafts
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('operations')}
          className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1"
        >
          <div className="text-xs font-medium text-gray-400">People & Payroll</div>
          <div className="font-ledger text-xl font-semibold text-white tabular-nums">
            {pulse.activeEmployeesCount} active
          </div>
          <div className="text-xs text-gray-400 tabular-nums">
            Est. {formatMoney(pulse.monthlyPayrollEstimateCents, org.currency)}/mo ·{' '}
            {pulse.draftPayrollCount} draft run(s)
          </div>
        </button>

        <button
          type="button"
          onClick={() => setTab('compliance')}
          className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1"
        >
          <div className="text-xs font-medium text-gray-400">Compliance & Risk</div>
          <div className="font-ledger text-xl font-semibold text-white tabular-nums">
            {pulse.openComplianceCount} active
          </div>
          <div className="text-xs text-gray-400 tabular-nums">
            {pulse.overdueComplianceCount > 0 ? (
              <span className="text-red-400 font-medium">{pulse.overdueComplianceCount} overdue</span>
            ) : (
              <span>{pulse.dueSoonComplianceCount} due within 14d</span>
            )}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sales')}
          className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1"
        >
          <div className="text-xs font-medium text-gray-400">Clients & Collections</div>
          <div className="font-ledger text-xl font-semibold text-white tabular-nums">
            {formatMoney(arAgeing?.buckets.totalOutstandingCents || 0, org.currency)}
          </div>
          <div className="text-xs text-gray-400 tabular-nums">
            {pulse.customersCount} customers · {pulse.overdueReceivablesCount} overdue inv
          </div>
        </button>
      </div>

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-gray-800 pb-3">
        {[
          {
            id: 'tasks' as const,
            label: `Action Queue & Tasks (${pulse.actionAlerts.length} alerts · ${pulse.openTasksCount} tasks)`,
          },
          {
            id: 'compliance' as const,
            label: `Compliance Calendar (${pulse.openComplianceCount} active)`,
          },
          {
            id: 'operations' as const,
            label: 'People, Budgets & Operations Pulse',
          },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`px-3.5 py-2 text-xs rounded-xl border transition whitespace-nowrap shrink-0 ${
              tab === item.id
                ? 'bg-[#f5a623] text-gray-950 border-[#f5a623] font-bold'
                : 'bg-[#2b2f36] text-gray-300 border-gray-700 hover:bg-[#1c1f24] font-medium'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Action Queue & Tasks */}
      {tab === 'tasks' && (
        <div className="grid lg:grid-cols-12 gap-6">
          {/* Operational Priority Alerts */}
          <div className="lg:col-span-5 bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden self-start">
            <div className="px-5 py-3.5 border-b border-gray-700 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-[#f5a623] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-white">
                  Live Priority Alerts
                </h2>
              </div>
              <span className="text-xs text-gray-400 font-ledger tabular-nums">
                {openAlertsUrgentCount > 0 ? `${openAlertsUrgentCount} urgent` : `${pulse.actionAlerts.length} total`}
              </span>
            </div>
            <div className="divide-y divide-gray-800">
              {pulse.actionAlerts.length === 0 ? (
                <div className="p-6 text-xs text-gray-400 text-center space-y-1">
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 mx-auto" />
                  <div>All ledgers, compliance deadlines, stock, and receivables look clear.</div>
                </div>
              ) : (
                pulse.actionAlerts.map((alert) => {
                  const alreadyTasked = tasks.some(
                    (t) => t.status !== 'done' && t.title.toLowerCase() === alert.title.toLowerCase()
                  );
                  return (
                    <div key={alert.id} className="px-5 py-3.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white">{alert.title}</div>
                          <div className="text-xs text-gray-400 mt-0.5">{alert.detail}</div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold uppercase tracking-wide shrink-0 ${
                            alert.severity === 'urgent'
                              ? 'text-red-400'
                              : alert.severity === 'warning'
                                ? 'text-[#f5a623]'
                                : 'text-gray-400'
                          }`}
                        >
                          {alert.severity}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-gray-500 capitalize font-ledger tabular-nums">
                          {alert.pillar}
                          {alert.amountCents !== undefined && alert.amountCents > 0
                            ? ` · ${formatMoney(alert.amountCents, org.currency)}`
                            : ''}
                        </span>
                        <div className="flex items-center gap-3">
                          {canWrite && !alreadyTasked && alert.targetModule !== 'manager' && (
                            <button
                              type="button"
                              disabled={busyId === `alert-${alert.id}`}
                              onClick={() => void handleCreateTaskFromAlert(alert)}
                              className="text-xs font-medium text-gray-300 hover:text-white whitespace-nowrap"
                            >
                              + Track as Task
                            </button>
                          )}
                          {alert.targetModule !== 'manager' && (
                            <button
                              type="button"
                              onClick={() => onNavigate(alert.targetModule as NavSection)}
                              className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f] inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              Open <ArrowRight className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Action Tasks Table */}
          <div className="lg:col-span-7 bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden self-start">
            <div className="px-5 py-3.5 border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-[#f5a623] shrink-0" />
                <h2 className="font-display text-sm font-semibold text-white">Action Tasks</h2>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={taskStatusFilter}
                  onChange={(e) => setTaskStatusFilter(e.target.value as any)}
                  aria-label="Filter tasks by status"
                  className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg focus:border-[#f5a623] focus:outline-none"
                >
                  <option value="open">Open Tasks</option>
                  <option value="urgent">High & Urgent</option>
                  <option value="done">Completed</option>
                  <option value="all">All Tasks</option>
                </select>
                <select
                  value={taskCategoryFilter}
                  onChange={(e) => setTaskCategoryFilter(e.target.value)}
                  aria-label="Filter tasks by category"
                  className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg focus:border-[#f5a623] focus:outline-none"
                >
                  <option value="all">All Categories</option>
                  {TASK_CATEGORIES.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-gray-800">
              {filteredTasks.length === 0 ? (
                <div className="p-8 text-center text-xs text-gray-400 space-y-2">
                  <div>No tasks match the current filter.</div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => setShowTaskModal(true)}
                      className="text-[#f5a623] hover:text-[#e0951f] font-semibold"
                    >
                      Create your first action item
                    </button>
                  )}
                </div>
              ) : (
                filteredTasks.map((t) => {
                  const isOverdue = Boolean(t.dueDate) && t.status !== 'done' && String(t.dueDate) < today;
                  const canEditRow = canWrite && (t.status !== 'done' || isAdmin);
                  return (
                    <div key={t.id} className="px-5 py-3.5 flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`text-sm font-medium ${
                              t.status === 'done' ? 'line-through text-gray-500' : 'text-white'
                            }`}
                          >
                            {t.title}
                          </span>
                        </div>
                        <div className="text-xs text-gray-400 font-ledger tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span
                            className={
                              t.priority === 'urgent'
                                ? 'text-red-400 font-semibold'
                                : t.priority === 'high'
                                  ? 'text-[#f5a623] font-semibold'
                                  : 'text-gray-400'
                            }
                          >
                            {t.priority.toUpperCase()}
                          </span>
                          <span>·</span>
                          <span className="capitalize">{t.category}</span>
                          {t.dueDate && (
                            <>
                              <span>·</span>
                              <span className={isOverdue ? 'text-red-400 font-semibold' : ''}>
                                Due {t.dueDate}
                                {isOverdue ? ' (Overdue)' : ''}
                              </span>
                            </>
                          )}
                          {t.assignedToName && (
                            <>
                              <span>·</span>
                              <span>Owner: {t.assignedToName}</span>
                            </>
                          )}
                        </div>
                        {t.notes && <div className="text-xs text-gray-400">{t.notes}</div>}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {t.linkedModule && (
                          <button
                            type="button"
                            onClick={() => onNavigate(t.linkedModule as NavSection)}
                            className="px-2.5 py-1 text-xs text-[#f5a623] hover:bg-[#f5a623]/10 rounded-lg whitespace-nowrap"
                          >
                            Open Module
                          </button>
                        )}
                        <select
                          value={t.status}
                          disabled={!canEditRow || busyId === `task-${t.id}`}
                          onChange={(e) =>
                            void handleTaskStatusChange(t, e.target.value as TaskStatus)
                          }
                          aria-label={`Status for ${t.title}`}
                          className="px-2.5 py-1 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-lg focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                        >
                          <option value="todo">To Do</option>
                          <option value="in_progress">In Progress</option>
                          <option value="blocked">Blocked</option>
                          <option value="done">Done</option>
                        </select>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ kind: 'task', id: t.id, title: t.title })
                            }
                            aria-label={`Delete ${t.title}`}
                            title="Delete task"
                            className="p-1.5 text-gray-500 hover:text-red-300 rounded-lg transition"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Compliance Calendar */}
      {tab === 'compliance' && (
        <div className="space-y-4">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#f5a623] shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">
                  Statutory & Regulatory Compliance Calendar
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Track IRC GST, PAYE Salary & Wages Tax, Superannuation, and IPA filings. Verify final due dates with official authority notices.
                </div>
              </div>
            </div>
            {canWrite && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyId === 'seed-compliance'}
                  onClick={() => void handleSeedCompliance()}
                  className="px-3.5 py-2 text-xs font-semibold text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-xl whitespace-nowrap shrink-0 transition"
                >
                  {busyId === 'seed-compliance'
                    ? 'Loading Calendar...'
                    : 'Load Standard PNG Calendar'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowComplianceModal(true)}
                  className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl whitespace-nowrap shrink-0 transition"
                >
                  + Add Obligation
                </button>
              </div>
            )}
          </div>

          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                  <tr>
                    <th className="text-left px-4 py-2.5">Obligation</th>
                    <th className="text-left px-4 py-2.5">Authority</th>
                    <th className="text-left px-4 py-2.5">Frequency</th>
                    <th className="text-left px-4 py-2.5">Due Date</th>
                    <th className="text-left px-4 py-2.5">Status</th>
                    <th className="text-right px-4 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {complianceItems.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                        No compliance deadlines tracked yet. Click &ldquo;Load Standard PNG Calendar&rdquo; or add a custom obligation.
                      </td>
                    </tr>
                  ) : (
                    complianceItems.map((item) => {
                      const effectiveStatus = computeEffectiveComplianceStatus(item, today);
                      const canToggle = canWrite && (item.status !== 'completed' || isAdmin);
                      return (
                        <tr key={item.id} className="hover:bg-[#1c1f24]/60 transition">
                          <td className="px-4 py-3">
                            <div className="font-medium text-white">{item.title}</div>
                            {item.notes && (
                              <div className="text-[11px] text-gray-400 mt-0.5">{item.notes}</div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-gray-300">{item.authority}</td>
                          <td className="px-4 py-3 text-gray-300 capitalize">{item.frequency.replace('_', ' ')}</td>
                          <td className="px-4 py-3 font-ledger tabular-nums text-gray-200">
                            {item.dueDate}
                          </td>
                          <td className="px-4 py-3 font-semibold uppercase tracking-wide">
                            <span
                              className={
                                effectiveStatus === 'completed'
                                  ? 'text-emerald-400'
                                  : effectiveStatus === 'overdue'
                                    ? 'text-red-400'
                                    : effectiveStatus === 'due_soon'
                                      ? 'text-[#f5a623]'
                                      : 'text-gray-300'
                              }
                            >
                              {effectiveStatus.replace('_', ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {canToggle && (
                                <button
                                  type="button"
                                  disabled={busyId === `comp-${item.id}`}
                                  onClick={() => void handleToggleComplianceComplete(item)}
                                  className="px-2.5 py-1 text-xs font-medium text-[#f5a623] hover:bg-[#f5a623]/10 rounded-lg whitespace-nowrap"
                                >
                                  {item.status === 'completed' ? 'Reopen' : 'Mark Completed'}
                                </button>
                              )}
                              {isAdmin && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      kind: 'compliance',
                                      id: item.id,
                                      title: item.title,
                                    })
                                  }
                                  aria-label={`Delete ${item.title}`}
                                  className="p-1 text-gray-500 hover:text-red-300 rounded-lg"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: People, Budgets & Operations Pulse */}
      {tab === 'operations' && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#f5a623]" />
                <h2 className="font-display text-sm font-semibold text-white">
                  People & Payroll Readiness
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('payroll')}
                className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Open Payroll <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            <div className="p-5 grid grid-cols-3 gap-4 border-b border-gray-800 text-xs">
              <div>
                <div className="text-gray-400">Active Staff</div>
                <div className="font-ledger text-lg font-semibold text-white tabular-nums mt-0.5">
                  {activeEmployees.length}
                </div>
              </div>
              <div>
                <div className="text-gray-400">Est. Monthly Gross</div>
                <div className="font-ledger text-lg font-semibold text-white tabular-nums mt-0.5">
                  {formatMoney(pulse.monthlyPayrollEstimateCents, org.currency)}
                </div>
              </div>
              <div>
                <div className="text-gray-400">Payroll Runs</div>
                <div className="font-ledger text-lg font-semibold text-white tabular-nums mt-0.5">
                  {payrollRuns.length} ({pulse.draftPayrollCount} draft)
                </div>
              </div>
            </div>
            <div className="divide-y divide-gray-800">
              {activeEmployees.length === 0 ? (
                <div className="p-6 text-xs text-gray-400 text-center">
                  No employees added yet. Add staff in Payroll (PNG) to track workforce capacity and PAYE.
                </div>
              ) : (
                activeEmployees.slice(0, 8).map((emp: any) => (
                  <div key={emp.id} className="px-5 py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-medium text-white">{emp.fullName}</div>
                      <div className="text-gray-400">
                        {emp.position || emp.employmentType} · {emp.payFrequency} · {emp.superFundName}
                      </div>
                    </div>
                    <div className="font-ledger text-gray-200 tabular-nums">
                      {formatMoney((Number(emp.baseSalaryCents) || 0) + (Number(emp.allowancesCents) || 0), org.currency)}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#f5a623]" />
                <h2 className="font-display text-sm font-semibold text-white">
                  Financial, Budget & Stock Health
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('budgets')}
                className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f] inline-flex items-center gap-1 whitespace-nowrap"
              >
                Open Budgets <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            <div className="divide-y divide-gray-800 text-xs">
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Revenue (Period)</span>
                <span className="font-ledger font-semibold text-white tabular-nums">
                  {formatMoney(pnl?.totalRevenueCents || 0, org.currency)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Net Profit After Tax</span>
                <span
                  className={`font-ledger font-semibold tabular-nums ${
                    (pnl?.netProfitAfterTaxCents || 0) >= 0 ? 'text-emerald-400' : 'text-red-400'
                  }`}
                >
                  {formatMoney(pnl?.netProfitAfterTaxCents || 0, org.currency)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Configured Annual Budget Allocation</span>
                <span className="font-ledger font-semibold text-white tabular-nums">
                  {formatMoney(pulse.totalBudgetedCents, org.currency)}
                </span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Active Customers / Suppliers</span>
                <span className="font-ledger text-gray-200 tabular-nums">
                  {pulse.customersCount} customers · {pulse.suppliersCount} suppliers
                </span>
              </div>
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Low / Out-of-Stock Inventory Items (&le; 5 units)</span>
                <button
                  type="button"
                  onClick={() => onNavigate('inventory')}
                  className="font-ledger font-semibold text-[#f5a623] hover:underline tabular-nums"
                >
                  {pulse.lowStockCount} item(s)
                </button>
              </div>
              <div className="px-5 py-3 flex items-center justify-between">
                <span className="text-gray-300">Unreconciled Bank Transactions</span>
                <button
                  type="button"
                  onClick={() => onNavigate('banking')}
                  className="font-ledger font-semibold text-[#f5a623] hover:underline tabular-nums"
                >
                  {pulse.unreconciledBankCount} line(s)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Task Modal */}
      <Modal
        isOpen={showTaskModal}
        onClose={() => setShowTaskModal(false)}
        title="New Business Manager Action Task"
        size="md"
      >
        <form onSubmit={handleCreateTask} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-gray-300 mb-1">Task Title</label>
            <input
              required
              maxLength={200}
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="e.g. Follow up overdue invoice with City Pharmacy"
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-300 mb-1">Pillar / Category</label>
              <select
                value={taskCategory}
                onChange={(e) => setTaskCategory(e.target.value as TaskCategory)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                {TASK_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-gray-300 mb-1">Priority</label>
              <select
                value={taskPriority}
                onChange={(e) => setTaskPriority(e.target.value as TaskPriority)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                {TASK_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-300 mb-1">Due Date (Optional)</label>
              <input
                type="date"
                value={taskDueDate}
                onChange={(e) => setTaskDueDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-gray-300 mb-1">Owner / Assignee</label>
              <input
                maxLength={160}
                value={taskAssignee}
                onChange={(e) => setTaskAssignee(e.target.value)}
                placeholder="e.g. Finance Officer"
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-gray-300 mb-1">Link to Workspace Module</label>
            <select
              value={taskLinkedModule}
              onChange={(e) => setTaskLinkedModule(e.target.value)}
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            >
              {LINKED_MODULES.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-300 mb-1">Email Reminder Recipient</label>
              <input
                type="email"
                value={compReminderEmail}
                onChange={(e) => setCompReminderEmail(e.target.value)}
                placeholder={org.driveConnectedEmail || 'owner@business.com'}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-gray-300 mb-1">Remind Before</label>
              <select
                value={compReminderDays}
                onChange={(e) => setCompReminderDays(Number(e.target.value))}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
                <option value={60}>60 days</option>
                <option value={90}>90 days</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-medium text-gray-300 mb-1">Notes</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={taskNotes}
              onChange={(e) => setTaskNotes(e.target.value)}
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button
              type="button"
              onClick={() => setShowTaskModal(false)}
              className="px-3.5 py-2 text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingTask}
              className="px-4 py-2 font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
            >
              {savingTask ? 'Saving...' : 'Create Task'}
            </button>
          </div>
        </form>
      </Modal>

      {/* New Compliance Deadline Modal */}
      <Modal
        isOpen={showComplianceModal}
        onClose={() => setShowComplianceModal(false)}
        title="Add Statutory Compliance Obligation"
        size="md"
      >
        <form onSubmit={handleCreateCompliance} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-gray-300 mb-1">Obligation Title</label>
            <input
              required
              maxLength={200}
              value={compTitle}
              onChange={(e) => setCompTitle(e.target.value)}
              placeholder="e.g. IRC Monthly GST Return (G1)"
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div>
            <label className="block font-medium text-gray-300 mb-1">Regulatory Authority</label>
            <input
              required
              maxLength={160}
              value={compAuthority}
              onChange={(e) => setCompAuthority(e.target.value)}
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-300 mb-1">Category</label>
              <select
                value={compCategory}
                onChange={(e) => setCompCategory(e.target.value as ComplianceCategory)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                {COMPLIANCE_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-gray-300 mb-1">Frequency</label>
              <select
                value={compFrequency}
                onChange={(e) => setCompFrequency(e.target.value as ComplianceFrequency)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                {COMPLIANCE_FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-gray-300 mb-1">Due Date</label>
              <input
                type="date"
                required
                value={compDueDate}
                onChange={(e) => setCompDueDate(e.target.value)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
              />
            </div>
            <div>
              <label className="block font-medium text-gray-300 mb-1">Reference # (Optional)</label>
              <input
                maxLength={120}
                value={compRef}
                onChange={(e) => setCompRef(e.target.value)}
                placeholder="e.g. Receipt / Assessment #"
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
              />
            </div>
          </div>
          <div>
            <label className="block font-medium text-gray-300 mb-1">Notes</label>
            <textarea
              rows={2}
              maxLength={2000}
              value={compNotes}
              onChange={(e) => setCompNotes(e.target.value)}
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button
              type="button"
              onClick={() => setShowComplianceModal(false)}
              className="px-3.5 py-2 text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingComp}
              className="px-4 py-2 font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
            >
              {savingComp ? 'Saving...' : 'Save Obligation'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        busy={deleting}
        danger
        title={`Delete ${deleteTarget?.kind === 'task' ? 'Task' : 'Compliance Item'}?`}
        description="This permanently removes this item from your Business Manager workspace."
        confirmLabel="Delete"
        busyLabel="Deleting..."
        details={deleteTarget?.title}
      />
    </div>
  );
}
