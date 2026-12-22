"""H20 checks supplied student-level edges; counts alone never imply edges."""
from .context import Context, Pair


def check_pair(ctx: Context, pair: Pair):
    graph = ctx.snapshot.registration_conflicts
    if pair.overlap and (pair.right.code in graph.get(pair.left.code, [])
                         or pair.left.code in graph.get(pair.right.code, [])):
        ctx.add("H20", "student_overlap", pair.sittings,
                historical=bool(ctx.snapshot.registration_source and ctx.snapshot.registration_source.historical))
