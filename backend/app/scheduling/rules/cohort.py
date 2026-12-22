"""H15 same-day regular cohorts and H16 programme gap."""
from .context import Context, Pair, programs


def check_pair(ctx: Context, pair: Pair):
    shared = sorted(programs(pair.event) & programs(pair.other))
    if shared and pair.gap < 30:
        ctx.add("H16", "programme_gap", pair.sittings, programs=shared, minimum=30, actual=pair.gap)
    if any(not a.repeater and not b.repeater and a.semester.strip()
           and a.semester.strip() == b.semester.strip() for a, b in pair.matching_compulsory):
        ctx.add("H15", "cohort_day", pair.sittings)
