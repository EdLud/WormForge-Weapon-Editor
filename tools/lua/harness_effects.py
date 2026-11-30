"""Run the effects SDK (`px_effects` + `trail`) against a fake `wa`.

Everything in these two modules runs inside Worms Armageddon: an emitter is a
hidden actor with a brain, a ring is a ribbon rebuilt every frame, and the
ribbon trail is sampled from missile frames. A mistake there (a nil upvalue, a
ring that never follows, an emitter that never dies, a rainbow that reads a
clock the simulation does not have) costs a round trip into the game, so this
drives the real library frame by frame and reports what it drew.

    python -m pip install lupa
    python tools/lua/harness_effects.py          # exits 1 on a failure

It is a development aid, not part of `bun run lint` / `build`: `lupa` is not a
project dependency.
"""
import math
import os
import sys

from lupa import LuaRuntime

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 'spec', 'lua_sdk', 'wf_sdk')
lua = LuaRuntime(unpack_returned_tuples=True)

FAILED = []


def check(name, ok, detail=''):
    print(f"{'ok  ' if ok else 'FAIL'}  {name}" + ('' if ok or not detail else f'  ({detail})'))
    if not ok:
        FAILED.append(name)


# --------------------------------------------------------------- the fake wa ---
STATE = {'frame': 0, 'spawned': 0, 'despawned': 0, 'drawn': [], 'quads': [], 'draws': [], 'brush_calls': {'box': 0, 'boxes': 0}}
LOGS = []
WORM = {'id': 1, 'hp': 100, 'turn': True, 'x': 1000.0, 'y': 1000.0}
DOSES = []
MISSILES = []
MINES = []

wa = lua.table()
lua.globals()['wa'] = wa
wa.log = lambda msg: LOGS.append(str(msg))

wa.depth = lua.table()
wa.depth.FRONT = 1
wa.depth.EFFECTS = 2
wa.depth.OBJECTS = 3

wa.random = lambda a=0, b=1: a

wa.math = lua.table()
wa.math.sin = math.sin
wa.math.cos = math.cos
wa.math.atan = math.atan2


def worm_handle(_id=None):
    t = lua.table()
    for key, value in WORM.items():
        t[key] = value
    t['poison'] = lambda _self, dose: DOSES.append(int(dose)) or True
    return t


wa.worms = lua.table()
wa.worms.all = lambda: lua.table_from([worm_handle()])

wa.missiles = lua.table()
wa.missiles.all = lambda: lua.table_from(MISSILES)

wa.mines = lua.table()
wa.mines.all = lambda: lua.table_from(MINES)

wa.land = lua.table()
wa.land.trace = lambda x0, y0, x1, y1: lua.table_from({'hit': False})
wa.land.solid = lambda x, y: False
wa.land.cut = lambda opts: None


def spawn(spec):
    if spec['collide'] is not None:
        raise ValueError(f"API 5 actors.spawn rejects legacy collide={spec['collide']!r}")
    if isinstance(spec['gravity'], bool):
        raise ValueError(f"API 5 actors.spawn requires numeric gravity, got bool {spec['gravity']!r}")
    STATE['spawned'] += 1
    handle = lua.table()
    handle['_spec'] = spec
    # `a:remove()` passes the handle, so the stub takes it and ignores it.
    handle['remove'] = lambda *_: STATE.__setitem__('despawned', STATE['despawned'] + 1)
    ACTORS.append(handle)
    return handle


ACTORS = []
wa.actors = lua.table()
wa.actors.spawn = spawn


def draw_ribbon(table):
    # `RIBBON` is one reused table, so the points have to be copied now.
    points = table['points']
    copied = []
    for i, p in points.items():
        copied.append(
            {
                'x': p['x'],
                'y': p['y'],
                'width': p['width'],
                'u': p['u'],
                'color': p['color'],
            }
        )
    STATE['drawn'].append({'sprite': table['sprite'], 'blend': table['blend'], 'points': copied})


def draw_quad(table):
    pts = table['points']
    p1 = pts[1]
    STATE['quads'].append(
        {
            'sprite': table['sprite'],
            'x': p1['x'],
            'y': p1['y'],
            'color': table['color'],
            'blend': table['blend'],
        }
    )


def _is_whole_int(v):
    return isinstance(v, int) and not isinstance(v, bool)


def make_brush(spec):
    sprite = spec['sprite']
    if not isinstance(sprite, str) or not sprite:
        raise ValueError('wa.draw.brush: sprite needs a sheet')
    blend = spec['blend']
    if blend not in (None, 'alpha', 'add'):
        raise ValueError(f'wa.draw.brush: blend {blend!r}')
    def_frame = spec['frame'] if spec['frame'] is not None else 0
    def_color = spec['color'] if spec['color'] is not None else 0xFFFFFFFF

    def box_fn(_self, x, y, w, h, angle=0.0, frame=None, color=None, _vis=None):
        f = def_frame if frame is None else frame
        col = def_color if color is None else color
        if not _is_whole_int(f) or f < 0:
            raise ValueError(f'brush:box: frame needs >=0 int, got {f!r}')
        if not _is_whole_int(col):
            raise ValueError(f'brush:box: color needs int, got {col!r}')
        STATE['brush_calls']['box'] += 1
        STATE['quads'].append({'sprite': sprite, 'x': float(x) - float(w) * 0.5, 'y': float(y) - float(h) * 0.5, 'color': col, 'blend': blend or 'alpha'})

    def boxes_fn(_self, lst, count=None, _vis=None):
        n = len(lst) // 7 if count is None else int(count)
        if n < 0 or n > 4096:
            raise ValueError(f'brush:boxes: count {n}')
        STATE['brush_calls']['boxes'] += 1
        for i in range(n):
            base = i * 7
            x, y, w, h, _ang, f, col = (
                lst[base + 1], lst[base + 2], lst[base + 3], lst[base + 4], lst[base + 5], lst[base + 6], lst[base + 7]
            )
            if not _is_whole_int(f) or f < 0:
                raise ValueError(f'brush:boxes: frame needs >=0 int, got {f!r}')
            if not _is_whole_int(col):
                raise ValueError(f'brush:boxes: color needs int, got {col!r}')
            STATE['quads'].append({'sprite': sprite, 'x': float(x) - float(w) * 0.5, 'y': float(y) - float(h) * 0.5, 'color': col, 'blend': blend or 'alpha'})

    return lua.table_from({'box': box_fn, 'boxes': boxes_fn})


wa.draw = lua.table()
wa.draw.ribbon = draw_ribbon
wa.draw.quad = draw_quad
wa.draw.brush = make_brush

DRAW = []
MISSILE_FRAME = []
wa.on = lua.table()
wa.on.draw = lambda fn: DRAW.append(fn)
wa.on.missile_frame = lambda fn: MISSILE_FRAME.append(fn)

# ------------------------------------------------------------------- load it ---
# The library requires its sibling by pack path (`wf-lib/effects/trail`), so the
# two files are preloaded under the names the engine would give them.
def preload(name, path):
    with open(path, encoding='utf-8') as handle:
        source = handle.read()
    lua.execute('package.preload[%r] = function()\n%s\nend' % (name, source))

preload('wf-lib/effects/trail', f'{ROOT}/effects/trail.lua')
preload('wf-lib/effects/px_effects', f'{ROOT}/effects/px_effects.lua')
preload('wf-lib/effects/custom_explosion', f'{ROOT}/effects/custom_explosion.lua')
fx = lua.eval('require("wf-lib/effects/px_effects")')
trail = lua.eval('require("wf-lib/effects/trail")')
blast = lua.eval('require("wf-lib/effects/custom_explosion")')
if isinstance(fx, tuple):
    fx = fx[0]
if isinstance(trail, tuple):
    trail = trail[0]
if isinstance(blast, tuple):
    blast = blast[0]


def lua_table(chunk):
    """A real Lua table from a Lua literal, as the engine would build it."""
    return lua.eval('(function() return ' + chunk + ' end)()')


def tick_actors():
    STATE['frame'] += 1
    for actor in list(ACTORS):
        spec = actor['_spec']
        if spec is not None and spec['on'] is not None:
            spec['on'](actor)


def draw():
    STATE['drawn'].clear()
    STATE['quads'].clear()
    for fn in DRAW:
        fn()


def install():
    fx.install(lua.eval('{ trail = true }'))


install()
check('install registers one draw callback', len(DRAW) >= 1, str(len(DRAW)))
check('install registers the missile frame sampler', len(MISSILE_FRAME) == 1)

# ------------------------------------------------------------------ emitter ---
POS = {'x': 500.0, 'y': 400.0, 'alive': True}


def follow():
    if not POS['alive']:
        return None
    return POS['x'], POS['y'], 1.0, 0.0


opts = lua_table(
    """{
  x = 500, y = 400,
  preset = "electric",
  ring = { radius = 26, segments = 22, noise = 0.9, speed = 0,
    ellipse = { 1.2, 0.45 }, r = 160, g = 200, b = 255 },
  trail = { max = 12, every = 1, core_w = 5, glow_w = 11, noise = 2,
    r = 160, g = 200, b = 255 },
}"""
)
opts['follow'] = follow
# `spark = true` is how a generated bundle says "on with the preset's numbers".
# It used to be indexed as a table and threw, which took the whole `on_fire`
# down and drew nothing at all.
opts['spark'] = True
opts['glow'] = True

emitter = fx.emitter(opts)
check('fx.emitter returns a handle', emitter is not None)
check('it spawned a driver', STATE['spawned'] >= 1, str(STATE['spawned']))
check('it built a ring', emitter['ring'] is not None)

for _ in range(6):
    tick_actors()
draw()

ring_calls = [d for d in STATE['drawn'] if d['sprite'] is not None]
check('it draws something', len(ring_calls) >= 1, str(len(ring_calls)))

# The ring rides the emitter. A ribbon pass has at most `max` points (12 here)
# and the ring has segments + 1 (23), so the ring's own loop is the long one.
def ring_pass(near=None):
    """The ring the SDK drew this frame, optionally the one centred at a point.

    Several emitters can be alive at once (the static one, the tracking one), and
    every `draw` paints all of them: picking the first loop measured whichever
    emitter was drawn first, which is how a quarter-turn assertion can pass or
    fail for a reason that has nothing to do with rotation.
    """
    loops = [d for d in STATE['drawn'] if len(d['points']) == 23]
    if near is not None:
        loops = [
            loop
            for loop in loops
            if abs(ring_centre(loop)[0] - near[0]) < 12
            and abs(ring_centre(loop)[1] - near[1]) < 12
        ]
    return loops[0] if loops else None


def ring_centre(loop):
    xs = [p['x'] for p in loop['points']]
    ys = [p['y'] for p in loop['points']]
    return (sum(xs) / len(xs), sum(ys) / len(ys))


before = ring_pass()
check('the ring is drawn as a closed loop', before is not None, f'{len(STATE["drawn"])} draws')
POS['x'] = 700.0
POS['y'] = 300.0
for _ in range(3):
    tick_actors()
draw()
after = ring_pass()
check(
    'the ring follows the emitter',
    before is not None
    and after is not None
    and abs(ring_centre(after)[0] - 700) < 12
    and abs(ring_centre(after)[1] - 300) < 12,
    f'{ring_centre(before) if before else None} -> {ring_centre(after) if after else None}',
)
check(
    'the ring state is where the emitter is',
    abs(emitter['ring']['x'] - 700) < 0.001 and abs(emitter['ring']['y'] - 300) < 0.001,
    f"({emitter['ring']['x']}, {emitter['ring']['y']})",
)

# The bend: an ellipse with x/y 1.2 and 0.45 is wider than it is tall.
widest = after if after is not None else ring_pass()
xs = [p['x'] for p in widest['points']]
ys = [p['y'] for p in widest['points']]
span_x = max(xs) - min(xs)
span_y = max(ys) - min(ys)
check('the ring is bent into the ellipse', span_x > span_y * 1.8, f'{span_x:.1f} x {span_y:.1f}')

# The emitter's own ribbon got samples.
check('the emitter feeds its ribbon', trail.has(-1), 'no trail for the emitter key')

# ------------------------------------------------- the ring tracks a heading ---
# `track = true` aligns the bend with the owner's velocity, which is how the
# panel's "Track Heading" switch reaches the SDK.
MOVING = {'x': 300.0, 'y': 300.0, 'vx': 4.0, 'vy': 0.0}


def moving():
    return MOVING['x'], MOVING['y'], MOVING['vx'], MOVING['vy']


opts2 = lua_table(
    '{ x = 300, y = 300, ring = { radius = 26, segments = 22, speed = 0.5,'
    ' angle = 0, ellipse = { 1.2, 0.45 }, track = true } }'
)
opts2['follow'] = moving
tracking = fx.emitter(opts2)
check('a tracking emitter exists', tracking is not None)
for _ in range(3):
    tick_actors()
# The test fake's atan2 is Python's, so a level heading is 0 and straight down
# is +pi/2 (world y is down).
check(
    'a level heading leaves the bend level',
    abs(tracking['ring']['angle']) < 0.05,
    str(tracking['ring']['angle']),
)
MOVING['vx'], MOVING['vy'] = 0.0, 4.0
for _ in range(2):
    tick_actors()
check(
    'a downward heading turns the bend a quarter turn',
    abs(tracking['ring']['angle'] - math.pi / 2) < 0.05,
    str(tracking['ring']['angle']),
)
draw()
turned = ring_pass((MOVING['x'], MOVING['y']))
turned_xs = [p['x'] for p in turned['points']]
turned_ys = [p['y'] for p in turned['points']]
check(
    'turning a quarter turn rotates the drawn ellipse vertically',
    (max(turned_ys) - min(turned_ys)) > (max(turned_xs) - min(turned_xs)) * 1.8,
    f'{max(turned_xs) - min(turned_xs):.1f} x {max(turned_ys) - min(turned_ys):.1f}',
)
angle_after = tracking['ring']['angle']
for _ in range(3):
    tick_actors()
check(
    'tracking ignores the spin',
    abs(tracking['ring']['angle'] - angle_after) < 0.001,
    f'{angle_after} -> {tracking["ring"]["angle"]}',
)
check(
    'and keeps the author angle as an offset',
    abs(tracking['ring']['angle_offset']) < 0.001,
    str(tracking['ring']['angle_offset']),
)
# Leave nothing behind for the death-cascade checks below.
tracking['remove'](tracking)
for _ in range(2):
    tick_actors()


# ---------------------------------------------------------------- the ring ---
ring = fx.ring(
    lua_table(
        """{ x = 100, y = 100, radius = 40, segments = 16, speed = 0.1,
  ellipse = { 1.0, 0.5 }, rainbow = true }"""
    )
)
check('fx.ring returns a handle', ring is not None)
for _ in range(4):
    tick_actors()
draw()
check('a ring draws without an emitter', len(STATE['drawn']) >= 1)

# Rainbow: the same ring, two frames apart, colours differently.
first = [p['color'] for d in STATE['drawn'] for p in d['points']]
for _ in range(4):
    tick_actors()
draw()
second = [p['color'] for d in STATE['drawn'] for p in d['points']]
check('a rainbow ring changes colour with the clock', first and second and first != second)

# One switch on the emitter colours every part that does not set one, as PX's
# single SetRainbowMode does.
rb = fx.emitter(
    lua_table(
        '{ x = 0, y = 0, owner = WORM, rainbow = true,'
        ' ring = { radius = 20, segments = 12 } }'
    )
)
check(
    'the emitter rainbow reaches its ring',
    rb is not None and rb['ring'] is not None and rb['ring']['rainbow'] is not None,
    str(rb['ring']['rainbow'] if rb is not None and rb['ring'] else None),
)
check(
    'and its ribbon',
    rb is not None and rb['trail'] and rb['trail']['rainbow'] is not None,
    str(rb['trail']['rainbow'] if rb is not None and rb['trail'] else None),
)
if rb is not None:
    rb['dead'] = True
    rb['trail'] = False

# ------------------------------------------------------------- the rainbow ---
plain = fx.burst(
    lua_table('{ x = 10, y = 10, radius = 40, duration = 10, smoke = false }')
)
rainbow = fx.burst(
    lua_table(
        '{ x = 10, y = 10, radius = 40, duration = 10, smoke = false, rainbow = true }'
    )
)
check('both bursts exist', plain is not None and rainbow is not None)
for _ in range(3):
    tick_actors()
draw()
colours = set()
for d in STATE['drawn']:
    for p in d['points']:
        colours.add(p['color'])
check('a rainbow burst draws more than one hue', len(colours) > 1, f'{len(colours)} colours')

# ------------------------------------------------------------------- reach ---
STATE['drawn'].clear()
reach_emitter = fx.emitter(
    lua_table(
        """{ x = 200, y = 200, preset = "thunder", trail = false,
  reach = { count = 1, first = { 1, 1 } } }"""
    )
)
check('a thunder emitter exists', reach_emitter is not None)
bolts = 0
for _ in range(8):
    tick_actors()
    bolts = max(bolts, len(reach_emitter['arcs']))
check('it starts its bolt', bolts >= 1, f'{bolts} bolts')

# ---------------------------------------------------------- death and cleanup --
# ------------------------------------------------------- emitter colour + aim ---
# Generated tables use one top-level RGB color and explicit reach direction and
# spread. These are applied by the SDK, not just the preview.
colored = fx.emitter(
    lua_table(
        """{ x = 80, y = 90, owner = WORM, preset = "electric",
  color = { r = 192, g = 96, b = 64 }, spark = true, glow = true,
  reach = { count = 1, first = { 1, 1 }, direction = 0, spread = 0,
    distance = 20 } }"""
    )
)
check(
    'emitter RGB reaches spark, glow, reach and ribbon',
    colored is not None
    and colored['spark']['r'] == 192
    and colored['glow']['g'] == 96
    and colored['reach']['b'] == 64
    and colored['trail']['r'] == 192,
    'top-level color did not reach every part',
)
for _ in range(3):
    tick_actors()
arc = colored['arcs'][1]
check(
    'fixed reach direction points right in screen coordinates',
    arc is not None
    and abs(arc['to_x'] - (colored['x'] + 20)) < 0.001
    and abs(arc['to_y'] - colored['y']) < 0.001,
    f"({arc['to_x'] if arc else None}, {arc['to_y'] if arc else None})",
)
no_bolts = fx.emitter(
    lua_table('{ x = 20, y = 30, owner = WORM, preset = "electric", reach = false }')
)
for _ in range(4):
    tick_actors()
check(
    'explicit reach false overrides preset bolt count',
    no_bolts is not None and no_bolts['reach']['count'] == 0 and len(no_bolts['arcs']) == 0,
    f"count={no_bolts['reach']['count'] if no_bolts else None}",
)
colored['dead'] = True
no_bolts['dead'] = True

POS['alive'] = False
tick_actors()
check('the emitter dies with its anchor', emitter['dead'] is True)
check('and its ring dies with it', emitter['ring']['done'] is True)
for _ in range(40):
    tick_actors()
check('the driver despawns once nothing is left', STATE['despawned'] >= 1, str(STATE['despawned']))

# ----------------------------------------------------------- trail sampling ---
STATE['drawn'].clear()
trail.add(7, worm_handle(), lua_table('{ max = 8, every = 1, noise = 3 }'))
for i in range(6):
    for fn in MISSILE_FRAME:
        m = lua_table(
            '{ id = 7, x = %d, y = %d, vx = 1, vy = 2, phase = "post" }'
            % (100 + i, 100 + i * 2)
        )
        fn(m)
draw()
check('the ribbon trail draws from samples', len(STATE['drawn']) >= 2, str(len(STATE['drawn'])))
# A noisy ribbon is not a straight line: the middle point leaves the chord.
noisy = STATE['drawn'][0]['points']
if len(noisy) >= 3:
    a, b, mid = noisy[0], noisy[-1], noisy[len(noisy) // 2]
    dx, dy = b['x'] - a['x'], b['y'] - a['y']
    length = math.hypot(dx, dy) or 1.0
    off = abs((mid['x'] - a['x']) * dy - (mid['y'] - a['y']) * dx) / length
    check('the trail noise bends the ribbon', off > 0.2, f'{off:.2f} px off the chord')
else:
    check('the trail noise bends the ribbon', False, 'too few points')

# ------------------------------------------------- siblings of one bundle ---
# `wa._mod` is the component, not the bundle: the engine resolves a sheet
# through the other components of the same bundle, but `fx.install` registers one
# callback per component that calls it and paints only that component's effects.
# A bundle that installs from its first weapon therefore used to lose every
# effect its second weapon made, with no error at all: the saw's aura on a placed
# saw (px.saw_place), the death mark's thunder (px.marked_for_death). An effect
# whose component never installed is adopted by the installer sharing the longest
# id prefix with it, once, and the log names it.
wa._mod = 'px.saw_grenade'
install()


COUNT = [0]


def sibling(mod):
    """A ring made by `mod`, the callbacks that painted it, and its passes."""
    COUNT[0] += 1
    x, y = 1200.0 + 40 * COUNT[0], 5600.0
    wa._mod = mod
    item = fx.ring(
        lua_table('{ x = %d, y = %d, radius = 30, segments = 16 }' % (x, y))
    )
    painters, passes = set(), 0
    for index, fn in enumerate(DRAW):
        STATE['drawn'].clear()
        fn()
        for d in STATE['drawn']:
            n = len(d['points'])
            cx = sum(p['x'] for p in d['points']) / n
            cy = sum(p['y'] for p in d['points']) / n
            if abs(cx - x) < 12 and abs(cy - y) < 12:
                painters.add(index)
                passes += 1
    return item, painters, passes


own, own_painters, own_passes = sibling('px.saw_grenade')
placed, placed_painters, placed_passes = sibling('px.saw_place')
random_saw, random_painters, random_passes = sibling('px.saw_random')
foreign, foreign_painters, foreign_passes = sibling('otherpack.thing')
check(
    'a component that installed paints its own effect once',
    len(own_painters) == 1 and own_passes >= 1,
    f'{len(own_painters)} callbacks, {own_passes} passes',
)
check(
    'a sibling component effect is adopted by the installer',
    placed is not None and placed['mod'] == 'px.saw_grenade',
    str(placed['mod'] if placed is not None else None),
)
check(
    'and painted by exactly that one callback',
    placed_painters == own_painters and placed_passes == own_passes,
    f'{len(placed_painters)} callbacks, {placed_passes} passes',
)
check(
    'the same for a feature component',
    random_saw is not None and random_painters == own_painters and random_passes == own_passes,
    f"{random_saw['mod'] if random_saw is not None else None} {len(random_painters)} callbacks",
)
check(
    'an unrelated id is left alone and nothing paints it',
    foreign is not None and foreign['mod'] == 'otherpack.thing' and foreign_passes == 0,
    f"{foreign['mod'] if foreign is not None else None} {foreign_passes} passes",
)
check(
    'the log names an adopted component',
    any('px.saw_place' in line and 'drawn as px.saw_grenade' in line for line in LOGS),
    str(LOGS[-2:]),
)

# ------------------------------------------------ custom_explosion + emitter fixes ---
wa._mod = 'px.saw_grenade'
wa.world = wa.world or lua.table()
wa.world.blast = lambda o: 0
captured_burst = []
orig_burst = fx['burst']
def capture_burst(spec):
    captured_burst.append(dict(spec))
    return orig_burst(spec)
fx['burst'] = capture_burst
blast.explode(lua_table(
    '{ x = 400, y = 400, damage = 20, push = 50, hole = 20, destroy = true, '
    'effect = { radius = 60, core = 30, rainbow = true } }'
))
check(
    'blast.explode forwards core and rainbow to fx.burst',
    len(captured_burst) == 1 and captured_burst[0].get('core') == 30 and captured_burst[0].get('rainbow') is True,
    str(captured_burst[0] if captured_burst else 'none'),
)
fx['burst'] = orig_burst

DOSES.clear()
blast.explode(lua_table(
    '{ x = 1000, y = 1000, damage = 0, radius = 30, destroy = false, effect = false, sound = false, poison = 5 }'
))
check(
    'a damage-0 blast still doses every live worm inside its radius',
    DOSES == [5],
    str(DOSES),
)
DOSES.clear()
# The generated shape: no top-level radius, so the blast radius PX derives from
# `damage = 0` is 4 px. The cloud is the burst's own radius, and the dose has
# to cover it or a poison preset would only poison a worm standing on the pin.
blast.explode(lua_table(
    '{ x = 1000, y = 1000, damage = 0, destroy = false, sound = false, poison = 5, effect = { radius = 30 } }'
))
check(
    'a damage-0 poison cloud doses worms inside the burst radius',
    DOSES == [5],
    str(DOSES),
)
DOSES.clear()
blast.explode(lua_table(
    '{ x = 2000, y = 2000, damage = 0, destroy = false, sound = false, poison = 5, effect = { radius = 30 } }'
))
check(
    'a poison cloud outside its burst radius doses nobody',
    DOSES == [],
    str(DOSES),
)
DOSES.clear()
WORM['x'] = 1030.0
blast.explode(lua_table(
    '{ x = 1000, y = 1000, damage = 20, radius = 30, destroy = false, sound = false, poison = 5, effect = { radius = 10 } }'
))
check(
    'a damaging blast doses a worm its blast reaches outside the visual burst',
    DOSES == [5],
    str(DOSES),
)
WORM['x'] = 1000.0
DOSES.clear()
blast.explode(lua_table(
    '{ x = 2000, y = 2000, damage = 0, radius = 30, destroy = false, effect = false, sound = false, poison = 5 }'
))
check(
    'a poison cloud outside its radius doses nobody',
    DOSES == [],
    str(DOSES),
)
DOSES.clear()
blast.explode(lua_table(
    '{ x = 1000, y = 1000, damage = 0, radius = 30, destroy = false, effect = false, sound = false, poison = 5000 }'
))
check(
    'the custom blast clamps a poison dose to 1000',
    DOSES == [1000],
    str(DOSES),
)

th = fx.emitter(lua_table(
    '{ x = 300, y = 300, preset = "thunder", spark = true, glow = true, '
    'color = { r = 0, g = 0, b = 255 }, trail = { r = 255, g = 10, b = 20 } }'
))
check(
    'thunder emitter with explicit spark = true and glow = true enables both',
    th is not None and th['spark'] is not None and th['glow'] is not None,
    f"spark={th['spark'] if th else None}, glow={th['glow'] if th else None}",
)
check(
    'explicit emitter trail RGB is preserved over top-level color',
    th is not None and th['trail'] is not False and th['trail']['r'] == 255 and th['trail']['g'] == 10 and th['trail']['b'] == 20,
    f"trail={dict(th['trail']) if th and th['trail'] else None}",
)

# Multi-modal effects_sdk: trail styles & modes, star/spin_star burst + custom rebuffer, star emitter glow & ring
STATE['drawn'].clear()
STATE['quads'].clear()
helix_t = trail.add(9901, WORM, lua_table('{ style = "soft", mode = "helix", noise = 8, core_w = 6, glow_w = 10, every = 1 }'))
for step in range(4):
    trail.sample(9901, 100 + step * 10, 100, 10, 0)
    tick_actors()
draw()
helix_sprites = [d['sprite'] for d in STATE['drawn']]
check(
    'helix soft trail draws 4 soft ribbon passes (2 counter-phase strands)',
    len([s for s in helix_sprites if s == 'wf-lib/px/sprites/px_effects/beam_soft.png']) >= 2
    and len([s for s in helix_sprites if s == 'wf-lib/px/sprites/px_effects/beam_glow_soft.png']) >= 2,
    f'sprites={helix_sprites}',
)
trail.drop(9901)

STATE['drawn'].clear()
STATE['quads'].clear()
star_b = fx.burst(lua_table(
    '{ x = 250, y = 250, radius = 32, duration = 12, live = 20, smoke = false, '
    'style = "plasma", shape = "spin_star", points = 6, spin = 0.2, '
    'rebuffer = { at = 6, mode = "pulse", noise = 1.5, r = 100, g = 220, b = 255, fade = 0.65 } }'
))
for _ in range(7):
    tick_actors()
draw()
star_quads = [q for q in STATE['quads'] if q.get('sprite') == 'wf-lib/px/sprites/px_effects/star.png']
plasma_ribbons = [d for d in STATE['drawn'] if d.get('sprite') == 'wf-lib/px/sprites/px_effects/beam_plasma.png']
check(
    'spin_star plasma burst with pulse rebuffer at frame 6 draws plasma ribbons, fx.STAR quads, and positive forward fade',
    star_b is not None
    and star_b['fade'] > 0
    and len(plasma_ribbons) >= 2
    and len(star_quads) >= 2,
    f'fade={star_b["fade"] if star_b else None}, plasma={len(plasma_ribbons)}, star_quads={len(star_quads)}',
)

STATE['drawn'].clear()
STATE['quads'].clear()
star_em = fx.emitter(lua_table(
    '{ x = 150, y = 150, owner = WORM, style = "soft", spark = false, reach = false, trail = false, '
    'glow = { shape = "spin_star", spin = 0.2 }, ring = { radius = 24, shape = "star", star_points = 6 } }'
))
tick_actors()
draw()
em_star_quads = [q for q in STATE['quads'] if q.get('sprite') == 'wf-lib/px/sprites/px_effects/star.png']
em_soft_rings = [d for d in STATE['drawn'] if d.get('sprite') == 'wf-lib/px/sprites/px_effects/beam_soft.png']
check(
    'emitter with spin_star glow and soft star ring draws fx.STAR quads and soft ribbons',
    star_em is not None and len(em_star_quads) >= 1 and len(em_soft_rings) >= 1,
    f'star_quads={len(em_star_quads)}, soft_rings={len(em_soft_rings)}',
)
if star_em is not None:
    star_em['remove'](star_em)
if th is not None:
    th['remove'](th)

# Expire earlier bursts before testing glow-only burst
for _ in range(30):
    tick_actors()

# Glow-only burst (shape = "none") + independent orb glow + rainbow color cycling
STATE['drawn'].clear()
STATE['quads'].clear()
glow_only_b = fx.burst(lua_table(
    '{ x = 720, y = 720, radius = 36, duration = 16, live = 16, smoke = false, '
    'rainbow = true, shape = "none", glow = { shape = "orb", scale = 2.4, expand = 1.2, inner = true } }'
))
colors_seen = set()
tick_actors()
draw()
glow_only_ribbons = [
    d for d in STATE['drawn']
    if d['points'] and abs(d['points'][0]['x'] - 720.0) < 90.0 and abs(d['points'][0]['y'] - 720.0) < 90.0
]
glow_only_quads = [
    q for q in STATE['quads']
    if 'glow.png' in str(q.get('sprite')) and abs(q['x'] - 720.0) < 90.0 and abs(q['y'] - 720.0) < 90.0
]
STATE['drawn'].clear()
STATE['quads'].clear()
ring_rainbow_b = fx.burst(lua_table(
    '{ x = 720, y = 720, radius = 30, duration = 20, live = 20, smoke = false, rainbow = true, shape = "ring" }'
))
for _ in range(5):
    tick_actors()
    draw()
    for d in STATE['drawn']:
        for pt in d['points']:
            if pt.get('color') is not None:
                colors_seen.add(int(pt['color']))
check(
    'shape = "none" glow-only burst draws zero texbeam ribbons and renders independent orb glow quads',
    glow_only_b is not None and len(glow_only_ribbons) == 0 and len(glow_only_quads) >= 2,
    f'ribbons={len(glow_only_ribbons)}, orb_quads={len(glow_only_quads)}',
)
check(
    'rainbow = true cycles burst ribbon color across 50 Hz ticks',
    len(colors_seen) >= 2,
    f'distinct_colors={len(colors_seen)}',
)
if glow_only_b is not None:
    glow_only_b['dead'] = True
if ring_rainbow_b is not None:
    ring_rainbow_b['dead'] = True

# fx.mine forwards ring, color, rainbow, style cleanly
mine_rec = lua_table('{ id = 4401, x = 310, y = 410 }')
MINES.append(mine_rec)
mine_em, mine_tr = fx.mine(lua_table('{ target = wa.mines.all()[1], style = "soft", color = { r = 80, g = 220, b = 255 }, rainbow = true, ring = { radius = 16, shape = "star", speed = 0.2 }, spark = false, reach = false, glow = true, trail = false }'))
STATE['drawn'].clear()
STATE['quads'].clear()
tick_actors()
draw()
mine_rings = [d for d in STATE['drawn'] if 'beam_soft.png' in str(d.get('sprite'))]
check(
    'fx.mine forwards style, color, rainbow and star ring options to tracked mine emitter',
    mine_em is not None and len(mine_rings) >= 1,
    f'mine_rings={len(mine_rings)}',
)
if mine_em is not None:
    mine_em['dead'] = True
if mine_tr is not None:
    mine_tr['release']()

# custom_explosion on_taze_mine invokes callback on mine within radius instead of arm()
tazed_mines = []
blast.explode(lua_table(
    '{ x = 300, y = 400, radius = 40, damage = 20, push = 40, hole = 16, destroy = true, '
    'effect = false, sound = false }'
), )
# Register a second blast call with on_taze_mine through Lua wrapper
lua.globals()['_rec_taze_mine'] = lambda m: tazed_mines.append(int(m['id']))
blast.explode(lua.eval('{ x = 300, y = 400, radius = 40, damage = 20, push = 40, hole = 16, destroy = false, effect = false, sound = false, on_taze_mine = function(m) _rec_taze_mine(m) end }'))
check(
    'custom_explosion invokes on_taze_mine for mines inside blast radius',
    tazed_mines == [4401],
    f'tazed_mines={tazed_mines}',
)
MINES.clear()

# Expire earlier smoke puffs so only this fx.smoke instance draws
for _ in range(60):
    tick_actors()

# fx.smoke batches all smoke puffs into a single brush:boxes call
STATE['quads'].clear()
STATE['brush_calls']['box'] = 0
STATE['brush_calls']['boxes'] = 0
sm_test = fx.smoke(lua_table('{ x = 400, y = 400, owner = WORM, kinds = 2, count = 5 }'))
tick_actors()
draw()
smoke_quads = [q for q in STATE['quads'] if 'cloud.png' in str(q.get('sprite'))]
check(
    'fx.smoke emits all smoke puffs via a single brush:boxes call',
    sm_test is not None and len(smoke_quads) == 10 and STATE['brush_calls']['boxes'] == 1,
    f'smoke_quads={len(smoke_quads)}, brush_calls={STATE["brush_calls"]}',
)
if sm_test is not None:
    sm_test['remove'](sm_test)
    tick_actors()

print()
if FAILED:
    print(f'{len(FAILED)} check(s) failed')
    sys.exit(1)
print('all checks passed')
