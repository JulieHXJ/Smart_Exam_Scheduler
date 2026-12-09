# Smart Exam Scheduler delivery plan

- **Deadline** 21 December 2026
- **Scope basis** Claudia's 2 December feedback and the planning workspace on `feat/planning-workspace`
- **Ownership** Julie handles backend work and the frontend changes needed for integration. One teammate provides part-time frontend support.

## Requirements and acceptance criteria

| Priority | Rule | Acceptance check |
| --- | --- | --- |
| Required | Each sitting has a Flexible, Fixed date or Fixed slot time constraint. Fixed room is independent. | A fixed date allows another slot that day. A fixed slot keeps its date and configured start/end. A fixed room keeps the selected room. The Planner displays active locks. If a lock cannot be met, the sitting remains unresolved or visibly conflicted. |
| Required | A sitting uses one room where possible, or two adjacent rooms in the same slot. | A single eligible room is preferred on the same day. Otherwise `M1.01 + M1.02` can hold one sitting when both rooms are free and have sufficient combined examination seats. `M1.01 + M3.01` is invalid. Both rooms are checked for bookings, reservations and digital eligibility. |
| Required | Offer alternatives when a placement conflicts or is missing. | Show a valid room or slot on the requested date when available and a later eligible date when possible. Enforce all locks and show a clear empty state if no candidate is available. The next eligible date can be after a weekend or blocked day. |
| Required | Review changes before applying a regenerated schedule. | The preview lists old/new time and rooms, including changes to other exams. Cancel leaves the existing draft intact. Applying creates a new draft and marks changed sittings in the Planner. |
| Required | Reserve rooms for external exams and events. | A reservation blocks one slot or the full day for the chosen room. The Planner shows the reservation and its optional reason. A pair containing a reserved room is invalid during the reservation. |
| Required | Allow manual handling of exceptions. | A manually managed sitting keeps its placement across generation. An unplaced manual sitting stays pending. Manual placements still consume room and examiner availability and remain subject to conflict checks. |
| Stretch | Multi-exam conflict repair and optimization. | Document the trade-offs of search-based repair or a solver. Any implementation is outside the release scope. |

**Data scope** The MVP schedules faculty-managed final exams, their sittings, rooms, time slots, examiner assignments and registrations or estimates. Use representative fixtures when source semantics are unclear. Only map exams to a shared sitting when the relationship is verified. Record unmatched identifiers and uncertain exam formats for review.

**Hard constraints** Placement locks, enabled dates and slots, duration fit, room capacity and suitability, room/examiner availability, room and examiner overlaps, non-overlapping sittings for the same exam, and adjacency for a two-room sitting. Treat student-level overlap as a rule to validate only once the registration data provides reliable cross-exam identifiers. Document that the current Planner uses counts, so it cannot make a student-clash guarantee.

**Soft order** Preserve eligible prior placements, place constrained sittings first, then larger sittings first. For a new placement, consider earlier eligible dates, then the single-room option before splitting on that date, with historical room preference and capacity as ranking inputs. This is a deterministic greedy baseline with bounded direct suggestions. A direct suggestion does not relocate other exams. Regeneration can move flexible exams and always offers a review before creating a new draft from an existing proposal.

**Open questions** Confirm the room-number heuristic with Claudia for numbering gaps or unusual rooms, verify which second examiners must be present, and confirm registration status and identifier semantics and the authoritative historical export. Confirm whether two-room sittings require per-room candidate allocation, additional proctors or another room-specific rule. Until then, the prototype checks aggregate capacity and records both room codes.

## Data dictionary additions

| Record | Field | Meaning |
| --- | --- | --- |
| Exam event | `sittingRules[number].time` | Optional date lock or date + slot ID + start/end snapshot. Editing the slot template can invalidate a fixed slot. |
| Exam event | `sittingRules[number].room` | Optional fixed room code. The MVP treats this as exactly one room. |
| Exam event | `sittingRules[number].manual`, `manualSlot` | Preserve manual placement during regeneration and detect edits to its configured time slot. |
| Sitting | `room`, `secondRoom` | One or two rooms for one sitting. `secondRoom` is optional so existing stored schedules remain readable. |
| Cycle constraint | Room block `date`, `slotId`, `target`, `reason` | Reservation date, optional slot, room code and optional label. An empty slot blocks the entire date. |

## Delivery schedule

See [Smart Exam MVP release plan](smart-exam-mvp-release.md) for rule coverage, the two-person allocation, and the 1 January submission checklist.

For the release demonstration, show a fixed-slot exam, an adjacent-room split, an external reservation that blocks one of the rooms, a conflict suggestion, and a regenerated draft with visible changes. Keep the GitHub Pages build clearly described as a static demo. Verify the connected backend separately before calling the release a shared application.

## Verification for this increment

- Frontend lint and the GitHub Pages demo build passed locally.
- Synthetic scheduling scenarios passed for large-room preference, adjacent-room capacity, date/slot/room locks, changes to slot definitions, manual placement, reservations, direct alternatives and displacement reporting.
- A Chromium walkthrough verified marking a fixed slot, reserving one room in a split, previewing the proposed same-day slot change, cancelling, applying, seeing the highlight and confirming the new proposal.
- Historical replay, connected deployment and school acceptance remain release milestones.
