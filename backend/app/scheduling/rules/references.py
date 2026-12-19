"""Domain references, active sitting identities and whole-proposal completeness."""
from .context import Context


def check_definitions(ctx: Context):
    for block in ctx.snapshot.constraints.blocks:
        if block.slot_id and block.slot_id not in ctx.slots:
            ctx.add("UNKNOWN_REFERENCE", "block_slot", blockId=block.id, slotId=block.slot_id)
        if block.kind == "room" and block.target not in ctx.rooms:
            ctx.add("UNKNOWN_REFERENCE", "block_room", blockId=block.id, room=block.target)
    for source, targets in ctx.snapshot.registration_conflicts.items():
        for code in sorted({source, *targets} - ctx.events.keys()):
            ctx.add("UNKNOWN_REFERENCE", "registration_event", eventCode=code, sourceCode=source)
    for event in ctx.snapshot.events:
        allowed = event.allowed_rooms if event.allowed_rooms is not None else event.lab_rooms
        for room in sorted(set(allowed or []) - ctx.rooms.keys()):
            ctx.add("UNKNOWN_REFERENCE", "allowed_room", eventCode=event.code, room=room)
        for number, rule in event.sitting_rules.items():
            if number > event.sittings:
                ctx.add("INVALID_SITTING", "rule_number", eventCode=event.code, number=number)
            if rule.room and rule.room not in ctx.rooms:
                ctx.add("UNKNOWN_REFERENCE", "fixed_room", eventCode=event.code, room=rule.room)
            if rule.time and rule.time.kind == "slot" and rule.time.slot_id not in ctx.slots:
                ctx.add("UNKNOWN_REFERENCE", "fixed_slot", eventCode=event.code, slotId=rule.time.slot_id)


def check_sitting(ctx: Context, sitting) -> bool:
    event, slot = ctx.events.get(sitting.code), ctx.slots.get(sitting.slot_id)
    invalid = False
    if event is None:
        ctx.add("UNKNOWN_REFERENCE", "exam", [sitting], eventCode=sitting.code)
        invalid = True
    if slot is None:
        ctx.add("UNKNOWN_REFERENCE", "slot", [sitting], slotId=sitting.slot_id)
        invalid = True
    unknown = sorted(set(sitting.rooms) - ctx.rooms.keys())
    if unknown:
        ctx.add("UNKNOWN_REFERENCE", "room", [sitting], rooms=unknown)
        invalid = True
    if not sitting.room or len(set(sitting.rooms)) != len(sitting.rooms):
        ctx.add("INVALID_SITTING", "distinct_rooms", [sitting])
        invalid = True
    if event and event.excluded:
        ctx.add("EXCLUDED_EXAM", "scheduled", [sitting])
        invalid = True
    if event and sitting.number > event.sittings:
        ctx.add("INVALID_SITTING", "number", [sitting], expected=event.sittings)
        invalid = True
    return not invalid


def check_complete(ctx: Context, event):
    if event.excluded:
        return
    placed = {s.number for s in ctx.groups.get(event.code, [])}
    for number in range(1, event.sittings + 1):
        if number not in placed:
            ctx.add("UNSCHEDULED_SITTING", "missing", eventCode=event.code, number=number)
