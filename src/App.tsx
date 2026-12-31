import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import readExcelFile from 'read-excel-file/browser';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  Headphones,
  Info,
  Pencil,
  Trash2,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Search,
  Save,
  ShieldCheck,
  Table2,
  Sparkles,
  Target,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { defaultRubricSelection, pointsForSelection, qualityRubric, rubricByKey, rubricGroups, rubricTotalPoints } from '@/data/qualityRubric';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { materializeRecords, readLocalRecords, writeLocalRecords } from '@/lib/storage';
import type { CallQualityInsert, CallQualityRecord, ResultStatus, RiskLevel, RubricOutcome, RubricScoreKey } from '@/types/callQuality';

type View = 'overview' | 'records' | 'raw' | 'performance';
type Modal = 'add' | 'edit' | 'import' | null;

type FormState = {
  call_date: string;
  agent_name: string;
  team_name: string;
  customer_name: string;
  call_type: string;
  duration_seconds: string;
  rubric: Record<RubricScoreKey, string>;
  notes: string;
};

const initialForm: FormState = {
  call_date: new Date().toISOString().slice(0, 10),
  agent_name: '',
  team_name: 'General Care',
  customer_name: '',
  call_type: 'Inbound',
  duration_seconds: '360',
  rubric: defaultRubricSelection,
  notes: '',
};

const formatDate = (date: string) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00`));
const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`;
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const scoreClass = (score: number) => score >= 90 ? 'score-good' : score >= 80 ? 'score-watch' : 'score-risk';
const resultClass = (result: ResultStatus) => result === 'Pass' ? 'status-pass' : result === 'Critical' ? 'status-critical' : 'status-coaching';
const riskClass = (risk: RiskLevel) => risk === 'Low' ? 'risk-low' : risk === 'High' ? 'risk-high' : 'risk-medium';
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function rubricScore(record: Pick<CallQualityRecord, RubricScoreKey>): number {
  return qualityRubric.reduce((total, category) => total + Number(record[category.key] ?? 0), 0) / rubricTotalPoints * 100;
}

function outcomeFor(record: CallQualityRecord, category: (typeof qualityRubric)[number]): RubricOutcome {
  const stored = record.rubric_results?.[category.key];
  if (stored === 'P' || stored === 'I' || stored === 'W') return stored;
  const points = Number(record[category.key] ?? 0);
  return points >= category.maxPoints ? 'P' : points > 0 ? 'I' : 'W';
}

function findingCount(record: CallQualityRecord, outcome: 'I' | 'W'): number {
  const storedTotal = outcome === 'I' ? record.incomplete_count : record.wrong_count;
  if (typeof storedTotal === 'number') return storedTotal;
  return qualityRubric.filter(category => outcomeFor(record, category) === outcome).length;
}

function groupScore(record: Pick<CallQualityRecord, RubricScoreKey>, group: typeof rubricGroups[number]): number {
  const categories = qualityRubric.filter(category => category.group === group);
  const earned = categories.reduce((total, category) => total + Number(record[category.key] ?? 0), 0);
  const possible = categories.reduce((total, category) => total + category.maxPoints, 0);
  return earned / possible * 100;
}

function findingReason(record: CallQualityRecord, category: (typeof qualityRubric)[number]): string {
  const outcome = outcomeFor(record, category);
  const points = Number(record[category.key] ?? 0);
  const matchingCriteria = category.criteria.filter(criterion => criterion.code === outcome && criterion.points === points);
  if (matchingCriteria.length === 1) return matchingCriteria[0].label;
  if (outcome === 'W') return 'Wrong finding — the source does not record the exact reason';
  if (outcome === 'I') return 'Incomplete finding — the source does not record the exact reason';
  return 'Partial points recorded';
}

function App() {
  const [view, setView] = useState<View>('overview');
  const [modal, setModal] = useState<Modal>(null);
  const [records, setRecords] = useState<CallQualityRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState('All teams');
  const [resultFilter, setResultFilter] = useState('All results');
  const [form, setForm] = useState<FormState>(initialForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [authSession, setAuthSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const loadRecords = async () => {
    setLoading(true);
    setError('');
    if (!isSupabaseConfigured || !supabase) {
      setRecords(readLocalRecords());
      setLoading(false);
      return;
    }
    const { data, error: fetchError } = await supabase.from('call_quality_records').select('*').order('call_date', { ascending: false }).order('created_at', { ascending: false });
    if (fetchError) setError('Cloud workspace could not be loaded. Check the Supabase setup and connection.');
    else setRecords((data ?? []) as CallQualityRecord[]);
    setLoading(false);
  };

  useEffect(() => {
    if (!supabase) { setAuthLoading(false); return; }
    void supabase.auth.getSession().then(({ data }) => setAuthSession(data.session)).finally(() => setAuthLoading(false));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => setAuthSession(session));
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (isSupabaseConfigured && !authSession) return;
    void loadRecords();
  }, [authSession]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const teams = useMemo(() => ['All teams', ...Array.from(new Set(records.map(record => record.team_name)))], [records]);
  const filteredRecords = useMemo(() => records.filter(record => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [record.agent_name, record.team_name, record.customer_name ?? '', record.call_type, record.call_date, record.notes ?? ''].some(value => value.toLowerCase().includes(term));
    return matchesSearch && (teamFilter === 'All teams' || record.team_name === teamFilter) && (resultFilter === 'All results' || record.result === resultFilter);
  }), [records, search, teamFilter, resultFilter]);

  const metrics = useMemo(() => ({
    overall: average(records.map(record => rubricScore(record))),
    reviews: records.length,
    incomplete: records.reduce((total, record) => total + findingCount(record, 'I'), 0),
    wrong: records.reduce((total, record) => total + findingCount(record, 'W'), 0),
  }), [records]);

  const categoryAverages = useMemo(() => qualityRubric.map(category => ({ ...category, value: average(records.map(record => Number(record[category.key] ?? 0) / category.maxPoints * 100)), incompleteCount: records.filter(record => outcomeFor(record, category) === 'I').length, wrongCount: records.filter(record => outcomeFor(record, category) === 'W').length })), [records]);
  const groupAverages = useMemo(() => rubricGroups.map(group => ({ group, value: average(records.map(record => groupScore(record, group))) })), [records]);
  const categoryStrength = categoryAverages.reduce((best, item) => item.value > best.value ? item : best, categoryAverages[0]);
  const agentPerformance = useMemo(() => {
    const grouped = new Map<string, CallQualityRecord[]>();
    records.forEach(record => grouped.set(record.agent_name, [...(grouped.get(record.agent_name) ?? []), record]));
    return Array.from(grouped.entries()).map(([name, audits]) => {
      const categories = qualityRubric.map(category => ({ label: category.shortLabel, value: average(audits.map(record => Number(record[category.key] ?? 0) / category.maxPoints * 100)) }));
      return { name, audits: audits.length, score: average(audits.map(rubricScore)), strongest: categories.reduce((a,b) => a.value > b.value ? a : b), weakest: categories.reduce((a,b) => a.value < b.value ? a : b) };
    }).sort((a,b) => b.score - a.score);
  }, [records]);
  const weakestCategory = categoryAverages.reduce((weakest, current) => current.value < weakest.value ? current : weakest, categoryAverages[0]);
  const weakestGroup = groupAverages.reduce((weakest, current) => current.value < weakest.value ? current : weakest, groupAverages[0]);
  const topAgent = useMemo(() => {
    const byAgent = new Map<string, number[]>();
    records.forEach(record => byAgent.set(record.agent_name, [...(byAgent.get(record.agent_name) ?? []), rubricScore(record)]));
    return Array.from(byAgent.entries()).map(([name, scores]) => ({ name, score: average(scores), calls: scores.length })).sort((a, b) => b.score - a.score)[0];
  }, [records]);
  const trend = useMemo(() => {
    const grouped = new Map<string, number[]>();
    records.forEach(record => grouped.set(record.call_date, [...(grouped.get(record.call_date) ?? []), rubricScore(record)]));
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(-7).map(([date, scores]) => ({ date, score: average(scores) }));
  }, [records]);
  const teamPerformance = useMemo(() => {
    const grouped = new Map<string, number[]>();
    records.forEach(record => grouped.set(record.call_type, [...(grouped.get(record.call_type) ?? []), rubricScore(record)]));
    return Array.from(grouped.entries()).map(([name, scores]) => ({ name, score: average(scores), calls: scores.length })).sort((a, b) => b.score - a.score);
  }, [records]);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase) return;
    setAuthBusy(true); setAuthError('');
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: authEmail.trim(), password: authPassword });
    if (signInError) setAuthError('Sign-in failed. Check your email and password or ask your workspace admin for an invite.');
    setAuthBusy(false);
  };

  const signOut = async () => { if (supabase) await supabase.auth.signOut(); };

  const updateForm = (key: keyof FormState, value: string) => setForm(current => ({ ...current, [key]: value }));
  const updateRubric = (key: RubricScoreKey, value: string) => setForm(current => ({ ...current, rubric: { ...current.rubric, [key]: value } }));

  const createPayload = (metadata: Pick<FormState, 'call_date' | 'agent_name' | 'team_name' | 'customer_name' | 'call_type' | 'duration_seconds' | 'notes'>, scores: Record<RubricScoreKey, number>, outcomes?: Partial<Record<RubricScoreKey, RubricOutcome>>, counts?: { incomplete: number; wrong: number }): CallQualityInsert => {
    const score = Math.round(Object.values(scores).reduce((total, value) => total + value, 0) / rubricTotalPoints * 100);
    const communication = average(qualityRubric.filter(category => category.group === 'Communication').map(category => scores[category.key] / category.maxPoints * 100));
    const resolution = average(qualityRubric.filter(category => category.group === 'Resolution').map(category => scores[category.key] / category.maxPoints * 100));
    const compliance = scores.client_record_points / rubricByKey.client_record_points.maxPoints * 100;
    const result: ResultStatus = score >= 85 ? 'Pass' : score >= 70 ? 'Needs coaching' : 'Critical';
    const risk_level: RiskLevel = score >= 85 ? 'Low' : score >= 70 ? 'Medium' : 'High';
    return {
      call_date: metadata.call_date,
      agent_name: metadata.agent_name.trim(),
      team_name: metadata.team_name,
      customer_name: metadata.customer_name.trim() || null,
      call_type: metadata.call_type,
      duration_seconds: Number(metadata.duration_seconds),
      ...scores,
      rubric_results: Object.fromEntries(qualityRubric.map(category => [category.key, outcomes?.[category.key] ?? (scores[category.key] >= category.maxPoints ? 'P' : scores[category.key] <= 0 ? 'W' : 'I')])) as Record<RubricScoreKey, RubricOutcome>,
      incomplete_count: counts?.incomplete ?? qualityRubric.filter(category => scores[category.key] > 0 && scores[category.key] < category.maxPoints).length,
      wrong_count: counts?.wrong ?? qualityRubric.filter(category => scores[category.key] <= 0).length,
      overall_score: score,
      result,
      risk_level,
      notes: metadata.notes.trim() || null,
      greeting_score: scores.closing_points / 5 * 100,
      verification_score: scores.demand_points / 13 * 100,
      communication_score: communication,
      resolution_score: resolution,
      closing_score: scores.closing_points / 5 * 100,
      compliance_score: compliance,
    };
  };

  const openNewReview = () => { setEditingId(null); setForm({ ...initialForm, rubric: { ...defaultRubricSelection } }); setModal('add'); };

  const openEditReview = (record: CallQualityRecord) => {
    const rubric = Object.fromEntries(qualityRubric.map(category => {
      const points = Number(record[category.key] ?? 0);
      return [category.key, category.criteria.find(item => item.points === points)?.id ?? category.criteria[0].id];
    })) as Record<RubricScoreKey, string>;
    setEditingId(record.id);
    setForm({ call_date: record.call_date, agent_name: record.agent_name, team_name: record.team_name, customer_name: record.customer_name ?? '', call_type: record.call_type, duration_seconds: String(record.duration_seconds), rubric, notes: record.notes ?? '' });
    setModal('edit');
  };

  const deleteReview = async (record: CallQualityRecord) => {
    if (!window.confirm(`Delete the review for ${record.agent_name} dated ${formatDate(record.call_date)}? This cannot be undone.`)) return;
    setError('');
    if (isSupabaseConfigured && supabase) {
      const { error: deleteError } = await supabase.from('call_quality_records').delete().eq('id', record.id);
      if (deleteError) { setError('The review could not be deleted. Check your database permissions.'); return; }
    }
    const updated = records.filter(item => item.id !== record.id);
    if (!isSupabaseConfigured) writeLocalRecords(updated);
    setRecords(updated);
    setNotice('Review deleted.');
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const scores = Object.fromEntries(qualityRubric.map(category => [category.key, pointsForSelection(category.key, form.rubric[category.key])])) as Record<RubricScoreKey, number>;
    const record = createPayload(form, scores);
    try {
      if (editingId) {
        let updatedRecord: CallQualityRecord;
        if (!isSupabaseConfigured || !supabase) {
          updatedRecord = { ...records.find(item => item.id === editingId)!, ...record, id: editingId, created_at: records.find(item => item.id === editingId)!.created_at };
          const updated = records.map(item => item.id === editingId ? updatedRecord : item);
          writeLocalRecords(updated);
          setRecords(updated);
        } else {
          const { data, error: updateError } = await supabase.from('call_quality_records').update(record).eq('id', editingId).select().maybeSingle();
          if (updateError || !data) throw new Error('update');
          updatedRecord = data as CallQualityRecord;
          setRecords(current => current.map(item => item.id === editingId ? updatedRecord : item));
        }
        setNotice('Review updated.');
      } else {
        if (!isSupabaseConfigured || !supabase) {
          const saved = materializeRecords([record])[0];
          const updated = [saved, ...records];
          writeLocalRecords(updated);
          setRecords(updated);
        } else {
          const { data, error: insertError } = await supabase.from('call_quality_records').insert(record).select().maybeSingle();
          if (insertError || !data) throw new Error('insert');
          setRecords(current => [data as CallQualityRecord, ...current]);
        }
        setNotice('QA review saved.');
      }
      setForm({ ...initialForm, rubric: { ...defaultRubricSelection } });
      setEditingId(null);
      setModal(null);
    } catch {
      setError('The review could not be saved. Check the connection, permissions and form values.');
    }
    setSaving(false);
  };

  const saveSpreadsheetRow = async (record: CallQualityRecord, patch: Partial<CallQualityRecord>) => {
    const merged = { ...record, ...patch };
    if (!merged.agent_name.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(merged.call_date)) throw new Error('Agent and valid audit date are required.');
    const scores = Object.fromEntries(qualityRubric.map(category => [category.key, clamp(Number(merged[category.key] ?? 0), 0, category.maxPoints)])) as Record<RubricScoreKey, number>;
    const outcomes = Object.fromEntries(qualityRubric.map(category => {
      const hasEditedScore = Object.prototype.hasOwnProperty.call(patch, category.key);
      return [category.key, hasEditedScore ? (scores[category.key] >= category.maxPoints ? 'P' : scores[category.key] > 0 ? 'I' : 'W') : outcomeFor(record, category)];
    })) as Record<RubricScoreKey, RubricOutcome>;
    const scoreChanged = qualityRubric.some(category => Object.prototype.hasOwnProperty.call(patch, category.key));
    const counts = scoreChanged ? { incomplete: Object.values(outcomes).filter(value => value === 'I').length, wrong: Object.values(outcomes).filter(value => value === 'W').length } : { incomplete: findingCount(record, 'I'), wrong: findingCount(record, 'W') };
    const payload = createPayload({ call_date: merged.call_date, agent_name: merged.agent_name, team_name: merged.team_name, customer_name: merged.customer_name ?? '', call_type: merged.call_type, duration_seconds: String(merged.duration_seconds ?? 0), notes: merged.notes ?? '' }, scores, outcomes, counts);
    setSaving(true); setError('');
    try {
      let updated: CallQualityRecord;
      if (!isSupabaseConfigured || !supabase) {
        updated = { ...record, ...payload };
        const next = records.map(item => item.id === record.id ? updated : item);
        writeLocalRecords(next); setRecords(next);
      } else {
        const { data, error: updateError } = await supabase.from('call_quality_records').update(payload).eq('id', record.id).select().maybeSingle();
        if (updateError || !data) throw new Error('Database update failed.');
        updated = data as CallQualityRecord;
        setRecords(current => current.map(item => item.id === record.id ? updated : item));
      }
      setNotice(`Saved changes to ${updated.agent_name}'s audit.`);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'This audit could not be saved.');
      throw saveError;
    } finally { setSaving(false); }
  };

  const exportCsv = () => {
    const headers = ['Call date', 'Agent', 'Team', 'Customer reference', 'Call type', 'Duration seconds', ...qualityRubric.flatMap(category => [`${category.label} points`, `${category.label} outcome`]), 'Total incomplete', 'Total wrong', 'Overall score', 'Result', 'Risk level', 'Notes'];
    const rows = records.map(record => [record.call_date, record.agent_name, record.team_name, record.customer_name ?? '', record.call_type, record.duration_seconds, ...qualityRubric.flatMap(category => [record[category.key], outcomeFor(record, category)]), findingCount(record, 'I'), findingCount(record, 'W'), Math.round(rubricScore(record)), record.result, record.risk_level, record.notes ?? '']);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `call-quality-backup-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importRawFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setError('');
    try {
      let imported: CallQualityInsert[];
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const sheets = await readExcelFile(file);
        const rawSheet = sheets.find(sheet => sheet.sheet === 'Audit Raw');
        if (!rawSheet) throw new Error('Audit Raw sheet not found');
        const workbookRows = rawSheet.data as unknown[][];
        if (workbookRows.length < 2) throw new Error('empty workbook');
        const headers = workbookRows[0].map(value => normaliseText(String(value ?? '')));
        const column = (name: string) => headers.findIndex(header => header === normaliseText(name));
        const callDateCol = column('Call Date');
        const agentCol = column('Agent Name');
        const callTypeCol = column('Call Type');
        const remarkCol = column('Remark');
        const supervisorCol = column('Supervisor');
        const totalScoreCol = headers.findIndex(header => header === 'total quality score');
        const totalIncompleteCol = headers.findIndex(header => header === 'total i' || header === 'total incomplete');
        const totalWrongCol = headers.findIndex(header => header === 'total w' || header === 'total wrong');
        if (callDateCol < 0 || agentCol < 0 || totalScoreCol < qualityRubric.length || totalIncompleteCol < 0 || totalWrongCol < 0) {
          throw new Error('missing Audit Raw headers');
        }
        const scoresStart = totalScoreCol - qualityRubric.length;
        const outcomesStart = totalScoreCol + 1;
        const asText = (value: unknown) => value == null ? '' : String(value).trim();
        const asDate = (value: unknown) => {
          if (value instanceof Date && !Number.isNaN(value.getTime())) {
            return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
          }
          const date = new Date(String(value ?? ''));
          if (Number.isNaN(date.getTime())) throw new Error('invalid audit date');
          return date.toISOString().slice(0, 10);
        };
        imported = workbookRows.slice(1).filter(row => row[agentCol] != null && asText(row[agentCol]) !== '').map(row => {
          const scores = Object.fromEntries(qualityRubric.map((category, index) => {
            const value = Number(asText(row[scoresStart + index]).replace(',', '.'));
            return [category.key, clamp(Number.isFinite(value) ? value : 0, 0, category.maxPoints)];
          })) as Record<RubricScoreKey, number>;
          const outcomes = Object.fromEntries(qualityRubric.map((category, index) => {
            const code = asText(row[outcomesStart + index]).toUpperCase();
            return [category.key, ['P', 'I', 'W'].includes(code) ? code as RubricOutcome : undefined];
          })) as Partial<Record<RubricScoreKey, RubricOutcome>>;
          const incomplete = Number(row[totalIncompleteCol]);
          const wrong = Number(row[totalWrongCol]);
          return createPayload({
            call_date: asDate(row[callDateCol]),
            agent_name: asText(row[agentCol]),
            team_name: asText(row[supervisorCol]) || 'Not recorded',
            customer_name: '',
            call_type: asText(row[callTypeCol]) || 'Unspecified',
            duration_seconds: '0',
            notes: asText(row[remarkCol]),
          }, scores, outcomes, { incomplete: Number.isFinite(incomplete) ? incomplete : 0, wrong: Number.isFinite(wrong) ? wrong : 0 });
        });
      } else {
        const rows = parseCsv(await file.text());
        if (rows.length < 2) throw new Error('empty CSV');
        const headers = rows[0].map(normaliseText);
        const valueFor = (row: string[], aliases: string[]) => {
          const normalizedAliases = aliases.map(normaliseText);
          const index = headers.findIndex(header => normalizedAliases.some(alias => header === alias || (alias.length > 5 && header.includes(alias))));
          return index >= 0 ? row[index]?.trim() ?? '' : '';
        };
        const agentIndex = headers.findIndex(header => header === 'agent' || header === 'agent name');
        const hasRubric = qualityRubric.some(category => headers.some(header => [category.key, category.label, category.shortLabel].map(normaliseText).includes(header)));
        if (agentIndex < 0 || !hasRubric) throw new Error('missing CSV columns');
        imported = rows.slice(1).filter(row => row.some(Boolean)).map(row => {
          const agent = valueFor(row, ['agent', 'agent name']);
          if (!agent) throw new Error('missing agent');
          const scores = Object.fromEntries(qualityRubric.map(category => [category.key, importedRubricValue(category, valueFor(row, [category.key, category.label, category.shortLabel, `${category.label} score`]))])) as Record<RubricScoreKey, number>;
          return createPayload({
            call_date: valueFor(row, ['call date', 'date']) || new Date().toISOString().slice(0, 10),
            agent_name: agent,
            team_name: valueFor(row, ['team', 'team name']) || 'Not recorded',
            customer_name: valueFor(row, ['customer reference', 'customer id']),
            call_type: valueFor(row, ['call type', 'type']) || 'Unspecified',
            duration_seconds: valueFor(row, ['duration seconds', 'duration']) || '0',
            notes: valueFor(row, ['notes', 'remark', 'comment']),
          }, scores);
        });
      }
      if (imported.length === 0) throw new Error('no valid records');
      if (!isSupabaseConfigured || !supabase) {
        const saved = materializeRecords(imported);
        const updated = [...saved, ...records];
        writeLocalRecords(updated);
        setRecords(updated);
      } else {
        const { data, error: insertError } = await supabase.from('call_quality_records').insert(imported).select();
        if (insertError) throw new Error('database save failed');
        setRecords(current => [...((data ?? []) as CallQualityRecord[]), ...current]);
      }
      setModal(null);
      setNotice(`${imported.length} audit records imported. Dashboard analysis has been recalculated.`);
    } catch (importError) {
      console.error('Audit import failed:', importError);
      setError('Import failed. For Excel, use the original workbook with its “Audit Raw” sheet; for CSV, include Agent plus rubric score columns. No records were imported.');
    }
    event.target.value = '';
    setSaving(false);
  };

  if (isSupabaseConfigured && (authLoading || !authSession)) {
    return <SignInScreen loading={authLoading} email={authEmail} password={authPassword} setEmail={setAuthEmail} setPassword={setAuthPassword} error={authError} busy={authBusy} onSubmit={signIn} />;
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><div className="brand-mark"><Headphones size={20} strokeWidth={2.5} /></div><div><strong>clarity</strong><span>QUALITY CONTROL</span></div></div>
        <div className="workspace-switcher"><div className="workspace-avatar">CX</div><div><span>Workspace</span><strong>Customer Experience</strong></div><ChevronDown size={16} /></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav">
          <button className={view === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('overview'); setMobileNavOpen(false); }}><LayoutDashboard size={18} /> Overview <span className="nav-indicator" /></button>
          <button className={view === 'raw' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('raw'); setMobileNavOpen(false); }}><FileSpreadsheet size={18} /> Raw sheet <span className="nav-count">{records.length}</span></button>
          <button className={view === 'performance' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('performance'); setMobileNavOpen(false); }}><Activity size={18} /> Performance</button>
          <button className={view === 'records' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('records'); setMobileNavOpen(false); }}><Database size={18} /> Call reviews</button>
        </nav>
        <div className="sidebar-footer"><div className="account-card"><div className="account-avatar">QA</div><div><strong>{isSupabaseConfigured ? 'Shared workspace' : 'This browser'}</strong><span>{isSupabaseConfigured ? 'Cloud database' : 'Local storage'}</span></div></div></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-content">
        <header className="topbar"><button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button><div className="breadcrumbs"><span>Workspace</span><span>/</span><strong>{{ overview: 'Overview', raw: 'Raw sheet', performance: 'Performance', records: 'Call reviews' }[view]}</strong></div><div className="topbar-actions"><div className="data-status"><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data' : 'Saved on this device'}</div>{isSupabaseConfigured ? <button className="signout-button" onClick={signOut}><LogOut size={15} /> Sign out</button> : <span className="topbar-mode-label">Private to this browser</span>}</div></header>
        <div className="page-wrap">
          {error && <div className="alert-banner"><AlertTriangle size={18} /><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
          {notice && <div className="toast"><Check size={17} /> {notice}</div>}
          {view === 'overview' ? <Overview records={records} loading={loading} metrics={metrics} categoryAverages={categoryAverages} groupAverages={groupAverages} weakestCategory={weakestCategory} categoryStrength={categoryStrength} weakestGroup={weakestGroup} agentPerformance={agentPerformance} topAgent={topAgent} trend={trend} teamPerformance={teamPerformance} onAdd={openNewReview} onImport={() => setModal('import')} onViewRecords={() => setView('records')} /> : view === 'performance' ? <PerformanceView records={records} /> : view === 'raw' ? <RawView records={records} filteredRecords={filteredRecords} loading={loading} search={search} setSearch={setSearch} teamFilter={teamFilter} setTeamFilter={setTeamFilter} teams={teams} onAdd={openNewReview} onImport={() => setModal('import')} onExport={exportCsv} onSave={saveSpreadsheetRow} saving={saving} /> : <RecordsView records={records} filteredRecords={filteredRecords} loading={loading} search={search} setSearch={setSearch} teamFilter={teamFilter} setTeamFilter={setTeamFilter} resultFilter={resultFilter} setResultFilter={setResultFilter} teams={teams} onAdd={openNewReview} onImport={() => setModal('import')} onExport={exportCsv} onEdit={openEditReview} onDelete={deleteReview} />}
        </div>
      </main>
      {(modal === 'add' || modal === 'edit') && <AddReviewModal editing={modal === 'edit'} form={form} updateForm={updateForm} updateRubric={updateRubric} saving={saving} onClose={() => setModal(null)} onSubmit={saveRecord} />}
      {modal === 'import' && <ImportModal saving={saving} onClose={() => setModal(null)} onFile={importRawFile} />}
    </div>
  );
}

function SignInScreen({ loading, email, password, setEmail, setPassword, error, busy, onSubmit }: { loading: boolean; email: string; password: string; setEmail: (value: string) => void; setPassword: (value: string) => void; error: string; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <main className="auth-screen"><section className="auth-card"><div className="brand-lockup auth-brand"><div className="brand-mark"><Headphones size={20} /></div><div><strong>clarity</strong><span>QUALITY CONTROL</span></div></div><p className="eyebrow">TEAM WORKSPACE</p><h1>Sign in to your QA workspace</h1><p className="heading-copy">Use the account invited by your workspace administrator.</p>{loading ? <p className="auth-loading">Checking secure session…</p> : <form onSubmit={onSubmit}><label>Email<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>{error && <p role="alert" className="auth-error">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form>}<p className="auth-footnote">Need access? Contact your workspace administrator.</p></section></main>;
}

function Overview({ records, loading, metrics, categoryAverages, groupAverages, weakestCategory, categoryStrength, weakestGroup, agentPerformance, topAgent, trend, teamPerformance, onAdd, onImport, onViewRecords }: { records: CallQualityRecord[]; loading: boolean; metrics: { overall: number; reviews: number; incomplete: number; wrong: number }; categoryAverages: Array<(typeof qualityRubric)[number] & { value: number; incompleteCount: number; wrongCount: number }>; groupAverages: Array<{ group: typeof rubricGroups[number]; value: number }>; weakestCategory: ((typeof qualityRubric)[number] & { value: number; incompleteCount: number; wrongCount: number }); categoryStrength: ((typeof qualityRubric)[number] & { value: number; incompleteCount: number; wrongCount: number }); weakestGroup: { group: typeof rubricGroups[number]; value: number }; agentPerformance: Array<{ name: string; audits: number; score: number; strongest: { label: string; value: number }; weakest: { label: string; value: number } }>; topAgent: { name: string; score: number; calls: number } | undefined; trend: Array<{ date: string; score: number }>; teamPerformance: Array<{ name: string; score: number; calls: number }>; onAdd: () => void; onImport: () => void; onViewRecords: () => void }) {
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Activity size={14} /> QA RUBRIC PULSE <span>•</span> {formatDate(new Date().toISOString().slice(0, 10))}</p><h1>Good morning, here’s your <em>quality pulse.</em></h1><p className="heading-copy">Your call center performance, scored against the P / I / W QA workbook.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import data</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    {!loading && records.length === 0 ? <EmptyState onAdd={onAdd} onImport={onImport} /> : <>
      <section className="metric-grid"><MetricCard label="Average audit score" value={`${Math.round(metrics.overall)}%`} detail="Weighted on the workbook’s 100-point rubric" icon={<Target size={19} />} /><MetricCard label="Audits reviewed" value={String(metrics.reviews)} detail="Imported or entered audit records" icon={<Database size={19} />} /><MetricCard label="Incomplete findings" value={String(metrics.incomplete)} detail="I flags from source totals where provided" icon={<AlertTriangle size={19} />} warning={metrics.incomplete > 0} /><MetricCard label="Wrong findings" value={String(metrics.wrong)} detail="W flags from source totals where provided" icon={<ShieldCheck size={19} />} warning={metrics.wrong > 0} /></section>
      <section className="insight-banner"><div className="insight-icon"><Sparkles size={19} /></div><div><span className="insight-label">MANAGEMENT INSIGHT</span><p><strong>{weakestCategory.shortLabel}</strong> is the clearest coaching opportunity at <strong>{Math.round(weakestCategory.value)}%</strong>. The current focus area is <strong>{weakestGroup.group}</strong>.</p></div><button className="text-button" onClick={onViewRecords}>Review audit records <ArrowUpRight size={15} /></button></section>
      <section className="group-score-grid">{groupAverages.map(item => <div className="group-score-card" key={item.group}><div className="group-score-heading"><span>{item.group}</span><strong>{Math.round(item.value)}%</strong></div><div className="progress-track"><div className={`progress-fill ${item.value < 80 ? 'fill-warning' : ''}`} style={{ width: `${item.value}%` }} /></div><small>{item.group === 'Communication' ? 'Opening, demand, listening, TOV and word choice' : item.group === 'Resolution' ? 'Information, hold handling and confidence' : 'Client data record accuracy'}</small></div>)}</section>
      <div className="dashboard-grid"><section className="panel trend-panel"><PanelHeader title="Quality trend" subtitle="Normalized score by review date" action={<span className="rubric-total">P / I / W · {rubricTotalPoints} pts</span>} /><div className="chart-wrap">{trend.length ? <TrendChart trend={trend} /> : <InlineEmpty text="Your score trend will appear here." />}</div><div className="chart-footer"><span><i className="legend-dot" /> Overall rubric score</span><strong>{Math.round(metrics.overall)}% average</strong></div></section><section className="panel dimension-panel"><PanelHeader title="Rubric performance" subtitle="Every section from your QA sheet" action={<span className="rubric-total">9 sections</span>} /><div className="dimension-list">{categoryAverages.map((category, index) => <div className="dimension-row" key={category.key}><div className="dimension-index">{String(index + 1).padStart(2, '0')}</div><div className="dimension-info"><div><strong>{category.shortLabel}</strong><span>{Math.round(category.value)}%</span></div><div className="progress-track"><div className={`progress-fill ${category.value < 80 ? 'fill-warning' : ''}`} style={{ width: `${category.value}%` }} /></div><small className="finding-breakdown">{category.incompleteCount} incomplete · {category.wrongCount} wrong</small></div></div>)}</div></section></div>
      <div className="dashboard-grid lower-grid"><section className="panel"><PanelHeader title="Call type performance" subtitle="Average weighted score by recorded call type" action={<button className="text-button" onClick={onViewRecords}>View details <ArrowUpRight size={15} /></button>} />{teamPerformance.length ? <div className="team-table">{teamPerformance.map((team, index) => <div className="team-row" key={team.name}><div className="rank-badge">{String(index + 1).padStart(2, '0')}</div><div className="team-name"><strong>{team.name}</strong><span>{team.calls} reviewed calls</span></div><div className="mini-progress"><div className="progress-track"><div className="progress-fill" style={{ width: `${team.score}%` }} /></div></div><strong className={scoreClass(team.score)}>{Math.round(team.score)}%</strong></div>)}</div> : <InlineEmpty text="Call type performance will appear here." />}</section><section className="panel focus-panel"><PanelHeader title="Focus for today" subtitle="The fastest path to improvement" action={<Zap size={18} className="focus-zap" />} /><div className="focus-callout"><div className="focus-number">01</div><div><span>COACHING PRIORITY</span><h3>{weakestCategory.shortLabel}</h3><p>Use the rubric examples in the next calibration huddle and compare one strong call with one coaching call.</p></div></div><div className="focus-owner"><div className="mini-avatar mint">{topAgent?.name?.slice(0, 1) ?? '—'}</div><div><span>TOP PERFORMER</span><strong>{topAgent ? `${topAgent.name} · ${Math.round(topAgent.score)}%` : 'Waiting for data'}</strong></div><ArrowUpRight size={16} /></div></section></div>
      <div className="strength-opportunity-grid"><section className="panel strength-panel"><span className="insight-label">TEAM STRENGTH</span><h2>{categoryStrength.shortLabel}</h2><strong>{Math.round(categoryStrength.value)}% average</strong><p>Best-performing rubric section across {metrics.reviews} audits.</p></section><section className="panel opportunity-panel"><span className="insight-label">COACHING OPPORTUNITY</span><h2>{weakestCategory.shortLabel}</h2><strong>{Math.round(weakestCategory.value)}% average</strong><p>{weakestCategory.incompleteCount} incomplete and {weakestCategory.wrongCount} wrong outcomes in this category.</p></section></div>
      <section className="panel agent-performance-panel"><PanelHeader title="Agent-by-agent performance" subtitle="Average weighted 100-point score, audit volume, strongest and weakest rubric section" action={<span className="rubric-total">{agentPerformance.length} agents</span>} />{agentPerformance.length ? <div className="table-scroll"><table className="agent-performance-table"><thead><tr><th>Rank</th><th>Agent</th><th>Audits</th><th>Average score</th><th>Strongest area</th><th>Coaching opportunity</th></tr></thead><tbody>{agentPerformance.map((agent, index) => <tr key={agent.name}><td>{String(index + 1).padStart(2, '0')}</td><td><strong>{agent.name}</strong></td><td>{agent.audits}</td><td><strong className={scoreClass(agent.score)}>{agent.score.toFixed(1)}%</strong></td><td><span className="strength-label">{agent.strongest.label}</span><small>{Math.round(agent.strongest.value)}%</small></td><td><span className="weakness-label">{agent.weakest.label}</span><small>{Math.round(agent.weakest.value)}%</small></td></tr>)}</tbody></table></div> : <InlineEmpty text="Agent performance will appear after you import audits." />}</section>
      <section className="recent-header"><div><h2>Recent call reviews</h2><p>Latest QA checks flowing into your dashboard.</p></div><button className="text-button" onClick={onViewRecords}>View all reviews <ArrowUpRight size={15} /></button></section><RecentReviews records={records.slice(0, 5)} />
    </>}
  </>;
}

function RecordsView({ records, filteredRecords, loading, search, setSearch, teamFilter, setTeamFilter, resultFilter, setResultFilter, teams, onAdd, onImport, onExport, onEdit, onDelete }: { records: CallQualityRecord[]; filteredRecords: CallQualityRecord[]; loading: boolean; search: string; setSearch: (value: string) => void; teamFilter: string; setTeamFilter: (value: string) => void; resultFilter: string; setResultFilter: (value: string) => void; teams: string[]; onAdd: () => void; onImport: () => void; onExport: () => void; onEdit: (record: CallQualityRecord) => void; onDelete: (record: CallQualityRecord) => void }) {
  return <>
    <section className="page-heading records-heading"><div><p className="eyebrow"><Database size={14} /> QA REVIEWS <span>•</span> RECORD LIST</p><h1>Every call, <em>one clear record.</em></h1><p className="heading-copy">Search and manage audit records. Open the Raw sheet to edit workbook rows.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import data</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    <section className="records-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search agent, team, customer..." /></div><div className="toolbar-filters"><div className="select-wrap"><Filter size={15} /><select value={teamFilter} onChange={event => setTeamFilter(event.target.value)}>{teams.map(team => <option key={team}>{team}</option>)}</select><ChevronDown size={14} /></div><div className="select-wrap"><ClipboardCheck size={15} /><select value={resultFilter} onChange={event => setResultFilter(event.target.value)}><option>All results</option><option>Pass</option><option>Needs coaching</option><option>Critical</option></select><ChevronDown size={14} /></div><button className="button button-ghost export-button" onClick={onExport}><Download size={16} /> Export CSV</button></div></section>
    <div className="records-summary"><div><strong>{filteredRecords.length}</strong> of {records.length} reviews shown</div><span><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data synced' : 'Stored in this browser'}</span></div>
    <section className="panel records-panel">{loading ? <LoadingRows /> : filteredRecords.length ? <div className="table-scroll"><table><thead><tr><th>Review date</th><th>Agent</th><th>Team</th><th>Call type</th><th>Duration</th><th>Rubric score</th><th>Result</th><th>Risk</th><th>Notes</th><th>Actions</th></tr></thead><tbody>{filteredRecords.map(record => { const score = rubricScore(record); return <tr key={record.id}><td><span className="date-cell"><CalendarDays size={14} />{formatDate(record.call_date)}</span></td><td><span className="agent-cell"><span className="agent-avatar">{record.agent_name.slice(0, 1)}</span><strong>{record.agent_name}</strong></span></td><td>{record.team_name}</td><td><span className="call-type"><Headphones size={13} />{record.call_type}</span></td><td>{record.duration_seconds > 0 ? formatDuration(record.duration_seconds) : '—'}</td><td><strong className={`score-pill ${scoreClass(score)}`}>{Math.round(score)}%</strong></td><td><span className={`status-pill ${resultClass(record.result)}`}><span />{record.result}</span></td><td><span className={`risk-pill ${riskClass(record.risk_level)}`}>{record.risk_level}</span></td><td className="note-cell" title={record.notes ?? ''}>{record.notes || '—'}</td><td><div className="row-actions"><button type="button" className="row-action" title="Edit review" aria-label={`Edit review for ${record.agent_name}`} onClick={() => onEdit(record)}><Pencil size={15} /></button><button type="button" className="row-action row-action-danger" title="Delete review" aria-label={`Delete review for ${record.agent_name}`} onClick={() => onDelete(record)}><Trash2 size={15} /></button></div></td></tr>; })}</tbody></table></div> : <InlineEmpty text="No reviews match these filters." />}</section>
  </>;
}

function RawView({ records, filteredRecords, loading, search, setSearch, teamFilter, setTeamFilter, teams, onAdd, onImport, onExport, onSave, saving }: { records: CallQualityRecord[]; filteredRecords: CallQualityRecord[]; loading: boolean; search: string; setSearch: (value: string) => void; teamFilter: string; setTeamFilter: (value: string) => void; teams: string[]; onAdd: () => void; onImport: () => void; onExport: () => void; onSave: (record: CallQualityRecord, patch: Partial<CallQualityRecord>) => Promise<void>; saving: boolean }) {
  return <>
    <section className="page-heading records-heading"><div><p className="eyebrow"><FileSpreadsheet size={14} /> WORKBOOK SHEET <span>•</span> AUDIT RAW</p><h1>Raw audit <em>sheet.</em></h1><p className="heading-copy">One row per audited call. Edit source fields and rubric scores; saved changes recalculate the analysis.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import workbook</button><button className="button button-ghost" onClick={onExport}><Download size={16} /> Export CSV</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    <section className="records-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search agent, notes, or call type..." /></div><div className="toolbar-filters"><div className="select-wrap"><Filter size={15} /><select value={teamFilter} onChange={event => setTeamFilter(event.target.value)}>{teams.map(team => <option key={team}>{team}</option>)}</select><ChevronDown size={14} /></div></div></section>
    <div className="records-summary"><div><strong>{filteredRecords.length}</strong> of {records.length} calls shown</div><span><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data synced' : 'Stored in this browser'}</span></div>
    <section className="panel records-panel">{loading ? <LoadingRows /> : filteredRecords.length ? <RawSpreadsheet records={filteredRecords} onSave={onSave} saving={saving} /> : <InlineEmpty text="No calls match these filters." />}</section>
  </>;
}

type PerformanceAgent = {
  name: string;
  audits: CallQualityRecord[];
  score: number;
  latest: CallQualityRecord;
  focus: (typeof qualityRubric)[number];
  needsCoaching: boolean;
  coachingReasons: string[];
  criticalCalls: number;
  findingTotal: number;
};

function PerformanceView({ records }: { records: CallQualityRecord[] }) {
  const [search, setSearch] = useState('');
  const [coachingOnly, setCoachingOnly] = useState(false);
  const agents = useMemo<PerformanceAgent[]>(() => {
    const grouped = new Map<string, CallQualityRecord[]>();
    records.forEach(record => grouped.set(record.agent_name, [...(grouped.get(record.agent_name) ?? []), record]));
    return Array.from(grouped.entries()).map(([name, audits]) => {
      const chronological = [...audits].sort((a, b) => a.call_date.localeCompare(b.call_date) || a.created_at.localeCompare(b.created_at));
      const latest = chronological[chronological.length - 1];
      const score = average(audits.map(rubricScore));
      const categoryStats = qualityRubric.map(category => ({
        category,
        average: average(audits.map(record => Number(record[category.key] ?? 0) / category.maxPoints * 100)),
        wrong: audits.filter(record => outcomeFor(record, category) === 'W').length,
        incomplete: audits.filter(record => outcomeFor(record, category) === 'I').length,
      }));
      const focus = [...categoryStats].sort((a, b) => b.wrong - a.wrong || b.incomplete - a.incomplete || a.average - b.average)[0].category;
      const criticalCalls = audits.filter(record => rubricScore(record) < 70).length;
      const latestHasWrong = qualityRubric.some(category => outcomeFor(latest, category) === 'W');
      const needsCoaching = score < 85 || criticalCalls > 0 || latestHasWrong;
      const coachingReasons: string[] = [];
      if (score < 85) coachingReasons.push('average below 85%');
      if (criticalCalls > 0) coachingReasons.push(`${criticalCalls} critical call${criticalCalls === 1 ? '' : 's'} below 70%`);
      if (latestHasWrong) coachingReasons.push('wrong finding on most recent call');
      const findingTotal = audits.reduce((total, record) => total + qualityRubric.filter(category => outcomeFor(record, category) !== 'P').length, 0);
      return { name, audits: chronological.reverse(), score, latest, focus, needsCoaching, coachingReasons, criticalCalls, findingTotal };
    }).sort((a, b) => Number(b.needsCoaching) - Number(a.needsCoaching) || a.score - b.score || a.name.localeCompare(b.name));
  }, [records]);
  const query = search.trim().toLowerCase();
  const visibleAgents = agents.filter(agent => (!coachingOnly || agent.needsCoaching) && (!query || agent.name.toLowerCase().includes(query)));
  const coachingCount = agents.filter(agent => agent.needsCoaching).length;
  const criticalCount = records.filter(record => rubricScore(record) < 70).length;

  return <>
    <section className="page-heading records-heading"><div><p className="eyebrow"><Activity size={14} /> PERFORMANCE SHEET <span>•</span> COACHING ANALYSIS</p><h1>Know who needs <em>coaching.</em></h1><p className="heading-copy">Agent performance plus the exact reviewed calls and recorded rubric findings behind each coaching flag.</p></div><span className="rubric-total">P / I / W · {rubricTotalPoints} pts</span></section>
    <section className="metric-grid performance-metrics"><MetricCard label="Agents reviewed" value={String(agents.length)} detail="Unique agents in the selected dataset" icon={<Headphones size={19} />} /><MetricCard label="Need coaching" value={String(coachingCount)} detail="Average below 85%, critical call, or latest W" icon={<AlertTriangle size={19} />} warning={coachingCount > 0} /><MetricCard label="Critical calls" value={String(criticalCount)} detail="Call score below 70%" icon={<ShieldCheck size={19} />} warning={criticalCount > 0} /><MetricCard label="Calls analyzed" value={String(records.length)} detail="Imported or entered audit rows" icon={<Database size={19} />} /></section>
    <section className="coaching-rule"><Info size={17} /><span><strong>Coaching flag:</strong> agent average under 85%, any call under 70%, or a W finding on their latest call. Call-level reasons below use rubric detail when the source is specific; otherwise the reviewer remark is shown without guessing.</span></section>
    <section className="performance-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find an agent..." /></div><label className="coaching-filter"><input type="checkbox" checked={coachingOnly} onChange={event => setCoachingOnly(event.target.checked)} /> Coaching needed only <strong>{coachingCount}</strong></label><span className="performance-count">{visibleAgents.length} of {agents.length} agents</span></section>
    {visibleAgents.length ? <section className="performance-agent-list">{visibleAgents.map(agent => <details className={`performance-agent ${agent.needsCoaching ? 'performance-agent-flagged' : ''}`} key={agent.name}>
      <summary><span className="agent-avatar large">{agent.name.slice(0, 1)}</span><span className="performance-agent-name"><strong>{agent.name}</strong><small>{agent.audits.length} calls · latest {formatDate(agent.latest.call_date)}</small></span><span className={`score-pill ${scoreClass(agent.score)}`}>{Math.round(agent.score)}%</span><span className={agent.needsCoaching ? 'coach-status coach-status-needed' : 'coach-status coach-status-clear'}>{agent.needsCoaching ? 'COACHING' : 'ON TRACK'}</span><span className="performance-focus"><small>FOCUS</small><strong>{agent.focus.shortLabel}</strong></span><span className="performance-chevron"><ChevronDown size={17} /></span></summary>
      <div className="performance-agent-body"><div className="agent-coaching-summary"><div><span>WHY THIS AGENT IS FLAGGED</span><strong>{agent.needsCoaching ? agent.coachingReasons.join(' · ') : 'No current coaching trigger.'}</strong></div><div><span>NON-PASS FINDINGS</span><strong>{agent.findingTotal} across {agent.audits.length} calls</strong></div><div><span>WEAKEST CATEGORY</span><strong>{agent.focus.shortLabel}</strong></div></div>
        <h3 className="call-detail-heading">Audited calls and findings</h3>
        <div className="call-detail-list">{agent.audits.map((record, index) => {
          const findings = qualityRubric.filter(category => outcomeFor(record, category) !== 'P');
          const score = rubricScore(record);
          return <details className="call-audit-details" key={record.id}>
            <summary><span className="call-audit-date">{formatDate(record.call_date)}</span><span className="call-audit-type">{record.call_type || 'Unspecified call'}</span><span className="call-audit-index">Audit {agent.audits.length - index}</span><strong className={`score-pill ${scoreClass(score)}`}>{Math.round(score)}%</strong><span className="call-audit-count">{findings.length} finding{findings.length === 1 ? '' : 's'}</span><ChevronDown size={15} /></summary>
            <div className="call-audit-body"><div className="call-finding-list">{findings.length ? findings.map(category => {
              const outcome = outcomeFor(record, category);
              return <div className={`call-finding call-finding-${outcome.toLowerCase()}`} key={category.key}><span className="finding-code">{outcome}</span><div><strong>{category.label}</strong><p>{findingReason(record, category)}</p><small>{Number(record[category.key] ?? 0)} / {category.maxPoints} points</small></div></div>;
            }) : <p className="no-call-findings">No incomplete or wrong rubric outcomes recorded on this call.</p>}</div>
              {record.notes && <div className="reviewer-remark"><strong>Reviewer remark</strong><p>{record.notes}</p></div>}
              <div className="call-audit-meta"><span>Agent: {record.agent_name}</span><span>Call type: {record.call_type || 'Unspecified'}</span><span>Result: {record.result}</span><span>Risk: {record.risk_level}</span></div>
            </div>
          </details>;
        })}</div>
      </div>
    </details>)}</section> : <section className="panel"><InlineEmpty text={records.length ? 'No agents match this filter.' : 'Import the Audit Raw sheet to calculate agent coaching analysis.'} /></section>}
  </>;
}

function RawSpreadsheet({ records, onSave, saving }: { records: CallQualityRecord[]; onSave: (record: CallQualityRecord, patch: Partial<CallQualityRecord>) => Promise<void>; saving: boolean }) {
  const [drafts, setDrafts] = useState<Record<string, Partial<CallQualityRecord>>>({});
  const [page, setPage] = useState(0);
  const [saveError, setSaveError] = useState('');
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(records.length / pageSize));
  const safePage = Math.min(page, pageCount - 1);
  const visible = records.slice(safePage * pageSize, (safePage + 1) * pageSize);
  const update = (id: string, field: keyof CallQualityRecord, value: string | number) => setDrafts(current => ({ ...current, [id]: { ...current[id], [field]: value } }));
  const save = async (record: CallQualityRecord) => {
    const patch = drafts[record.id]; if (!patch) return;
    setSaveError('');
    try { await onSave(record, patch); setDrafts(current => { const next = { ...current }; delete next[record.id]; return next; }); }
    catch { setSaveError(`Could not save ${record.agent_name}'s row. Check the error message above and retry.`); }
  };
  const cell = (record: CallQualityRecord, field: keyof CallQualityRecord, type = 'text', max?: number) => <input className="sheet-input" aria-label={`${record.agent_name} ${String(field)}`} type={type} min={type === 'number' ? 0 : undefined} max={max} step={type === 'number' ? 0.5 : undefined} value={String(drafts[record.id]?.[field] ?? record[field] ?? '')} onChange={event => update(record.id, field, type === 'number' ? Number(event.target.value) : event.target.value)} />;
  return <>
    <div className="sheet-note"><Table2 size={15} /><span>Change any cell, then click <strong>Save row</strong>. Rubric values are constrained by each workbook category maximum; dashboard analysis recalculates when saved.</span><span>{Object.keys(drafts).length} unsaved rows</span></div>
    {saveError && <p className="sheet-error" role="alert">{saveError}</p>}
    <div className="table-scroll spreadsheet-scroll"><table className="raw-spreadsheet"><thead><tr><th>Date</th><th>Agent</th><th>Call type</th>{qualityRubric.map(category => <th key={category.key}>{category.shortLabel} / {category.maxPoints}</th>)}<th>Reviewer remark</th><th>Save</th></tr></thead><tbody>{visible.map(record => { const draft = drafts[record.id]; return <tr key={record.id}><td>{cell(record, 'call_date', 'date')}</td><td>{cell(record, 'agent_name')}</td><td>{cell(record, 'call_type')}</td>{qualityRubric.map(category => <td key={category.key}>{cell(record, category.key, 'number', category.maxPoints)}</td>)}<td>{cell(record, 'notes')}</td><td><button className="row-action sheet-save" disabled={!draft || saving} title="Save row" onClick={() => void save(record)}><Save size={14} /></button></td></tr>; })}</tbody></table></div>
    <div className="sheet-pagination"><span>Rows {records.length ? safePage * pageSize + 1 : 0}–{Math.min((safePage + 1) * pageSize, records.length)} of {records.length}</span><div><button className="button button-ghost" disabled={safePage === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button><span>Page {safePage + 1} / {pageCount}</span><button className="button button-ghost" disabled={safePage + 1 >= pageCount} onClick={() => setPage(value => value + 1)}>Next</button></div></div>
  </>;
}

function MetricCard({ label, value, detail, icon, warning }: { label: string; value: string; detail: string; icon: ReactNode; warning?: boolean }) { return <div className={`metric-card ${warning ? 'metric-warning' : ''}`}><div className="metric-top"><span className="metric-icon">{icon}</span></div><strong className="metric-value">{value}</strong><span className="metric-label">{label}</span><span className="metric-detail">{detail}</span></div>; }
function PanelHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) { return <div className="panel-header"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }
function InlineEmpty({ text }: { text: string }) { return <div className="inline-empty"><Info size={18} /><span>{text}</span></div>; }
function LoadingRows() { return <div className="loading-rows">{Array.from({ length: 5 }).map((_, index) => <div className="loading-row" key={index}><span /><span /><span /><span /><span /></div>)}</div>; }
function EmptyState({ onAdd, onImport }: { onAdd: () => void; onImport: () => void }) { return <section className="empty-state"><div className="empty-visual"><div className="empty-orbit orbit-one" /><div className="empty-orbit orbit-two" /><div className="empty-center"><FileSpreadsheet size={28} /></div></div><p className="eyebrow">READY FOR YOUR QA DATA</p><h2>Import the audit workbook to begin.</h2><p>Upload your Excel file. The app reads the “Audit Raw” tab and builds score, agent, call-type and defect analyses.</p><div><button className="button button-primary" onClick={onImport}><Upload size={16} /> Import workbook</button><button className="button button-ghost" onClick={onAdd}><Plus size={16} /> Add one review</button></div></section>; }
function RecentReviews({ records }: { records: CallQualityRecord[] }) { return <section className="panel recent-panel"><div className="recent-list">{records.map(record => <div className="recent-row" key={record.id}><div className="agent-avatar large">{record.agent_name.slice(0, 1)}</div><div className="recent-info"><strong>{record.agent_name}</strong><span>{record.team_name} <i /> {formatDate(record.call_date)}</span></div><span className={`status-pill ${resultClass(record.result)}`}><span />{record.result}</span><strong className={`recent-score ${scoreClass(rubricScore(record))}`}>{Math.round(rubricScore(record))}%</strong></div>)}</div></section>; }
function TrendChart({ trend }: { trend: Array<{ date: string; score: number }> }) { const width = 620; const height = 190; const padding = 24; const max = Math.max(...trend.map(point => point.score), 100); const min = Math.min(...trend.map(point => point.score), 60); const range = Math.max(max - min, 10); const points = trend.map((point, index) => `${padding + (index / Math.max(trend.length - 1, 1)) * (width - padding * 2)},${height - padding - ((point.score - min) / range) * (height - padding * 2)}`).join(' '); return <div className="trend-chart"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"><defs><linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#b8e96b" stopOpacity=".42" /><stop offset="100%" stopColor="#b8e96b" stopOpacity="0" /></linearGradient></defs><line x1="24" x2="596" y1="52" y2="52" className="grid-line" /><line x1="24" x2="596" y1="105" y2="105" className="grid-line" /><line x1="24" x2="596" y1="158" y2="158" className="grid-line" /><polygon points={`${padding},${height - padding} ${points} ${width - padding},${height - padding}`} fill="url(#trend-fill)" /><polyline points={points} fill="none" stroke="#315e56" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{trend.map((point, index) => { const [x, y] = points.split(' ')[index].split(','); return <circle key={point.date} cx={x} cy={y} r="4.5" fill="#fffdf8" stroke="#315e56" strokeWidth="2.5" />; })}</svg><div className="chart-labels">{trend.map(point => <span key={point.date}>{new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(new Date(`${point.date}T00:00:00`))}</span>)}</div></div>; }

function AddReviewModal({ editing, form, updateForm, updateRubric, saving, onClose, onSubmit }: { editing: boolean; form: FormState; updateForm: (key: keyof FormState, value: string) => void; updateRubric: (key: RubricScoreKey, value: string) => void; saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <div className="modal-backdrop"><div className="modal modal-form rubric-modal"><div className="modal-header"><div><p className="eyebrow">{editing ? 'EDIT QA REVIEW' : 'NEW QA REVIEW'}</p><h2>{editing ? 'Update this review' : 'Score against the rubric'}</h2><p>Choose the closest P / I / W outcome for every section in your QA workbook.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><form onSubmit={onSubmit}><div className="form-grid"><label>Review date<input type="date" required value={form.call_date} onChange={event => updateForm('call_date', event.target.value)} /></label><label>Agent name<input required value={form.agent_name} onChange={event => updateForm('agent_name', event.target.value)} placeholder="e.g. May Thu" /></label><label>Team<select value={form.team_name} onChange={event => updateForm('team_name', event.target.value)}><option>General Care</option><option>Premium Care</option><option>Retention</option><option>Back Office</option></select></label><label>Call type<select value={form.call_type} onChange={event => updateForm('call_type', event.target.value)}><option>Inbound</option><option>Outbound</option><option>Callback</option></select></label><label>Customer reference<input value={form.customer_name} onChange={event => updateForm('customer_name', event.target.value)} placeholder="Optional ID" /></label><label>Duration (seconds)<input type="number" min="0" value={form.duration_seconds} onChange={event => updateForm('duration_seconds', event.target.value)} /></label></div><div className="rubric-section-heading"><div><span>QA workbook scoring</span><small>Maximum {rubricTotalPoints} points · normalized to 100%</small></div><span className="rubric-legend"><b>P</b> Pass <b>I</b> Incomplete <b>W</b> Wrong</span></div><div className="rubric-form-grid">{qualityRubric.map(category => <label className="rubric-field" key={category.key}><span><strong>{category.shortLabel}</strong><small>{category.maxPoints} pts</small></span><select value={form.rubric[category.key]} onChange={event => updateRubric(category.key, event.target.value)}>{category.criteria.map(criterion => <option value={criterion.id} key={criterion.id}>{criterion.code} · {criterion.label} ({criterion.points} pts)</option>)}</select></label>)}</div><label className="notes-field">Reviewer notes<textarea rows={3} value={form.notes} onChange={event => updateForm('notes', event.target.value)} placeholder="What should the manager know?" /></label><div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Save review'} <Check size={16} /></button></div></form></div></div>; }
function ImportModal({ saving, onClose, onFile }: { saving: boolean; onClose: () => void; onFile: (event: ChangeEvent<HTMLInputElement>) => void }) { return <div className="modal-backdrop"><div className="modal import-modal"><div className="modal-header"><div><p className="eyebrow">BRING IN YOUR RAW DATA</p><h2>Import QA reviews</h2><p>Upload the original Excel workbook (.xlsx) or a rubric CSV. The Excel import reads its “Audit Raw” sheet directly.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><label className="dropzone"><input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={onFile} disabled={saving} /><div className="upload-icon"><Upload size={22} /></div><strong>{saving ? 'Importing your reviews...' : 'Choose an Excel or CSV file'}</strong><span>Excel workbook or CSV · the original workbook’s Audit Raw tab is detected automatically</span></label><div className="import-help"><div className="help-icon"><Info size={16} /></div><div><strong>Accepted rubric columns</strong><p>Agent, Team, Call date, Closing, Customer demand, Listening, TOV, Word choice, Information & Script, Holding time, Client Data Record, Confidence, Notes.</p></div></div><div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Not now</button></div></div></div>; }

function normaliseText(value: string): string { return value.toLowerCase().replace(/["'“”‘’]/g, '').trim().replace(/[_/&]+/g, ' ').replace(/\s+/g, ' '); }
function importedRubricValue(category: (typeof qualityRubric)[number], rawValue: string): number { const raw = normaliseText(rawValue); const direct = Number(rawValue); if (rawValue !== '' && Number.isFinite(direct)) return clamp(direct, 0, category.maxPoints); const criterion = category.criteria.find(item => normaliseText(item.label) === raw || normaliseText(item.id) === raw); if (criterion) return criterion.points; if (raw.includes('pass') || raw === 'p') return category.criteria.find(item => item.code === 'P')?.points ?? 0; if (raw.includes('wrong') || raw === 'w') return category.criteria.find(item => item.code === 'W')?.points ?? 0; return category.criteria.find(item => raw.includes(normaliseText(item.label)))?.points ?? 0; }
function parseCsv(text: string): string[][] { const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false; for (let index = 0; index < text.length; index += 1) { const character = text[index]; const next = text[index + 1]; if (character === '"' && quoted && next === '"') { cell += '"'; index += 1; } else if (character === '"') quoted = !quoted; else if (character === ',' && !quoted) { row.push(cell); cell = ''; } else if ((character === '\n' || character === '\r') && !quoted) { if (character === '\r' && next === '\n') index += 1; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += character; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; }

export default App;
