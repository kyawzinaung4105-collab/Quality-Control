import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  CalendarDays,
  Check,
  ChevronDown,
  ClipboardCheck,
  Clock3,
  Database,
  Download,
  FileSpreadsheet,
  Filter,
  Headphones,
  Info,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  Settings2,
  ShieldCheck,
  Sparkles,
  Target,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import { demoRecords } from '@/data/demoRecords';
import { defaultRubricSelection, pointsForSelection, qualityRubric, rubricByKey, rubricGroups, rubricTotalPoints } from '@/data/qualityRubric';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { materializeRecords, readLocalRecords, writeLocalRecords } from '@/lib/storage';
import type { CallQualityInsert, CallQualityRecord, ResultStatus, RiskLevel, RubricScoreKey } from '@/types/callQuality';

type View = 'overview' | 'records';
type Modal = 'add' | 'import' | null;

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

function groupScore(record: Pick<CallQualityRecord, RubricScoreKey>, group: typeof rubricGroups[number]): number {
  const categories = qualityRubric.filter(category => category.group === group);
  const earned = categories.reduce((total, category) => total + Number(record[category.key] ?? 0), 0);
  const possible = categories.reduce((total, category) => total + category.maxPoints, 0);
  return earned / possible * 100;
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

  useEffect(() => { void loadRecords(); }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(''), 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const teams = useMemo(() => ['All teams', ...Array.from(new Set(records.map(record => record.team_name)))], [records]);
  const filteredRecords = useMemo(() => records.filter(record => {
    const term = search.trim().toLowerCase();
    const matchesSearch = !term || [record.agent_name, record.team_name, record.customer_name ?? '', record.notes ?? ''].some(value => value.toLowerCase().includes(term));
    return matchesSearch && (teamFilter === 'All teams' || record.team_name === teamFilter) && (resultFilter === 'All results' || record.result === resultFilter);
  }), [records, search, teamFilter, resultFilter]);

  const metrics = useMemo(() => {
    const overall = average(records.map(record => rubricScore(record)));
    const passRate = records.length ? records.filter(record => record.result === 'Pass').length / records.length * 100 : 0;
    const avgDuration = average(records.map(record => record.duration_seconds));
    const critical = records.filter(record => record.risk_level === 'High').length;
    return { overall, passRate, avgDuration, critical };
  }, [records]);

  const categoryAverages = useMemo(() => qualityRubric.map(category => ({ ...category, value: average(records.map(record => Number(record[category.key] ?? 0) / category.maxPoints * 100)) })), [records]);
  const groupAverages = useMemo(() => rubricGroups.map(group => ({ group, value: average(records.map(record => groupScore(record, group))) })), [records]);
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
    records.forEach(record => grouped.set(record.team_name, [...(grouped.get(record.team_name) ?? []), rubricScore(record)]));
    return Array.from(grouped.entries()).map(([name, scores]) => ({ name, score: average(scores), calls: scores.length })).sort((a, b) => b.score - a.score);
  }, [records]);

  const updateForm = (key: keyof FormState, value: string) => setForm(current => ({ ...current, [key]: value }));
  const updateRubric = (key: RubricScoreKey, value: string) => setForm(current => ({ ...current, rubric: { ...current.rubric, [key]: value } }));

  const createPayload = (metadata: Pick<FormState, 'call_date' | 'agent_name' | 'team_name' | 'customer_name' | 'call_type' | 'duration_seconds' | 'notes'>, scores: Record<RubricScoreKey, number>): CallQualityInsert => {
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
      overall_score: score,
      result,
      risk_level,
      notes: metadata.notes.trim() || null,
      greeting_score: scores.closing_points / 5 * 100,
      verification_score: scores.demand_points / 20 * 100,
      communication_score: communication,
      resolution_score: resolution,
      closing_score: scores.closing_points / 5 * 100,
      compliance_score: compliance,
    };
  };

  const saveRecord = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    const scores = Object.fromEntries(qualityRubric.map(category => [category.key, pointsForSelection(category.key, form.rubric[category.key])])) as Record<RubricScoreKey, number>;
    const record = createPayload(form, scores);
    let saved: CallQualityRecord | null = null;
    if (!isSupabaseConfigured || !supabase) {
      saved = materializeRecords([record])[0];
      const updated = [saved, ...records];
      writeLocalRecords(updated);
      setRecords(updated);
    } else {
      const { data, error: insertError } = await supabase.from('call_quality_records').insert(record).select().maybeSingle();
      if (insertError || !data) setError('The review could not be saved. Please check the fields and try again.');
      else { saved = data as CallQualityRecord; setRecords(current => [saved!, ...current]); }
    }
    if (saved) {
      setForm({ ...initialForm, rubric: { ...defaultRubricSelection } });
      setModal(null);
      setNotice('QA review saved using the supplied rubric.');
    }
    setSaving(false);
  };

  const seedDemoData = async () => {
    setSaving(true);
    setError('');
    if (!isSupabaseConfigured || !supabase) {
      const created = materializeRecords(demoRecords);
      writeLocalRecords(created);
      setRecords(created);
      setNotice('Demo workspace loaded. Your data is saved in this browser.');
    } else {
      const { data, error: insertError } = await supabase.from('call_quality_records').insert(demoRecords).select();
      if (insertError) setError('Demo data could not be loaded. Please try again.');
      else { setRecords((data ?? []) as CallQualityRecord[]);
      setNotice('Demo workspace loaded with QA rubric scores.');
      }
    }
    setSaving(false);
  };

  const exportCsv = () => {
    const headers = ['Call date', 'Agent', 'Team', 'Customer', 'Call type', 'Duration seconds', ...qualityRubric.map(category => `${category.label} points`), 'Overall score', 'Result', 'Risk level', 'Notes'];
    const rows = filteredRecords.map(record => [record.call_date, record.agent_name, record.team_name, record.customer_name ?? '', record.call_type, record.duration_seconds, ...qualityRubric.map(category => record[category.key]), Math.round(rubricScore(record)), record.result, record.risk_level, record.notes ?? '']);
    const csv = [headers, ...rows].map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `call-quality-rubric-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const importCsv = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setError('');
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length < 2) throw new Error('empty');
      const headers = rows[0].map(normaliseText);
      const valueFor = (row: string[], aliases: string[]) => {
        const normalizedAliases = aliases.map(normaliseText);
        const index = headers.findIndex(header => normalizedAliases.some(alias => header === alias || header.includes(alias) || alias.includes(header)));
        return index >= 0 ? row[index]?.trim() ?? '' : '';
      };
      const imported = rows.slice(1).filter(row => row.some(Boolean)).map(row => {
        const scores = Object.fromEntries(qualityRubric.map(category => [category.key, importedRubricValue(category, valueFor(row, [category.key, category.label, category.shortLabel, `${category.label} score`]))])) as Record<RubricScoreKey, number>;
        return createPayload({
          call_date: valueFor(row, ['call date', 'date']) || new Date().toISOString().slice(0, 10),
          agent_name: valueFor(row, ['agent', 'agent name']) || 'Unassigned',
          team_name: valueFor(row, ['team', 'team name']) || 'General Care',
          customer_name: valueFor(row, ['customer', 'customer name']),
          call_type: valueFor(row, ['call type', 'type']) || 'Inbound',
          duration_seconds: valueFor(row, ['duration seconds', 'duration', 'talk time']) || '0',
          notes: valueFor(row, ['notes', 'comment']),
        }, scores);
      });
      let saved: CallQualityRecord[];
      if (!isSupabaseConfigured || !supabase) {
        saved = materializeRecords(imported);
        const updated = [...saved, ...records];
        writeLocalRecords(updated);
        setRecords(updated);
      } else {
        const { data, error: insertError } = await supabase.from('call_quality_records').insert(imported).select();
        if (insertError) throw new Error('save');
        saved = (data ?? []) as CallQualityRecord[];
        setRecords(current => [...saved, ...current]);
      }
      setModal(null);
      setNotice(`${imported.length} rubric-scored call reviews imported successfully.`);
    } catch {
      setError('This file could not be imported. Use a CSV with Agent plus the rubric section columns.');
    }
    event.target.value = '';
    setSaving(false);
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobileNavOpen ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><div className="brand-mark"><Headphones size={20} strokeWidth={2.5} /></div><div><strong>clarity</strong><span>QUALITY CONTROL</span></div></div>
        <div className="workspace-switcher"><div className="workspace-avatar">CX</div><div><span>Workspace</span><strong>Customer Experience</strong></div><ChevronDown size={16} /></div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="main-nav">
          <button className={view === 'overview' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('overview'); setMobileNavOpen(false); }}><LayoutDashboard size={18} /> Overview <span className="nav-indicator" /></button>
          <button className={view === 'records' ? 'nav-item active' : 'nav-item'} onClick={() => { setView('records'); setMobileNavOpen(false); }}><Database size={18} /> Call reviews <span className="nav-count">{records.length}</span></button>
          <button className="nav-item" onClick={() => setNotice('Coaching plans will be based on the rubric areas that need attention.')}><ClipboardCheck size={18} /> Coaching plans</button>
        </nav>
        <div className="nav-label">REPORTS</div>
        <nav className="main-nav">
          <button className="nav-item" onClick={() => setNotice('Weekly performance is available from the trend and team sections.')}><BarChart3 size={18} /> Weekly performance</button>
          <button className="nav-item" onClick={() => setNotice('Export a filtered rubric report from Call reviews.')}><FileSpreadsheet size={18} /> Export center</button>
        </nav>
        <div className="sidebar-footer"><button className="nav-item" onClick={() => setNotice('Your supplied QA rubric is active for this workspace.')}><Settings2 size={18} /> Workspace settings</button><div className="account-card"><div className="account-avatar">A</div><div><strong>Admin view</strong><span>Internal workspace</span></div><span className="more-dots"><i /><i /><i /></span></div></div>
      </aside>
      {mobileNavOpen && <button className="sidebar-overlay" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
      <main className="main-content">
        <header className="topbar"><button className="mobile-menu" aria-label="Open navigation" onClick={() => setMobileNavOpen(true)}><Menu size={20} /></button><div className="breadcrumbs"><span>Workspace</span><span>/</span><strong>{view === 'overview' ? 'Overview' : 'Call reviews'}</strong></div><div className="topbar-actions"><div className="data-status"><span className="status-dot" /> {isSupabaseConfigured ? 'Cloud data' : 'Saved on this device'}</div><button className="icon-button" aria-label="Help" onClick={() => setNotice('Each review now follows the P / I / W ratings from your QA workbook.')}><Info size={18} /></button><button className="user-button"><div className="mini-avatar">A</div><ChevronDown size={15} /></button></div></header>
        <div className="page-wrap">
          {error && <div className="alert-banner"><AlertTriangle size={18} /><span>{error}</span><button onClick={() => setError('')}><X size={16} /></button></div>}
          {notice && <div className="toast"><Check size={17} /> {notice}</div>}
          {view === 'overview' ? <Overview records={records} loading={loading} metrics={metrics} categoryAverages={categoryAverages} groupAverages={groupAverages} weakestCategory={weakestCategory} weakestGroup={weakestGroup} topAgent={topAgent} trend={trend} teamPerformance={teamPerformance} onAdd={() => setModal('add')} onImport={() => setModal('import')} onSeed={seedDemoData} onViewRecords={() => setView('records')} saving={saving} /> : <RecordsView records={records} filteredRecords={filteredRecords} loading={loading} search={search} setSearch={setSearch} teamFilter={teamFilter} setTeamFilter={setTeamFilter} resultFilter={resultFilter} setResultFilter={setResultFilter} teams={teams} onAdd={() => setModal('add')} onImport={() => setModal('import')} onExport={exportCsv} />}
        </div>
      </main>
      {modal === 'add' && <AddReviewModal form={form} updateForm={updateForm} updateRubric={updateRubric} saving={saving} onClose={() => setModal(null)} onSubmit={saveRecord} />}
      {modal === 'import' && <ImportModal saving={saving} onClose={() => setModal(null)} onFile={importCsv} />}
    </div>
  );
}

function Overview({ records, loading, metrics, categoryAverages, groupAverages, weakestCategory, weakestGroup, topAgent, trend, teamPerformance, onAdd, onImport, onSeed, onViewRecords, saving }: { records: CallQualityRecord[]; loading: boolean; metrics: { overall: number; passRate: number; avgDuration: number; critical: number }; categoryAverages: Array<(typeof qualityRubric)[number] & { value: number }>; groupAverages: Array<{ group: typeof rubricGroups[number]; value: number }>; weakestCategory: ((typeof qualityRubric)[number] & { value: number }); weakestGroup: { group: typeof rubricGroups[number]; value: number }; topAgent: { name: string; score: number; calls: number } | undefined; trend: Array<{ date: string; score: number }>; teamPerformance: Array<{ name: string; score: number; calls: number }>; onAdd: () => void; onImport: () => void; onSeed: () => void; onViewRecords: () => void; saving: boolean }) {
  return <>
    <section className="page-heading"><div><p className="eyebrow"><Activity size={14} /> QA RUBRIC PULSE <span>•</span> {formatDate(new Date().toISOString().slice(0, 10))}</p><h1>Good morning, here’s your <em>quality pulse.</em></h1><p className="heading-copy">Your call center performance, scored against the P / I / W QA workbook.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import CSV</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section>
    {!loading && records.length === 0 ? <EmptyState onSeed={onSeed} onImport={onImport} saving={saving} /> : <>
      <section className="metric-grid"><MetricCard label="Rubric score" value={`${Math.round(metrics.overall)}%`} detail={`${rubricTotalPoints} points normalized`} icon={<Target size={19} />} trend="Live" positive /><MetricCard label="Pass rate" value={`${Math.round(metrics.passRate)}%`} detail="Reviews meeting target" icon={<ShieldCheck size={19} />} trend="Live" positive /><MetricCard label="Avg. talk time" value={formatDuration(metrics.avgDuration)} detail="Across reviewed calls" icon={<Clock3 size={19} />} trend="Live" positive={false} /><MetricCard label="High risk calls" value={String(metrics.critical).padStart(2, '0')} detail="Need manager attention" icon={<AlertTriangle size={19} />} trend={metrics.critical ? 'Review now' : 'All clear'} positive={!metrics.critical} warning={Boolean(metrics.critical)} /></section>
      <section className="insight-banner"><div className="insight-icon"><Sparkles size={19} /></div><div><span className="insight-label">MANAGEMENT INSIGHT</span><p><strong>{weakestCategory.shortLabel}</strong> is the clearest coaching opportunity at <strong>{Math.round(weakestCategory.value)}%</strong>. The current focus area is <strong>{weakestGroup.group}</strong>.</p></div><button className="text-button" onClick={onAdd}>Create action plan <ArrowUpRight size={15} /></button></section>
      <section className="group-score-grid">{groupAverages.map(item => <div className="group-score-card" key={item.group}><div className="group-score-heading"><span>{item.group}</span><strong>{Math.round(item.value)}%</strong></div><div className="progress-track"><div className={`progress-fill ${item.value < 80 ? 'fill-warning' : ''}`} style={{ width: `${item.value}%` }} /></div><small>{item.group === 'Communication' ? 'Opening, demand, listening, TOV and word choice' : item.group === 'Resolution' ? 'Information, hold handling and confidence' : 'Client data record accuracy'}</small></div>)}</section>
      <div className="dashboard-grid"><section className="panel trend-panel"><PanelHeader title="Quality trend" subtitle="Normalized score by review date" action={<span className="rubric-total">P / I / W · {rubricTotalPoints} pts</span>} /><div className="chart-wrap">{trend.length ? <TrendChart trend={trend} /> : <InlineEmpty text="Your score trend will appear here." />}</div><div className="chart-footer"><span><i className="legend-dot" /> Overall rubric score</span><strong>{Math.round(metrics.overall)}% average</strong></div></section><section className="panel dimension-panel"><PanelHeader title="Rubric performance" subtitle="Every section from your QA sheet" action={<span className="rubric-total">9 sections</span>} /><div className="dimension-list">{categoryAverages.map((category, index) => <div className="dimension-row" key={category.key}><div className="dimension-index">{String(index + 1).padStart(2, '0')}</div><div className="dimension-info"><div><strong>{category.shortLabel}</strong><span>{Math.round(category.value)}%</span></div><div className="progress-track"><div className={`progress-fill ${category.value < 80 ? 'fill-warning' : ''}`} style={{ width: `${category.value}%` }} /></div></div></div>)}</div></section></div>
      <div className="dashboard-grid lower-grid"><section className="panel"><PanelHeader title="Team performance" subtitle="A view for your next stand-up" action={<button className="text-button" onClick={onViewRecords}>View details <ArrowUpRight size={15} /></button>} />{teamPerformance.length ? <div className="team-table">{teamPerformance.map((team, index) => <div className="team-row" key={team.name}><div className="rank-badge">{String(index + 1).padStart(2, '0')}</div><div className="team-name"><strong>{team.name}</strong><span>{team.calls} reviewed calls</span></div><div className="mini-progress"><div className="progress-track"><div className="progress-fill" style={{ width: `${team.score}%` }} /></div></div><strong className={scoreClass(team.score)}>{Math.round(team.score)}%</strong></div>)}</div> : <InlineEmpty text="Team performance will appear here." />}</section><section className="panel focus-panel"><PanelHeader title="Focus for today" subtitle="The fastest path to improvement" action={<Zap size={18} className="focus-zap" />} /><div className="focus-callout"><div className="focus-number">01</div><div><span>COACHING PRIORITY</span><h3>{weakestCategory.shortLabel}</h3><p>Use the rubric examples in the next calibration huddle and compare one strong call with one coaching call.</p></div></div><div className="focus-owner"><div className="mini-avatar mint">{topAgent?.name?.slice(0, 1) ?? '—'}</div><div><span>TOP PERFORMER</span><strong>{topAgent ? `${topAgent.name} · ${Math.round(topAgent.score)}%` : 'Waiting for data'}</strong></div><ArrowUpRight size={16} /></div></section></div>
      <section className="recent-header"><div><h2>Recent call reviews</h2><p>Latest QA checks flowing into your dashboard.</p></div><button className="text-button" onClick={onViewRecords}>View all reviews <ArrowUpRight size={15} /></button></section><RecentReviews records={records.slice(0, 5)} />
    </>}
  </>;
}

function RecordsView({ records, filteredRecords, loading, search, setSearch, teamFilter, setTeamFilter, resultFilter, setResultFilter, teams, onAdd, onImport, onExport }: { records: CallQualityRecord[]; filteredRecords: CallQualityRecord[]; loading: boolean; search: string; setSearch: (value: string) => void; teamFilter: string; setTeamFilter: (value: string) => void; resultFilter: string; setResultFilter: (value: string) => void; teams: string[]; onAdd: () => void; onImport: () => void; onExport: () => void }) {
  return <><section className="page-heading records-heading"><div><p className="eyebrow"><Database size={14} /> RAW DATA <span>•</span> QA REVIEWS</p><h1>Every call, <em>one clear record.</em></h1><p className="heading-copy">Review the source data behind your management decisions and the rubric points behind every score.</p></div><div className="heading-actions"><button className="button button-ghost" onClick={onImport}><Upload size={16} /> Import CSV</button><button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add review</button></div></section><section className="records-toolbar"><div className="search-box"><Search size={17} /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Search agent, team, customer..." /></div><div className="toolbar-filters"><div className="select-wrap"><Filter size={15} /><select value={teamFilter} onChange={event => setTeamFilter(event.target.value)}>{teams.map(team => <option key={team}>{team}</option>)}</select><ChevronDown size={14} /></div><div className="select-wrap"><ClipboardCheck size={15} /><select value={resultFilter} onChange={event => setResultFilter(event.target.value)}><option>All results</option><option>Pass</option><option>Needs coaching</option><option>Critical</option></select><ChevronDown size={14} /></div><button className="button button-ghost export-button" onClick={onExport}><Download size={16} /> Export</button></div></section><div className="records-summary"><div><strong>{filteredRecords.length}</strong> of {records.length} reviews shown</div><span><span className="status-dot" /> Rubric data synced</span></div><section className="panel records-panel">{loading ? <LoadingRows /> : filteredRecords.length ? <div className="table-scroll"><table><thead><tr><th>Review date</th><th>Agent</th><th>Team</th><th>Call type</th><th>Duration</th><th>Rubric score</th><th>Result</th><th>Risk</th><th>Notes</th></tr></thead><tbody>{filteredRecords.map(record => { const score = rubricScore(record); return <tr key={record.id}><td><span className="date-cell"><CalendarDays size={14} />{formatDate(record.call_date)}</span></td><td><span className="agent-cell"><span className="agent-avatar">{record.agent_name.slice(0, 1)}</span><strong>{record.agent_name}</strong></span></td><td>{record.team_name}</td><td><span className="call-type"><Headphones size={13} />{record.call_type}</span></td><td>{formatDuration(record.duration_seconds)}</td><td><strong className={`score-pill ${scoreClass(score)}`}>{Math.round(score)}%</strong></td><td><span className={`status-pill ${resultClass(record.result)}`}><span />{record.result}</span></td><td><span className={`risk-pill ${riskClass(record.risk_level)}`}>{record.risk_level}</span></td><td className="note-cell" title={record.notes ?? ''}>{record.notes || '—'}</td></tr>; })}</tbody></table></div> : <InlineEmpty text="No reviews match these filters." />}</section></>;
}

function MetricCard({ label, value, detail, icon, trend, positive, warning }: { label: string; value: string; detail: string; icon: ReactNode; trend: string; positive: boolean; warning?: boolean }) { return <div className={`metric-card ${warning ? 'metric-warning' : ''}`}><div className="metric-top"><span className="metric-icon">{icon}</span><span className={`metric-trend ${positive ? 'trend-up' : 'trend-down'}`}>{positive ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{trend}</span></div><strong className="metric-value">{value}</strong><span className="metric-label">{label}</span><span className="metric-detail">{detail}</span></div>; }
function PanelHeader({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) { return <div className="panel-header"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>; }
function InlineEmpty({ text }: { text: string }) { return <div className="inline-empty"><Info size={18} /><span>{text}</span></div>; }
function LoadingRows() { return <div className="loading-rows">{Array.from({ length: 5 }).map((_, index) => <div className="loading-row" key={index}><span /><span /><span /><span /><span /></div>)}</div>; }
function EmptyState({ onSeed, onImport, saving }: { onSeed: () => void; onImport: () => void; saving: boolean }) { return <section className="empty-state"><div className="empty-visual"><div className="empty-orbit orbit-one" /><div className="empty-orbit orbit-two" /><div className="empty-center"><FileSpreadsheet size={28} /></div></div><p className="eyebrow">YOUR WORKSPACE IS READY</p><h2>Start with your first QA review.</h2><p>Import your spreadsheet or add a single review to score it against the supplied P / I / W rubric.</p><div><button className="button button-primary" onClick={onImport}><Upload size={16} /> Import CSV</button><button className="button button-ghost" onClick={onSeed} disabled={saving}><Sparkles size={16} /> {saving ? 'Loading demo...' : 'Preview with demo data'}</button></div></section>; }
function RecentReviews({ records }: { records: CallQualityRecord[] }) { return <section className="panel recent-panel"><div className="recent-list">{records.map(record => <div className="recent-row" key={record.id}><div className="agent-avatar large">{record.agent_name.slice(0, 1)}</div><div className="recent-info"><strong>{record.agent_name}</strong><span>{record.team_name} <i /> {formatDate(record.call_date)}</span></div><span className={`status-pill ${resultClass(record.result)}`}><span />{record.result}</span><strong className={`recent-score ${scoreClass(rubricScore(record))}`}>{Math.round(rubricScore(record))}%</strong></div>)}</div></section>; }
function TrendChart({ trend }: { trend: Array<{ date: string; score: number }> }) { const width = 620; const height = 190; const padding = 24; const max = Math.max(...trend.map(point => point.score), 100); const min = Math.min(...trend.map(point => point.score), 60); const range = Math.max(max - min, 10); const points = trend.map((point, index) => `${padding + (index / Math.max(trend.length - 1, 1)) * (width - padding * 2)},${height - padding - ((point.score - min) / range) * (height - padding * 2)}`).join(' '); return <div className="trend-chart"><svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none"><defs><linearGradient id="trend-fill" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#b8e96b" stopOpacity=".42" /><stop offset="100%" stopColor="#b8e96b" stopOpacity="0" /></linearGradient></defs><line x1="24" x2="596" y1="52" y2="52" className="grid-line" /><line x1="24" x2="596" y1="105" y2="105" className="grid-line" /><line x1="24" x2="596" y1="158" y2="158" className="grid-line" /><polygon points={`${padding},${height - padding} ${points} ${width - padding},${height - padding}`} fill="url(#trend-fill)" /><polyline points={points} fill="none" stroke="#315e56" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{trend.map((point, index) => { const [x, y] = points.split(' ')[index].split(','); return <circle key={point.date} cx={x} cy={y} r="4.5" fill="#fffdf8" stroke="#315e56" strokeWidth="2.5" />; })}</svg><div className="chart-labels">{trend.map(point => <span key={point.date}>{new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }).format(new Date(`${point.date}T00:00:00`))}</span>)}</div></div>; }

function AddReviewModal({ form, updateForm, updateRubric, saving, onClose, onSubmit }: { form: FormState; updateForm: (key: keyof FormState, value: string) => void; updateRubric: (key: RubricScoreKey, value: string) => void; saving: boolean; onClose: () => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void }) { return <div className="modal-backdrop"><div className="modal modal-form rubric-modal"><div className="modal-header"><div><p className="eyebrow">NEW QA REVIEW</p><h2>Score against the rubric</h2><p>Choose the closest P / I / W outcome for every section in your QA workbook.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><form onSubmit={onSubmit}><div className="form-grid"><label>Review date<input type="date" required value={form.call_date} onChange={event => updateForm('call_date', event.target.value)} /></label><label>Agent name<input required value={form.agent_name} onChange={event => updateForm('agent_name', event.target.value)} placeholder="e.g. May Thu" /></label><label>Team<select value={form.team_name} onChange={event => updateForm('team_name', event.target.value)}><option>General Care</option><option>Premium Care</option><option>Retention</option><option>Back Office</option></select></label><label>Call type<select value={form.call_type} onChange={event => updateForm('call_type', event.target.value)}><option>Inbound</option><option>Outbound</option><option>Callback</option></select></label><label>Customer reference<input value={form.customer_name} onChange={event => updateForm('customer_name', event.target.value)} placeholder="Optional ID" /></label><label>Duration (seconds)<input type="number" min="0" value={form.duration_seconds} onChange={event => updateForm('duration_seconds', event.target.value)} /></label></div><div className="rubric-section-heading"><div><span>QA workbook scoring</span><small>Maximum {rubricTotalPoints} points · normalized to 100%</small></div><span className="rubric-legend"><b>P</b> Pass <b>I</b> Incomplete <b>W</b> Wrong</span></div><div className="rubric-form-grid">{qualityRubric.map(category => <label className="rubric-field" key={category.key}><span><strong>{category.shortLabel}</strong><small>{category.maxPoints} pts</small></span><select value={form.rubric[category.key]} onChange={event => updateRubric(category.key, event.target.value)}>{category.criteria.map(criterion => <option value={criterion.id} key={criterion.id}>{criterion.code} · {criterion.label} ({criterion.points} pts)</option>)}</select></label>)}</div><label className="notes-field">Reviewer notes<textarea rows={3} value={form.notes} onChange={event => updateForm('notes', event.target.value)} placeholder="What should the manager know?" /></label><div className="modal-actions"><button type="button" className="button button-ghost" onClick={onClose}>Cancel</button><button className="button button-primary" disabled={saving}>{saving ? 'Saving...' : 'Save review'} <Check size={16} /></button></div></form></div></div>; }
function ImportModal({ saving, onClose, onFile }: { saving: boolean; onClose: () => void; onFile: (event: ChangeEvent<HTMLInputElement>) => void }) { return <div className="modal-backdrop"><div className="modal import-modal"><div className="modal-header"><div><p className="eyebrow">BRING IN YOUR RAW DATA</p><h2>Import QA reviews</h2><p>Upload a CSV exported from your spreadsheet. Rubric section values can be points or P / I / W labels.</p></div><button className="close-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><label className="dropzone"><input type="file" accept=".csv,text/csv" onChange={onFile} disabled={saving} /><div className="upload-icon"><Upload size={22} /></div><strong>{saving ? 'Importing your reviews...' : 'Choose a CSV file'}</strong><span>or drop it here · CSV only</span></label><div className="import-help"><div className="help-icon"><Info size={16} /></div><div><strong>Accepted rubric columns</strong><p>Agent, Team, Call date, Closing, Customer demand, Listening, TOV, Word choice, Information & Script, Holding time, Client Data Record, Confidence, Notes.</p></div></div><div className="modal-actions"><button className="button button-ghost" onClick={onClose}>Not now</button></div></div></div>; }

function normaliseText(value: string): string { return value.toLowerCase().trim().replace(/[_/&]+/g, ' ').replace(/\s+/g, ' '); }
function importedRubricValue(category: (typeof qualityRubric)[number], rawValue: string): number { const raw = normaliseText(rawValue); const direct = Number(rawValue); if (rawValue !== '' && Number.isFinite(direct)) return clamp(direct, 0, category.maxPoints); const criterion = category.criteria.find(item => normaliseText(item.label) === raw || normaliseText(item.id) === raw); if (criterion) return criterion.points; if (raw.includes('pass') || raw === 'p') return category.criteria.find(item => item.code === 'P')?.points ?? 0; if (raw.includes('wrong') || raw === 'w') return category.criteria.find(item => item.code === 'W')?.points ?? 0; return category.criteria.find(item => raw.includes(normaliseText(item.label)))?.points ?? 0; }
function parseCsv(text: string): string[][] { const rows: string[][] = []; let row: string[] = []; let cell = ''; let quoted = false; for (let index = 0; index < text.length; index += 1) { const character = text[index]; const next = text[index + 1]; if (character === '"' && quoted && next === '"') { cell += '"'; index += 1; } else if (character === '"') quoted = !quoted; else if (character === ',' && !quoted) { row.push(cell); cell = ''; } else if ((character === '\n' || character === '\r') && !quoted) { if (character === '\r' && next === '\n') index += 1; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += character; } if (cell || row.length) { row.push(cell); rows.push(row); } return rows; }

export default App;
