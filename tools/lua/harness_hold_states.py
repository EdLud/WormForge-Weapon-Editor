"""Verify `wfws_sprite_builder.lua` hold / buffer / fire / aim sprite state transitions.

Exercises every combination of `ready`, `firing`, `buffer` role, `fire` role,
`keep_firing`, `hide_main`, `aim_clamp`, and `sb.hold_trigger(w, "stop")` so
sustained beams and multi-shot weapons never flicker, double-draw, or freeze
on the wrong sheet.

    python tools/lua/harness_hold_states.py
"""
import math
import os
import sys

from lupa import LuaRuntime

SDK_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))),
    "spec",
    "lua_sdk",
    "wfws_sdk",
    "lib",
)
SDK = os.path.join(SDK_DIR, "wfws_sprite_builder.lua")
SWING = os.path.join(SDK_DIR, "wfws_swing.lua")
TRAIL = os.path.join(SDK_DIR, "wfws_trail.lua")

lua = LuaRuntime(unpack_returned_tuples=True)

WORLD = {"frame": 0, "keys": {"space": False}}
WORMS = []
RECORDS = {}
LOG = []
QUADS = []
BRUSH_CALLS = {"box": 0, "boxes": 0}
EVENTS = []
DRAW = []
MSG = []
BODY = []


def make_worm_data(wid, weapon, aim=0.5, state="ready"):
    return {
        "id": wid,
        "hp": 100,
        "turn": True,
        "visible": True,
        "body_visible": True,
        "weapon": weapon,
        "x": 1000.0,
        "y": 1000.0,
        "vx": 0.0,
        "vy": 0.0,
        "facing": 1,
        "aim": aim,
        "aim_target": 0.0,
        "state": state,
    }


def make_record(w):
    t = lua.table()

    def input_(_self, spec=None):
        aim = spec["aim"] if spec is not None else None
        if aim is not None:
            _self["aim_target"] = float(aim)
            w["aim_target"] = float(aim)
        return True

    t.input = input_
    for k, v in w.items():
        t[k] = v
    return t


MUTE_STATE = {}


lua.execute(
    """
local records = {}
function _set_records(tbl) records = tbl end
function fresh_worm(id)
  local rec = records[id]
  return setmetatable({}, {
    __index = function(_, k) return rec[k] end,
    __newindex = function(_, k, v) rec[k] = v end,
  })
end
"""
)
FRESH = lua.globals()["fresh_worm"]
SET_RECORDS = lua.globals()["_set_records"]


def register_worm(w):
    WORMS.append(w)
    rec = make_record(w)
    RECORDS[w["id"]] = rec
    SET_RECORDS(lua.table_from(RECORDS))
    return rec


def all_worms():
    out = lua.table()
    for i, w in enumerate(WORMS, 1):
        out[i] = FRESH(w["id"])
    return out


wa = lua.table()
wa.log = lambda msg: LOG.append(str(msg))
wa.msg = lua.table()
wa.msg.FRAME_FINISH = 40
wa.world = lua.table()
wa.world.frame = lambda: WORLD["frame"]
wa.world.keys = lambda: lua.table_from(WORLD["keys"])
wa.worms = lua.table()
wa.worms.all = all_worms
wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.draw = lua.table()


def quad(*args):
    t = args[0]
    pts = t["points"]
    p1 = pts[1] if pts is not None else None
    p2 = pts[2] if pts is not None else None
    p3 = pts[3] if pts is not None else None
    QUADS.append(
        {
            "sprite": t["sprite"],
            "frame": int(t["frame"] or 0),
            "blend": t["blend"],
            "color": int(t["color"] or 0),
            "x1": float(p1["x"]) if p1 is not None else 0.0,
            "y1": float(p1["y"]) if p1 is not None else 0.0,
            "x2": float(p2["x"]) if p2 is not None else 0.0,
            "y2": float(p2["y"]) if p2 is not None else 0.0,
            "x3": float(p3["x"]) if p3 is not None else 0.0,
            "y3": float(p3["y"]) if p3 is not None else 0.0,
        }
    )


def _brush_corners(x, y, w, h, angle):
    hw, hh = float(w) / 2.0, float(h) / 2.0
    ang = float(angle)
    s, c = (0.0, 1.0) if ang == 0.0 else (math.sin(ang), math.cos(ang))
    return [
        (float(x) + dx * c - dy * s, float(y) + dx * s + dy * c)
        for dx, dy in ((-hw, -hh), (hw, -hh), (hw, hh), (-hw, hh))
    ]


def _is_whole_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def make_brush(spec):
    sprite = spec["sprite"]
    if not isinstance(sprite, str) or not sprite:
        raise ValueError("wa.draw.brush: sprite needs a sheet")
    blend = spec["blend"]
    if blend not in (None, "alpha", "add"):
        raise ValueError(f"wa.draw.brush: blend {blend!r}")
    def_frame = spec["frame"] if spec["frame"] is not None else 0
    def_color = spec["color"] if spec["color"] is not None else 0xFFFFFFFF

    def box_fn(_self, x, y, w, h, angle=0.0, frame=None, color=None, _vis=None):
        f = def_frame if frame is None else frame
        col = def_color if color is None else color
        if not _is_whole_int(f) or f < 0:
            raise ValueError(f"brush:box: frame needs >=0 int, got {f!r}")
        if not _is_whole_int(col):
            raise ValueError(f"brush:box: color needs int, got {col!r}")
        BRUSH_CALLS["box"] += 1
        pts = _brush_corners(x, y, w, h, 0.0 if angle is None else angle)
        QUADS.append(
            {
                "sprite": sprite,
                "frame": int(f),
                "blend": blend or "alpha",
                "color": int(col),
                "x1": pts[0][0],
                "y1": pts[0][1],
                "x2": pts[1][0],
                "y2": pts[1][1],
                "x3": pts[2][0],
                "y3": pts[2][1],
            }
        )

    def boxes_fn(_self, lst, count=None, _vis=None):
        n = len(lst) // 7 if count is None else int(count)
        if n < 0 or n > 4096:
            raise ValueError(f"brush:boxes: count {n}")
        BRUSH_CALLS["boxes"] += 1
        for i in range(n):
            base = i * 7
            x, y, w, h, ang = lst[base + 1], lst[base + 2], lst[base + 3], lst[base + 4], lst[base + 5]
            f, col = lst[base + 6], lst[base + 7]
            for nm, val in (("x", x), ("y", y), ("w", w), ("h", h), ("angle", ang)):
                if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(float(val)):
                    raise ValueError(f"brush:boxes: {nm} needs finite number, got {val!r}")
            if not _is_whole_int(f) or f < 0:
                raise ValueError(f"brush:boxes: frame needs >=0 int, got {f!r}")
            if not _is_whole_int(col):
                raise ValueError(f"brush:boxes: color needs int, got {col!r}")
            pts = _brush_corners(x, y, w, h, ang)
            QUADS.append(
                {
                    "sprite": sprite,
                    "frame": int(f),
                    "blend": blend or "alpha",
                    "color": int(col),
                    "x1": pts[0][0],
                    "y1": pts[0][1],
                    "x2": pts[1][0],
                    "y2": pts[1][1],
                    "x3": pts[2][0],
                    "y3": pts[2][1],
                }
            )

    return lua.table_from({"box": box_fn, "boxes": boxes_fn})


wa.draw.quad = quad
wa.draw.brush = make_brush
wa.on = lua.table()
wa.on.draw = lambda fn: DRAW.append(fn)
wa.on.worm_message = lambda fn, opts=None: MSG.append(fn)
wa.on.body_move = lambda fn, opts=None: BODY.append(fn)
wa.weapons = lua.table()
def hold_sheet(weapon, n):
    MUTE_STATE[weapon] = int(n)
    EVENTS.append(("mute", weapon, int(n)))


wa.weapons.hold_sheet = hold_sheet
wa.sound = lua.table()
wa.sound.play = lambda *_: True

lua.globals()["wa"] = wa
lua.execute(
    """
package.preload["wf-lib/holds"] = function()
  return { PX_HANDS = { [1] = "hand.png", [2] = "hand.png", [3] = "hand.png" } }
end
package.preload["wf-lib/wfws_swing"] = function()
  return assert(loadfile(%r))()
end
package.preload["wf-lib/wfws_trail"] = function()
  return assert(loadfile(%r))()
end
"""
    % (SWING.replace("\\", "/"), TRAIL.replace("\\", "/"))
)

sb = lua.execute(f'return assert(loadfile({SDK!r}))()')


def step(n=1):
    for _ in range(n):
        WORLD["frame"] += 1
        QUADS.clear()
        BRUSH_CALLS["box"] = 0
        BRUSH_CALLS["boxes"] = 0
        EVENTS.clear()
        for fn in BODY:
            for w in WORMS:
                fn(FRESH(w["id"]))
        for fn in MSG:
            for w in WORMS:
                fn(FRESH(w["id"]))
        for fn in DRAW:
            fn()


def last_mute(weapon):
    return MUTE_STATE.get(weapon, 0)


def sprites():
    return [q["sprite"] for q in QUADS]


def build_ctx(wid):
    ctx = lua.table()
    ctx.id = wid
    return ctx


# Register several distinct weapon specs
# 1) Full weapon: hold + buffer(hide_main=false) + fire(hide_main=false, frames=4) + keep_firing + aim_clamp
sb.hold(
    build_ctx("w.full"),
    lua.table_from(
        {
            "weapon": "w.full",
            "sheet": "hold_full.png",
            "silent_sheet": "silent.png",
            "cell_w": 90,
            "cell_h": 90,
            "frames": 4,
            "anim_speed": 1.0,
            "weap_radius": 12,
            "weap_rotation": 1.0,
            "weap_radial_rotation": 1.0,
            "hand": "hand.png",
            "hand_radius": 0,
            "draw_hand": False,
            "keep_firing": True,
            "aim_clamp": lua.table_from({"up": 45, "down": 45}),
            "buffer": lua.table_from(
                {
                    "sheet": "buf_full.png",
                    "cell_w": 90,
                    "cell_h": 90,
                    "frames": 2,
                    "anim_speed": 1.0,
                    "hide_main": False,
                    "weap_radius": 12,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "draw_hand": False,
                }
            ),
            "fire": lua.table_from(
                {
                    "sheet": "fire_full.png",
                    "cell_w": 90,
                    "cell_h": 90,
                    "frames": 4,
                    "anim_speed": 2.0,
                    "ticks": 6,
                    "hide_main": False,
                    "weap_radius": 12,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "draw_hand": False,
                }
            ),
        }
    ),
)

# 2) Hide-main weapon: hold + buffer(hide_main=true) + fire(hide_main=true)
sb.hold(
    build_ctx("w.hide"),
    lua.table_from(
        {
            "weapon": "w.hide",
            "sheet": "hold_hide.png",
            "silent_sheet": "silent.png",
            "cell_w": 90,
            "cell_h": 90,
            "frames": 1,
            "weap_radius": 12,
            "weap_rotation": 1.0,
            "weap_radial_rotation": 1.0,
            "hand": "hand.png",
            "hand_radius": 0,
            "draw_hand": False,
            "keep_firing": False,
            "buffer": lua.table_from(
                {
                    "sheet": "buf_hide.png",
                    "cell_w": 90,
                    "cell_h": 90,
                    "frames": 1,
                    "hide_main": True,
                    "weap_radius": 12,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "draw_hand": False,
                }
            ),
            "fire": lua.table_from(
                {
                    "sheet": "fire_hide.png",
                    "cell_w": 90,
                    "cell_h": 90,
                    "frames": 2,
                    "anim_speed": 2.0,
                    "ticks": 6,
                    "hide_main": True,
                    "weap_radius": 12,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "draw_hand": False,
                }
            ),
        }
    ),
)

# 3) Fire-only weapon (no buffer sheet, has fire sheet + keep_firing)
sb.hold(
    build_ctx("w.fireonly"),
    lua.table_from(
        {
            "weapon": "w.fireonly",
            "sheet": "hold_fo.png",
            "silent_sheet": "silent.png",
            "cell_w": 90,
            "cell_h": 90,
            "frames": 2,
            "anim_speed": 1.0,
            "weap_radius": 12,
            "weap_rotation": 1.0,
            "weap_radial_rotation": 1.0,
            "hand": "hand.png",
            "hand_radius": 0,
            "draw_hand": False,
            "keep_firing": True,
            "fire": lua.table_from(
                {
                    "sheet": "fire_fo.png",
                    "cell_w": 90,
                    "cell_h": 90,
                    "frames": 2,
                    "anim_speed": 2.0,
                    "ticks": 6,
                    "hide_main": False,
                    "weap_radius": 12,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "draw_hand": False,
                }
            ),
        }
    ),
)

# 4) Keep-firing only weapon (no buffer, no fire sheet)
sb.hold(
    build_ctx("w.keep"),
    lua.table_from(
        {
            "weapon": "w.keep",
            "sheet": "hold_keep.png",
            "silent_sheet": "silent.png",
            "cell_w": 90,
            "cell_h": 90,
            "frames": 4,
            "anim_speed": 4.0,
            "weap_radius": 12,
            "weap_rotation": 1.0,
            "weap_radial_rotation": 1.0,
            "hand": "hand.png",
            "hand_radius": 0,
            "draw_hand": False,
            "keep_firing": True,
        }
    ),
)

# 5) Bows: a plain hold with draw_hand=false. The engine has no such key, so
# sb.hold still has to park and shrink its own hand.
bow_hold = sb.hold(
    build_ctx("w.bow"),
    lua.table_from(
        {
            "weapon": "w.bow",
            "sheet": "hold_bow.png",
            "frames": 8,
            "hand": "hand.png",
            "hand_radius": 0.01,
            "hand_scale": 1.0,
            "draw_hand": False,
        }
    ),
)

# 6) Crowbar-style aim clamp: the engine's hand is parked, but must shrink too.
clamp_hold = sb.hold(
    build_ctx("w.clamp"),
    lua.table_from(
        {
            "weapon": "w.clamp",
            "sheet": "hold_clamp.png",
            "silent_sheet": "silent.png",
            "frames": 1,
            "hand": "hand.png",
            "hand_radius": 9,
            "hand_scale": 1.0,
            "aim_clamp": lua.table_from({"up": 40, "down": 40}),
        }
    ),
)

# 7) Zero hand radius with hand_offset + hand_scale + inherited fire hand_scale (no aim_clamp).
zero_hand_hold = sb.hold(
    build_ctx("w.zerohand"),
    lua.table_from(
        {
            "weapon": "w.zerohand",
            "sheet": "hold_zh.png",
            "silent_sheet": "silent.png",
            "cell_w": 60,
            "cell_h": 60,
            "frames": 1,
            "weap_radius": 0,
            "weap_rotation": 1.0,
            "weap_radial_rotation": 1.0,
            "hand": "hand.png",
            "hand_type": 2,
            "hand_radius": 0,
            "hand_rotation": 1.0,
            "hand_radial_rotation": 1.0,
            "hand_size": 60,
            "hand_scale": 1.2,
            "hand_offset": lua.table_from({"x": 0, "y": -11}),
            "fire": lua.table_from(
                {
                    "sheet": "fire_zh.png",
                    "cell_w": 60,
                    "cell_h": 60,
                    "frames": 1,
                    "ticks": 6,
                    "hide_main": True,
                    "weap_radius": 0,
                    "weap_rotation": 1.0,
                    "weap_radial_rotation": 1.0,
                    "hand": "hand.png",
                    "hand_radius": 0,
                    "hand_rotation": 1.0,
                    "hand_radial_rotation": 1.0,
                    "hand_size": 60,
                    "hand_offset": lua.table_from({"x": 0, "y": -11}),
                }
            ),
        }
    ),
)

failures = []


def check(name, ok, detail=""):
    print(("PASS  " if ok else "FAIL  ") + name + (("  " + detail) if detail else ""))
    if not ok:
        failures.append(name)


w_full = register_worm(make_worm_data(1, "w.full", aim=0.5, state="ready"))
w_hide = register_worm(make_worm_data(2, "w.hide", aim=0.5, state="standing"))
w_fo = register_worm(make_worm_data(3, "w.fireonly", aim=0.5, state="standing"))
w_keep = register_worm(make_worm_data(4, "w.keep", aim=0.5, state="standing"))

# 1. ready (aiming) draws entry.sheet and mutes engine sheet
step(2)
check(
    "1: ready aiming draws hold_full.png once and mutes engine sheet",
    sprites() == ["hold_full.png"] and last_mute("w.full") == 1,
    f"sprites={sprites()}, mute={last_mute('w.full')}",
)

# 2. firing + buffer (hide_main=false, keep_firing=true) draws entry.sheet once + entry.buffer
w_full["state"] = "firing"
sb.hold_trigger(w_full, "buffer", 5)
step(1)
check(
    "2: firing + buffer(hide_main=false) draws hold_full.png once + buf_full.png",
    sprites() == ["hold_full.png", "buf_full.png"] and last_mute("w.full") == 1,
    f"sprites={sprites()}, mute={last_mute('w.full')}",
)

# 3. firing + buffer (hide_main=true) draws entry.buffer only
sb.hold_trigger(w_full, "stop")
w_full["state"] = "standing"
w_hide["state"] = "firing"
sb.hold_trigger(w_hide, "buffer", 5)
step(1)
check(
    "3: firing + buffer(hide_main=true) draws buf_hide.png only",
    sprites() == ["buf_hide.png"] and last_mute("w.hide") == 1,
    f"sprites={sprites()}, mute={last_mute('w.hide')}",
)

# 4. firing + buffer with NO entry.buffer + entry.fire present: must NOT flash entry.fire
sb.hold_trigger(w_hide, "stop")
w_hide["state"] = "standing"
w_fo["state"] = "firing"
sb.hold_trigger(w_fo, "buffer", 5)
step(2)
check(
    "4: buffer without buffer sheet suppresses fire_fo.png and keeps hold_fo.png",
    sprites() == ["hold_fo.png"] and "fire_fo.png" not in sprites() and last_mute("w.fireonly") == 1,
    f"sprites={sprites()}, mute={last_mute('w.fireonly')}",
)

# 5. firing + on_discharge(fire, 30) with hide_main=false: persists 30 ticks & follows clamped live aim
sb.hold_trigger(w_fo, "stop")
w_fo["state"] = "standing"
w_full["state"] = "firing"
w_full["aim"] = 0.5
sb.hold_trigger(w_full, "fire", 30)
step(1)
q_level = [q for q in QUADS if q["sprite"] == "fire_full.png"][0]
# Aim straight up (1.0) -> clamped to 45 deg (0.75) by aim_clamp
w_full["aim"] = 1.0
persisted_all_30 = True
for t in range(2, 30):
    step(1)
    sp = sprites()
    if sp != ["hold_full.png", "fire_full.png"]:
        persisted_all_30 = False
q_up_clamped = [q for q in QUADS if q["sprite"] == "fire_full.png"][0]
# Now compare against unclamped 0.75 aim vs clamped 1.0 -> should produce identical clamped angle/pos
w_full["aim"] = 0.75
step(1)
# Re-trigger briefly to verify clamped 1.0 == 0.75 on fire_full.png
sb.hold_trigger(w_full, "fire", 4)
w_full["aim"] = 0.75
step(1)
q_exact_45 = [q for q in QUADS if q["sprite"] == "fire_full.png"][0]
check(
    "5: fire(hide_main=false) persists for full window and follows clamped live aim",
    persisted_all_30
    and abs(q_up_clamped["y1"] - q_exact_45["y1"]) < 1e-4
    and abs(q_up_clamped["y1"] - q_level["y1"]) > 2.0,
    f"persisted={persisted_all_30}, y_clamped={q_up_clamped['y1']:.2f}, y_45={q_exact_45['y1']:.2f}, y_level={q_level['y1']:.2f}",
)

# 6. firing + on_discharge(fire, 30) with hide_main=true: draws entry.fire only for all ticks
sb.hold_trigger(w_full, "stop")
w_full["state"] = "standing"
w_hide["state"] = "firing"
sb.hold_trigger(w_hide, "fire", 30)
hide_ok = True
for _ in range(29):
    step(1)
    if sprites() != ["fire_hide.png"] or last_mute("w.hide") != 1:
        hide_ok = False
check(
    "6: fire(hide_main=true) draws fire_hide.png only for full window",
    hide_ok,
    f"last_sprites={sprites()}",
)

# 7. firing with NO entry.fire + keep_firing=true: draws entry.sheet and advances animation
w_hide["state"] = "standing"
w_keep["state"] = "firing"
keep_frames = set()
keep_ok = True
for _ in range(10):
    step(1)
    if sprites() != ["hold_keep.png"] or last_mute("w.keep") != 1:
        keep_ok = False
    for q in QUADS:
        keep_frames.add(q["frame"])
check(
    "7: keep_firing without fire sheet holds hold_keep.png and advances strip frames",
    keep_ok and len(keep_frames) > 1,
    f"keep_ok={keep_ok}, frames={sorted(keep_frames)}",
)

# 8. hold_trigger(w, "stop") clears active fire/buffer immediately and unmutes when leaving firing/aiming; returning to ready works cleanly
w_keep["state"] = "standing"
w_full["state"] = "firing"
sb.hold_trigger(w_full, "fire", 30)
step(1)
had_fire = ("fire_full.png" in sprites())
sb.hold_trigger(w_full, "stop")
w_full["state"] = "standing"
step(1)
cleared_sprites = sprites()
cleared_mute = last_mute("w.full")
w_full["state"] = "ready"
step(2)
ready_again = sprites()
check(
    "8: hold_trigger('stop') clears active roles, unmutes on standing, and resumes cleanly in ready",
    had_fire and cleared_sprites == [] and cleared_mute == 0 and ready_again == ["hold_full.png"],
    f"had_fire={had_fire}, cleared={cleared_sprites}, mute={cleared_mute}, ready={ready_again}",
)

# 9. short firing flash overlapping ready state with keep_firing=true & hide_main=false draws entry.sheet ONCE + entry.fire
w_full["state"] = "ready"
sb.hold_trigger(w_full, "fire", 4)
step(1)
check(
    "9: firing flash overlapping ready draws hold_full.png ONCE + fire_full.png",
    sprites() == ["hold_full.png", "fire_full.png"],
    f"sprites={sprites()}",
)

# 10. after 21 aim frames, hold_full.png reaches full 1.0 scale (90 px), matching buf_full.png and fire_full.png
sb.hold_trigger(w_full, "stop")
w_full["state"] = "standing"
w_full["aim"] = 0.5
step(1)
w_full["state"] = "ready"
step(21)
q_aim_full = [q for q in QUADS if q["sprite"] == "hold_full.png"][0]
aim_w = math.hypot(q_aim_full["x2"] - q_aim_full["x1"], q_aim_full["y2"] - q_aim_full["y1"])

w_full["state"] = "firing"
sb.hold_trigger(w_full, "buffer", 4)
step(1)
q_buf_full = [q for q in QUADS if q["sprite"] == "buf_full.png"][0]
buf_w = math.hypot(q_buf_full["x2"] - q_buf_full["x1"], q_buf_full["y2"] - q_buf_full["y1"])

sb.hold_trigger(w_full, "fire", 4)
step(1)
q_fire_full = [q for q in QUADS if q["sprite"] == "fire_full.png"][0]
fire_w = math.hypot(q_fire_full["x2"] - q_fire_full["x1"], q_fire_full["y2"] - q_fire_full["y1"])

check(
    "10: aim hold reaches full 1.0 scale (90px) after 21 ticks, matching buffer and fire role widths with zero size jump",
    abs(aim_w - 90.0) < 1e-4 and abs(aim_w - buf_w) < 1e-4 and abs(aim_w - fire_w) < 1e-4,
    f"aim_w={aim_w:.4f}, buf_w={buf_w:.4f}, fire_w={fire_w:.4f}",
)

check(
    "11: draw_hand=false parks the engine hand on the worm and shrinks it away",
    abs(float(bow_hold["hand_radius"]) - 0.01) < 1e-6
    and abs(float(bow_hold["hand_scale"]) - 0.001) < 1e-9,
    f"radius={bow_hold['hand_radius']}, scale={bow_hold['hand_scale']}",
)

check(
    "12: an aim clamp parks and shrinks the engine hand too",
    abs(float(clamp_hold["hand_radius"]) - 0.01) < 1e-6
    and abs(float(clamp_hold["hand_scale"]) - 0.001) < 1e-9,
    f"radius={clamp_hold['hand_radius']}, scale={clamp_hold['hand_scale']}",
)

# 13 & 14. Zero hand_radius still draws Lua hand with hand_offset, parks Rust hand, and fire inherits hand_scale.
w_zh = register_worm(make_worm_data(5, "w.zerohand", aim=0.5, state="standing"))
w_zh["state"] = "ready"
step(21)
zh_hands = [q for q in QUADS if q["sprite"] == "hand.png"]
# aim = 0.5 -> rot = pi/2, h_ang = rot + pi * 1.0 = 1.5*pi -> cos=0, sin=-1.
# hox=0, hoy=-11*1.2=-13.2 -> hx = 1000 + (-13.2)*1 = 986.8? Check formula:
# hx = w.x + 0 - hoy * sin(1.5*pi) = 1000 - (-13.2)*(-1) = 986.8, hy = 1000 + hoy * cos(1.5*pi) = 1000.0
zh_cx = (zh_hands[0]["x1"] + zh_hands[0]["x3"]) * 0.5 if zh_hands else 0.0
zh_cy = (zh_hands[0]["y1"] + zh_hands[0]["y3"]) * 0.5 if zh_hands else 0.0
check(
    "13: hand_radius=0 + hand_offset parks Rust hand and draws offset Lua hand",
    abs(float(zero_hand_hold["hand_radius"]) - 0.01) < 1e-6
    and abs(float(zero_hand_hold["hand_scale"]) - 0.001) < 1e-9
    and len(zh_hands) == 1
    and abs(zh_cx - 986.8) < 1e-3
    and abs(zh_cy - 1000.0) < 1e-3,
    f"radius={zero_hand_hold['hand_radius']}, scale={zero_hand_hold['hand_scale']}, hands={len(zh_hands)}, center=({zh_cx:.2f},{zh_cy:.2f})",
)

w_zh["state"] = "firing"
sb.hold_trigger(w_zh, "fire", 6)
step(1)
zh_fire_hands = [q for q in QUADS if q["sprite"] == "hand.png"]
zh_fire_w = math.hypot(zh_fire_hands[0]["x2"] - zh_fire_hands[0]["x1"], zh_fire_hands[0]["y2"] - zh_fire_hands[0]["y1"]) if zh_fire_hands else 0.0
check(
    "14: fire role omitting hand_scale inherits spec.hand_scale and draws at hand_radius=0",
    len(zh_fire_hands) == 1 and abs(zh_fire_w - 72.0) < 1e-4,
    f"fire_hands={len(zh_fire_hands)}, width={zh_fire_w:.2f}",
)

# 15 & 16. Native repeat-fire bursts restart the firing strip on each shots_fired step,
# while single-shot shots_to_fire=1 transitions (beam release guard) do not.
sb.hold(
    build_ctx("w.repuzi"),
    lua.table_from(
        {
            "weapon": "w.repuzi",
            "sheet": "hold_repuzi.png",
            "silent_sheet": "silent.png",
            "frames": 1,
            "hand": "hand.png",
            "hand_radius": 0.01,
            "draw_hand": False,
            "keep_firing": True,
            "fire": lua.table_from(
                {
                    "sheet": "fire_repuzi.png",
                    "frames": 4,
                    "anim_speed": 2.0,
                    "ticks": 2,
                    "hide_main": True,
                }
            ),
        }
    ),
)
w_rep = register_worm(make_worm_data(6, "w.repuzi", aim=0.5, state="ready"))
w_rep["shots_fired"] = 0
w_rep["shots_to_fire"] = 10
step(1)
w_rep["state"] = "firing"
w_rep["shots_fired"] = 1
step(1)
fire_q1 = [q["frame"] for q in QUADS if q["sprite"] == "fire_repuzi.png"]
# Expire ticks=2 (frame+2) while still stuck in WA firing state: fire strip stops.
step(2)
fire_q_expired = [q["frame"] for q in QUADS if q["sprite"] == "fire_repuzi.png"]
# Next native bullet (shots_fired=2) restarts the strip cleanly despite continuous state="firing"!
w_rep["shots_fired"] = 2
step(1)
fire_q2 = [q["frame"] for q in QUADS if q["sprite"] == "fire_repuzi.png"]
check(
    "15: native repeat-fire restarts firing strip on shots_fired increment during continuous firing state",
    len(fire_q1) == 1 and fire_q1[0] == 0
    and len(fire_q_expired) == 0
    and len(fire_q2) == 1 and fire_q2[0] == 0,
    f"q1={fire_q1}, expired={fire_q_expired}, q2={fire_q2}",
)

# 16. Sustained single-shot weapon (shots_to_fire=1) incrementing shots_fired=1 after expiry stays locked.
w_single = register_worm(make_worm_data(7, "w.repuzi", aim=0.5, state="ready"))
w_single["shots_fired"] = 0
w_single["shots_to_fire"] = 1
step(1)
w_single["state"] = "firing"
step(1)
step(2)  # expired ticks=2 -> fire_passive_locked
w_single["shots_fired"] = 1
step(1)
fire_single_after = [q["frame"] for q in QUADS if q["sprite"] == "fire_repuzi.png"]
check(
    "16: single-shot (shots_to_fire=1) shots_fired increment does not re-trigger firing strip",
    len(fire_single_after) == 0,
    f"after={fire_single_after}",
)

# 17. Swing echo ghosts batch into 1 brush:boxes call and live art draws via brush:box.
sb.hold(
    build_ctx("w.echoswing"),
    lua.table_from(
        {
            "weapon": "w.echoswing",
            "sheet": "echo_sword.png",
            "silent_sheet": "silent.png",
            "frames": 1,
            "draw_hand": False,
            "swing": lua.table_from(
                {
                    "ticks": 10,
                    "keys": lua.table_from(
                        [
                            lua.table_from({"t": 0, "angle": -30}),
                            lua.table_from({"t": 10, "angle": 90}),
                        ]
                    ),
                    "echo": lua.table_from({"count": 3, "every": 1, "fade": 0.6, "blend": "add"}),
                }
            ),
        }
    ),
)
for rec in RECORDS.values():
    rec["turn"] = False
w_echo = register_worm(make_worm_data(8, "w.echoswing", aim=0.5, state="ready"))
WORLD["keys"]["space"] = True
step(1)
WORLD["keys"]["space"] = False
step(4)
echo_quads = [q for q in QUADS if q["sprite"] == "echo_sword.png"]
echo_add = [q for q in echo_quads if q["blend"] == "add"]
echo_alpha = [q for q in echo_quads if q["blend"] == "alpha"]
check(
    "17: swing echo ghosts batch into 1 brush:boxes call alongside 1 live brush:box",
    len(echo_add) == 3 and len(echo_alpha) == 1 and BRUSH_CALLS["boxes"] == 1 and BRUSH_CALLS["box"] >= 1,
    f"echo_add={len(echo_add)}, echo_alpha={len(echo_alpha)}, brush_calls={BRUSH_CALLS}",
)

print()
if failures:
    print(f"FAILED ({len(failures)}):")
    for f in failures:
        print("  -", f)
    sys.exit(1)
print("hold states harness: all checks passed")
