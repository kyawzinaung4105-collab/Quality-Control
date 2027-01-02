import type { RubricCategory, RubricScoreKey } from '@/types/callQuality';

// Exact weighted point maxima and outcome choices from the supplied workbook.
export const qualityRubric: RubricCategory[] = [
  { key: 'closing_points', label: 'Closing Script', shortLabel: 'Closing', group: 'Communication', maxPoints: 5, criteria: [
    { id: 'closing-pass', code: 'P', label: 'Complete closing script', points: 5 },
    { id: 'closing-incomplete', code: 'I', label: 'Closing script incomplete', points: 2.5 },
    { id: 'closing-wrong', code: 'W', label: 'Wrong closing', points: 0 },
  ] },
  { key: 'demand_points', label: 'Customer demand & system verification', shortLabel: 'Demand & verification', group: 'Communication', maxPoints: 13, criteria: [
    { id: 'demand-pass', code: 'P', label: 'Understands demand and verifies correctly', points: 13 },
    { id: 'demand-security', code: 'I', label: 'Incomplete security check', points: 3 },
    { id: 'demand-probing', code: 'I', label: 'Incomplete probing / required details', points: 3 },
    { id: 'demand-irrelevant', code: 'I', label: 'Repeated or irrelevant probing', points: 3 },
    { id: 'demand-wrong', code: 'W', label: 'Rude / service denial', points: 0 },
  ] },
  { key: 'listening_points', label: 'Listening Skill', shortLabel: 'Listening', group: 'Communication', maxPoints: 15, criteria: [
    { id: 'listening-pass', code: 'P', label: 'Active listening', points: 15 },
    { id: 'listening-inactive', code: 'I', label: 'Inactive listening', points: 5 },
    { id: 'listening-interrupt', code: 'I', label: 'Interrupts the customer', points: 5 },
    { id: 'listening-impatient', code: 'W', label: 'Impatient / strong interruption', points: 0 },
    { id: 'listening-chitchat', code: 'W', label: 'Private chat / not attentive', points: 0 },
  ] },
  { key: 'tov_points', label: 'Tone of Voice', shortLabel: 'Tone of voice', group: 'Communication', maxPoints: 20, criteria: [
    { id: 'tov-pass', code: 'P', label: 'Professional tone', points: 20 },
    { id: 'tov-lengthy', code: 'I', label: 'Lengthy explanation', points: 10 },
    { id: 'tov-lazy', code: 'I', label: 'Lazy tone / lack of focus', points: 10 },
    { id: 'tov-impatient', code: 'W', label: 'Rude / strong tone', points: 0 },
    { id: 'tov-speedy', code: 'I', label: 'Speedy tone / missing professional words', points: 10 },
  ] },
  { key: 'word_choice_points', label: 'Choice of Words', shortLabel: 'Word choice', group: 'Communication', maxPoints: 10, criteria: [
    { id: 'word-pass', code: 'P', label: 'Professional word choice', points: 10 },
    { id: 'word-slang', code: 'W', label: 'Unprofessional / slang words', points: 0 },
    { id: 'word-sarcastic', code: 'W', label: 'Sarcastic response', points: 0 },
  ] },
  { key: 'script_points', label: 'Provide Information / Script', shortLabel: 'Information & script', group: 'Resolution', maxPoints: 10, criteria: [
    { id: 'script-pass', code: 'P', label: 'Complete and correct information', points: 10 },
    { id: 'script-incomplete', code: 'I', label: 'Incomplete information', points: 5 },
    { id: 'script-communication', code: 'I', label: 'Incomplete opening / communication', points: 5 },
    { id: 'script-late', code: 'I', label: 'Late response', points: 5 },
    { id: 'script-wrong', code: 'W', label: 'Wrong information', points: 0 },
    { id: 'script-system', code: 'W', label: 'Wrong system check', points: 0 },
  ] },
  { key: 'holding_points', label: 'Hold Time', shortLabel: 'Hold time', group: 'Resolution', maxPoints: 5, criteria: [
    { id: 'holding-pass', code: 'P', label: 'Correct hold script and timing', points: 5 },
    { id: 'holding-script', code: 'I', label: 'Hold script missing', points: 2.5 },
    { id: 'holding-partial', code: 'I', label: 'Hold time exceeded (within limit)', points: 2.5 },
    { id: 'holding-exceeded', code: 'W', label: 'Hold time exceeded', points: 0 },
  ] },
  { key: 'client_record_points', label: 'Client Call Record Data', shortLabel: 'Client record', group: 'Compliance', maxPoints: 20, criteria: [
    { id: 'record-pass', code: 'P', label: 'Complete and correct client record', points: 20 },
    { id: 'record-incomplete', code: 'I', label: 'Incomplete client data', points: 5 },
    { id: 'record-wrong', code: 'W', label: 'Wrong / no client record', points: 0 },
  ] },
  { key: 'confidence_points', label: 'Confidence', shortLabel: 'Confidence', group: 'Resolution', maxPoints: 2, criteria: [
    { id: 'confidence-pass', code: 'P', label: 'Confident delivery', points: 2 },
    { id: 'confidence-low', code: 'W', label: 'Lack of confidence', points: 0 },
  ] },
];

export const rubricGroups = ['Communication', 'Resolution', 'Compliance'] as const;
export type RubricGroup = typeof rubricGroups[number];
export const rubricTotalPoints = qualityRubric.reduce((total, category) => total + category.maxPoints, 0);
export const rubricByKey = Object.fromEntries(qualityRubric.map(category => [category.key, category])) as Record<RubricScoreKey, RubricCategory>;
export const defaultRubricSelection = Object.fromEntries(qualityRubric.map(category => [category.key, category.criteria[0].id])) as Record<RubricScoreKey, string>;

export function pointsForSelection(key: RubricScoreKey, selection: string): number {
  return rubricByKey[key].criteria.find(criterion => criterion.id === selection)?.points ?? 0;
}

export function normalizedRubricScore(record: Pick<Record<RubricScoreKey, number>, RubricScoreKey>, category: RubricCategory): number {
  return Number((record as unknown as Record<string, number>)[category.key] ?? 0) / category.maxPoints * 100;
}

export const RUBRIC_STORAGE_KEY = 'clarity-quality-control-rubric-v1';

export function rubricTotalFor(rubric: RubricCategory[]): number {
  return rubric.reduce((total, category) => total + category.maxPoints, 0);
}

export function defaultSelectionFor(rubric: RubricCategory[]): Record<string, string> {
  return Object.fromEntries(rubric.map(category => [category.key, category.criteria[0]?.id ?? '']));
}

/** Nearest allowed criterion points for a category (never an arbitrary number like 4). */
export function snapPoints(category: RubricCategory, value: number): number {
  if (!category.criteria.length) return 0;
  const clamped = Math.min(Math.max(Number(value) || 0, 0), category.maxPoints);
  let best = category.criteria[0];
  for (const criterion of category.criteria) {
    if (Math.abs(criterion.points - clamped) < Math.abs(best.points - clamped)) best = criterion;
  }
  return best.points;
}

export function criterionForPoints(category: RubricCategory, points: number) {
  return category.criteria.find(item => item.points === Number(points));
}

export function outcomeForPoints(category: RubricCategory, points: number): 'P' | 'I' | 'W' {
  const criterion = criterionForPoints(category, points);
  if (criterion) return criterion.code;
  return Number(points) >= category.maxPoints ? 'P' : Number(points) > 0 ? 'I' : 'W';
}

export function validateRubric(rubric: RubricCategory[]): string | null {
  if (!rubric.length) return 'Add at least one rubric category.';
  const keys = new Set<string>();
  for (const category of rubric) {
    if (!category.key.trim()) return 'Every category needs a key.';
    if (keys.has(category.key)) return `Duplicate category key: ${category.key}`;
    keys.add(category.key);
    if (!category.label.trim()) return 'Every category needs a label.';
    if (!(category.maxPoints > 0)) return `${category.shortLabel || category.label}: maximum points must be above 0.`;
    if (!category.criteria.length) return `${category.label}: add at least one criterion.`;
    for (const criterion of category.criteria) {
      if (!criterion.label.trim()) return `${category.label}: every criterion needs a label.`;
      if (!(criterion.points >= 0)) return `${category.label} · ${criterion.label}: points cannot be negative.`;
      if (criterion.points > category.maxPoints) return `${category.label} · ${criterion.label}: ${criterion.points} pts exceeds the category maximum (${category.maxPoints}).`;
    }
  }
  return null;
}

export function cloneRubric(rubric: RubricCategory[]): RubricCategory[] {
  return JSON.parse(JSON.stringify(rubric)) as RubricCategory[];
}

export function readRubricConfig(): RubricCategory[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(RUBRIC_STORAGE_KEY) ?? 'null');
    if (Array.isArray(parsed) && parsed.length) return parsed as RubricCategory[];
  } catch { /* fall back to workbook defaults */ }
  return cloneRubric(qualityRubric);
}

export function writeRubricConfig(rubric: RubricCategory[]): void {
  try { localStorage.setItem(RUBRIC_STORAGE_KEY, JSON.stringify(rubric)); } catch { /* storage unavailable */ }
}
