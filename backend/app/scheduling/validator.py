"""Pure orchestration of independent rule modules over a proposal snapshot."""
from itertools import combinations

from .models import ProposalSnapshot, ValidationResult
from .rules import advisories, availability, capacity, cohort, locks, references, registration
from .rules.context import Context, Pair


def validate_snapshot(snapshot: ProposalSnapshot) -> ValidationResult:
    ctx = Context(snapshot)
    references.check_definitions(ctx)
    for sitting in snapshot.sittings:
        if not references.check_sitting(ctx, sitting):
            continue
        ctx.usable.append(sitting)
        ctx.groups.setdefault(sitting.code, []).append(sitting)
        locks.check_sitting(ctx, sitting)
        capacity.check_sitting(ctx, sitting)
        availability.check_sitting(ctx, sitting)
    for event in snapshot.events:
        references.check_complete(ctx, event)
        capacity.check_event(ctx, event)
    for left, right in combinations(ctx.usable, 2):
        pair = Pair(ctx, left, right)
        capacity.check_pair(ctx, pair)
        if not pair.same_day:
            continue
        availability.check_pair(ctx, pair)
        if not pair.same_exam:
            cohort.check_pair(ctx, pair)
            registration.check_pair(ctx, pair)
    advisories.check(ctx)
    return ValidationResult(valid=not any(i.severity == "error" for i in ctx.issues), issues=ctx.issues)
