"""Room suitability, seats, duration, existing batch spacing; no batch generation."""
from .context import Context, Pair, adjacent_rooms, batched, minutes


def check_sitting(ctx: Context, sitting):
    event, slot = ctx.events[sitting.code], ctx.slots[sitting.slot_id]
    rooms = [ctx.rooms[r] for r in sitting.rooms]
    if not batched(event):
        if len(rooms) > 2:
            ctx.add("ROOM_COUNT", "written", [sitting], maximum=2)
        if len(rooms) == 2 and not adjacent_rooms(*sitting.rooms):
            ctx.add("ROOM_ADJACENCY", "same_floor", [sitting], rooms=sitting.rooms)
    if event.duration == 0:
        ctx.add("DURATION", "missing", [sitting])
    if minutes(slot.end) - minutes(slot.start) < event.duration:
        ctx.add("SLOT_DURATION", "too_short", [sitting], duration=event.duration)
    allowed = event.allowed_rooms if event.allowed_rooms is not None else event.lab_rooms
    if batched(event) and allowed is not None and any(r not in allowed for r in sitting.rooms):
        ctx.add("ALLOWED_ROOM", "room", [sitting], allowedRooms=allowed)
    if not batched(event) and event.students is not None:
        required = event.students // event.sittings + int(sitting.number <= event.students % event.sittings)
        if ctx.capacity(sitting) < required:
            ctx.add("CAPACITY", "sitting", [sitting], required=required, available=ctx.capacity(sitting))
    if any(room.digital != event.digital for room in rooms):
        ctx.add("H11" if event.digital else "H08", "room_type", [sitting], rooms=sitting.rooms)


def check_event(ctx: Context, event):
    if event.excluded:
        return
    scheduled = ctx.groups.get(event.code, [])
    if batched(event) and event.students is not None and len(scheduled) == event.sittings:
        available = sum(ctx.capacity(s) for s in scheduled)
        if available < event.students:
            ctx.add("CAPACITY", "exam_total", scheduled, required=event.students, available=available)


def check_pair(ctx: Context, pair: Pair):
    if not pair.same_exam:
        return
    code = "H10" if pair.event.digital else "H06"
    if not pair.same_day:
        ctx.add(code, "same_day", pair.sittings)
        return
    earlier, later = sorted(pair.sittings, key=lambda s: s.number)
    actual = minutes(ctx.slots[later.slot_id].start) - minutes(ctx.slots[earlier.slot_id].start)
    expected = (later.number - earlier.number) * (pair.event.duration + 15)
    invalid = actual < expected if batched(pair.event) else actual != expected
    if invalid:
        ctx.add(code, "sitting_gap", pair.sittings, minimum=batched(pair.event), expected=expected, actual=actual)
