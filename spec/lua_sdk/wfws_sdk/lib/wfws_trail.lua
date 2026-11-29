-- wfws_trail.lua: custom brush particle trails for the flight sprite builder.
--
-- One pool per role. A pool owns a wa.draw.brush made at install time (the
-- brush remembers the component that created it), flat SoA arrays for every
-- particle, and one reused buffer for brush:boxes. Nothing here allocates a
-- table per particle or per drawn frame.
--
-- Simulation is driven from two places, both idempotent for a world frame:
-- M.emit advances first so a headless missile_frame harness sees the same
-- particles as the renderer, and FRAME_FINISH advances lingering smoke after
-- the missile itself is gone.
--
-- Pure data and functions at load: wa is touched only inside M.create and the
-- callbacks it registers.

local M = {}

local POOLS = {}
local POOL_COUNT = 0
local LAST_STEP = -1
local STEP_HOOKED = false
local DRAW_HOOKED = false
local FIRE_HOOKED = false
local RELEASE_HOOKED = false
local FIRE_LISTENERS = {}
local FIRE_COUNT = 0
local FIRE_MSG_COUNT = 0
local SPACE_COUNT = 0
local SPACE_HELD = false
local LAST_POLL = -1
local WARNED_NO_FIRE_MSG = false
local WARNED_NO_RELEASE_MSG = false
local U32 = 4294967296.0

local function frame_now()
  return (wa.world.frame and wa.world.frame()) or 0
end

-- 0 <= r < 1 from WA's only deterministic random source.
local function rand()
  return wa.random() / U32
end

local function clamp(v, lo, hi)
  if v < lo then return lo end
  if v > hi then return hi end
  return v
end

local function num(v, fallback)
  if type(v) == "number" then return v end
  return fallback
end

local function color_byte(v)
  local n = math.floor(num(v, 255) + 0.5)
  if n < 0 then return 0 end
  if n > 255 then return 255 end
  return n
end

-- Layered depth as a number. Generator emits wa.depth.*, but an imported or
-- hand written bundle may carry the band name.
local function depth_value(v)
  local d = wa.depth or {}
  if type(v) == "string" then
    if v == "BEHIND" then return d.BEHIND or 0x0 end
    if v == "FRONT" then return d.FRONT or 0x20000 end
    return d.EFFECTS or 0x10000
  end
  if type(v) == "number" then return v end
  return d.EFFECTS or 0x10000
end

-- Six sector hue wheel. No HSV table, no table allocation.
local function hue_rgb(h)
  local x = h * 6.0
  local sector = math.floor(x)
  local f = x - sector
  if sector < 1 then return 255, math.floor(f * 255), 0
  elseif sector < 2 then return math.floor((1 - f) * 255), 255, 0
  elseif sector < 3 then return 0, 255, math.floor(f * 255)
  elseif sector < 4 then return 0, math.floor((1 - f) * 255), 255
  elseif sector < 5 then return math.floor(f * 255), 0, 255
  else return 255, 0, math.floor((1 - f) * 255) end
end

local function step_all(now)
  if now == nil then now = frame_now() end
  if now <= LAST_STEP then return end
  LAST_STEP = now
  for p = 1, POOL_COUNT do
    local pool = POOLS[p]
    local n = pool.n
    local i = 1
    while i <= n do
      local age = pool.page[i] + 1
      if age >= pool.plife[i] then
        if i ~= n then
          pool.px[i] = pool.px[n]
          pool.py[i] = pool.py[n]
          pool.pvx[i] = pool.pvx[n]
          pool.pvy[i] = pool.pvy[n]
          pool.page[i] = pool.page[n]
          pool.plife[i] = pool.plife[n]
          pool.prot[i] = pool.prot[n]
          pool.pspin[i] = pool.pspin[n]
          pool.pframe0[i] = pool.pframe0[n]
        end
        n = n - 1
      else
        pool.page[i] = age
        local drag = pool.drag
        pool.pvx[i] = pool.pvx[i] * drag
        pool.pvy[i] = pool.pvy[i] * drag + pool.gravity
        pool.px[i] = pool.px[i] + pool.pvx[i]
        pool.py[i] = pool.py[i] + pool.pvy[i]
        pool.prot[i] = pool.prot[i] + pool.pspin[i]
        i = i + 1
      end
    end
    pool.n = n
  end
end

local function frame_for(pool, i, t)
  local first = pool.start_frame or 0
  local usable = pool.frames - first
  if usable <= 1 then return first end
  local mode = pool.play_mode
  if mode == "loop" then
    return first + (math.floor((pool.page[i] / 50) * pool.fps) % usable)
  elseif mode == "pingpong" then
    local span = 2 * usable - 2
    local k = math.floor(t * span) % span
    if k < usable then return first + k end
    return first + (span - k)
  elseif mode == "random" then
    return first + pool.pframe0[i]
  end
  return first + math.min(usable - 1, math.floor(t * usable))
end

local function draw_all()
  local frac = 0
  if wa.draw.fraction then
    local ok, value = pcall(wa.draw.fraction)
    if ok and type(value) == "number" then frac = clamp(value, 0, 1) end
  end
  for p = 1, POOL_COUNT do
    local pool = POOLS[p]
    local n = pool.n
    if n > 0 and pool.brush then
      local out = 0
      local buf = pool.buf
      local r0, g0, b0 = pool.r0, pool.g0, pool.b0
      local r1, g1, b1 = pool.r1, pool.g1, pool.b1
      local has_end = pool.has_end
      local rainbow = pool.rainbow
      local now = LAST_STEP > 0 and LAST_STEP or 0
      for i = 1, n do
        local t = clamp((pool.page[i] + frac) / pool.plife[i], 0, 1)
        local scale = pool.scale_start + (pool.scale_end - pool.scale_start) * t
        local w = pool.cell_w * scale
        local h = pool.cell_h * scale
        local alpha = clamp(pool.alpha_start + (pool.alpha_end - pool.alpha_start) * t, 0, 1)
        local a = math.floor(alpha * 255 + 0.5)
        if a > 0 and w >= 0.5 and h >= 0.5 then
          local r, g, b
          if rainbow then
            local hue = (now * 0.04 + i * 0.02) % 1
            r, g, b = hue_rgb(hue)
          elseif has_end then
            r = math.floor(r0 + (r1 - r0) * t + 0.5)
            g = math.floor(g0 + (g1 - g0) * t + 0.5)
            b = math.floor(b0 + (b1 - b0) * t + 0.5)
          else
            r, g, b = r0, g0, b0
          end
          local o = out * 7
          buf[o + 1] = pool.px[i] + pool.pvx[i] * frac
          buf[o + 2] = pool.py[i] + pool.pvy[i] * frac
          buf[o + 3] = w
          buf[o + 4] = h
          buf[o + 5] = pool.prot[i] + pool.pspin[i] * frac
          buf[o + 6] = frame_for(pool, i, t)
          buf[o + 7] = (a << 24) | (color_byte(r) << 16) | (color_byte(g) << 8) | color_byte(b)
          out = out + 1
        end
      end
      if out > 0 then pool.brush:boxes(buf, out) end
    end
  end
end

local function clamp_aim(aim, clamp_cfg)
  local a = num(aim, 0.5)
  if type(clamp_cfg) ~= "table" then return a end
  local lo = clamp_cfg.lo
  local hi = clamp_cfg.hi
  if lo == nil and clamp_cfg.down ~= nil then
    lo = 0.5 - clamp(num(clamp_cfg.down, 60), 0, 90) / 180.0
  end
  if hi == nil and clamp_cfg.up ~= nil then
    hi = 0.5 + clamp(num(clamp_cfg.up, 60), 0, 90) / 180.0
  end
  if lo ~= nil and a < lo then a = lo end
  if hi ~= nil and a > hi then a = hi end
  return a
end

--- Compute barrel muzzle position and outward aim angle (degrees) from a worm.
--- Mirrors `emitter_muzzle` and `worm_hold.rs`: `forward` extends along the
--- barrel, positive `side` sits above the barrel on both facings, and `lift`
--- shifts in world Y.
function M.muzzle(worm, forward, side, lift, aim_clamp)
  if type(forward) == "table" then
    local o = forward
    forward, side, lift, aim_clamp = o.forward, o.side, o.lift, o.aim_clamp
  end
  local fwd = num(forward, 0)
  local sd = num(side, 0)
  local lf = num(lift, 0)
  local aim = clamp_aim(worm and worm.aim, aim_clamp)
  local facing = (worm and worm.facing or 1) < 0 and -1 or 1
  local a = aim * math.pi
  local s, c = wa.math.sin(a), wa.math.cos(a)
  local x = (worm and worm.x or 0) + facing * s * fwd + facing * c * sd
  local y = (worm and worm.y or 0) + c * fwd - s * sd + lf
  local deg = math.deg(wa.math.atan(c, facing * s))
  return x, y, deg, facing
end

local function write_particle(pool, sx, sy, pvx, pvy, rot, r2, r3)
  local i
  if pool.n < pool.cap then
    pool.n = pool.n + 1
    i = pool.n
  else
    pool.cursor = (pool.cursor % pool.cap) + 1
    i = pool.cursor
  end
  local spin = math.rad(pool.spin_min + (pool.spin_max - pool.spin_min) * r3)
  local life = math.floor(pool.life * (1 + ((r2 * 2) - 1) * pool.life_jitter) + 0.5)
  if life < 2 then life = 2 end
  if life > 180 then life = 180 end

  pool.px[i] = sx
  pool.py[i] = sy
  pool.pvx[i] = pvx
  pool.pvy[i] = pvy
  pool.page[i] = 0
  pool.plife[i] = life
  pool.prot[i] = rot
  pool.pspin[i] = spin
  local usable = math.max(1, pool.frames - (pool.start_frame or 0))
  pool.pframe0[i] = usable > 1 and wa.random(0, usable - 1) or 0
end

--- Trigger a muzzle FX target (particle pool or callback `fn(mx, my, deg, worm, facing)`).
function M.trigger(target, worm, opts)
  opts = type(opts) == "table" and opts or {}
  local mx, my, dir_deg, facing = M.muzzle(worm, opts)
  local out_deg = dir_deg + num(opts.angle_offset, 0) * facing
  if type(target) == "function" then
    target(mx, my, out_deg, worm, facing)
    return 1
  elseif type(target) == "table" then
    return M.burst(target, num(opts.count, 10), mx, my, out_deg, facing, opts.spread, opts.speed)
  end
  return 0
end

local function active_turn_worm(worm_arg)
  if worm_arg ~= nil then
    if worm_arg.turn and (worm_arg.hp == nil or worm_arg.hp > 0) then
      return worm_arg
    end
    return nil
  end
  if wa.worms and wa.worms.all then
    local worms = wa.worms.all()
    for i = 1, #worms do
      local w = worms[i]
      if w.turn and (w.hp == nil or w.hp > 0) then return w end
    end
  end
  return nil
end

local function dispatch_fire(kind, worm_arg)
  if FIRE_COUNT <= 0 then return end
  local worm = active_turn_worm(worm_arg)
  if not worm then return end
  local now = frame_now()
  local weapon = worm.weapon
  for i = 1, FIRE_COUNT do
    local L = FIRE_LISTENERS[i]
    if L and L.active and L.msg == kind then
      if (not L.weapons or (weapon ~= nil and L.weapons[weapon])) and L.last_frame ~= now then
        if kind == "fire" then
          L.fire_msg_frame = now
          L.fire_msg_worm = worm.id
          L.burst_worm = worm.id
          L.burst_weapon = weapon
          L.burst_sf = 0
        end
        L.last_frame = now
        M.trigger(L.target, worm, L)
      end
    end
  end
end

-- Track WA's native repeat-fire counter (`worm.shots_fired` vs `shots_to_fire`) so
-- vanilla multi-bullet guns (`uzi`, `minigun`, `handgun`, `flame_thrower`) spawn muzzle
-- FX on every round without attaching `on_fire` (which would eat native WA bullets).
local function poll_native_repeat_fire(now)
  if FIRE_MSG_COUNT <= 0 then return end
  local worm = active_turn_worm(nil)
  if not worm then return end
  local wid = worm.id
  local wep = worm.weapon
  local sf = worm.shots_fired or 0
  local stf = worm.shots_to_fire or 0
  for i = 1, FIRE_COUNT do
    local L = FIRE_LISTENERS[i]
    if L and L.active and L.msg == "fire" and L.repeat_burst then
      if not L.weapons or (wep ~= nil and L.weapons[wep]) then
        if L.burst_worm ~= wid or L.burst_weapon ~= wep then
          L.burst_worm = wid
          L.burst_weapon = wep
          L.burst_sf = sf
          L.fire_msg_frame = nil
          L.fire_msg_worm = nil
        else
          local prev_sf = L.burst_sf or 0
          if sf < prev_sf then
            L.burst_sf = sf
            L.fire_msg_frame = nil
          elseif sf > prev_sf then
            L.burst_sf = sf
            if stf > 1 then
              local skip_first = sf == 1 and L.fire_msg_frame ~= nil and L.fire_msg_worm == wid
                and (now - L.fire_msg_frame) <= 20
              if skip_first then
                L.fire_msg_frame = nil
              elseif L.last_frame ~= now then
                L.last_frame = now
                M.trigger(L.target, worm, L)
              end
            end
          end
        end
      elseif L.burst_worm == wid then
        L.burst_sf = 0
        L.burst_weapon = nil
        L.fire_msg_frame = nil
        L.fire_msg_worm = nil
      end
    end
  end
end

local function ensure_hooks()
  if not STEP_HOOKED then
    STEP_HOOKED = true
    wa.on.worm_message(function()
      local now = frame_now()
      step_all(now)
      if now > LAST_POLL then
        LAST_POLL = now
        if SPACE_COUNT > 0 and wa.world and wa.world.keys then
          local keys = wa.world.keys()
          local space = keys and keys.space and true or false
          if space and not SPACE_HELD then
            dispatch_fire("space", nil)
          end
          SPACE_HELD = space
        end
        if FIRE_MSG_COUNT > 0 then
          poll_native_repeat_fire(now)
        end
      end
    end, { msgs = { wa.msg.FRAME_FINISH } })
  end
  if not DRAW_HOOKED and wa.draw and wa.draw.brush then
    DRAW_HOOKED = true
    wa.on.draw(function() draw_all() end)
  end
end

local function spawn(pool, id, x, y, vx, vy, drawn_deg, facing)
  local r = rand()
  local r2 = rand()
  local r3 = rand()

  local ox, oy = pool.off_x, pool.off_y
  if facing < 0 then ox = -ox end
  local heading = math.rad(drawn_deg)
  local hc, hs = wa.math.cos(heading), wa.math.sin(heading)
  local sx = x + ox * hc - oy * hs
  local sy = y + ox * hs + oy * hc

  local jitter = pool.jitter
  if jitter > 0 then
    local ja = r2 * math.pi * 2
    local jr = r3 * jitter
    sx = sx + wa.math.cos(ja) * jr
    sy = sy + wa.math.sin(ja) * jr
  end

  local speed2 = vx * vx + vy * vy
  local base_ang
  if speed2 > 0.000001 then
    base_ang = wa.math.atan(-vy, -vx)
  else
    base_ang = heading + math.pi
  end
  local spread = math.rad(pool.spread)
  local ang = base_ang + (r - 0.5) * spread
  local mag = (pool.speed / 100.0) * (0.7 + 0.6 * r2)
  local pvx = vx * pool.inherit + wa.math.cos(ang) * mag
  local pvy = vy * pool.inherit + wa.math.sin(ang) * mag

  local rot = 0
  local rotate = pool.rotate
  if rotate == "random" then
    rot = rand() * math.pi * 2
  elseif rotate == "align" then
    rot = ang
  elseif rotate == "missile" or rotate == "direction" then
    rot = heading
  end

  write_particle(pool, sx, sy, pvx, pvy, rot, r2, r3)
end

--- Build one role's pool. Must run inside install(), where wa.draw.brush knows
--- the component that owns the sheet.
function M.create(spec)
  if type(spec) ~= "table" or type(spec.sheet) ~= "string" then return nil end
  ensure_hooks()
  local cap = math.floor(clamp(num(spec.max_particles, 160), 16, 512) + 0.5)
  local frames = math.floor(clamp(num(spec.frames, 1), 1, 64) + 0.5)
  local start_frame = math.floor(clamp(num(spec.start_frame, 0), 0, math.max(0, frames - 1)) + 0.5)
  local pool = {
    cap = cap,
    n = 0,
    cursor = 0,
    cell_w = clamp(num(spec.cell_w, 16), 1, 512),
    cell_h = clamp(num(spec.cell_h, 16), 1, 512),
    frames = frames,
    start_frame = start_frame,
    play_mode = spec.play_mode or "lifetime",
    fps = clamp(num(spec.fps, 15), 1, 60),
    power = clamp(num(spec.power, 25), 0, 100),
    speed = clamp(num(spec.speed, 120), 0, 500),
    bubbles = clamp(num(spec.bubbles, 0), 0, 16),
    life = math.floor(clamp(num(spec.life, 24), 2, 180) + 0.5),
    life_jitter = clamp(num(spec.life_jitter, 0.2), 0, 0.8),
    scale_start = clamp(num(spec.scale_start, 1), 0.1, 6),
    scale_end = clamp(num(spec.scale_end, 0.15), 0, 6),
    alpha_start = clamp(num(spec.alpha_start, 0.9), 0, 1),
    alpha_end = clamp(num(spec.alpha_end, 0), 0, 1),
    rotate = spec.rotate or "random",
    spin_min = clamp(num(spec.spin_min, -4), -30, 30),
    spin_max = clamp(num(spec.spin_max, 4), -30, 30),
    gravity = clamp(num(spec.gravity, -0.04), -2, 2),
    drag = clamp(num(spec.drag, 0.94), 0.75, 1),
    spread = clamp(num(spec.spread, 28), 0, 360),
    jitter = clamp(num(spec.jitter, 2), 0, 24),
    inherit = clamp(num(spec.inherit_vel, 0.15), -0.5, 1),
    off_x = clamp(num(spec.offset_x, 0), -128, 128),
    off_y = clamp(num(spec.offset_y, 0), -128, 128),
    r0 = color_byte(spec.r),
    g0 = color_byte(spec.g),
    b0 = color_byte(spec.b),
    r1 = color_byte(spec.r_end or spec.r),
    g1 = color_byte(spec.g_end or spec.g),
    b1 = color_byte(spec.b_end or spec.b),
    has_end = spec.r_end ~= nil,
    rainbow = spec.rainbow == true,
    blend = spec.blend == "add" and "add" or "alpha",
    depth = depth_value(spec.depth),
    acc = {},
    last_x = {},
    last_y = {},
    buf = {},
    -- Flat SoA arrays. The constructor below fills them; a nil array here
    -- would make the first spawn (and every draw) fail at run time.
    px = {},
    py = {},
    pvx = {},
    pvy = {},
    page = {},
    plife = {},
    prot = {},
    pspin = {},
    pframe0 = {},
    sheet = spec.sheet,
  }
  for i = 1, cap do
    pool.px[i] = 0
    pool.py[i] = 0
    pool.pvx[i] = 0
    pool.pvy[i] = 0
    pool.page[i] = 0
    pool.plife[i] = 1
    pool.prot[i] = 0
    pool.pspin[i] = 0
    pool.pframe0[i] = 0
  end
  for i = 1, cap * 7 do pool.buf[i] = 0 end
  if wa.draw and wa.draw.brush then
    local ok, brush = pcall(wa.draw.brush, {
      sprite = spec.sheet,
      blend = pool.blend,
      depth = pool.depth,
    })
    if ok then pool.brush = brush end
  end
  POOL_COUNT = POOL_COUNT + 1
  POOLS[POOL_COUNT] = pool
  return pool
end

--- Emit this frame's particles and advance every live pool exactly once.
function M.emit(pool, id, x, y, vx, vy, drawn_deg, facing, now)
  if not pool or type(pool.acc) ~= "table" then return end
  step_all(now or frame_now())
  local px, py = pool.last_x[id], pool.last_y[id]
  pool.last_x[id] = x
  pool.last_y[id] = y
  local rate = pool.power / 25.0
  if rate <= 0 then return end
  local acc = (pool.acc[id] or 0) + rate
  local count = math.floor(acc)
  pool.acc[id] = acc - count
  if count <= 0 then return end
  if count > 1 and px ~= nil and py ~= nil then
    local dx, dy = x - px, y - py
    if dx * dx + dy * dy <= 16384 then
      for k = 1, count do
        local frac = k / count
        spawn(pool, id, px + dx * frac, py + dy * frac, vx, vy, drawn_deg, facing)
      end
      return
    end
  end
  for k = 1, count do
    spawn(pool, id, x, y, vx, vy, drawn_deg, facing)
  end
end

--- Spawn one directional particle burst immediately along `dir_deg`.
--- Returns the number of particles spawned.
function M.burst(pool, count, x, y, dir_deg, facing, spread_deg, speed_override)
  if not pool or type(pool.px) ~= "table" then return 0 end
  step_all(frame_now())
  local n = math.floor(clamp(num(count, 10), 0, pool.cap) + 0.5)
  if n <= 0 then return 0 end
  local dir_rad = math.rad(num(dir_deg, 0))
  local spread_rad = math.rad(clamp(num(spread_deg, pool.spread), 0, 360))
  local spd = clamp(num(speed_override, pool.speed), 0, 500)
  local face = (facing or 1) < 0 and -1 or 1
  local off_x, off_y = pool.off_x or 0, pool.off_y or 0
  if face < 0 then off_x = -off_x end
  local dc, ds = wa.math.cos(dir_rad), wa.math.sin(dir_rad)
  local base_x = num(x, 0) + off_x * dc - off_y * ds
  local base_y = num(y, 0) + off_x * ds + off_y * dc
  local jitter = pool.jitter or 0
  local rotate = pool.rotate
  for _ = 1, n do
    local r = rand()
    local r2 = rand()
    local r3 = rand()
    local sx, sy = base_x, base_y
    if jitter > 0 then
      local ja = r2 * math.pi * 2
      local jr = r3 * jitter
      sx = sx + wa.math.cos(ja) * jr
      sy = sy + wa.math.sin(ja) * jr
    end
    local ang = dir_rad + (r - 0.5) * spread_rad
    local mag = (spd / 100.0) * (0.7 + 0.6 * r2)
    local pvx = wa.math.cos(ang) * mag
    local pvy = wa.math.sin(ang) * mag
    local rot = 0
    if rotate == "random" then
      rot = rand() * math.pi * 2
    elseif rotate == "align" then
      rot = ang
    elseif rotate == "direction" or rotate == "missile" then
      rot = dir_rad
    end
    write_particle(pool, sx, sy, pvx, pvy, rot, r2, r3)
  end
  return n
end

local function ensure_fire_hook(kind)
  ensure_hooks()
  if kind == "fire" then
    if FIRE_HOOKED then return end
    local msg = wa.msg and wa.msg.FIRE_WEAPON
    if msg == nil then
      if not WARNED_NO_FIRE_MSG and wa.log then
        WARNED_NO_FIRE_MSG = true
        wa.log("wfws_trail.on_fire: wa.msg.FIRE_WEAPON is unavailable")
      end
      return
    end
    FIRE_HOOKED = true
    wa.on.worm_message(function(worm)
      dispatch_fire("fire", worm)
    end, { msgs = { msg } })
  elseif kind == "release" then
    if RELEASE_HOOKED then return end
    local msg = wa.msg and (wa.msg.WEAPON_RELEASED or wa.msg.RELEASE_WEAPON)
    if msg == nil then
      if not WARNED_NO_RELEASE_MSG and wa.log then
        WARNED_NO_RELEASE_MSG = true
        wa.log("wfws_trail.on_fire: wa.msg.WEAPON_RELEASED is unavailable")
      end
      return
    end
    RELEASE_HOOKED = true
    wa.on.worm_message(function(worm)
      dispatch_fire("release", worm)
    end, { msgs = { msg } })
  end
end

--- Register a passive fire listener for a particle pool or a callback function.
function M.on_fire(target, opts)
  if (type(target) ~= "table" and type(target) ~= "function") or type(opts) ~= "table" then
    return nil
  end
  local kind = opts.msg or "fire"
  if kind ~= "fire" and kind ~= "release" and kind ~= "space" then kind = "fire" end
  local weapons = nil
  if type(opts.weapon) == "string" then
    weapons = { [opts.weapon] = true }
  elseif type(opts.weapon) == "table" then
    weapons = {}
    for i = 1, #opts.weapon do
      local id = opts.weapon[i]
      if type(id) == "string" then weapons[id] = true end
    end
  end
  local listener = {
    active = true,
    target = target,
    msg = kind,
    repeat_burst = opts.repeat_burst ~= false,
    weapons = weapons,
    count = num(opts.count, 10),
    forward = num(opts.forward, 0),
    side = num(opts.side, 0),
    lift = num(opts.lift, 0),
    spread = opts.spread,
    speed = opts.speed,
    angle_offset = num(opts.angle_offset, 0),
    aim_clamp = opts.aim_clamp,
    last_frame = -1,
    burst_worm = nil,
    burst_weapon = nil,
    burst_sf = 0,
    fire_msg_frame = nil,
    fire_msg_worm = nil,
  }
  FIRE_COUNT = FIRE_COUNT + 1
  FIRE_LISTENERS[FIRE_COUNT] = listener
  if kind == "space" then
    SPACE_COUNT = SPACE_COUNT + 1
    ensure_hooks()
  else
    FIRE_MSG_COUNT = FIRE_MSG_COUNT + (kind == "fire" and 1 or 0)
    ensure_fire_hook(kind)
  end
  return listener
end

function M.off_fire(handle)
  if type(handle) ~= "table" or not handle.active then return false end
  handle.active = false
  if handle.msg == "space" and SPACE_COUNT > 0 then
    SPACE_COUNT = SPACE_COUNT - 1
  elseif handle.msg == "fire" and FIRE_MSG_COUNT > 0 then
    FIRE_MSG_COUNT = FIRE_MSG_COUNT - 1
  end
  local w = 0
  for i = 1, FIRE_COUNT do
    local L = FIRE_LISTENERS[i]
    if L and L.active then
      w = w + 1
      FIRE_LISTENERS[w] = L
    end
  end
  for i = w + 1, FIRE_COUNT do FIRE_LISTENERS[i] = nil end
  FIRE_COUNT = w
  return true
end

--- Drop a missile's fractional accumulator. The particles it already made
--- stay alive and keep fading.
function M.forget(pool, id)
  if not pool then return end
  if pool.acc then pool.acc[id] = nil end
  if pool.last_x then pool.last_x[id] = nil end
  if pool.last_y then pool.last_y[id] = nil end
end

function M.forget_all(id)
  for p = 1, POOL_COUNT do
    local pool = POOLS[p]
    if pool.acc then pool.acc[id] = nil end
    if pool.last_x then pool.last_x[id] = nil end
    if pool.last_y then pool.last_y[id] = nil end
  end
end

--- Clear every pool and listener. Harnesses call this between cases.
function M.reset()
  POOLS = {}
  POOL_COUNT = 0
  LAST_STEP = -1
  FIRE_LISTENERS = {}
  FIRE_COUNT = 0
  FIRE_MSG_COUNT = 0
  SPACE_COUNT = 0
  SPACE_HELD = false
  LAST_POLL = -1
end

--- Advance from a harness that only calls missile_frame callbacks.
function M.step(now)
  step_all(now or frame_now())
end

return M
