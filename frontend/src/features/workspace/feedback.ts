import { ApiError } from '@/lib/api';
import type { Issue, Notice } from './api';
const failures: Record<string, string> = {
  STALE_CYCLE: 'Planning inputs changed. Reload before continuing.', STALE_REFERENCE: 'Reference data changed. Reload before continuing.',
  STALE_PROPOSAL: 'This proposal was edited elsewhere. Reload before continuing.', BASELINE_CHANGED: 'Another schedule was confirmed. Reload and regenerate.',
  SOURCE_LOCKED_EVENT_MISSING_REFERENCE: 'A locked exam was removed from Reference Data. Restore it or review the source locks.',
  GENERATION_LIMIT_EXCEEDED: 'Generation reached its search limit. Review the inputs and try again.',
  GENERATION_INPUT_REVIEW_REQUIRED: 'Resolve the input review items before confirming.', VALIDATION_FAILED: 'Resolve the scheduling conflicts before confirming.',
  DATABASE_UNAVAILABLE: 'The database is temporarily unavailable. Retry loading the workspace.', DATABASE_NOT_CONFIGURED: 'The planning database is not configured.',
  MIGRATIONS_REQUIRED: 'The planning database needs its migrations applied.', EMPTY_PROPOSAL: 'An empty schedule cannot be confirmed.',
  BROWSER_IMPORT_REQUIRES_EMPTY_STORE: 'The server already contains data. Download the browser backup and merge it manually.',
  NON_CANONICAL_EVENT: 'A historical proposal uses an old shared-exam identity. Copy the inputs without historical drafts and generate a new schedule.',
  DUPLICATE_BROWSER_CYCLE: 'The browser backup contains duplicate planning cycles. Download it and resolve the duplicates before copying.',
  BUSY: 'Wait for the current request to finish.', RELOAD_REQUIRED: 'Reload the workspace before making more changes.',
};
export function failureText(error: unknown) {
  if (error instanceof ApiError) return failures[error.code || ''] || (error.status === 401 ? 'Your session expired. Sign in again.' : error.status === 403 ? 'Only administrators can change planning data.' : error.status === 422 ? 'Check the input fields. The server rejected this request.' : `The request failed (${error.code || error.status}). Retry loading the workspace.`);
  return error instanceof Error ? error.message : 'The request could not be completed.';
}
const ruleLabels: Record<string, string> = {
  H02: 'Compulsory exams overlap.', H03: 'Examiner conflict or unavailability.', H06: 'Review the written sitting sequence.', H07: 'A room is already occupied.', H08: 'A written exam needs a standard room.',
  H10: 'Review the digital sitting sequence.', H11: 'A digital exam needs a computer lab.', H15: 'Compulsory exams of the same cohort share a day.', H16: 'Programme exams need a 30-minute gap.', H20: 'A student is registered for overlapping exams.',
  S05: 'The daily programme target is exceeded.', UNKNOWN_REFERENCE: 'A referenced exam, room or slot is missing.', INVALID_SITTING: 'Review the sitting number or rooms.', EXCLUDED_EXAM: 'An excluded exam has a placement.', UNSCHEDULED_SITTING: 'An included sitting is not placed.',
  FIXED_DATE: 'This exam has a fixed date.', FIXED_SLOT: 'The fixed slot no longer matches the configured slot.', FIXED_ROOM: 'This exam requires its fixed room.', MANUAL_SLOT: 'The slot for this manually managed sitting has changed.',
  ROOM_COUNT: 'Too many rooms are assigned.', ROOM_ADJACENCY: 'Split rooms must be adjacent on the same floor.', EXAM_DATE: 'Date is outside the enabled examination days.', DURATION: 'Enter the exam duration.', SLOT_DURATION: 'The exam is longer than the selected slot.', ALLOWED_ROOM: 'Choose only the rooms allowed for this exam.', CAPACITY: 'Assigned rooms do not have enough seats.', UNAVAILABLE: 'A date, room or examiner is unavailable.',
  MISSING_EXAM_NUMBER: 'Complete the missing exam number in Reference Data.', UNMATCHED_REGISTRATION: 'Match this registration in Reference Data or explicitly ignore it.', ORPHANED_PREVIOUS_EVENT: 'An exam from the source proposal is no longer in Reference Data.',
};
export const pendingLabels: Record<string, string> = { DURATION_MISSING: 'Duration missing', NO_ELIGIBLE_LABS: 'No eligible digital labs.', NO_ELIGIBLE_ROOMS: 'No eligible rooms for a written exam.', NO_FITTING_SLOT: 'No time slot is long enough for this exam.', INSUFFICIENT_SEATS: 'Too few seats across the available slots.', MANUAL_PLACEMENT_REQUIRED: 'Place this manually managed sitting.', CONSTRAINT_CONFLICT: 'No valid placement found. Check availability, conflicts and locks.' };
const detailLabels: Record<string, string> = {
  date: 'Date', program: 'Programme', examiner: 'Examiner', examiners: 'Examiner', rooms: 'Rooms', room: 'Room',
  eventCode: 'Exam code', code: 'Exam code', canonicalCode: 'Shared exam number', students: 'Students',
  title: 'Exam title', spo: 'SPO', required: 'Required seats', available: 'Available seats', count: 'Exams',
  expected: 'Expected', actual: 'Actual', duration: 'Duration (minutes)', allowedRooms: 'Allowed rooms', slotId: 'Time slot',
};
export function issueText(issue: Issue | Notice, t: (text: string) => string) {
  const details = Object.entries(issue.params).flatMap(([key,value]) => detailLabels[key] && typeof value !== 'boolean'
    ? [`${t(detailLabels[key])}: ${Array.isArray(value) ? value.join(', ') : value}`] : []);
  return [issue.code, t(ruleLabels[issue.code] || 'Review this scheduling issue.'), ...details].join(' · ');
}
