"""Enabled dates, blocks, room/examiner overlap and compulsory overlap."""
from .context import Context, Pair, examiners


def check_sitting(ctx: Context, sitting):
    event = ctx.events[sitting.code]
    constraints = ctx.snapshot.constraints
    if not (any(p.start <= sitting.date <= p.end for p in constraints.periods)
            and (sitting.date.weekday() + 1) % 7 in constraints.weekdays):
        ctx.add("EXAM_DATE", "disabled", [sitting], date=sitting.date.isoformat())
    for block in constraints.blocks:
        if block.date != sitting.date or (block.slot_id and block.slot_id != sitting.slot_id):
            continue
        if (block.kind == "date" or (block.kind == "room" and block.target in sitting.rooms)
                or (block.kind == "examiner" and block.target.strip().lower() in examiners(event))):
            ctx.add("H03" if block.kind == "examiner" else "UNAVAILABLE", block.kind,
                    [sitting], blockId=block.id, target=block.target)


def check_pair(ctx: Context, pair: Pair):
    if not pair.overlap:
        return
    shared_rooms = sorted(set(pair.left.rooms) & set(pair.right.rooms))
    if shared_rooms:
        ctx.add("H07", "room_overlap", pair.sittings, rooms=shared_rooms)
    shared_examiners = sorted(examiners(pair.event) & examiners(pair.other))
    if shared_examiners:
        ctx.add("H03", "examiner_overlap", pair.sittings, examiners=shared_examiners)
    if not pair.same_exam and pair.matching_compulsory:
        ctx.add("H02", "compulsory_overlap", pair.sittings)
