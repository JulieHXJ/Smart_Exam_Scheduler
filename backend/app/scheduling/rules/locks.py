"""Placement locks apply to manually managed sittings as well as generated ones."""
from .context import Context


def check_sitting(ctx: Context, sitting):
    event, slot = ctx.events[sitting.code], ctx.slots[sitting.slot_id]
    rule = event.sitting_rules.get(sitting.number)
    if not rule:
        return
    if rule.time and sitting.date != rule.time.date:
        ctx.add("FIXED_DATE", "date", [sitting], expected=rule.time.date.isoformat())
    if rule.time and rule.time.kind == "slot" and (
        sitting.slot_id != rule.time.slot_id or slot.start != rule.time.start or slot.end != rule.time.end
    ):
        ctx.add("FIXED_SLOT", "template", [sitting], slotId=rule.time.slot_id)
    if rule.manual_slot and (slot.start != rule.manual_slot.start or slot.end != rule.manual_slot.end):
        ctx.add("MANUAL_SLOT", "template_changed", [sitting])
    if rule.room and (sitting.room != rule.room or len(sitting.rooms) > 1):
        ctx.add("FIXED_ROOM", "room", [sitting], expected=rule.room)
