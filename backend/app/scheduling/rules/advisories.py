"""Actionable soft checks only; no passed-check or generic information noise."""
from .context import Context, programs


def check(ctx: Context):
    days = {}
    for sitting in ctx.snapshot.sittings:
        event = ctx.events.get(sitting.code)
        if event is None or event.excluded:
            continue
        for program in sorted(programs(event)):
            days.setdefault((sitting.date, program), set()).add(event.code)
    target = ctx.snapshot.constraints.daily_programme_target
    for (date, program), codes in sorted(days.items()):
        if len(codes) > target:
            affected = [s for s in ctx.snapshot.sittings if s.date == date and s.code in codes]
            ctx.add("S05", "daily_programme_target", affected, severity="warning",
                    date=date.isoformat(), program=program, eventCodes=sorted(codes), actual=len(codes), target=target)
