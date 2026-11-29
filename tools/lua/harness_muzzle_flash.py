"""Exercise muzzle flash bursts, muzzle geometry, and fire listeners in `wfws_trail.lua`.

    python tools/lua/harness_muzzle_flash.py  # exits 1 on a failure
"""
import math
import os
import sys

from lupa import LuaRuntime

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
TRAIL = os.path.join(ROOT, "spec", "lua_sdk", "wfws_sdk", "lib", "wfws_trail.lua")

CHECKS = []


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok), detail))
    print(("ok    " if ok else "FAIL  ") + name + ("" if ok else "  (" + str(detail) + ")"))


lua = LuaRuntime(unpack_returned_tuples=True)

# Loading the module must not touch `wa`: component files return data only.
lua.execute("TRAILMOD = assert(loadfile(%r))()" % TRAIL.replace("\\", "/"))
trail = lua.globals().TRAILMOD
check("the module loads without wa", lua.eval("type(TRAILMOD)") == "table")

WORLD = {"frame": 0, "space": False}
RNG = {"state": 12345}
MSG_HOOKS = {}
DRAW_HOOKS = []
BRUSHES = []
BOXES = []
WORMS = []


def next_random(lo=None, hi=None):
    RNG["state"] = (RNG["state"] * 1664525 + 1013904223) & 0xFFFFFFFF
    value = RNG["state"]
    if lo is not None and hi is not None:
        return int(lo) + value % (int(hi) - int(lo) + 1)
    return value


def make_brush(spec):
    class Brush:
        pass

    brush = Brush()
    brush.spec = dict(spec)

    def boxes(self, buf, count):
        values = [buf[i] for i in range(1, count * 7 + 1)]
        BOXES.append({"count": count, "values": values, "brush": brush})

    brush.boxes = boxes
    BRUSHES.append(brush)
    return brush


def register_worm_msg(fn, opts=None):
    if opts and opts.msgs:
        for _, m in opts.msgs.items():
            MSG_HOOKS.setdefault(int(m), []).append(fn)
    else:
        MSG_HOOKS.setdefault(0, []).append(fn)


wa = lua.table()
wa.log = lambda *_: None
wa.msg = lua.table()
wa.msg.FRAME_FINISH = 40
wa.msg.FIRE_WEAPON = 38
wa.msg.WEAPON_RELEASED = 39
wa.depth = lua.table()
wa.depth.BEHIND = 0x0
wa.depth.EFFECTS = 0x10000
wa.depth.FRONT = 0x20000
wa.world = lua.table()
wa.world.frame = lambda: WORLD["frame"]
wa.world.keys = lambda: lua.table(space=WORLD["space"])
wa.worms = lua.table()
wa.worms.all = lambda: lua.table(*WORMS)
wa.random = next_random
wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.math.atan = lambda y, x: math.atan2(y, x)
wa.draw = lua.table()
wa.draw.fraction = lambda: 0.0
wa.draw.brush = make_brush
wa.on = lua.table()
wa.on.worm_message = register_worm_msg
wa.on.draw = lambda fn: DRAW_HOOKS.append(fn)
lua.globals()["wa"] = wa


def fire_msg(msg_id, worm=None):
    for fn in MSG_HOOKS.get(msg_id, []):
        fn(worm)


def make_worm(wid=17, x=100.0, y=200.0, aim=0.5, facing=1, turn=True, hp=100, weapon="mod.gun"):
    return lua.table(id=wid, x=x, y=y, aim=aim, facing=facing, turn=turn, hp=hp, weapon=weapon)


def reset():
    trail.reset()
    WORLD["frame"] = 0
    WORLD["space"] = False
    RNG["state"] = 12345
    del BRUSHES[:]
    del BOXES[:]
    del WORMS[:]


# 1. Muzzle geometry across both facings and aim values
reset()
w_right = make_worm(x=100, y=200, aim=0.5, facing=1)
mx, my, deg, face = trail.muzzle(w_right, 20, 4, -2)
check("right horizontal muzzle X", abs(mx - 120.0) < 1e-4, mx)
check("right horizontal muzzle Y (+side is above barrel + lift)", abs(my - (200.0 - 4.0 - 2.0)) < 1e-4, my)
check("right horizontal muzzle deg == 0", abs(deg - 0.0) < 1e-4, deg)
check("right facing == 1", face == 1, face)

w_left = make_worm(x=100, y=200, aim=0.5, facing=-1)
mx, my, deg, face = trail.muzzle(w_left, 20, 4, -2)
check("left horizontal muzzle X", abs(mx - 80.0) < 1e-4, mx)
check("left horizontal muzzle Y (+side stays above barrel)", abs(my - (200.0 - 4.0 - 2.0)) < 1e-4, my)
check("left horizontal muzzle deg == 180", abs(abs(deg) - 180.0) < 1e-4, deg)
check("left facing == -1", face == -1, face)

w_up = make_worm(x=100, y=200, aim=1.0, facing=1)
mx, my, deg, _ = trail.muzzle(w_up, 20, 4, 0)
check("straight up muzzle X", abs(mx - (100.0 - 4.0)) < 1e-4, mx)
check("straight up muzzle Y", abs(my - 180.0) < 1e-4, my)
check("straight up deg == -90", abs(deg + 90.0) < 1e-4, deg)

w_down = make_worm(x=100, y=200, aim=0.0, facing=1)
mx, my, deg, _ = trail.muzzle(w_down, 20, 4, 0)
check("straight down muzzle X", abs(mx - 104.0) < 1e-4, mx)
check("straight down muzzle Y", abs(my - 220.0) < 1e-4, my)
check("straight down deg == +90", abs(deg - 90.0) < 1e-4, deg)

# aim_clamp limits extreme up/down aim
_, _, deg_clamped, _ = trail.muzzle(w_up, 20, 0, 0, lua.table(up=45, down=45))
check("aim_clamp caps up to -45 deg", abs(deg_clamped + 45.0) < 1e-3, deg_clamped)

# 2. M.burst spawns exact count, shoots outward, overwrites oldest on overflow
reset()
pool = trail.create(lua.table(
    sheet="wf-lib/wfws/sprites/beam_orb.png",
    cell_w=32, cell_h=32, frames=1,
    max_particles=16, speed=200, life=6, life_jitter=0,
    spread=0, jitter=0, drag=1.0, gravity=0.0,
    rotate="direction", spin_min=0, spin_max=0,
))
WORLD["frame"] = 1
spawned = trail.burst(pool, 10, 50, 60, 0, 1)
check("M.burst spawns requested count", spawned == 10 and pool["n"] == 10, (spawned, pool["n"]))
check("M.burst particles move along +X at age 0", pool["pvx"][1] > 1.0 and abs(pool["pvy"][1]) < 1e-5, (pool["pvx"][1], pool["pvy"][1]))
check("M.burst particles stay at age 0 before next frame", pool["page"][1] == 0, pool["page"][1])

# Overflow cap (16)
spawned2 = trail.burst(pool, 10, 50, 60, 180, -1)
check("M.burst overflow caps pool.n at max_particles", spawned2 == 10 and pool["n"] == 16, (spawned2, pool["n"]))
check("M.burst ring cursor advances", pool["cursor"] == 4, pool["cursor"])

# Same-frame FRAME_FINISH does not double-step burst particles
fire_msg(int(wa.msg.FRAME_FINISH))
check("same frame FRAME_FINISH does not advance newly burst particles", pool["page"][16] == 0, pool["page"][16])
WORLD["frame"] = 2
fire_msg(int(wa.msg.FRAME_FINISH))
check("next frame advances particles by 1", pool["page"][16] == 1, pool["page"][16])
DRAW_HOOKS[0]()
check("draw emits boxes for live burst particles", len(BOXES) == 1 and BOXES[0]["count"] == 16, len(BOXES))

# 3. M.on_fire filters by weapon, dedupes within frame, ignores non-turn/dead worms
reset()
pool = trail.create(lua.table(
    sheet="wf-lib/wfws/sprites/beam_orb.png",
    cell_w=32, cell_h=32, frames=1, max_particles=32, speed=150, life=10, life_jitter=0,
))
handle = trail.on_fire(pool, lua.table(
    weapon="mod.gun", msg="fire", count=7, forward=16, side=2, lift=0, spread=20,
))
WORLD["frame"] = 10
w_other = make_worm(wid=18, weapon="mod.other", turn=True)
w_not_turn = make_worm(wid=19, weapon="mod.gun", turn=False)
w_dead = make_worm(wid=20, weapon="mod.gun", turn=True, hp=0)
fire_msg(int(wa.msg.FIRE_WEAPON), w_other)
fire_msg(int(wa.msg.FIRE_WEAPON), w_not_turn)
fire_msg(int(wa.msg.FIRE_WEAPON), w_dead)
check("non-matching / non-turn / dead worms do not burst", pool["n"] == 0, pool["n"])

w_ok = make_worm(wid=17, x=100, y=100, aim=0.5, facing=1, weapon="mod.gun", turn=True)
fire_msg(int(wa.msg.FIRE_WEAPON), w_ok)
fire_msg(int(wa.msg.FIRE_WEAPON), w_ok)  # same frame duplicate ignored
check("FIRE_WEAPON spawns once per frame", pool["n"] == 7, pool["n"])

# Release listener
rel_calls = []
wrap_fn = lua.eval("function(py) return function(mx, my, deg, w, f) py(mx, my, deg, w, f) end end")
trail.on_fire(wrap_fn(lambda mx, my, deg, w, f: rel_calls.append((mx, my, deg, w.id, f))), lua.table(
    weapon="mod.launcher", msg="release", forward=20, side=0, lift=-4, angle_offset=-90,
))
w_rel = make_worm(wid=21, x=50, y=80, aim=0.5, facing=-1, weapon="mod.launcher", turn=True)
WORLD["frame"] = 11
fire_msg(int(wa.msg.FIRE_WEAPON), w_rel)
check("release listener ignores FIRE_WEAPON", len(rel_calls) == 0, len(rel_calls))
fire_msg(int(wa.msg.WEAPON_RELEASED), w_rel)
check("release listener fires callback on WEAPON_RELEASED with mirrored angle_offset", len(rel_calls) == 1 and abs(rel_calls[0][0] - 30.0) < 1e-4 and abs(rel_calls[0][1] - 76.0) < 1e-4 and abs(rel_calls[0][2] - 270.0) < 1e-4, rel_calls)

# off_fire removes listener
check("off_fire returns true", trail.off_fire(handle) is True)
WORLD["frame"] = 12
fire_msg(int(wa.msg.FIRE_WEAPON), w_ok)
check("removed listener no longer spawns", pool["n"] == 7, pool["n"])

# reset clears pools and listeners
trail.reset()
WORLD["frame"] = 13
fire_msg(int(wa.msg.WEAPON_RELEASED), w_rel)
check("M.reset clears pools and listeners", len(rel_calls) == 1, len(rel_calls))

# 4. Native repeat-fire bursts (uzi/minigun/handgun/flame_thrower without on_fire):
# Poll `worm.shots_fired` vs `shots_to_fire` on FRAME_FINISH, deduping bullet 1 with FIRE_WEAPON.
reset()
WORMS.clear()
uzi_calls = []
wrap_fire_cb = lua.eval("function(py) return function(mx, my, deg, w, f) py(mx, my, deg, w.shots_fired or 0, w.shots_to_fire or 0) end end")
trail.on_fire(wrap_fire_cb(lambda mx, my, deg, sf, stf: uzi_calls.append((sf, stf))), lua.table(
    weapon="mod.uzi", msg="fire", forward=20, side=0, lift=0,
))
w_uzi = make_worm(wid=30, x=100, y=100, aim=0.5, facing=1, weapon="mod.uzi", turn=True)
w_uzi["shots_fired"] = 0
w_uzi["shots_to_fire"] = 10
WORMS.append(w_uzi)

WORLD["frame"] = 20
fire_msg(int(wa.msg.FIRE_WEAPON), w_uzi)
w_uzi["shots_fired"] = 1
fire_msg(int(wa.msg.FRAME_FINISH))  # bullet 1 incremented same frame -> deduped, still 1 call total
for bullet in range(2, 11):
    WORLD["frame"] += 2
    w_uzi["shots_fired"] = bullet
    fire_msg(int(wa.msg.FRAME_FINISH))
    WORLD["frame"] += 1
    fire_msg(int(wa.msg.FRAME_FINISH))
check(
    "native Uzi burst (shots_to_fire=10) triggers once per bullet without duplicating bullet 1",
    len(uzi_calls) == 10 and [c[0] for c in uzi_calls] == [0, 2, 3, 4, 5, 6, 7, 8, 9, 10],
    uzi_calls,
)

# Delayed bullet 1 + slow intervals (handgun 25-tick spacing) + consecutive turn reset
uzi_calls.clear()
w_uzi["shots_fired"] = 0
w_uzi["shots_to_fire"] = 6
WORLD["frame"] = 100
fire_msg(int(wa.msg.FIRE_WEAPON), w_uzi)
WORLD["frame"] = 103
w_uzi["shots_fired"] = 1  # bullet 1 arrives 3 frames after FIRE_WEAPON -> still deduped
fire_msg(int(wa.msg.FRAME_FINISH))
for bullet in range(2, 7):
    WORLD["frame"] += 25
    w_uzi["shots_fired"] = bullet
    fire_msg(int(wa.msg.FRAME_FINISH))
check(
    "delayed bullet 1 + slow 25-tick handgun burst + consecutive turn resets burst cleanly",
    len(uzi_calls) == 6 and [c[0] for c in uzi_calls] == [0, 2, 3, 4, 5, 6],
    uzi_calls,
)

# Sustained beam fade sets shots_fired = 1 while shots_to_fire = 1 (without FIRE_WEAPON): must NOT spuriously trigger
beam_calls = []
trail.on_fire(wrap_fire_cb(lambda mx, my, deg, sf, stf: beam_calls.append(sf)), lua.table(
    weapon="mod.beam", msg="fire", forward=20, side=0, lift=0,
))
w_uzi["weapon"] = "mod.beam"
w_uzi["shots_fired"] = 0
w_uzi["shots_to_fire"] = 1
WORLD["frame"] = 300
fire_msg(int(wa.msg.FRAME_FINISH))
WORLD["frame"] = 301
w_uzi["shots_fired"] = 1
fire_msg(int(wa.msg.FRAME_FINISH))
check(
    "single-shot shots_to_fire=1 increment (beam release guard) does not spuriously trigger",
    len(beam_calls) == 0,
    beam_calls,
)

# 2-shot shotgun (two discrete FIRE_WEAPON presses with shots_to_fire=1) triggers twice
shotgun_calls = []
trail.on_fire(wrap_fire_cb(lambda mx, my, deg, sf, stf: shotgun_calls.append(WORLD["frame"])), lua.table(
    weapon="mod.shotgun", msg="fire", forward=20,
))
w_uzi["weapon"] = "mod.shotgun"
w_uzi["shots_fired"] = 0
w_uzi["shots_to_fire"] = 1
WORLD["frame"] = 350
fire_msg(int(wa.msg.FIRE_WEAPON), w_uzi)
WORLD["frame"] = 375
fire_msg(int(wa.msg.FIRE_WEAPON), w_uzi)
check("2-shot shotgun fires twice across separate FIRE_WEAPON messages", shotgun_calls == [350, 375], shotgun_calls)

# repeat_burst=False opts out of repeat-fire polling
no_repeat_calls = []
trail.on_fire(wrap_fire_cb(lambda mx, my, deg, sf, stf: no_repeat_calls.append(sf)), lua.table(
    weapon="mod.single_only", msg="fire", repeat_burst=False, forward=20,
))
w_uzi["weapon"] = "mod.single_only"
w_uzi["shots_fired"] = 0
w_uzi["shots_to_fire"] = 5
WORLD["frame"] = 400
fire_msg(int(wa.msg.FIRE_WEAPON), w_uzi)
for bullet in range(1, 6):
    WORLD["frame"] += 2
    w_uzi["shots_fired"] = bullet
    fire_msg(int(wa.msg.FRAME_FINISH))
check("repeat_burst=False fires only once on FIRE_WEAPON", no_repeat_calls == [0], no_repeat_calls)

failed = [c for c in CHECKS if not c[1]]
print(f"\n{len(CHECKS) - len(failed)}/{len(CHECKS)} passed")
sys.exit(1 if failed else 0)
