/*
# Add the call center quality rubric scores

1. Modified Table
- `call_quality_records` keeps all existing raw call review fields and gains the scoring columns that match the supplied QA workbook.
- `closing_points` stores Closing (maximum 5 points).
- `demand_points` stores Understand the demand of customer / Influx / CCMS usage (maximum 20 points).
- `listening_points` stores Listening (maximum 10 points).
- `tov_points` stores Tone of voice (maximum 20 points).
- `word_choice_points` stores Choice of word (maximum 15 points).
- `script_points` stores Provide information / Script (maximum 10 points).
- `holding_points` stores Holding time (maximum 5 points).
- `client_record_points` stores Client Data Record (maximum 20 points).
- `confidence_points` stores Confidence (maximum 2 points).

2. Data Preservation
- New columns default to zero so existing reviews remain readable.
- Existing six-dimension reviews are mapped into the new rubric columns using their closest existing quality dimension. This preserves the meaning of earlier demo or manually entered reviews while enabling the new analysis.
- No existing columns or rows are deleted.

3. Security
- The existing row level security, grants, and shared-workspace policies remain in place.
- No authentication or new access path is introduced.

4. Important Notes
- The rubric maximum is 107 points and the dashboard normalizes it to a percentage for management reporting.
- The scoring criteria and partial-point values are represented in the application layer from the supplied workbook.
*/

ALTER TABLE public.call_quality_records
  ADD COLUMN IF NOT EXISTS closing_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (closing_points >= 0 AND closing_points <= 5),
  ADD COLUMN IF NOT EXISTS demand_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (demand_points >= 0 AND demand_points <= 20),
  ADD COLUMN IF NOT EXISTS listening_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (listening_points >= 0 AND listening_points <= 10),
  ADD COLUMN IF NOT EXISTS tov_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (tov_points >= 0 AND tov_points <= 20),
  ADD COLUMN IF NOT EXISTS word_choice_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (word_choice_points >= 0 AND word_choice_points <= 15),
  ADD COLUMN IF NOT EXISTS script_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (script_points >= 0 AND script_points <= 10),
  ADD COLUMN IF NOT EXISTS holding_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (holding_points >= 0 AND holding_points <= 5),
  ADD COLUMN IF NOT EXISTS client_record_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (client_record_points >= 0 AND client_record_points <= 20),
  ADD COLUMN IF NOT EXISTS confidence_points numeric(5,2) NOT NULL DEFAULT 0 CHECK (confidence_points >= 0 AND confidence_points <= 2);

UPDATE public.call_quality_records
SET
  closing_points = ROUND(closing_score * 5 / 100, 2),
  demand_points = ROUND(verification_score * 20 / 100, 2),
  listening_points = ROUND(communication_score * 10 / 100, 2),
  tov_points = ROUND(communication_score * 20 / 100, 2),
  word_choice_points = ROUND(communication_score * 15 / 100, 2),
  script_points = ROUND(resolution_score * 10 / 100, 2),
  holding_points = ROUND(resolution_score * 5 / 100, 2),
  client_record_points = ROUND(compliance_score * 20 / 100, 2),
  confidence_points = ROUND(resolution_score * 2 / 100, 2)
WHERE closing_points = 0
  AND demand_points = 0
  AND listening_points = 0
  AND tov_points = 0
  AND word_choice_points = 0
  AND script_points = 0
  AND holding_points = 0
  AND client_record_points = 0
  AND confidence_points = 0;