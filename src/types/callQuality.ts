export type ResultStatus = 'Pass' | 'Needs coaching' | 'Critical';
export type RiskLevel = 'Low' | 'Medium' | 'High';
export type RubricOutcome = 'P' | 'I' | 'W';
export type RubricScoreKey = 'closing_points' | 'demand_points' | 'listening_points' | 'tov_points' | 'word_choice_points' | 'script_points' | 'holding_points' | 'client_record_points' | 'confidence_points';

export interface CallQualityRecord {
  id: string;
  call_date: string;
  agent_name: string;
  team_name: string;
  customer_name: string | null;
  client_id?: string | null;
  phone_number?: string | null;
  call_type: string;
  duration_seconds: number;
  greeting_score: number;
  verification_score: number;
  communication_score: number;
  resolution_score: number;
  closing_score: number;
  compliance_score: number;
  closing_points: number;
  demand_points: number;
  listening_points: number;
  tov_points: number;
  word_choice_points: number;
  script_points: number;
  holding_points: number;
  client_record_points: number;
  confidence_points: number;
  rubric_results?: Partial<Record<RubricScoreKey, RubricOutcome>>;
  incomplete_count?: number;
  wrong_count?: number;
  defect_details?: Partial<Record<RubricScoreKey, string>>;
  overall_score: number;
  result: ResultStatus;
  risk_level: RiskLevel;
  notes: string | null;
  created_at: string;
  extra_scores?: Record<string, number> | null;
}

export type CallQualityInsert = Omit<CallQualityRecord, 'id' | 'created_at' | 'greeting_score' | 'verification_score' | 'communication_score' | 'resolution_score' | 'closing_score' | 'compliance_score'> & Partial<Pick<CallQualityRecord, 'greeting_score' | 'verification_score' | 'communication_score' | 'resolution_score' | 'closing_score' | 'compliance_score'>>;

export interface CoachingSession {
  id: string;
  agent_name: string;
  coached_on: string;
  coach_name: string | null;
  focus_areas: string | null;
  notes: string | null;
  evidence: CoachingEvidence[];
  created_at: string;
}

export type CoachingSessionInsert = Omit<CoachingSession, 'id' | 'created_at'>;

export interface CoachingEvidenceFinding {
  category: string;
  outcome: RubricOutcome;
  defect_description: string | null;
}

export interface CoachingEvidence {
  audit_id: string;
  audit_date: string;
  call_type: string;
  audit_score: number;
  client_id: string | null;
  phone_number: string | null;
  remark: string | null;
  findings: CoachingEvidenceFinding[];
}

export interface RubricCriterion {
  id: string;
  code: 'P' | 'I' | 'W';
  label: string;
  points: number;
}

export interface RubricCategory {
  key: string;
  label: string;
  shortLabel: string;
  group: 'Communication' | 'Resolution' | 'Compliance';
  maxPoints: number;
  criteria: RubricCriterion[];
}

export interface RubricConfigRow {
  id: string;
  config: RubricCategory[];
  updated_at?: string;
}
