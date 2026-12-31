import type { CallQualityInsert } from '@/types/callQuality';

export const demoRecords: CallQualityInsert[] = [
  {
    call_date: '2026-12-30', agent_name: 'May Thu', team_name: 'Premium Care', customer_name: 'CUS-1042', call_type: 'Inbound', duration_seconds: 372,
    greeting_score: 96, verification_score: 92, communication_score: 94, resolution_score: 90, closing_score: 96, compliance_score: 98, closing_points: 4.8, demand_points: 18.4, listening_points: 9.4, tov_points: 18.8, word_choice_points: 14.1, script_points: 9, holding_points: 4.5, client_record_points: 19.6, confidence_points: 1.8, overall_score: 94, result: 'Pass', risk_level: 'Low', notes: 'Clear ownership and confident close.',
  },
  {
    call_date: '2026-12-30', agent_name: 'Ko Htet', team_name: 'General Care', customer_name: 'CUS-1043', call_type: 'Inbound', duration_seconds: 518,
    greeting_score: 88, verification_score: 84, communication_score: 82, resolution_score: 74, closing_score: 86, compliance_score: 80, closing_points: 4.3, demand_points: 16.8, listening_points: 8.2, tov_points: 16.4, word_choice_points: 12.3, script_points: 7.4, holding_points: 3.7, client_record_points: 16, confidence_points: 1.5, overall_score: 82, result: 'Needs coaching', risk_level: 'Medium', notes: 'Needs stronger probing before proposing a fix.',
  },
  {
    call_date: '2026-12-29', agent_name: 'Ei Ei', team_name: 'Retention', customer_name: 'CUS-1039', call_type: 'Outbound', duration_seconds: 645,
    greeting_score: 90, verification_score: 94, communication_score: 88, resolution_score: 92, closing_score: 90, compliance_score: 96, closing_points: 4.5, demand_points: 18.8, listening_points: 8.8, tov_points: 17.6, word_choice_points: 13.2, script_points: 9.2, holding_points: 4.6, client_record_points: 19.2, confidence_points: 1.8, overall_score: 92, result: 'Pass', risk_level: 'Low', notes: 'Good empathy and structured explanation.',
  },
  {
    call_date: '2026-12-29', agent_name: 'Thura Min', team_name: 'General Care', customer_name: 'CUS-1038', call_type: 'Inbound', duration_seconds: 281,
    greeting_score: 76, verification_score: 70, communication_score: 72, resolution_score: 68, closing_score: 74, compliance_score: 64, closing_points: 3.7, demand_points: 14, listening_points: 7.2, tov_points: 14.4, word_choice_points: 10.8, script_points: 6.8, holding_points: 3.4, client_record_points: 12.8, confidence_points: 1.4, overall_score: 71, result: 'Needs coaching', risk_level: 'High', notes: 'Verification steps were incomplete on the recording.',
  },
  {
    call_date: '2026-12-28', agent_name: 'Su Mon', team_name: 'Premium Care', customer_name: 'CUS-1035', call_type: 'Inbound', duration_seconds: 430,
    greeting_score: 98, verification_score: 96, communication_score: 96, resolution_score: 94, closing_score: 98, compliance_score: 98, closing_points: 4.9, demand_points: 19.2, listening_points: 9.6, tov_points: 19.2, word_choice_points: 14.4, script_points: 9.4, holding_points: 4.7, client_record_points: 19.6, confidence_points: 1.9, overall_score: 97, result: 'Pass', risk_level: 'Low', notes: 'Model interaction for the team.',
  },
  {
    call_date: '2026-12-28', agent_name: 'Nay Lin', team_name: 'Retention', customer_name: 'CUS-1031', call_type: 'Outbound', duration_seconds: 704,
    greeting_score: 84, verification_score: 86, communication_score: 78, resolution_score: 80, closing_score: 82, compliance_score: 86, closing_points: 4.1, demand_points: 17.2, listening_points: 7.8, tov_points: 15.6, word_choice_points: 11.7, script_points: 8, holding_points: 4, client_record_points: 17.2, confidence_points: 1.6, overall_score: 83, result: 'Needs coaching', risk_level: 'Medium', notes: 'Strong product knowledge, pacing can be tighter.',
  },
  {
    call_date: '2026-12-27', agent_name: 'May Thu', team_name: 'Premium Care', customer_name: 'CUS-1027', call_type: 'Inbound', duration_seconds: 395,
    greeting_score: 94, verification_score: 96, communication_score: 92, resolution_score: 88, closing_score: 94, compliance_score: 94, closing_points: 4.7, demand_points: 19.2, listening_points: 9.2, tov_points: 18.4, word_choice_points: 13.8, script_points: 8.8, holding_points: 4.4, client_record_points: 18.8, confidence_points: 1.8, overall_score: 93, result: 'Pass', risk_level: 'Low', notes: 'Excellent active listening.',
  },
  {
    call_date: '2026-12-27', agent_name: 'Ko Htet', team_name: 'General Care', customer_name: 'CUS-1022', call_type: 'Inbound', duration_seconds: 233,
    greeting_score: 78, verification_score: 82, communication_score: 76, resolution_score: 72, closing_score: 78, compliance_score: 74, closing_points: 3.9, demand_points: 16.4, listening_points: 7.6, tov_points: 15.2, word_choice_points: 11.4, script_points: 7.2, holding_points: 3.6, client_record_points: 14.8, confidence_points: 1.4, overall_score: 77, result: 'Needs coaching', risk_level: 'Medium', notes: 'Use the recommended closing checklist.'
  },
];
