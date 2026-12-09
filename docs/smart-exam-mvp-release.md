# Smart Exam MVP release plan

- **Internal acceptance** 21 December 2026.
- **Submission** 1 January 2027, assumed from the latest request.
- **Staffing** Julie is the only backend owner and also handles the Planner changes coupled to data and validation. The teammate covering frontend part-time takes one bounded work package. The dates below are proposed.

## Release boundary

Schedule faculty-managed final written and digital exams, including approved shared examinations. Demonstrate one WS 2026/27 planning cycle, with early dates 19–22 January and regular dates 25 January–5 February. Import the reference data and either the confirmed active-registration workbook or a clearly identified representative dataset. Generate a proposal, review constraints and moves, and confirm a result. The public demo uses synthetic data. The connected app runs the workbook import in FastAPI and currently stores the Planner workspace in the browser.

Hard conflicts produce an ERROR and block confirmation. Advisory thresholds produce WARNING. INFO explains missing inputs and coverage limits. A confirmed proposal means the implemented checks passed on its inputs. University acceptance requires verification of the outstanding rules, dataset coverage and actual staff availability.

## Constraint coverage

| IDs | MVP behavior and acceptance |
| --- | --- |
| H01, H07, H09, H12 | Enforce allowed days/slots, actual interval overlap, combined capacity and all room reservations. Capacity checks need a usable count. |
| H02, H15, H16 | No overlap for compulsory exams in the same programme, no same-day regular compulsory exams of the same programme and semester, and a 30-minute interval between different exams of the same programme. Programme, semester and requirement must be populated. A compulsory curriculum entry is treated as regular unless its requirement marks it as a repeater. |
| H03, H18 | Check assigned examiners, including the additional examiner when listed as assigned, against overlap and configured availability. The administrator can clear an additional examiner if presence is not required. |
| H05 | Follow active mapping chains to a single shared exam. Check unresolved or conflicting mappings before replay. |
| H06, H10 | Written and digital exams can use up to three eligible rooms in one sitting. The planner tries the fewest feasible start times. New multi-sitting plans use the same day with at least 15 minutes between sittings, and combined capacity must cover all students. Administrators can restrict eligible rooms and edit assignments for either exam format. |
| H08, H11 | Separate normal rooms and labs. This assumes the imported digital-room flag distinguishes the room types available for this MVP. |
| H17 | Enforce Fixed date, Fixed slot and Fixed room. Preserve manual placements during regeneration. Show invalid placements and review changes before applying a new proposal. |
| H20 | A connected workbook import calculates exam-code pairs using student IDs on the backend, without returning names or IDs. Only overlapping scheduled pairs are errors. Shared exams are deduplicated. A counts-only CSV or older counts import has no clash coverage and displays INFO. Conflicts depend on consistent student identifiers and a complete active export. Checks are conservative for multi-sitting exams until students can be allocated to specific sittings. |
| H04, H19 | Confirm the absolute digital concurrency rule and the summer morning rule with Claudia. Document both as outstanding conditions before acceptance. |
| H13, H14 | Keep the 45 and 100 thresholds in the catalogue pending confirmation. The current generator prefers a single eligible room within a day before using two adjacent rooms. |
| S01, S02, S05, S07 | Preserve eligible placements from the previous proposal; use the configured slots and rank room options; show a warning for more than two distinct exams per programme per day. Previous-year full timetable matching and non-standard-slot scoring remain pending. |
| S03, S04, S06, S08 | Record as optimization goals for evaluation. Repeater metadata, semester-distance scoring and workload thresholds need agreement. |
| N01–N08 | Adjacency (N05) is enforced for the approved two-room option. N04 overlaps S02. Keep remaining preferences documented and outside the submission scope. |

The primary implementation uses the existing deterministic greedy Planner. Compare it with the previous baseline on identical inputs and discuss CP-SAT as a candidate for global optimization. Report measured results only. Test a blocked fixed slot, elective registration collision, a large exam using two adjacent rooms, and a configured 15-minute batch. Track unplaced sittings, rule violations, moves, room splits and runtime.

## Two-person allocation through submission

| Dates | Julie (backend and essential frontend integration) | Teammate (part-time frontend) | Exit criterion |
| --- | --- | --- | --- |
| 5–8 Dec | Review the rule catalogue, data dictionary and workbook preview; prepare synthetic or approved fixtures covering the critical cases. | Review the existing Planner screens and run the short click-through. Record UX blockers and update the static demo launch checks. | Scope and open decisions documented; fixture locked; public demo and connected startup paths known. |
| 9–12 Dec | Finish the connected import-to-plan flow, close rule/validator gaps on the chosen fixtures and handle any frontend work needed for the data contract. | Fix blocking layout, labels and workflow issues on Planner. Write a short user walkthrough while verifying the click-through. | One complete flow from import to confirmation. Freeze feature scope on 12 Dec. |
| 13–16 Dec | Run the same fixtures through the baseline and updated algorithm. Replay suitable historical data, document limitations and fix blockers. | Verify UI acceptance on the release branch. Capture reproduction steps and final screenshots for user documentation. | Test/simulation report and clean-install rehearsal recorded. |
| 17–21 Dec | Verify a clean connected build and deployment package. Finalize technical notes, data dictionary and evaluator evidence. | Smoke-test the public demo with synthetic data. Finalize the user walkthrough and rehearse the Planner demonstration. | Internal acceptance on 21 Dec. Tag the release candidate after the checks pass. |
| 22–23 Dec | Assemble the submission archive and inventory the ten deliverables; include reproducible install/test commands. | Review the archive, demo link and slide deck. | Submission package ready for review. |
| 24–28 Dec | Buffer for blockers and a clean re-run of the critical tests. | Buffer and one independent smoke check if fixes changed the UI. | No blocking defect in the chosen submission flow. |
| 29–30 Dec | Freeze the archive, verify download links and record the release revision. | Rehearse once and verify final user-facing material. | Final package ready before 31 Dec. |
| 31 Dec–1 Jan | Submit the verified package by 1 Jan and record confirmation. | Review links or help verify submission as available. | Submission receipt saved. |

If capacity tightens, the teammate's handoff is one verified Planner walkthrough and its documentation. Julie takes the technical integration and fixes that block submission. Advanced optimization and additional frontend polish remain outside the critical path.

## Submission checklist

1. Requirements and rule catalogue with outstanding decisions.
2. Data model and dictionary, including registration conflict pairs and placement locks.
3. Planner prototype and user walkthrough.
4. Validator and evidence of blocking hard conflicts.
5. Scheduling algorithm and comparison on the same input.
6. Working application with an import-to-confirmation flow.
7. Test and simulation report with fixture or historical data provenance.
8. Tagged release with deployment package or tested deployment.
9. Technical and user documentation.
10. Handover checklist, final presentation and demo script.
