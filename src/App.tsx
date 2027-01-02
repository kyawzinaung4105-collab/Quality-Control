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
  Copy,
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
  Settings,
  ShieldCheck,
  Table2,
  Target,
  Upload,
  X,
} from 'lucide-react';
import { qualityRubric as workbookRubric, cloneRubric, defaultSelectionFor, outcomeForPoints, readRubricConfig, rubricByKey, rubricGroups, rubricTotalFor, snapPoints, validateRubric, writeRubricConfig } from '@/data/qualityRubric';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { materializeCoachingSession, materializeRecords, readLocalCoachingSessions, readLocalRecords, writeLocalCoachingSessions, writeLocalRecords } from '@/lib/storage';
import type { CallQualityInsert, CallQualityRecord, CoachingEvidence, CoachingSession, CoachingSessionInsert, ResultStatus, RiskLevel, RubricCategory as RubricCategoryType, RubricCriterion, RubricOutcome, RubricScoreKey } from '@/types/callQuality';

type View = 'overview' | 'performance' | 'coaching' | 'records' | 'settings';
type Modal = 'add' | 'edit' | 'import' | null;
type CoachingPriority = 'High priority' | 'Coaching focus' | 'Monitor';
type CoachingExample = { auditId: string; date: string; callType: string; score: number; outcome: RubricOutcome; detail: string; note: string; clientId: string | null; phoneNumber: string | null };
type CoachingCategory = { key: string; label: string; wrongCount: number; incompleteCount: number; affectedAudits: number; pointsLost: number; examples: CoachingExample[] };
type CoachingAgentSummary = { name: string; audits: number; score: number; wrong: number; incomplete: number; evidenceAudits: number; evidenceFindings: number; priority: CoachingPriority; categories: CoachingCategory[]; callTypes: Array<{ callType: string; audits: number; score: number; wrong: number; incomplete: number }> };
const viewLabels: Record<View, string> = { overview: 'Overview', performance: 'Performance', coaching: 'Coaching', records: 'Raw Data', settings: 'Rubric Settings' };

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
  rubric: {} as Record<RubricScoreKey, string>,
  notes: '',
};

const formatDate = (date: string) => new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(`${date}T00:00:00`));
const formatDuration = (seconds: number) => `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`;
const average = (values: number[]) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
const scoreClass = (score: number) => score >= 90 ? 'score-good' : score >= 80 ? 'score-watch' : 'score-risk';
const resultClass = (result: ResultStatus) => result === 'Pass' ? 'status-pass' : result === 'Critical' ? 'status-critical' : 'status-coaching';
const riskClass = (risk: RiskLevel) => risk === 'Low' ? 'risk-low' : risk === 'High' ? 'risk-high' : 'risk-medium';
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const rubricByKeyKeys = () => Object.keys(rubricByKey);

function pointsOf(record: CallQualityRecord, category: RubricCategoryType): number {
  const core = (record as unknown as Record<string, unknown>)[category.key];
  if (typeof core === 'number') return core;
  return Number(record.extra_scores?.[category.key] ?? 0);
}

function rubricScoreFor(record: CallQualityRecord, rubric: RubricCategoryType[]): number {
  const total = rubricTotalFor(rubric);
  if (!total) return 0;
  return rubric.reduce((sum, category) => sum + pointsOf(record, category), 0) / total * 100;
}

function outcomeFor(record: CallQualityRecord, category: RubricCategoryType): RubricOutcome {
  const stored = record.rubric_results?.[category.key as RubricScoreKey];
  if (stored === 'P' || stored === 'I' || stored === 'W') return stored;
  return outcomeForPoints(category, pointsOf(record, category));
}

function findingCount(record: CallQualityRecord, outcome: 'I' | 'W', rubric: RubricCategoryType[]): number {
  const storedTotal = outcome === 'I' ? record.incomplete_count : record.wrong_count;
  if (typeof storedTotal === 'number' && rubric.length === 9) return storedTotal;
  return rubric.filter(category => outcomeFor(record, category) === outcome).length;
}

function groupScoreFor(record: CallQualityRecord, group: typeof rubricGroups[number], rubric: RubricCategoryType[]): number {
  const categories = rubric.filter(category => category.group === group);
  const earned = categories.reduce((total, category) => total + pointsOf(record, category), 0);
  const possible = categories.reduce((total, category) => total + category.maxPoints, 0);
  return possible ? earned / possible * 100 : 0;
}

function App() {
  const [view, setView] = useState<View>('overview');
  const [modal, setModal] = useState<Modal>(null);
  const [records, setRecords] = useState<CallQualityRecord[]>([]);
  const [coachingSessions, setCoachingSessions] = useState<CoachingSession[]>([]);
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
  const [rubric, setRubric] = useState<RubricCategoryType[]>(() => readRubricConfig());
  const rubricTotalPoints = rubricTotalFor(rubric);
  const defaultRubricSelection = defaultSelectionFor(rubric) as Record<RubricScoreKey, string>;
  const saveRubric = async (next: RubricCategoryType[]) => {
    const problem = validateRubric(next);
    if (problem) throw new Error(problem);
    setSaving(true); setError('');
    try {
      if (isSupabaseConfigured && supabase) {
        const { error: saveError } = await supabase.from('rubric_config').upsert({ id: 'default', config: next }, { onConflict: 'id' });
        if (saveError) throw saveError;
      }
      writeRubricConfig(next);
      setRubric(next);
      setNotice('Rubric settings saved. New scores use the updated points.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Rubric could not be saved.');
      throw e;
    } finally { setSaving(false); }
  };

  const loadRecords = async () => {
    setLoading(true);
    setError('');
    if (supabase) {
      try {
        const { data } = await supabase.from('rubric_config').select('config').eq('id', 'default').maybeSingle();
        const cfg = (data as { config?: RubricCategoryType[] } | null)?.config;
        if (Array.isArray(cfg) && cfg.length) { setRubric(cfg); writeRubricConfig(cfg); }
      } catch { /* keep local/default rubric */ }
    }
    if (!isSupabaseConfigured || !supabase) {
      setRecords(readLocalRecords());
      setCoachingSessions(readLocalCoachingSessions().sort((a, b) => b.coached_on.localeCompare(a.coached_on) || b.created_at.localeCompare(a.created_at)));
      setLoading(false);
      return;
    }
    const [recordsResult, sessionsResult] = await Promise.all([
      supabase.from('call_quality_records').select('*').order('call_date', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('coaching_sessions').select('*').order('coached_on', { ascending: false }).order('created_at', { ascending: false }),
    ]);
    if (recordsResult.error) setError('Cloud workspace could not be loaded. Check the Supabase setup and connection.');
    else setRecords((recordsResult.data ?? []) as CallQualityRecord[]);
    if (sessionsResult.error) setError('Coaching history could not be loaded. Apply the coaching sessions Supabase migration, then reload the workspace.');
    else setCoachingSessions((sessionsResult.data ?? []) as CoachingSession[]);
    setLoading(false);
  };

  const saveCoachingSession = async (session: CoachingSessionInsert): Promise<void> => {
    setError('');
    if (!isSupabaseConfigured || !supabase) {
      const saved = materializeCoachingSession(session);
      const updated = [saved, ...coachingSessions].sort((a, b) => b.coached_on.localeCompare(a.coached_on) || b.created_at.localeCompare(a.created_at));
      writeLocalCoachingSessions(updated);
      setCoachingSessions(updated);
      setNotice('Coaching session recorded.');
      return;
    }
    const { data, error: insertError } = await supabase.from('coaching_sessions').insert(session).select().maybeSingle();
    if (insertError || !data) {
      setError('Coaching session could not be saved. Check access and confirm the coaching sessions migration is applied.');
      throw new Error('Could not save coaching session.');
    }
    setCoachingSessions(current => [data as CoachingSession, ...current].sort((a, b) => b.coached_on.localeCompare(a.coached_on) || b.created_at.localeCompare(a.created_at)));
    setNotice('Coaching session recorded.');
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
    const matchesSearch = !term || [record.agent_name, record.team_name, record.customer_name ?? '', record.client_id ?? '', record.phone_number ?? '', record.notes ?? ''].some(value => value.toLowerCase().includes(term));
    return matchesSearch && (teamFilter === 'All teams' || record.team_name === teamFilter) && (resultFilter === 'All results' || record.result === resultFilter);
  }), [records, search, teamFilter, resultFilter]);

  const metrics = useMemo(() => ({
    overall: average(records.map(record => rubricScoreFor(record, rubric))),
    reviews: records.length,
    incomplete: records.reduce((total, record) => total + findingCount(record, 'I', rubric), 0),
    wrong: records.reduce((total, record) => total + findingCount(record, 'W', rubric), 0),
  }), [records, rubric]);

  const categoryAverages = useMemo(() => rubric.map(category => ({ ...category, value: average(records.map(record => pointsOf(record, category) / category.maxPoints * 100)), incompleteCount: records.filter(record => outcomeFor(record, category) === 'I').length, wrongCount: records.filter(record => outcomeFor(record, category) === 'W').length })), [records, rubric]);
  const groupAverages = useMemo(() => rubricGroups.map((group: typeof rubricGroups[number]) => ({ group, value: average(records.map(record => groupScoreFor(record, group, rubric))) })), [records, rubric]);
  const categoryStrength = categoryAverages.reduce((best, item) => item.value > best.value ? item : best, categoryAverages[0]);
  const agentPerformance = useMemo(() => {
    const grouped = new Map<string, CallQualityRecord[]>();
    records.forEach(record => grouped.set(record.agent_name, [...(grouped.get(record.agent_name) ?? []), record]));
    return Array.from(grouped.entries()).map(([name, audits]) => {
      const categories = rubric.map(category => ({ label: category.shortLabel, value: average(audits.map(record => pointsOf(record, category) / category.maxPoints * 100)) }));
      return { name, audits: audits.length, score: average(audits.map(record => rubricScoreFor(record, rubric))), strongest: categories.reduce((a,b) => a.value > b.value ? a : b), weakest: categories.reduce((a,b) => a.value < b.value ? a : b) };
    }).sort((a,b) => b.score - a.score);
  }, [records, rubric]);
  const coachingAgents = useMemo<CoachingAgentSummary[]>(() => {
    const grouped = new Map<string, CallQualityRecord[]>();
    records.forEach(record => grouped.set(record.agent_name, [...(grouped.get(record.agent_name) ?? []), record]));
    const priorityRank = { 'High priority': 0, 'Coaching focus': 1, Monitor: 2 } as const;
    return Array.from(grouped.entries()).map(([name, audits]) => {
      const score = average(audits.map(record => rubricScoreFor(record, rubric)));
      const wrong = audits.reduce((total, record) => total + findingCount(record, 'W', rubric), 0);
      const incomplete = audits.reduce((total, record) => total + findingCount(record, 'I', rubric), 0);
      const evidenceAudits = audits.filter(record => rubric.some(category => outcomeFor(record, category) !== 'P')).length;
      const evidenceFindings = audits.reduce((total, record) => total + rubric.filter(category => outcomeFor(record, category) !== 'P').length, 0);
      const lowScoreShare = audits.filter(record => rubricScoreFor(record, rubric) < 85).length / audits.length;
      const priority: 'High priority' | 'Coaching focus' | 'Monitor' = score < 85 || wrong / audits.length >= 0.75 || lowScoreShare >= 0.25 ? 'High priority' : score < 96 || wrong > 0 || incomplete / audits.length >= 0.5 ? 'Coaching focus' : 'Monitor';
      const categories = rubric.map(category => {
        const issues = audits.filter(record => outcomeFor(record, category) !== 'P');
        const wrongCount = audits.filter(record => outcomeFor(record, category) === 'W').length;
        const incompleteCount = audits.filter(record => outcomeFor(record, category) === 'I').length;
        return { key: category.key, label: category.shortLabel, wrongCount, incompleteCount, affectedAudits: issues.length, pointsLost: audits.reduce((total, record) => total + Math.max(0, category.maxPoints - pointsOf(record, category)), 0), examples: issues.map(record => ({ auditId: record.id, date: record.call_date, callType: record.call_type, score: rubricScoreFor(record, rubric), outcome: outcomeFor(record, category), detail: record.defect_details?.[category.key as RubricScoreKey] ?? '', note: record.notes ?? '', clientId: record.client_id ?? null, phoneNumber: record.phone_number ?? null })) };
      }).sort((a, b) => b.wrongCount - a.wrongCount || b.incompleteCount - a.incompleteCount || b.pointsLost - a.pointsLost);
      const typeMap = new Map<string, CallQualityRecord[]>();
      audits.forEach(record => typeMap.set(record.call_type, [...(typeMap.get(record.call_type) ?? []), record]));
      const callTypes = Array.from(typeMap.entries()).map(([callType, calls]) => ({ callType, audits: calls.length, score: average(calls.map(record => rubricScoreFor(record, rubric))), wrong: calls.reduce((total, record) => total + findingCount(record, 'W', rubric), 0), incomplete: calls.reduce((total, record) => total + findingCount(record, 'I', rubric), 0) })).sort((a, b) => b.wrong - a.wrong || a.score - b.score);
      return { name, audits: audits.length, score, wrong, incomplete, evidenceAudits, evidenceFindings, priority, categories, callTypes };
    }).sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || a.score - b.score);
  }, [records, rubric]);
  const weakestCategory = categoryAverages.reduce((weakest, current) => current.value < weakest.value ? current : weakest, categoryAverages[0]);
  const trend = useMemo(() => {
    const grouped = new Map<string, number[]>();
    records.forEach(record => grouped.set(record.call_date, [...(grouped.get(record.call_date) ?? []), rubricScoreFor(record, rubric)]));
    return Array.from(grouped.entries()).sort(([a], [b]) => a.localeCompare(b)).slice(-7).map(([date, scores]) => ({ date, score: average(scores) }));
  }, [records, rubric]);
  const teamPerformance = useMemo(() => {
    const grouped = new Map<string, number[]>();
    records.forEach(record => grouped.set(record.call_type, [...(grouped.get(record.call_type) ?? []), rubricScoreFor(record, rubric)]));
    return Array.from(grouped.entries()).map(([name, scores]) => ({ name, score: average(scores), calls: scores.length })).sort((a, b) => b.score - a.score);
  }, [records, rubric]);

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

  const createPayload = (metadata: Pick<FormState, 'call_date' | 'agent_name' | 'team_name' | 'customer_name' | 'call_type' | 'duration_seconds' | 'notes'>, scores: Record<string, number>, outcomes?: Partial<Record<string, RubricOutcome>>, counts?: { incomplete: number; wrong: number }, defects?: Partial<Record<RubricScoreKey, string>>): CallQualityInsert => {
    const snapped: Record<string, number> = {};
    rubric.forEach(category => { snapped[category.key] = snapPoints(category, Number(scores[category.key] ?? 0)); });
    const total = rubricTotalFor(rubric);
    const score = total ? Math.round(Object.values(snapped).reduce((sum, v) => sum + v, 0) / total * 100) : 0;
    const byGroup = (group: string) => {
      const cats = rubric.filter(c => c.group === group);
      return cats.length ? average(cats.map(c => snapped[c.key] / c.maxPoints * 100)) : 0;
    };
    const result: ResultStatus = score >= 85 ? 'Pass' : score >= 70 ? 'Needs coaching' : 'Critical';
    const risk_level: RiskLevel = score >= 85 ? 'Low' : score >= 70 ? 'Medium' : 'High';
    const coreKeys = new Set(rubricByKeyKeys());
    const coreScores: Record<string, number> = {};
    const extraScores: Record<string, number> = {};
    Object.entries(snapped).forEach(([k, v]) => { if (coreKeys.has(k)) coreScores[k] = v; else extraScores[k] = v; });
    const pct = (key: string) => { const c = rubric.find(x => x.key === key); return c ? snapped[key] / c.maxPoints * 100 : 0; };
    return {
      call_date: metadata.call_date,
      agent_name: metadata.agent_name.trim(),
      team_name: metadata.team_name,
      customer_name: metadata.customer_name.trim() || null,
      call_type: metadata.call_type,
      duration_seconds: Number(metadata.duration_seconds),
      ...coreScores,
      extra_scores: Object.keys(extraScores).length ? extraScores : null,
      rubric_results: Object.fromEntries(rubric.map(category => [category.key, outcomes?.[category.key] ?? outcomeForPoints(category, snapped[category.key])])) as Partial<Record<RubricScoreKey, RubricOutcome>>,
      incomplete_count: counts?.incomplete ?? rubric.filter(c => outcomeForPoints(c, snapped[c.key]) === 'I').length,
      wrong_count: counts?.wrong ?? rubric.filter(c => outcomeForPoints(c, snapped[c.key]) === 'W').length,
      defect_details: defects ?? {},
      overall_score: score,
      result,
      risk_level,
      notes: metadata.notes.trim() || null,
      greeting_score: pct('closing_points'),
      verification_score: pct('demand_points'),
      communication_score: byGroup('Communication'),
      resolution_score: byGroup('Resolution'),
      closing_score: pct('closing_points'),
      compliance_score: pct('client_record_points'),
    } as CallQualityInsert;
  };

  const openNewReview = () => { setEditingId(null); setForm({ ...initialForm, rubric: { ...defaultRubricSelection } }); setModal('add'); };

  const openEditReview = (record: CallQualityRecord) => {
    const rubricSelection = Object.fromEntries(rubric.map(category => {
      const points = pointsOf(record, category);
      return [category.key, category.criteria.find(item => item.points === points)?.id ?? category.criteria[0].id];
    })) as Record<RubricScoreKey, string>;
    setEditingId(record.id);
    setForm({ call_date: record.call_date, agent_name: record.agent_name, team_name: record.team_name, customer_name: record.customer_name ?? '', call_type: record.call_type, duration_seconds: String(record.duration_seconds), rubric: rubricSelection, notes: record.notes ?? '' });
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
    const scores = Object.fromEntries(rubric.map(category => [category.key, category.criteria.find(c => c.id === form.rubric[category.key as RubricScoreKey])?.points ?? 0])) as Record<string, number>;
    const priorRecord = editingId ? records.find(item => item.id === editingId) : undefined;
    const record = createPayload(form, scores, undefined, undefined, priorRecord?.defect_details);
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
    const scores = Object.fromEntries(rubric.map(category => [category.key, snapPoints(category, pointsOf(merged, category))])) as Record<string, number>;
    const outcomes = Object.fromEntries(rubric.map(category => {
      const hasEditedScore = Object.prototype.hasOwnProperty.call(patch, category.key);
      return [category.key, hasEditedScore ? outcomeForPoints(category, scores[category.key]) : outcomeFor(record, category)];
    })) as Partial<Record<RubricScoreKey, RubricOutcome>>;
    const scoreChanged = rubric.some(category => Object.prototype.hasOwnProperty.call(patch, category.key));
    const counts = scoreChanged ? { incomplete: Object.values(outcomes).filter(value => value === 'I').length, wrong: Object.values(outcomes).filter(value => value === 'W').length } : { incomplete: findingCount(record, 'I', rubric), wrong: findingCount(record, 'W', rubric) };
    const payload = { ...createPayload({ call_date: merged.call_date, agent_name: merged.agent_name, team_name: merged.team_name, customer_name: merged.customer_name ?? '', call_type: merged.call_type, duration_seconds: String(merged.duration_seconds ?? 0), notes: merged.notes ?? '' }, scores, outcomes, counts, merged.defect_details), client_id: merged.client_id ?? null, phone_number: merged.phone_number ?? null };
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
    const headers = ['Call date', 'Agent', 'Team', 'Customer reference', 'Client ID', 'Phone number', 'Call type', 'Duration seconds', ...rubric.flatMap(category => [`${category.label} points`, `${category.label} outcome`, `${category.label} defect`]), 'Total incomplete', 'Total wrong', 'Overall score', 'Result', 'Risk level', 'Notes'];
    const rows = records.map(record => [record.call_date, record.agent_name, record.team_name, record.customer_name ?? '', record.client_id ?? '', record.phone_number ?? '', record.call_type, record.duration_seconds, ...rubric.flatMap(category => [pointsOf(record, category), outcomeFor(record, category), record.defect_details?.[category.key as RubricScoreKey] ?? '']), findingCount(record, 'I', rubric), findingCount(record, 'W', rubric), Math.round(rubricScoreFor(record, rubric)), record.result, record.risk_level, record.notes ?? '']);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `call-quality-backup-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importRawFile = async (event: ChangeEvent<HTMLInputElement>, mode: 'import' | 'backfill' = 'import') => {
    const file = event.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setError('');
    try {
      let imported: CallQualityInsert[];
      if (mode === 'backfill' && !file.name.toLowerCase().endsWith('.xlsx')) throw new Error('backfill requires the Excel workbook');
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
        const phoneNumberCol = column('Contact No');
        const clientIdCol = column('Client ID');
        const remarkCol = column('Remark');
        const supervisorCol = column('Supervisor');
        const totalScoreCol = headers.findIndex(header => header === 'total quality score');
        const totalIncompleteCol = headers.findIndex(header => header === 'total i' || header === 'total incomplete');
        const totalWrongCol = headers.findIndex(header => header === 'total w' || header === 'total wrong');
        if (callDateCol < 0 || agentCol < 0 || totalScoreCol < rubric.length || totalIncompleteCol < 0 || totalWrongCol < 0) {
          throw new Error('missing Audit Raw headers');
        }
        const scoresStart = totalScoreCol - rubric.length;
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
          const scores = Object.fromEntries(rubric.map((category, index) => {
            const value = Number(asText(row[scoresStart + index]).replace(',', '.'));
            return [category.key, clamp(Number.isFinite(value) ? value : 0, 0, category.maxPoints)];
          })) as Record<RubricScoreKey, number>;
          const outcomes = Object.fromEntries(rubric.map((category, index) => {
            const code = asText(row[outcomesStart + index]).toUpperCase();
            return [category.key, ['P', 'I', 'W'].includes(code) ? code as RubricOutcome : undefined];
          })) as Partial<Record<RubricScoreKey, RubricOutcome>>;
          const incomplete = Number(row[totalIncompleteCol]);
          const wrong = Number(row[totalWrongCol]);
          const defects = Object.fromEntries(rubric.map((category, index) => { const detail = asText(row[totalWrongCol + 1 + index]); return [category.key, detail && detail !== '0' ? detail : undefined]; })) as Partial<Record<RubricScoreKey, string>>;
          return {
            ...createPayload({
              call_date: asDate(row[callDateCol]),
              agent_name: asText(row[agentCol]),
              team_name: asText(row[supervisorCol]) || 'Not recorded',
              customer_name: '',
              call_type: asText(row[callTypeCol]) || 'Unspecified',
              duration_seconds: '0',
              notes: asText(row[remarkCol]),
            }, scores, outcomes, { incomplete: Number.isFinite(incomplete) ? incomplete : 0, wrong: Number.isFinite(wrong) ? wrong : 0 }, defects),
            client_id: clientIdCol >= 0 ? asText(row[clientIdCol]) || null : null,
            phone_number: phoneNumberCol >= 0 ? asText(row[phoneNumberCol]) || null : null,
          };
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
        const hasRubric = rubric.some(category => headers.some(header => [category.key, category.label, category.shortLabel, `${category.label} points`, `${category.shortLabel} points`].map(normaliseText).includes(header)));
        if (agentIndex < 0 || !hasRubric) throw new Error('missing CSV columns');
        imported = rows.slice(1).filter(row => row.some(Boolean)).map(row => {
          const agent = valueFor(row, ['agent', 'agent name']);
          if (!agent) throw new Error('missing agent');
          const scores = Object.fromEntries(rubric.map(category => [category.key, importedRubricValue(category, valueFor(row, [category.key, category.label, category.shortLabel, `${category.label} score`]))])) as Record<RubricScoreKey, number>;
          const defects = Object.fromEntries(rubric.map(category => [category.key, valueFor(row, [`${category.label} defect`, `${category.shortLabel} defect`]) || undefined])) as Partial<Record<RubricScoreKey, string>>;
          return {
            ...createPayload({
              call_date: valueFor(row, ['call date', 'date']) || new Date().toISOString().slice(0, 10),
              agent_name: agent,
              team_name: valueFor(row, ['team', 'team name']) || 'Not recorded',
              customer_name: valueFor(row, ['customer reference', 'customer']),
              call_type: valueFor(row, ['call type', 'type']) || 'Unspecified',
              duration_seconds: valueFor(row, ['duration seconds', 'duration']) || '0',
              notes: valueFor(row, ['notes', 'remark', 'comment']),
            }, scores, undefined, undefined, defects),
            client_id: valueFor(row, ['client id', 'customer id']) || null,
            phone_number: valueFor(row, ['phone number', 'phone no', 'contact no', 'phone']) || null,
          };
        });
      }
      if (imported.length === 0) throw new Error('no valid records');
      if (mode === 'backfill') {
        const matchKey = (record: CallQualityRecord | CallQualityInsert) => JSON.stringify([
          record.call_date,
          record.agent_name.trim().toLowerCase(),
          record.team_name.trim().toLowerCase(),
          record.call_type.trim().toLowerCase(),
          (record.notes ?? '').trim(),
          rubric.map(category => { const c = (record as unknown as Record<string, unknown>)[category.key]; return typeof c === 'number' ? c : Number((record as CallQualityRecord).extra_scores?.[category.key] ?? 0); }),
          rubric.map(category => {
            const saved = record.rubric_results?.[category.key as RubricScoreKey];
            if (saved === 'P' || saved === 'I' || saved === 'W') return saved;
            const c2 = (record as unknown as Record<string, unknown>)[category.key]; const score = typeof c2 === 'number' ? c2 : Number((record as CallQualityRecord).extra_scores?.[category.key] ?? 0);
            return outcomeForPoints(category, score);
          }),
        ]);
        const sourceByKey = new Map<string, CallQualityInsert[]>();
        imported.forEach(source => sourceByKey.set(matchKey(source), [...(sourceByKey.get(matchKey(source)) ?? []), source]));
        const existingByKey = new Map<string, CallQualityRecord[]>();
        records.forEach(record => existingByKey.set(matchKey(record), [...(existingByKey.get(matchKey(record)) ?? []), record]));
        const pairs: Array<{ record: CallQualityRecord; patch: Partial<CallQualityRecord> }> = [];
        let unmatched = 0; let ambiguous = 0; let alreadyFilled = 0; let conflicts = 0;
        sourceByKey.forEach((sources, key) => {
          const matches = existingByKey.get(key) ?? [];
          if (!matches.length) { unmatched += sources.length; return; }
          if (sources.length !== 1 || matches.length !== 1) { ambiguous += Math.max(sources.length, matches.length); return; }
          const source = sources[0];
          const record = matches[0];
          const idConflict = Boolean(record.client_id && source.client_id && record.client_id !== source.client_id);
          const phoneConflict = Boolean(record.phone_number && source.phone_number && record.phone_number !== source.phone_number);
          if (idConflict || phoneConflict) { conflicts += 1; return; }
          const patch: Partial<CallQualityRecord> = {};
          if (!record.client_id && source.client_id) patch.client_id = source.client_id;
          if (!record.phone_number && source.phone_number) patch.phone_number = source.phone_number;
          if (Object.keys(patch).length) pairs.push({ record, patch });
          else alreadyFilled += 1;
        });
        const completed: Array<{ record: CallQualityRecord; patch: Partial<CallQualityRecord> }> = [];
        let failedUpdates = 0;
        if (!isSupabaseConfigured || !supabase) {
          const patchById = new Map(pairs.map(pair => [pair.record.id, pair.patch]));
          const updated = records.map(record => patchById.has(record.id) ? { ...record, ...patchById.get(record.id) } : record);
          writeLocalRecords(updated);
          setRecords(updated);
          completed.push(...pairs);
        } else {
          for (let index = 0; index < pairs.length; index += 12) {
            const batch = pairs.slice(index, index + 12);
            const results = await Promise.all(batch.map(async pair => {
              let query = supabase!.from('call_quality_records').update(pair.patch).eq('id', pair.record.id);
              if (pair.record.client_id == null) query = query.is('client_id', null); else query = query.eq('client_id', pair.record.client_id);
              if (pair.record.phone_number == null) query = query.is('phone_number', null); else query = query.eq('phone_number', pair.record.phone_number);
              const { data, error: updateError } = await query.select('id').maybeSingle();
              return !updateError && Boolean(data);
            }));
            batch.forEach((pair, batchIndex) => results[batchIndex] ? completed.push(pair) : failedUpdates += 1);
          }
          if (completed.length) {
            const patchById = new Map(completed.map(pair => [pair.record.id, pair.patch]));
            setRecords(current => current.map(record => patchById.has(record.id) ? { ...record, ...patchById.get(record.id) } : record));
          }
        }
        setModal(null);
        if (failedUpdates) setError(`${failedUpdates} matched rows could not be updated. Check Supabase access and retry the backfill.`);
        setNotice(`Contact backfill: ${completed.length} updated · ${alreadyFilled} already filled · ${unmatched} unmatched · ${ambiguous} ambiguous · ${conflicts} conflicting. No audit rows were added.`);
      } else {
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
      }
    } catch (importError) {
      console.error('Audit import failed:', importError);
      setError(mode === 'backfill' ? 'Backfill failed. Use the original workbook with its “Audit Raw” sheet and confirm the contact columns and Supabase schema are available. No audit rows were added.' : 'Import failed. For Excel, use the original workbook with its “Audit Raw” sheet; for CSV, include Agent plus rubric score columns. No records were imported.');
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
        <nav className="main-nav" aria-label="Workspace sheets">
          <button className={view === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('overview'); setMobileNavOpen(false); }}><LayoutDashboard size={18} /> Overview</button>
          <button className={view === 'performance' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('performance'); setMobileNavOpen(false); }}><Activity size={18} /> Performance</button>
          <button className={view === 'coaching' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('coaching'); setMobileNavOpen(false); }}><Target size={18} /> Coaching <span className="nav-count">{coachingAgents.filter(agent => agent.priority !== 'Monitor').length}</span></button>
          <button className={view === 'records' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('records'); setMobileNavOpen(false); }}><Database size={18} /> Raw Data <span className="nav-count">{records.length}</span></button>
          <button className={view === 'settings' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('settings'); setMobileNavOpen(false); }}><Settings size={18} /> Rubric Settings</button>
        </nav>
        <div className="sidebar-footer"><div className="account-card"><div className="account-avatar">QA</div><div><strong>{isSupabaseConfigured ? 'Shared workspace' : 'This browser'}</strong><span>{isSupabaseConfigured ? 'Cloud database' : 'Local storage'}</span></div></div></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-content">
        <header className="topbar"><button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button><div className="breadcrumbs"><span>Workspace</span><span>/</span><strong>{viewLabels[view]}</strong></div><div className="topbar-actions"><div className="data-status"><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data' : 'Saved on this device'}</div>{isSupabaseConfigured ? <button className="signout-button" onClick={signOut}><LogOut size={15} /> Sign out</button> : <span className="topbar-mode-label">Private to this browser</span>}</div></header>
        <div className="page-wrap">
          {error && <div className="alert-banner"><AlertTriangle size={18} /><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
          {notice && <div className="toast"><Check size={17} /> {notice}</div>}
          {view === 'overview' && <Overview loading={loading} metrics={metrics} categoryStrength={categoryStrength} weakestCategory={weakestCategory} coachingCount={coachingAgents.filter(agent => agent.priority !== 'Monitor').length} onAdd={openNewReview} onImport={() => setModal('import')} onNavigate={setView} />}
          {view === 'performance' && <PerformanceView rubric={rubric} records={records} categoryAverages={categoryAverages} groupAverages={groupAverages} agentPerformance={agentPerformance} trend={trend} callTypePerformance={teamPerformance} />}
          {view === 'coaching' && <CoachingView rubric={rubric} agents={coachingAgents} records={records} sessions={coachingSessions} onSave={saveCoachingSession} />}
          {view === 'records' && <RecordsView rubric={rubric} records={records} filteredRecords={filteredRecords} loading={loading} search={search} setSearch={setSearch} teamFilter={teamFilter} setTeamFilter={setTeamFilter} resultFilter={resultFilter} setResultFilter={setResultFilter} teams={teams} onAdd={openNewReview} onImport={() => setModal('import')} onExport={exportCsv} onEdit={openEditReview} onDelete={deleteReview} onSave={saveSpreadsheetRow} saving={saving} />}
          {view === 'settings' && <RubricSettingsView rubric={rubric} saving={saving} onSave={saveRubric} onReset={() => void saveRubric(cloneRubric(workbookRubric))} />}
        </div>
      </main>
      {(modal === 'add' || modal === 'edit') && <AddReviewModal rubric={rubric} rubricTotalPoints={rubricTotalPoints} editing={modal === 'edit'} form={form} updateForm={updateForm} updateRubric={updateRubric} saving={saving} onClose={() => setModal(null)} onSubmit={saveRecord} />}
      {modal === 'import' && <ImportModal saving={saving} onClose={() => setModal(null)} onFile={event => void importRawFile(event)} onBackfill={event => void importRawFile(event, 'backfill')} />}
    </div>
  );
}

function SignInScreen({ loading, email, password, setEmail, setPassword, error, busy, onSubmit }: { loading: boolean; email: string; password: string; setEmail: (value: string) => void; setPassword: (value: string) => void; error: string; busy: boolean; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) {
  return <main className="auth-screen"><section className="auth-card"><div className="brand-lockup auth-brand"><div className="brand-mark"><Headphones size={20} /></div><div><strong>clarity</strong><span>QUALITY CONTROL</span></div></div><p className="eyebrow">TEAM WORKSPACE</p><h1>Sign in to your QA workspace</h1><p className="heading-copy">Use the account invited by your workspace administrator.</p>{loading ? <p className="auth-loading">Checking secure session…</p> : <form onSubmit={onSubmit}><label>Email<input required type="email" autoComplete="username" value={email} onChange={event => setEmail(event.target.value)} /></label><label>Password<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>{error && <p role="alert" className="auth-error">{error}</p>}<button className="button button-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button></form>}<p className="auth-footnote">Need access? Contact your workspace administrator.</p></section></main>;
}

function Overview({ loading, metrics, categoryStrength, weakestCategory, coachingCount, onAdd, onImport, onNavigate }: { loading: boolean; metrics: { overall: number; reviews: number; incomplete: number; wrong: number }; categoryStrength: { shortLabel: string; value: number }; weakestCategory: { shortLabel: string; value: number }; coachingCount: number; onAdd: () => void; onImport: () => void; onNavigate: (view: View) => void }) {
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Activity size={14} /> QA WORKSPACE</p><h1>Quality at a <em>glance.</em></h1><p className="heading-copy">Choose a sheet to see the summary, agent performance, coaching details, or editable raw audits.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import data</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    {!loading && metrics.reviews === 0 ? <EmptyState onAdd={onAdd} onImport={onImport} /> : <>
      <section className="metric-grid"><MetricCard label="Average audit score" value={`${metrics.overall.toFixed(1)}%`} detail="Weighted on the workbook’s 100-point rubric" icon={<Target size={19} />} /><MetricCard label="Audits reviewed" value={String(metrics.reviews)} detail="Imported or entered audit records" icon={<Database size={19} />} /><MetricCard label="Incomplete findings" value={String(metrics.incomplete)} detail="Source workbook I totals" icon={<AlertTriangle size={19} />} warning={metrics.incomplete > 0} /><MetricCard label="Wrong findings" value={String(metrics.wrong)} detail="Source workbook W totals" icon={<ShieldCheck size={19} />} warning={metrics.wrong > 0} /></section>
      <div className="strength-opportunity-grid"><section className="panel strength-panel"><span className="insight-label">STRONGEST QA AREA</span><h2>{categoryStrength.shortLabel}</h2><strong>{Math.round(categoryStrength.value)}% average</strong><p>Best normalized category score across the imported audits.</p></section><section className="panel opportunity-panel"><span className="insight-label">NEEDS MOST ATTENTION</span><h2>{weakestCategory.shortLabel}</h2><strong>{Math.round(weakestCategory.value)}% average</strong><p>Open Coaching to see which agents, call types and defects drive this result.</p></section></div>
      <section className="sheet-shortcuts"><button className="sheet-shortcut" onClick={() => onNavigate('performance')}><span className="shortcut-icon"><Activity size={18} /></span><span><strong>Performance</strong><small>Agent rankings, trends and call-type results</small></span><ArrowUpRight size={16} /></button><button className="sheet-shortcut" onClick={() => onNavigate('coaching')}><span className="shortcut-icon coaching"><Target size={18} /></span><span><strong>Coaching</strong><small>{coachingCount} agents need review · see exact I/W categories and source notes</small></span><ArrowUpRight size={16} /></button><button className="sheet-shortcut" onClick={() => onNavigate('records')}><span className="shortcut-icon raw"><Database size={18} /></span><span><strong>Raw Data</strong><small>Filter, edit, save and export the audit rows</small></span><ArrowUpRight size={16} /></button></section>
    </>}
  </>;
}

function PerformanceView({ rubric, records, categoryAverages, groupAverages, agentPerformance, trend, callTypePerformance }: { rubric: RubricCategoryType[]; records: CallQualityRecord[]; categoryAverages: Array<{ key: string; shortLabel: string; value: number; incompleteCount: number; wrongCount: number }>; groupAverages: Array<{ group: typeof rubricGroups[number]; value: number }>; agentPerformance: Array<{ name: string; audits: number; score: number; strongest: { label: string; value: number }; weakest: { label: string; value: number } }>; trend: Array<{ date: string; score: number }>; callTypePerformance: Array<{ name: string; score: number; calls: number }> }) {
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Activity size={14} /> PERFORMANCE SHEET</p><h1>Scores, trends and <em>comparisons.</em></h1><p className="heading-copy">Agent averages use weighted rubric points. Audit counts are shown alongside scores so low-volume rankings are easy to spot.</p></div><span className="rubric-total">{records.length} audits · 100-point scale</span></section>
    {!records.length ? <InlineEmpty text="Import audit rows to see performance analysis." /> : <>
      <section className="group-score-grid">{groupAverages.map(item => <div className="group-score-card" key={item.group}><div className="group-score-heading"><span>{item.group}</span><strong>{item.value.toFixed(1)}%</strong></div><div className="progress-track"><div className={`progress-fill ${item.value < 90 ? 'fill-warning' : ''}`} style={{ width: `${item.value}%` }} /></div><small title={rubric.filter(category => category.group === item.group).map(category => category.shortLabel).join(' · ')}>{rubric.filter(category => category.group === item.group).map(category => category.shortLabel).join(' · ')}</small></div>)}</section>
      <div className="dashboard-grid"><section className="panel trend-panel"><PanelHeader title="Audit score trend" subtitle="Average score by review date · latest seven dates" action={<span className="rubric-total">P / I / W · {rubricTotalFor(rubric)} pts</span>} /><div className="chart-wrap">{trend.length ? <TrendChart trend={trend} /> : <InlineEmpty text="Trend data will appear here." />}</div></section><section className="panel dimension-panel"><PanelHeader title="Rubric category performance" subtitle="Normalized average, incomplete and wrong outcomes" /><div className="dimension-list">{categoryAverages.map((category, index) => <div className="dimension-row" key={category.key}><div className="dimension-index">{String(index + 1).padStart(2, '0')}</div><div className="dimension-info"><div><strong>{category.shortLabel}</strong><span>{category.value.toFixed(1)}%</span></div><div className="progress-track"><div className={`progress-fill ${category.value < 90 ? 'fill-warning' : ''}`} style={{ width: `${category.value}%` }} /></div><small className="finding-breakdown">{category.incompleteCount} incomplete · {category.wrongCount} wrong</small></div></div>)}</div></section></div>
      <section className="panel agent-performance-panel"><PanelHeader title="Agent performance" subtitle="Ranked by average weighted score · audit count included for context" action={<span className="rubric-total">{agentPerformance.length} agents</span>} /><div className="table-scroll"><table className="agent-performance-table"><thead><tr><th>Rank</th><th>Agent</th><th>Audits</th><th>Average score</th><th>Strongest category</th><th>Lowest category</th></tr></thead><tbody>{agentPerformance.map((agent, index) => <tr key={agent.name}><td>{String(index + 1).padStart(2, '0')}</td><td><strong>{agent.name}</strong></td><td>{agent.audits}</td><td><strong className={scoreClass(agent.score)}>{agent.score.toFixed(1)}%</strong></td><td><span className="strength-label">{agent.strongest.label}</span><small>{agent.strongest.value.toFixed(0)}%</small></td><td><span className="weakness-label">{agent.weakest.label}</span><small>{agent.weakest.value.toFixed(0)}%</small></td></tr>)}</tbody></table></div></section>
      <section className="panel agent-performance-panel"><PanelHeader title="Call-type comparison" subtitle="Audit volume and average weighted score for each recorded call type" />{callTypePerformance.length ? <div className="call-type-grid">{callTypePerformance.map(item => <div className="call-type-card" key={item.name}><span>{item.name}</span><strong className={scoreClass(item.score)}>{item.score.toFixed(1)}%</strong><small>{item.calls} audits</small><div className="progress-track"><div className="progress-fill" style={{ width: `${item.score}%` }} /></div></div>)}</div> : <InlineEmpty text="No call-type values are available." />}</section>
    </>}
  </>;
}

function CoachingView({ rubric, agents, records, sessions, onSave }: { rubric: RubricCategoryType[]; agents: CoachingAgentSummary[]; records: CallQualityRecord[]; sessions: CoachingSession[]; onSave: (session: CoachingSessionInsert) => Promise<void> }) {
  const [selectedName, setSelectedName] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('All priorities');
  const [callTypeFilter, setCallTypeFilter] = useState('All call types');
  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessionDate, setSessionDate] = useState(new Date().toISOString().slice(0, 10));
  const [coachName, setCoachName] = useState('');
  const [focusAreas, setFocusAreas] = useState('');
  const [sessionNotes, setSessionNotes] = useState('');
  const [sessionBusy, setSessionBusy] = useState(false);
  const [sessionError, setSessionError] = useState('');
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);
  const [copiedLabel, setCopiedLabel] = useState('');
  const visibleAgents = agents.filter(agent => priorityFilter === 'All priorities' || agent.priority === priorityFilter);
  const priorityCounts = agents.reduce((counts, agent) => { counts[agent.priority] += 1; return counts; }, { 'High priority': 0, 'Coaching focus': 0, Monitor: 0 });
  const selected = visibleAgents.find(agent => agent.name === selectedName) ?? visibleAgents[0];
  const allCallTypes = Array.from(new Set(agents.flatMap(agent => agent.callTypes.map(item => item.callType)))).sort();
  const priorityClass = (priority: CoachingPriority) => priority === 'High priority' ? 'priority-high' : priority === 'Coaching focus' ? 'priority-focus' : 'priority-monitor';
  const latestSessionFor = (name: string) => sessions.filter(session => session.agent_name === name).sort((a, b) => b.coached_on.localeCompare(a.coached_on) || b.created_at.localeCompare(a.created_at))[0];
  const hasNewFindingAfter = (agent: CoachingAgentSummary, session: CoachingSession) => agent.categories.some(category => category.examples.some(example => example.date > session.coached_on));
  const findings = selected?.categories.flatMap(category => category.examples.map(example => ({ ...example, category: category.label, key: category.key }))).filter(example => callTypeFilter === 'All call types' || example.callType === callTypeFilter).sort((a, b) => (a.outcome === b.outcome ? b.date.localeCompare(a.date) : a.outcome === 'W' ? -1 : 1)) ?? [];
  const selectedSessions = selected ? sessions.filter(session => session.agent_name === selected.name).sort((a, b) => b.coached_on.localeCompare(a.coached_on) || b.created_at.localeCompare(a.created_at)) : [];
  const evidenceOptions: CoachingEvidence[] = selected ? records.filter(record => record.agent_name === selected.name && rubric.some(category => outcomeFor(record, category) !== 'P')).sort((a, b) => b.call_date.localeCompare(a.call_date)).map(record => ({ audit_id: record.id, audit_date: record.call_date, call_type: record.call_type, audit_score: rubricScoreFor(record, rubric), client_id: record.client_id ?? null, phone_number: record.phone_number ?? null, remark: record.notes, findings: rubric.filter(category => outcomeFor(record, category) !== 'P').map(category => ({ category: category.shortLabel, outcome: outcomeFor(record, category), defect_description: record.defect_details?.[category.key as RubricScoreKey] ?? null })) })) : [];
  const copyReference = async (value: string, label: string) => {
    try {
      const fallbackCopy = () => {
        const input = document.createElement('textarea');
        input.value = value;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand('copy');
        input.remove();
        if (!copied) throw new Error('Clipboard fallback failed');
      };
      if (navigator.clipboard?.writeText) {
        try { await navigator.clipboard.writeText(value); }
        catch { fallbackCopy(); }
      } else fallbackCopy();
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(''), 1500);
    } catch { setSessionError(`Could not copy ${label}. Select and copy it manually.`); }
  };
  const openSessionForm = () => {
    if (!selected) return;
    setSessionDate(new Date().toISOString().slice(0, 10));
    setCoachName('');
    setFocusAreas(selected.categories.filter(category => category.affectedAudits > 0).slice(0, 3).map(category => category.label).join(', '));
    setSessionNotes('');
    setSelectedEvidenceIds(evidenceOptions.slice(0, 3).map(evidence => evidence.audit_id));
    setSessionError('');
    setShowSessionForm(true);
  };
  const submitSession = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected) return;
    setSessionBusy(true);
    setSessionError('');
    try {
      await onSave({ agent_name: selected.name, coached_on: sessionDate, coach_name: coachName.trim() || null, focus_areas: focusAreas.trim() || null, notes: sessionNotes.trim() || null, evidence: evidenceOptions.filter(evidence => selectedEvidenceIds.includes(evidence.audit_id)) });
      setShowSessionForm(false);
    } catch {
      setSessionError('Could not save this coaching record. Please check the database migration or retry.');
    } finally { setSessionBusy(false); }
  };
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Target size={14} /> COACHING SHEET</p><h1>Who needs coaching, <em>and what on?</em></h1><p className="heading-copy">Priorities combine the weighted average score with source I/W frequency. Open an agent to see call types, rubric issues and the workbook’s defect descriptions.</p></div></section>
    <div className="coaching-rule"><strong>Priority guide</strong><span><b className="priority-dot high" /> High priority: avg &lt;85%, ≥0.75 source W per audit, or ≥25% of audits below 85%</span><span><b className="priority-dot focus" /> Coaching focus: avg &lt;96%, any W, or ≥0.5 source I per audit</span><span><b className="priority-dot monitor" /> Monitor: remaining agents</span></div>
    <p className="coaching-privacy-note"><strong>Privacy:</strong> In shared Supabase mode, all invited signed-in workspace members can see client IDs, phone numbers, remarks and attached audit evidence. Use this only for approved QA work.</p>
    {!agents.length ? <section className="panel"><InlineEmpty text="Import the Audit Raw sheet to build the coaching queue." /></section> : <>
      <div className="coaching-queue-summary" aria-label="Coaching queue totals"><div className="coaching-queue-summary-total"><strong>{agents.length}</strong><span>Agents in queue</span></div><div><strong>{priorityCounts['High priority']}</strong><span>High priority</span></div><div><strong>{priorityCounts['Coaching focus']}</strong><span>Coaching focus</span></div><div><strong>{priorityCounts.Monitor}</strong><span>Monitor</span></div></div>
      <div className="coaching-toolbar"><label>Priority<select value={priorityFilter} onChange={event => { setPriorityFilter(event.target.value); setSelectedName(''); setShowSessionForm(false); }}><option>All priorities</option><option>High priority</option><option>Coaching focus</option><option>Monitor</option></select></label><label>Call type evidence<select value={callTypeFilter} onChange={event => setCallTypeFilter(event.target.value)}><option>All call types</option>{allCallTypes.map(type => <option key={type}>{type}</option>)}</select></label><span>{visibleAgents.length} agents in this queue</span></div>
      <div className="coaching-layout"><section className="panel coaching-queue"><PanelHeader title="Coaching queue" subtitle="Select an agent to review status and evidence" />{visibleAgents.map(agent => { const latest = latestSessionFor(agent.name); const followUp = latest ? hasNewFindingAfter(agent, latest) : false; return <button key={agent.name} className={`coaching-agent-option ${selected?.name === agent.name ? 'selected' : ''}`} onClick={() => { setSelectedName(agent.name); setShowSessionForm(false); }}><span className={`priority-badge ${priorityClass(agent.priority)}`}>{agent.priority}</span><strong>{agent.name}</strong><span className="queue-meta">{agent.audits} audits · {agent.score.toFixed(1)}%</span><span className={`queue-session-status ${!latest ? 'not-coached' : followUp ? 'follow-up' : 'coached'}`}>{!latest ? 'Not yet coached' : followUp ? `Follow-up · last ${formatDate(latest.coached_on)}` : `Coached ${formatDate(latest.coached_on)}`}</span><span className="queue-evidence-count">{agent.evidenceAudits} evidence audits · {agent.evidenceFindings} findings</span><span className="queue-counts"><b>{agent.wrong} W</b><i>·</i><b>{agent.incomplete} I</b></span></button>; })}</section>
        {selected ? <div className="coaching-detail"><section className="panel coaching-profile"><div className="coaching-profile-title"><div><span className={`priority-badge ${priorityClass(selected.priority)}`}>{selected.priority}</span><h2>{selected.name}</h2><p>{selected.audits} reviewed audits · {selected.evidenceAudits} evidence audits / {selected.evidenceFindings} findings · average score <strong className={scoreClass(selected.score)}>{selected.score.toFixed(1)}%</strong></p></div><div className="coaching-profile-actions"><div className={`coaching-log-status ${!selectedSessions.length ? 'not-coached' : hasNewFindingAfter(selected, selectedSessions[0]) ? 'follow-up' : 'coached'}`}>{!selectedSessions.length ? 'Not coached yet' : hasNewFindingAfter(selected, selectedSessions[0]) ? `Follow-up needed · last coached ${formatDate(selectedSessions[0].coached_on)}` : `Last coached ${formatDate(selectedSessions[0].coached_on)}`}</div><button className="button button-primary coaching-log-button" onClick={openSessionForm}><Plus size={15} /> Record coaching</button><div className="coaching-totals"><strong>{selected.wrong}</strong><small>wrong flags</small><strong>{selected.incomplete}</strong><small>incomplete flags</small></div></div></div></section>
          {showSessionForm && <form className="panel coaching-session-form" onSubmit={event => void submitSession(event)}><PanelHeader title={`Record coaching for ${selected.name}`} subtitle="Save the delivery date and select the exact audit evidence discussed" /><div className="coaching-session-fields"><label>Coaching date<input type="date" required value={sessionDate} onChange={event => setSessionDate(event.target.value)} /></label><label>Coach name (optional)<input value={coachName} onChange={event => setCoachName(event.target.value)} placeholder="Who delivered the coaching?" /></label><label className="coaching-focus-field">Topics covered<input value={focusAreas} onChange={event => setFocusAreas(event.target.value)} placeholder="e.g. Listening, hold time" /></label><label className="coaching-notes-field">Coaching notes<textarea rows={3} value={sessionNotes} onChange={event => setSessionNotes(event.target.value)} placeholder="What was discussed or agreed for follow-up?" /></label></div><fieldset className="coaching-evidence-picker"><legend>Audit evidence to attach ({selectedEvidenceIds.length} selected)</legend><p>These are audit dates where this agent had a rubric I/W finding. Client ID, phone and reviewer remark will be saved with this coaching entry.</p>{evidenceOptions.length ? evidenceOptions.map(evidence => <div className="coaching-evidence-choice" key={evidence.audit_id}><label><input type="checkbox" checked={selectedEvidenceIds.includes(evidence.audit_id)} onChange={event => setSelectedEvidenceIds(current => event.target.checked ? [...current, evidence.audit_id] : current.filter(id => id !== evidence.audit_id))} /><span><strong>{formatDate(evidence.audit_date)} · {evidence.call_type} · {evidence.audit_score.toFixed(1)}%</strong><small>{evidence.findings.map(finding => `${finding.category} (${finding.outcome})`).join(' · ')}</small></span></label><div className="coaching-evidence-contact"><span>Client ID: <b>{evidence.client_id || 'Not recorded'}</b>{evidence.client_id && <button type="button" className="copy-contact-button" onClick={() => void copyReference(evidence.client_id!, 'Client ID') }><Copy size={12} />{copiedLabel === 'Client ID' ? 'Copied' : 'Copy ID'}</button>}</span><span>Phone: <b>{evidence.phone_number || 'Not recorded'}</b>{evidence.phone_number && <button type="button" className="copy-contact-button" onClick={() => void copyReference(evidence.phone_number!, 'Phone number')}><Copy size={12} />{copiedLabel === 'Phone number' ? 'Copied' : 'Copy phone'}</button>}</span>{evidence.remark && <p><b>Remark:</b> {evidence.remark}</p>}</div></div>) : <InlineEmpty text="No rubric I/W audit evidence is available to attach." />}</fieldset>{sessionError && <p className="sheet-error" role="alert">{sessionError}</p>}<div className="modal-actions"><button type="button" className="button button-ghost" onClick={() => setShowSessionForm(false)}>Cancel</button><button className="button button-primary" disabled={sessionBusy}>{sessionBusy ? 'Saving...' : 'Save coaching record'} <Check size={15} /></button></div></form>}
          <section className="panel"><PanelHeader title="Coaching history" subtitle={selectedSessions.length ? `${selectedSessions.length} session${selectedSessions.length === 1 ? '' : 's'} recorded for this agent` : 'No coaching session recorded yet'} />{selectedSessions.length ? <div className="coaching-session-list">{selectedSessions.map(session => <article className="coaching-session-item" key={session.id}><div className="coaching-session-item-heading"><strong>Coaching date: {formatDate(session.coached_on)}</strong><span>{session.coach_name ? `Coach: ${session.coach_name}` : 'Coach not specified'}</span></div>{session.focus_areas && <p><b>Topics covered:</b> {session.focus_areas}</p>}{session.notes && <p><b>Coaching notes:</b> {session.notes}</p>}{session.evidence?.length ? <div className="coaching-snapshot-list"><strong>Audit evidence discussed</strong>{session.evidence.map((evidence, index) => <div className="coaching-snapshot" key={`${evidence.audit_id}-${index}`}><div><b>Error audit date:</b> {formatDate(evidence.audit_date)} · {evidence.call_type} · {evidence.audit_score.toFixed(1)}% · {evidence.findings.map(finding => `${finding.category} ${finding.outcome}`).join(', ')}</div><div className="coaching-evidence-contact"><span>Client ID: <b>{evidence.client_id || 'Not recorded'}</b>{evidence.client_id && <button type="button" className="copy-contact-button" onClick={() => void copyReference(evidence.client_id!, 'Client ID')}><Copy size={12} />{copiedLabel === 'Client ID' ? 'Copied' : 'Copy ID'}</button>}</span><span>Phone: <b>{evidence.phone_number || 'Not recorded'}</b>{evidence.phone_number && <button type="button" className="copy-contact-button" onClick={() => void copyReference(evidence.phone_number!, 'Phone number')}><Copy size={12} />{copiedLabel === 'Phone number' ? 'Copied' : 'Copy phone'}</button>}</span></div>{evidence.remark && <p><b>Audit remark:</b> {evidence.remark}</p>}{evidence.findings.map((finding, findingIndex) => finding.defect_description && <p key={`${finding.category}-${findingIndex}`}><b>{finding.category}:</b> {finding.defect_description}</p>)}</div>)}</div> : <p className="coaching-evidence-empty">No specific audit row was attached to this session.</p>}</article>)}</div> : <InlineEmpty text="When coaching is delivered, select Record coaching and save the date and session notes here." />}</section>
          <section className="panel"><PanelHeader title="What to coach" subtitle="Category counts are based on P/I/W outcomes; W is shown before I" /><div className="coaching-category-list">{selected.categories.filter(category => category.affectedAudits > 0).slice(0, 5).map(category => <article className="coaching-category" key={category.key}><div className="coaching-category-heading"><div><strong>{category.label}</strong><span>{category.affectedAudits} of {selected.audits} audits affected · {category.pointsLost.toFixed(1)} points lost in total</span></div><div><b className="finding-wrong">{category.wrongCount} W</b><b className="finding-incomplete">{category.incompleteCount} I</b></div></div>{category.examples.filter(example => callTypeFilter === 'All call types' || example.callType === callTypeFilter).slice(0, 2).map((example, index) => <div className="coaching-example" key={`${category.key}-${example.date}-${example.callType}-${index}`}><span className={`finding-code ${example.outcome === 'W' ? 'finding-code-w' : 'finding-code-i'}`}>{example.outcome}</span><div><strong>{example.callType}</strong><small>{formatDate(example.date)} · {example.score.toFixed(1)}% audit</small><p>{example.detail || (example.note ? `Audit remark: ${example.note}` : 'Workbook row has no detailed defect description for this finding.')}</p></div></div>)}</article>)}</div>{selected.categories.every(category => category.affectedAudits === 0) && <InlineEmpty text="No rubric-level I/W findings were found for this agent." />}</section>
          <section className="panel"><PanelHeader title="Call types to target" subtitle="Source incomplete/wrong totals and weighted score by this agent’s call type" />{selected.callTypes.length ? <div className="table-scroll"><table className="agent-performance-table"><thead><tr><th>Call type</th><th>Audits</th><th>Average</th><th>Wrong</th><th>Incomplete</th></tr></thead><tbody>{selected.callTypes.filter(item => callTypeFilter === 'All call types' || item.callType === callTypeFilter).map(item => <tr key={item.callType}><td><strong>{item.callType}</strong></td><td>{item.audits}</td><td><strong className={scoreClass(item.score)}>{item.score.toFixed(1)}%</strong></td><td>{item.wrong}</td><td>{item.incomplete}</td></tr>)}</tbody></table></div> : <InlineEmpty text="No call-type breakdown for this agent." />}</section>
          <section className="panel"><PanelHeader title="Recent coaching evidence" subtitle="Error date, remark, client ID, phone and source defect description" />{findings.length ? <div className="evidence-list">{findings.slice(0, 10).map((item, index) => <div className="evidence-row" key={`${item.key}-${item.date}-${index}`}><span className={`finding-code ${item.outcome === 'W' ? 'finding-code-w' : 'finding-code-i'}`}>{item.outcome}</span><div><strong>{item.category} · {item.callType}</strong><small>Error date: {formatDate(item.date)} · audit score {item.score.toFixed(1)}%</small><div className="coaching-evidence-contact"><span>Client ID: <b>{item.clientId || 'Not recorded'}</b>{item.clientId && <button type="button" className="copy-contact-button" onClick={() => void copyReference(item.clientId!, 'Client ID')}><Copy size={12} />{copiedLabel === 'Client ID' ? 'Copied' : 'Copy ID'}</button>}</span><span>Phone: <b>{item.phoneNumber || 'Not recorded'}</b>{item.phoneNumber && <button type="button" className="copy-contact-button" onClick={() => void copyReference(item.phoneNumber!, 'Phone number')}><Copy size={12} />{copiedLabel === 'Phone number' ? 'Copied' : 'Copy phone'}</button>}</span></div>{item.detail && <p><b>Defect:</b> {item.detail}</p>}{item.note && <p><b>Remark:</b> {item.note}</p>}{!item.detail && !item.note && <p>No defect description or remark was recorded in this source row.</p>}</div></div>)}</div> : <InlineEmpty text="No finding examples match this call-type filter." />}</section>
        </div> : <section className="panel"><InlineEmpty text="No agents match this priority filter." /></section>}
      </div>
    </>}
  </>;
}

function RecordsView({ rubric, records, filteredRecords, loading, search, setSearch, teamFilter, setTeamFilter, resultFilter, setResultFilter, teams, onAdd, onImport, onExport, onEdit, onDelete, onSave, saving }: { rubric: RubricCategoryType[]; records: CallQualityRecord[]; filteredRecords: CallQualityRecord[]; loading: boolean; search: string; setSearch: (value: string) => void; teamFilter: string; setTeamFilter: (value: string) => void; resultFilter: string; setResultFilter: (value: string) => void; teams: string[]; onAdd: () => void; onImport: () => void; onExport: () => void; onEdit: (record: CallQualityRecord) => void; onDelete: (record: CallQualityRecord) => void; onSave: (record: CallQualityRecord, patch: Partial<CallQualityRecord>) => Promise<void>; saving: boolean }) {
  const [sheetMode, setSheetMode] = useState(false);
  return <>
    <section className="page-heading records-heading"><div><p className="eyebrow"><Database size={14} /> RAW DATA <span>•</span> QA REVIEWS</p><h1>Every call, <em>one clear record.</em></h1><p className="heading-copy">Edit the raw audit rows like a spreadsheet. Score and findings update after saving.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import data</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    <section className="records-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search agent, team, customer..." /></div><div className="toolbar-filters"><div className="select-wrap"><Filter size={15} /><select value={teamFilter} onChange={event => setTeamFilter(event.target.value)}>{teams.map(team => <option key={team}>{team}</option>)}</select><ChevronDown size={14} /></div><div className="select-wrap"><ClipboardCheck size={15} /><select value={resultFilter} onChange={event => setResultFilter(event.target.value)}><option>All results</option><option>Pass</option><option>Needs coaching</option><option>Critical</option></select><ChevronDown size={14} /></div><button className="button button-ghost" onClick={() => setSheetMode(value => !value)}><Table2 size={15} /> {sheetMode ? 'Table view' : 'Edit like Excel'}</button><button className="button button-ghost export-button" onClick={onExport}><Download size={16} /> Export CSV</button></div></section>
    <div className="records-summary"><div><strong>{filteredRecords.length}</strong> of {records.length} reviews shown</div><span><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data synced' : 'Stored in this browser'}</span></div>
    <section className="panel records-panel">{loading ? <LoadingRows /> : filteredRecords.length ? sheetMode ? <RawSpreadsheet rubric={rubric} records={filteredRecords} onSave={onSave} saving={saving} /> : <div className="table-scroll"><table><thead><tr><th>Review date</th><th>Agent</th><th>Team</th><th>Call type</th><th>Duration</th><th>Rubric score</th><th>Result</th><th>Risk</th><th>Notes</th><th>Actions</th></tr></thead><tbody>{filteredRecords.map(record => { const score = rubricScoreFor(record, rubric); return <tr key={record.id}><td><span className="date-cell"><CalendarDays size={14} />{formatDate(record.call_date)}</span></td><td><span className="agent-cell"><span className="agent-avatar">{record.agent_name.slice(0, 1)}</span><strong>{record.agent_name}</strong></span></td><td>{record.team_name}</td><td><span className="call-type"><Headphones size={13} />{record.call_type}</span></td><td>{record.duration_seconds > 0 ? formatDuration(record.duration_seconds) : '—'}</td><td><strong className={`score-pill ${scoreClass(score)}`}>{Math.round(score)}%</strong></td><td><span className={`status-pill ${resultClass(record.result)}`}><span />{record.result}</span></td><td><span className={`risk-pill ${riskClass(record.risk_level)}`}>{record.risk_level}</span></td><td className="note-cell" title={record.notes ?? ''}>{record.notes || '—'}</td><td><div className="row-actions"><button type="button" className="row-action" title="Edit review" aria-label={`Edit review for ${record.agent_name}`} onClick={() => onEdit(record)}><Pencil size={15} /></button><button type="button" className="row-action row-action-danger" title="Delete review" aria-label={`Delete review for ${record.agent_name}`} onClick={() => onDelete(record)}><Trash2 size={15} /></button></div></td></tr>; })}</tbody></table></div> : <InlineEmpty text="No reviews match these filters." />}</section>
  </>;
}

function RawSpreadsheet({ rubric, records, onSave, saving }: { rubric: RubricCategoryType[]; records: CallQualityRecord[]; onSave: (record: CallQualityRecord, patch: Partial<CallQualityRecord>) => Promise<void>; saving: boolean }) {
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
  const cell = (record: CallQualityRecord, field: keyof CallQualityRecord, type = 'text') => <input className="sheet-input" aria-label={`${record.agent_name} ${String(field)}`} type={type} value={String(drafts[record.id]?.[field] ?? record[field] ?? '')} onChange={event => update(record.id, field, event.target.value)} />;
  const rubricCell = (record: CallQualityRecord, category: RubricCategoryType) => {
    const currentPoints = Number(drafts[record.id]?.[category.key as RubricScoreKey] ?? pointsOf(record, category));
    const criterion = category.criteria.find(item => item.points === currentPoints) ?? category.criteria[0];
    const value = criterion?.id ?? '';
    return <select className="sheet-input sheet-rubric-select" aria-label={`${record.agent_name} ${category.shortLabel}`} value={value} onChange={event => { const picked = category.criteria.find(item => item.id === event.target.value); if (picked) update(record.id, category.key as RubricScoreKey, picked.points); }}>
      {category.criteria.map(item => <option key={item.id} value={item.id}>{item.code} · {item.points} pts</option>)}
    </select>;
  };
  return <>
    <div className="sheet-note"><Table2 size={15} /><span>Change any cell, then click <strong>Save row</strong>. Rubric cells only allow the defined P / I / W points for that category — no free numbers (e.g. 4 pts). Change the points themselves in <strong>Rubric Settings</strong>.</span><span>{Object.keys(drafts).length} unsaved rows</span></div>
    {saveError && <p className="sheet-error" role="alert">{saveError}</p>}
    <div className="table-scroll spreadsheet-scroll"><table className="raw-spreadsheet"><thead><tr><th>Date</th><th>Agent</th><th>Call type</th>{rubric.map(category => <th key={category.key}>{category.shortLabel} / {category.maxPoints}</th>)}<th>Reviewer remark</th><th>Save</th></tr></thead><tbody>{visible.map(record => { const draft = drafts[record.id]; return <tr key={record.id}><td>{cell(record, 'call_date', 'date')}</td><td>{cell(record, 'agent_name')}</td><td>{cell(record, 'call_type')}</td>{rubric.map(category => <td key={category.key}>{rubricCell(record, category)}</td>)}<td>{cell(record, 'notes')}</td><td><button className="row-action sheet-save" disabled={!draft || saving} title="Save row" onClick={() => void save(record)}><Save size={14} /></button></td></tr>; })}</tbody></table></div>
    <div className="sheet-pagination"><span>Rows {records.length ? safePage * pageSize + 1 : 0}–{Math.min((safePage + 1) * pageSize, records.length)} of {records.length}</span><div><button className="button button-ghost" disabled={safePage === 0} onClick={() => setPage(value => Math.max(0, value - 1))}>Previous</button><span>Page {safePage + 1} / {pageCount}</span><button className="button button-ghost" disabled={safePage + 1 >= pageCount} onClick={() => setPage(value => value + 1)}>Next</button></div></div>
  </>;
}

function RubricSettingsView({ rubric, saving, onSave, onReset }: { rubric: RubricCategoryType[]; saving: boolean; onSave: (next: RubricCategoryType[]) => Promise<void>; onReset: () => void }) {
  const [draft, setDraft] = useState<RubricCategoryType[]>(() => cloneRubric(rubric));
  const [error, setError] = useState('');
  useEffect(() => { setDraft(cloneRubric(rubric)); }, [rubric]);
  const total = rubricTotalFor(draft);
  const updateCategory = (index: number, patch: Partial<RubricCategoryType>) => setDraft(current => current.map((c, i) => i === index ? { ...c, ...patch } : c));
  const updateCriterion = (catIndex: number, critIndex: number, patch: Partial<RubricCriterion>) => setDraft(current => current.map((c, i) => i !== catIndex ? c : { ...c, criteria: c.criteria.map((item, j) => j === critIndex ? { ...item, ...patch } : item) }));
  const addCriterion = (catIndex: number) => setDraft(current => current.map((c, i) => {
    if (i !== catIndex) return c;
    const id = `${c.key}-custom-${Date.now()}`;
    return { ...c, criteria: [...c.criteria, { id, code: 'I' as const, label: 'New finding', points: Math.round(c.maxPoints / 2 * 10) / 10 }] };
  }));
  const removeCriterion = (catIndex: number, critIndex: number) => setDraft(current => current.map((c, i) => i !== catIndex ? c : { ...c, criteria: c.criteria.filter((_, j) => j !== critIndex) }));
  const addCategory = () => {
    const key = `custom_${Date.now().toString(36)}`;
    setDraft(current => [...current, { key, label: 'New category', shortLabel: 'New', group: 'Communication', maxPoints: 10, criteria: [
      { id: `${key}-pass`, code: 'P' as const, label: 'Pass', points: 10 },
      { id: `${key}-incomplete`, code: 'I' as const, label: 'Incomplete', points: 5 },
      { id: `${key}-wrong`, code: 'W' as const, label: 'Wrong', points: 0 },
    ] } as RubricCategoryType]);
  };
  const removeCategory = (index: number) => setDraft(current => current.filter((_, i) => i !== index));
  const handleSave = async () => {
    setError('');
    const problem = validateRubric(draft);
    if (problem) { setError(problem); return; }
    try { await onSave(cloneRubric(draft)); } catch (e) { setError(e instanceof Error ? e.message : 'Could not save rubric settings.'); }
  };
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Settings size={14} /> OWNER SETTINGS</p><h1>Scoring rubric, <em>your rules.</em></h1><p className="heading-copy">Edit what each mistake costs. Auditors can only pick these defined P / I / W points — they cannot type a free number like 4 pts. Changes apply to new scores and dashboard totals ({total} pts maximum, normalized to 100%).</p></div><span className="rubric-total">{draft.length} categories · {total} pts</span></section>
    {error && <div className="alert-banner"><AlertTriangle size={18} /><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
    <div className="rubric-settings-list">
      {draft.map((category, catIndex) => <section className="panel rubric-settings-card" key={catIndex}>
        <div className="rubric-settings-head">
          <label>Category label<input className="sheet-input" value={category.label} onChange={e => updateCategory(catIndex, { label: e.target.value })} /></label>
          <label>Short label<input className="sheet-input" value={category.shortLabel} onChange={e => updateCategory(catIndex, { shortLabel: e.target.value })} /></label>
          <label>Group<select className="sheet-input" value={category.group} onChange={e => updateCategory(catIndex, { group: e.target.value as RubricCategoryType['group'] })}><option>Communication</option><option>Resolution</option><option>Compliance</option></select></label>
          <label>Max points<input className="sheet-input" type="number" min={0} step={0.5} value={category.maxPoints} onChange={e => updateCategory(catIndex, { maxPoints: Number(e.target.value) })} /></label>
          <label>Key (database)<input className="sheet-input" value={category.key} onChange={e => updateCategory(catIndex, { key: e.target.value })} /></label>
          <button type="button" className="button button-ghost" onClick={() => removeCategory(catIndex)}><Trash2 size={15} /> Category</button>
        </div>
        <div className="rubric-criteria-head"><span>Code</span><span>Finding (what went wrong)</span><span>Points</span><span /></div>
        {category.criteria.map((criterion, critIndex) => <div className="rubric-criteria-row" key={critIndex}>
          <select className="sheet-input" value={criterion.code} onChange={e => updateCriterion(catIndex, critIndex, { code: e.target.value as RubricCriterion['code'] })}><option value="P">P — Pass</option><option value="I">I — Incomplete</option><option value="W">W — Wrong</option></select>
          <input className="sheet-input" value={criterion.label} onChange={e => updateCriterion(catIndex, critIndex, { label: e.target.value })} />
          <input className="sheet-input" type="number" min={0} step={0.5} value={criterion.points} onChange={e => updateCriterion(catIndex, critIndex, { points: Number(e.target.value) })} />
          <button type="button" className="row-action row-action-danger" title="Remove criterion" onClick={() => removeCriterion(catIndex, critIndex)}><Trash2 size={15} /></button>
        </div>)}
        <button type="button" className="button button-ghost" onClick={() => addCriterion(catIndex)}><Plus size={15} /> Add finding to {category.shortLabel}</button>
      </section>)}
    </div>
    <div className="rubric-settings-actions">
      <button type="button" className="button button-ghost" onClick={addCategory}><Plus size={16} /> Add category</button>
      <button type="button" className="button button-ghost" onClick={() => setDraft(cloneRubric(rubric))}>Discard changes</button>
      <button type="button" className="button button-ghost" onClick={onReset}>Reset to workbook defaults</button>
      <button type="button" className="button button-primary" disabled={saving} onClick={() => void handleSave()}><Save size={16} /> {saving ? 'Saving…' : 'Save rubric settings'}</button>
    </div>
    <p className="sheet-note">Existing audit rows keep the points they were saved with. To re-score old rows under new points, edit each row in Raw Data and pick the new defined values.</p>
  </>;
}

function MetricCard({ label, value, detail, icon, warning }: { label: string; value: string; detail: string; icon: ReactNode; warning?: boolean }) { return <div className={`metric-card ${warning ? 'metric-warning' : ''}`}><div className="metric-top"><span className="metric-icon">{icon}</span></div><strong className="metric-value">{value}</strong><span className="metric-label">{label}</span><span className="metric-detail">{detail}</span></div>; }
function PanelHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) { return <div className="panel-header"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }
function InlineEmpty({ text }: { text: string }) { return <div className="inline-empty"><Info size={18} /><span>{text}</span></div>; }
function LoadingRows() { return <div className="loading-rows">{Array.from({ length: 5 }).map((_, index) => <div className="loading-row" key={index}><span /><span /><span /><span /><span /></div>)}</div>; }
function EmptyState({ onAdd, onImport }: { onAdd: () => void; onImport: () => void }) { return <section className="empty-state"><div className="empty-visual"><div className="empty-orbit orbit-one" /><div className="empty-orbit orbit-two" /><div className="empty-center"><FileSpreadsheet size={28} /></div></div><p className="eyebrow">READY FOR YOUR QA DATA</p><h2>Import the audit workbook to begin.</h2><p>Upload your Excel file. The app reads the “Audit Raw” tab and builds score, agent, call-type and defect analyses.</p><div><button className="button button-primary" onClick={onImport}><Upload size={16} /> Import workbook</button><button className="button button-ghost" onClick={onAdd}><Plus size={16} /> Add one review</button></div></section>; }
function TrendChart({ trend }: { trend: Array<{ date: string; score: number }> }) { const width = 620; const height = 190; const padding = 24; const max = Math.max(...trend.map(point => point.score), 100); const min = Math.min(...trend.map(point => point.score), 60); const range = Math.max(max - min, 10); const points = trend.map((point, index) => `${padding + (index / Math.max(trend.length - 1, 1)) * (width - padding * 2)},${height - padding - ((point.score - min) / range) * (height - padding * 2)}`).join(' '); return <div className="trend-chart"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"><defs><linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#b8e96b" stopOpacity=".42" /><stop offset="100%" stopColor="#b8e96b" stopOpacity="0" /></linearGradient></defs><line x1="24" x2="596" y1="52" y2="52" className="grid-line" /><line x1="24" x2="596" y1="105" y2="105" className="grid-line" /><line x1="24" x2="596" y1="158" y2="158" className="grid-line" /><polygon points={`${padding},${height - padding} ${points} ${width - padding},${height - padding}`} fill="url(#trend-fill)" /><polyline points={points} fill="none" stroke="#315e56" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{trend.map((point, index) => { const [x, y] = points.split(' ')[index].split(','); return <circle key={point.date} cx={x} cy={y} r="4.5" fill="#fffdf8" stroke="#315e56" strokeWidth="2.5" />; })}</svg><div className="chart-labels">{trend.map(point => <span key={point.date}>{new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(new Date(`${point.date}T00:00:00`))}</span>)}</div></div>; }

function AddReviewModal({ rubric, rubricTotalPoints, editing, form, updateForm, updateRubric, saving, onClose, onSubmit }: { rubric: RubricCategoryType[]; rubricTotalPoints: number; editing: boolean; form: FormState; updateForm: (key: keyof FormState, value: string) => void; updateRubric: (key: RubricScoreKey, value: string) => void; saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <div className="modal-backdrop"><div className="modal modal-form rubric-modal"><div className="modal-header"><div><p className="eyebrow">{editing ? 'EDIT QA REVIEW' : 'NEW QA REVIEW'}</p><h2>{editing ? 'Update this review' : 'Score against the rubric'}</h2><p>Choose the closest P / I / W outcome for every section in your QA workbook.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><form onSubmit={onSubmit}><div className="form-grid"><label>Review date<input type="date" required value={form.call_date} onChange={event => updateForm('call_date', event.target.value)} /></label><label>Agent name<input required value={form.agent_name} onChange={event => updateForm('agent_name', event.target.value)} placeholder="e.g. May Thu" /></label><label>Team<select value={form.team_name} onChange={event => updateForm('team_name', event.target.value)}><option>General Care</option><option>Premium Care</option><option>Retention</option><option>Back Office</option></select></label><label>Call type<select value={form.call_type} onChange={event => updateForm('call_type', event.target.value)}><option>Inbound</option><option>Outbound</option><option>Callback</option></select></label><label>Customer reference<input value={form.customer_name} onChange={event => updateForm('customer_name', event.target.value)} placeholder="Optional ID" /></label><label>Duration (seconds)<input type="number" min="0" value={form.duration_seconds} onChange={event => updateForm('duration_seconds', event.target.value)} /></label></div><div className="rubric-section-heading"><div><span>QA workbook scoring</span><small>Maximum {rubricTotalPoints} points · normalized to 100%</small></div><span className="rubric-legend"><b>P</b> Pass <b>I</b> Incomplete <b>W</b> Wrong</span></div><div className="rubric-form-grid">{rubric.map(category => <label className="rubric-field" key={category.key}><span><strong>{category.shortLabel}</strong><small>{category.maxPoints} pts</small></span><select value={form.rubric[category.key as RubricScoreKey]} onChange={event => updateRubric(category.key as RubricScoreKey, event.target.value)}>{category.criteria.map(criterion => <option value={criterion.id} key={criterion.id}>{criterion.code} · {criterion.label} ({criterion.points} pts)</option>)}</select></label>)}</div><label className="notes-field">Reviewer notes<textarea rows={3} value={form.notes} onChange={event => updateForm('notes', event.target.value)} placeholder="What should the manager know?" /></label><div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving...' : editing ? 'Save changes' : 'Save review'} <Check size={16} /></button></div></form></div></div>; }
function ImportModal({ saving, onClose, onFile, onBackfill }: { saving: boolean; onClose: () => void; onFile: (event: ChangeEvent<HTMLInputElement>) => void; onBackfill: (event: ChangeEvent<HTMLInputElement>) => void }) { return <div className="modal-backdrop"><div className="modal import-modal"><div className="modal-header"><div><p className="eyebrow">BRING IN YOUR RAW DATA</p><h2>Import QA reviews</h2><p>Upload a workbook to add new audit rows, or use the separate backfill option to update existing audits without adding duplicates.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><label className="dropzone"><input type="file" accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv" onChange={onFile} disabled={saving} /><div className="upload-icon"><Upload size={22} /></div><strong>{saving ? 'Importing your reviews...' : 'Choose an Excel or CSV file to add audits'}</strong><span>Normal import adds audit rows · the original workbook’s Audit Raw tab is detected automatically</span></label><div className="import-help"><div className="help-icon"><Info size={16} /></div><div><strong>Accepted rubric columns</strong><p>Agent, Team, Call date, Closing, Customer demand, Listening, TOV, Word choice, Information & Script, Holding time, Client Data Record, Confidence, Notes.</p></div></div><div className="backfill-dropzone-wrap"><label className="backfill-dropzone"><input type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={onBackfill} disabled={saving} /><strong>{saving ? 'Updating matched audits...' : 'Backfill contacts on existing audits'}</strong><span>Uses unique audit matches only; updates missing Client ID/Phone fields in place. Ambiguous matches are skipped and no audit rows are added.</span></label></div><div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Not now</button></div></div></div>; }

function normaliseText(value: string): string { return value.toLowerCase().replace(/["'“”‘’]/g, '').trim().replace(/[_/&]+/g, ' ').replace(/\s+/g, ' '); }
function importedRubricValue(category: RubricCategoryType, rawValue: string): number { const raw = normaliseText(rawValue); const direct = Number(rawValue); if (rawValue !== '' && Number.isFinite(direct)) return snapPoints(category, direct); const criterion = category.criteria.find(item => normaliseText(item.label) === raw || normaliseText(item.id) === raw); if (criterion) return criterion.points; if (raw.includes('pass') || raw === 'p') return category.criteria.find(item => item.code === 'P')?.points ?? 0; if (raw.includes('incomplete') || raw === 'i') return category.criteria.find(item => item.code === 'I')?.points ?? category.criteria.find(item => item.code === 'W')?.points ?? 0; if (raw.includes('wrong') || raw === 'w') return category.criteria.find(item => item.code === 'W')?.points ?? 0; return category.criteria.find(item => raw.includes(normaliseText(item.label)))?.points ?? 0; }
function parseCsv(text: string): string[][] { const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false; for (let index = 0; index < text.length; index += 1) { const character = text[index]; const next = text[index + 1]; if (character === '"' && quoted && next === '"') { cell += '"'; index += 1; } else if (character === '"') quoted = !quoted; else if (character === ',' && !quoted) { row.push(cell); cell = ''; } else if ((character === '\n' || character === '\r') && !quoted) { if (character === '\r' && next === '\n') index += 1; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += character; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; }

export default App;
