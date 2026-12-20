import {
  abs,
  atan,
  buffer,
  clamp,
  composer,
  cos,
  dot,
  dt,
  exp,
  first,
  fract,
  length,
  max,
  min,
  mix,
  normalize,
  picture,
  pointers,
  pow,
  range,
  shader,
  sin,
  size,
  smoothstep,
  time,
  values,
  vec2,
  vec3,
  vec4,
} from 'claude-code/shader'
import type { Buffer, vec2 as Vec2, vec3 as Vec3, vec4 as Vec4 } from 'claude-code/shader'

// A chunky orange Claude in a crocheted kippah, like a 3D-printed figure,
// standing on the top-left corner of the prompt box, and a cartoon whip
// beside it. A press on either cracks the whip, and the lash always lands on
// Claude's head: it squeezes its eyes shut (> <), flinches, flaps its arms,
// its kippah hops, and a few sparks fly out.
//
// Space: one unit is UNIT points; the origin is where Claude's feet meet the
// top of the prompt; x right, y up, z toward the viewer.

const UNIT = 12
const ORIGIN_X = 6.6 // units in from the prompt's left edge
const PI = 3.14159265
// The crack starts when the press lifts, as the engine's click (which plays
// the sound) does, so picture and sound start together.
const IMPACT = 0.15 // seconds after the click, when the lash lands
const COCK = 0.05 // the wrist cocks back until here
const ROLL = 0.11 // the lash rolls over the top until here
const HOLD = 0.26 // it rests on the target until here

const v = values({ working: [0, 1] })

// ------------------------------------------------------------------ state
// Two texels. The first: x the time of the last crack, y the hype (grows per
// crack, fades), z the idle sway's phase. The second: x the streak (cracks in
// a row, each within STREAK_GAP of the last), y when the crying last got a
// reason (STREAK_CRY cracks in a row, and each one after).

const STREAK_GAP = 0.3 // seconds between cracks that keep a streak going
const STREAK_CRY = 10 // cracks in a row that make Claude cry

/** 1 when a press over Claude or the whip lifted on this frame. */
function cracked(last: number): number {
  const left = composer.x * size.x
  const top = composer.w * size.y
  let hit = 0
  for (const ptr of pointers) {
    // A press, on its first frame after lifting; a click a moment ago is the same one.
    if (ptr.down > 0.5 && ptr.gone > 0 && ptr.gone <= dt + 0.001 && time - last > 0.05) {
      const q = vec2((ptr.at.x - left) / UNIT - ORIGIN_X, (ptr.at.y - top) / UNIT)
      const onPet = abs(q.x) < 6 && q.y > -0.5 && q.y < 10.5
      const onWhip = q.x >= 6 && q.x < 24 && q.y > -0.5 && q.y < 9
      if (onPet || onWhip) hit = 1
    }
  }

  return hit
}

const state: Buffer = buffer({ size: [2, 1], float: 32, filter: 'nearest' }, p => {
  const s = state.at(vec2(0, 0))
  const k = state.at(vec2(1, 0))
  let last = s.x
  let hype = s.y
  let phase = s.z
  let streak = k.x
  let cry = k.y
  if (first) {
    last = -100
    hype = 0
    phase = 0
    streak = 0
    cry = -100
  }
  const hit = cracked(last)

  if (p.cell.x > 0.5) {
    if (hit > 0.5) {
      streak = time - last <= STREAK_GAP ? streak + 1 : 1
      if (streak >= STREAK_CRY) cry = time
    } else if (time - last > STREAK_GAP) {
      streak = 0
    }

    return vec4(streak, cry, 0, 1)
  }

  if (hit > 0.5) {
    last = time
    hype = min(hype + 1, 5)
  }
  hype = max(hype - 0.3 * dt, 0)
  const busy = max(v.working, min(hype, 1))
  phase = phase + dt * mix(0.7, 2.0, busy) * (1 + 0.4 * hype)

  return vec4(last, hype, phase, 1)
})

// ------------------------------------------------------------------ helpers

function easeOut(k: number): number {
  return 1 - (1 - k) * (1 - k)
}

function ease(k: number): number {
  const c = clamp(k, 0, 1)

  return c * c * (3 - 2 * c)
}

function hash(n: number): number {
  return fract(sin(n * 12.9898) * 43758.5453)
}

function sdBox(p: Vec3, b: Vec3, r: number): number {
  const q = vec3(abs(p) - b + r)

  return length(vec3(max(q, 0))) + min(max(q.x, max(q.y, q.z)), 0) - r
}

function sdBox2(p: Vec2, b: Vec2, r: number): number {
  const q = vec2(abs(p) - b + r)

  return length(vec2(max(q, 0))) + min(max(q.x, q.y), 0) - r
}

function sdEllipsoid(p: Vec3, r: Vec3): number {
  const k0 = length(vec3(p / r))
  const k1 = length(vec3(p / (r * r)))

  return (k0 * (k0 - 1)) / k1
}

function sdSeg(p: Vec2, a: Vec2, b: Vec2): number {
  const pa = vec2(p - a)
  const ba = vec2(b - a)
  const h = clamp(dot(pa, ba) / dot(ba, ba), 0, 1)

  return length(vec2(pa - ba * h))
}

function rotY(p: Vec3, a: number): Vec3 {
  const c = cos(a)
  const s = sin(a)

  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z)
}

// ------------------------------------------------------------------ Claude
// Body 8 x 5.8 x 5 on four pairs of legs, a block of an arm on each side,
// two raised black eyes on the front, and a kippah on top.

const LEG_H = 2.3
const BODY = vec3(4, 2.9, 2.5)
const BODY_Y = LEG_H + 2.9
const TOP = BODY_Y + 2.9
const FRONT = 2.5

type Pose = { blink: number; squint: number; arm: number; step: number; cap: number }

/** The eyes as a 2D shape on the face: rounded bars that squeeze into > <. */
function eye2d(p: Vec2, blink: number, squint: number): number {
  // Mirror so both eyes point their chevron toward the middle.
  const ex = 1.85 - abs(p.x)
  const e = vec2(-ex, p.y - (BODY_Y + 0.85))
  const open = sdBox2(e, vec2(0.34, max(0.55 * blink, 0.07)), 0.16)
  const chev = min(sdSeg(e, vec2(-0.42, 0.4), vec2(0.34, 0)), sdSeg(e, vec2(0.34, 0), vec2(-0.42, -0.4))) - 0.15

  return mix(open, chev, squint)
}

// The kippah: a shallow crocheted dome sitting on the crown of the head,
// set a little back.
const KIPPAH = vec3(0.2, 0, -0.3) // its centre on the head (y from TOP)
const KIPPAH_R = 2.3 // its radius where it meets the head
const KIPPAH_SPHERE = 4.2

function capD(p: Vec3, lift: number): number {
  const c = vec3(p.x - KIPPAH.x, p.y - TOP - lift, p.z - KIPPAH.z)
  const below = KIPPAH_SPHERE * KIPPAH_SPHERE - KIPPAH_R * KIPPAH_R
  const dome = length(vec3(c - vec3(0, -(below ** 0.5), 0))) - KIPPAH_SPHERE

  return max(dome, -c.y - 0.04)
}

/** The kippah's colour at a point on it: white rows of stitches, a blue band and rim. */
function kippahColor(p: Vec3): Vec3 {
  const d = vec2(p.x - KIPPAH.x, p.z - KIPPAH.z)
  const r = length(d) / KIPPAH_R
  const a = atan(d.y, d.x)
  const band = smoothstep(0.68, 0.71, r) * (1 - smoothstep(0.85, 0.88, r))
  const rim = smoothstep(0.93, 0.96, r)
  const blue = max(band, rim)
  // Crochet: rows going round, stitches along each row.
  const rows = 0.9 + 0.1 * smoothstep(-0.5, 0.5, sin(r * KIPPAH_R * 17))
  const stitches = 0.93 + 0.07 * smoothstep(-0.4, 0.4, sin(a * 44 + r * 9))
  const base = vec3(mix(vec3(0.94, 0.93, 0.9), vec3(0.13, 0.27, 0.72), blue))

  return vec3(base * rows * stitches)
}

function claudeD(p: Vec3, pose: Pose): number {
  const lx = abs(p.x)
  const lz = abs(p.z)
  const body = sdBox(vec3(p.x, p.y - BODY_Y, p.z), BODY, 0.38)
  const arms = sdBox(vec3(lx - 4.45, p.y - (BODY_Y + 0.4 + pose.arm), p.z - 0.2), vec3(0.55, 0.95, 0.85), 0.16)
  // Eight legs from two mirrored boxes; inner and outer pairs step in turn.
  const inner = sdBox(vec3(lx - 1.45, p.y - 1.2 - max(pose.step, 0) * 0.45, lz - 1.45), vec3(0.4, 1.2, 0.4), 0.12)
  const outer = sdBox(vec3(lx - 3.05, p.y - 1.2 - max(-pose.step, 0) * 0.45, lz - 1.45), vec3(0.4, 1.2, 0.4), 0.12)
  let d = min(min(body, arms), min(inner, outer))
  if (p.z > FRONT - 0.6) {
    const eye = max(eye2d(vec2(p.x, p.y), pose.blink, pose.squint), abs(p.z - FRONT) - 0.13)
    d = min(d, eye)
  }
  if (p.y > TOP - 0.6) d = min(d, capD(p, pose.cap))

  return d
}

/** 0 the plastic, 1 an eye, 2 the cap. */
function materialAt(p: Vec3, pose: Pose): number {
  if (p.y > TOP - 0.3 && capD(p, pose.cap) < 0.03) return 2
  if (p.z > FRONT - 0.05 && eye2d(vec2(p.x, p.y), pose.blink, pose.squint) < 0.01) return 1

  return 0
}

// ------------------------------------------------------------------ the whip
// A cartoon whip, keyframed so the lash always lands on Claude's head. The
// handle swings about its butt; the lash is a cubic curve from the handle's
// tip whose control points move through rest, wind-up, roll-over, strike and
// recoil.

const HANDLE_LEN = 4.2
const BUTT = vec2(14.5, 1.4)
const TARGET = vec2(1.0, TOP + 0.75) // where the popper lands: the top of the kippah
const SAMPLES = 26

/** The handle's angle in degrees, clockwise from straight up. */
function handleAngle(t: number, now: number): number {
  const rest = 16 + 3 * sin(now * 0.9)
  if (t < 0 || t > 1.1) return rest
  if (t < COCK) return rest + 30 * easeOut(t / COCK) // cock the wrist
  if (t < IMPACT) {
    const k = (t - COCK) / (IMPACT - COCK)
    return rest + 30 - (rest + 30 + 58) * k * k // swing
  }
  if (t < HOLD) return -58 + 5 * sin(((t - IMPACT) / (HOLD - IMPACT)) * PI) // through the hit
  return -58 + (rest + 58) * ease((t - HOLD) / 0.7) // back to rest
}

function handleButt(t: number): Vec2 {
  if (t < 0 || t > 1.1) return BUTT
  if (t < COCK) return vec2(BUTT + vec2(0.5, 0.4) * easeOut(t / COCK))
  if (t < IMPACT) return vec2(BUTT + mix(vec2(0.5, 0.4), vec2(-1.8, 1.4), ease((t - COCK) / (IMPACT - COCK))))
  return vec2(BUTT + mix(vec2(-1.8, 1.4), vec2(0, 0), ease((t - IMPACT) / 0.8)))
}

/** The lash's three control points past its start, as offsets: rest pose. */
function lashKey(t: number, tip: Vec2, now: number): Vec4 {
  // Each key holds P1 (xy) and P2 (zw), relative to the tip; P3 comes apart.
  const sway = 0.3 * sin(now * 1.3)
  const rest = vec4(1.8, -1.8, 5.5 + sway, -tip.y + 0.25)
  const back = vec4(2.6, 1.6, 6.5, 3.8)
  const roll = vec4(-1.5, 4.5, -5, 6.5)
  const tgt = vec2(TARGET - tip)
  const strike = vec4(tgt.x * 0.3, tgt.y * 0.3 + 2.2, tgt.x * 0.68, tgt.y * 0.68 + 1.4)
  if (t < 0 || t > 1.1) return rest
  if (t < COCK) return mix(rest, back, ease(t / COCK))
  if (t < ROLL) return mix(back, roll, ease((t - COCK) / (ROLL - COCK)))
  if (t < IMPACT) return mix(roll, strike, ease((t - ROLL) / (IMPACT - ROLL)))
  if (t < HOLD) return strike
  return mix(strike, rest, ease((t - HOLD) / 0.68))
}

function lashEnd(t: number, tip: Vec2, now: number): Vec2 {
  const rest = vec2(tip.x + 8.5 + 0.4 * sin(now * 1.3), 0.2)
  const back = vec2(tip + vec2(9.5, 5.5))
  const roll = vec2(tip + vec2(-3, 10))
  // A small bounce after the hit, then back down to the ground.
  const bounce = vec2(TARGET + vec2(0.6, 0.9 * sin(clamp((t - IMPACT) / 0.11, 0, 1) * PI)))
  if (t < 0 || t > 1.1) return rest
  if (t < COCK) return mix(rest, back, ease(t / COCK))
  if (t < ROLL) return mix(back, roll, ease((t - COCK) / (ROLL - COCK)))
  if (t < IMPACT) return mix(roll, TARGET, ease((t - ROLL) / (IMPACT - ROLL)))
  if (t < HOLD) return bounce
  return mix(TARGET, rest, ease((t - HOLD) / 0.68))
}

function bezier(a: Vec2, b: Vec2, c: Vec2, d: Vec2, t: number): Vec2 {
  const u = 1 - t

  return vec2(a * (u * u * u) + b * (3 * u * u * t) + c * (3 * u * t * t) + d * (t * t * t))
}

// ------------------------------------------------------------------ shading

const ORANGE = vec3(0.96, 0.47, 0.17) // the figure's plastic
const BLACK = vec3(0.035, 0.03, 0.03)
const SAD_BLUE = vec3(0.22, 0.42, 0.95) // what it turns when it cries
const TEAR = vec3(0.6, 0.85, 1.0)

const PET_MIN = vec2(-9, -1.2)
const PET_SIZE = vec2(18, 16)
const WHIP_MIN = vec2(-3, -0.6)
const WHIP_SIZE = vec2(32, 16)

const petBuf: Buffer = buffer({ size: [400, 356], filter: 'linear' }, p => {
  const q = vec2(PET_MIN + p.uv * PET_SIZE)
  const s = state.at(vec2(0, 0))
  const hit = time - s.x - IMPACT
  const hype = s.y
  const phase = s.z
  // Crying: up fast once a streak lands, on while it lasts, gone ~4 s after.
  const sinceCry = time - state.at(vec2(1, 0)).y
  const sad = smoothstep(0, 0.35, sinceCry) * (1 - smoothstep(0.6, 4.2, sinceCry))

  // ---- how it moves
  const busy = max(v.working, min(hype, 1))
  const step = busy * sin(time * 13 * (1 + 0.3 * hype))
  const bob = busy * abs(step) * 0.22
  const breathe = 1 + 0.018 * sin(time * 2.1)
  let squash = 0
  let shake = 0
  let squint = 0
  let cap = 0
  let arm = 0.08 * sin(time * 1.7)
  if (hit > 0 && hit < 1.2) {
    squash = -0.13 * exp(-6 * hit) * cos(hit * 19)
    shake = 0.22 * sin(hit * 62) * exp(-9 * hit)
    arm = arm + 0.7 * exp(-5 * hit) * abs(sin(hit * 14))
    squint = smoothstep(0, 0.05, hit) * (1 - smoothstep(0.85, 1.05, hit))
    cap = 0.9 * exp(-5 * hit) * abs(sin(hit * 11))
  }
  // Sobbing: a shudder in bursts, arms hanging, eyes squeezed shut.
  squash = squash + sad * 0.035 * sin(time * 17) * max(sin(time * 2.3), 0)
  shake = shake + sad * 0.06 * sin(time * 41)
  arm = mix(arm, -0.45, sad)
  squint = max(squint, sad)
  const blinkT = fract(time / 3.9)
  const blink = 1 - smoothstep(0, 0.02, blinkT) * (1 - smoothstep(0.02, 0.045, blinkT))
  const pose: Pose = { blink, squint, arm, step, cap }
  const yaw = 0.27 * sin(phase) - 0.05

  let col = vec4(0, 0, 0, 0)

  // ---- contact shadow on the prompt's edge
  const sh = smoothstep(1, 0.2, length(vec2((q.x - shake) / 5.6, q.y / 0.7)))
  col = vec4(0, 0, 0, sh * 0.45)

  // ---- ray march
  const cam = vec3(0, 9, 44)
  const rd = vec3(normalize(vec3(q.x, q.y, 0) - cam))
  const sy = (1 + squash) * breathe
  const sxz = 1 - squash * 0.55
  const inv = vec3(1 / sxz, 1 / sy, 1 / sxz)
  const ro = rotY(vec3((cam - vec3(shake, bob, 0)) * inv), -yaw)
  const rl = rotY(vec3(rd * inv), -yaw)
  let tt = (cam.z - 6) / -rd.z
  let found = 0
  const near = abs(q.x) < 7.5 && q.y < 12
  for (const _ of range(48)) {
    if (!near) break
    const d = claudeD(vec3(ro + rl * tt), pose)
    if (d < 0.005) {
      found = 1
      break
    }
    tt = tt + d * 0.9
    if (tt > 70) break
  }

  if (found > 0.5) {
    const lp = vec3(ro + rl * tt)
    const e = 0.008
    const k1 = vec3(1, -1, -1)
    const k2 = vec3(-1, -1, 1)
    const k3 = vec3(-1, 1, -1)
    const k4 = vec3(1, 1, 1)
    const n0 = normalize(
      vec3(
        k1 * claudeD(vec3(lp + k1 * e), pose) +
          k2 * claudeD(vec3(lp + k2 * e), pose) +
          k3 * claudeD(vec3(lp + k3 * e), pose) +
          k4 * claudeD(vec3(lp + k4 * e), pose),
      ),
    )
    const n = rotY(n0, yaw)
    let ao = 0
    for (const j of range(1, 4)) {
      const hgt = j * 0.25
      ao = ao + (hgt - claudeD(vec3(lp + n0 * hgt), pose)) / pow(2, j)
    }
    ao = clamp(1 - ao * 1.6, 0, 1)
    const mat = materialAt(lp, pose)
    const isEye = mat == 1
    const isCap = mat == 2

    const key = normalize(vec3(-0.5, 0.7, 0.55))
    const view = vec3(-rd)
    // Wrapped diffuse: light bleeds a little past the terminator, as in plastic.
    const wrap = clamp((dot(n, key) + 0.35) / 1.35, 0, 1)
    const fill = clamp(dot(n, normalize(vec3(0.8, 0.1, 0.4))), 0, 1)
    const half = normalize(key + view)
    const fres = pow(1 - clamp(dot(n, view), 0, 1), 4)
    const spec = pow(clamp(dot(n, half), 0, 1), isEye ? 90 : 26) * (isEye ? 0.8 : isCap ? 0.12 : 0.22)
    // Faint layer lines on the print; stitched panels on the cap.
    let detail = 0.97 + 0.03 * sin(lp.y * 42)
    if (isEye) detail = 1
    if (isCap) detail = 1
    let albedo = vec3(mix(ORANGE, SAD_BLUE, sad * 0.9))
    if (isEye) albedo = BLACK
    if (isCap) albedo = kippahColor(lp)
    const bounce = vec3(1, 0.55, 0.3) * clamp(-n.y, 0, 1) * 0.18
    let c = vec3(
      albedo * detail * (vec3(1, 0.93, 0.84) * wrap * 1.05 + vec3(0.62, 0.42, 0.32) * 0.42 + vec3(1, 0.7, 0.5) * fill * 0.22) * ao +
        albedo * bounce +
        vec3(1, 0.92, 0.85) * spec +
        vec3(1, 0.62, 0.35) * fres * 0.25 * ao,
    )
    c = vec3(c / (vec3(c) * 0.25 + 1)) // soft shoulder, keeps the colors saturated
    c = vec3(c * 1.18)
    col = vec4(c, 1)
  }

  // ---- tears: two streams down the face, and drops flung out to the sides
  if (sad > 0.01) {
    let wet = 0
    const c = cos(yaw)
    for (const side of range(2)) {
      const sx = side == 0 ? -1 : 1
      const eye = vec2(shake + sx * 1.85 * c * 1.06, BODY_Y + 0.35)
      // The stream: a thin wavy band from under the eye down to the legs.
      const dx = q.x - eye.x - 0.12 * sin(q.y * 3 + time * 6 + sx)
      const onFace = q.y >= LEG_H - 0.3 && q.y <= eye.y ? 1 : 0
      const inBand = smoothstep(0.2, 0.08, abs(dx)) * onFace
      const drip = 0.6 + 0.4 * smoothstep(0.3, 0.7, fract(q.y * 0.9 + time * 2.5))
      wet = max(wet, inBand * drip)
      // Drops, flung out in arcs one after another.
      for (const i of range(4)) {
        const ph = fract(time * 1.7 + i / 4 + side * 0.13)
        const pos = vec2(eye + vec2(sx * (0.5 + 3.2 * ph), 0.6 * ph - 6 * ph * ph))
        const d = length(vec2(q - pos))
        wet = max(wet, smoothstep(0.26, 0.14, d) * (1 - ph * 0.6))
      }
    }
    wet = wet * sad
    col = vec4(mix(vec3(col.rgb), TEAR, wet * 0.9), max(col.a, wet))
  }

  // ---- sparks: a few stars and specks pop out of its head on the crack
  if (hit > 0 && hit < 0.9) {
    let glow = 0
    for (const i of range(9)) {
      const a = PI * (0.12 + (0.76 * i) / 8) + (hash(i + 3) - 0.5) * 0.3
      const sp = 7 + 4 * hash(i + 11)
      const o = vec2(shake + cos(a) * 3.2, TOP + 1 + sin(a) * 0.6)
      const pp = vec2(o + vec2(cos(a), sin(a)) * sp * hit + vec2(0, -9) * hit * hit)
      const r = (1 - hit / 0.9) * (i % 2 == 0 ? 0.55 : 0.28)
      const d = vec2(q - pp)
      // A four-point star for the even ones, a round speck for the odd.
      const star = abs(d.x) * abs(d.y) * 6 + length(d) * 0.55
      const shape = i % 2 == 0 ? star : length(d)
      glow = glow + smoothstep(r, r * 0.35, shape)
    }
    glow = min(glow, 1)
    const spark = vec3(1, 0.86, 0.45)
    col = vec4(mix(vec3(col.rgb), spark, glow), max(col.a, glow))
  }

  return vec4(vec3(col.rgb) * col.a, col.a)
})

// Leather: a plaited lash, a darker grip with wraps, a pale popper.
const LASH = vec3(0.42, 0.24, 0.12)
const GRIP = vec3(0.3, 0.12, 0.07)
const POPPER = vec3(0.78, 0.68, 0.52)

const whipBuf: Buffer = buffer({ size: [640, 320], filter: 'linear' }, p => {
  const q = vec2(WHIP_MIN + p.uv * WHIP_SIZE)
  const s = state.at(vec2(0, 0))
  const t = time - s.x
  const ang = (handleAngle(t, time) * PI) / 180
  const butt = handleButt(t)
  const tip = vec2(butt + vec2(sin(ang), cos(ang)) * HANDLE_LEN)

  let best = 1000
  let bestR = 1
  let along = 0
  let across = 0
  let kind = 0 // 0 lash, 1 grip, 2 knob, 3 popper

  // ---- the grip, tapering from a knob at the butt
  {
    const ba = vec2(tip - butt)
    const pa = vec2(q - butt)
    const h = clamp(dot(pa, ba) / dot(ba, ba), 0, 1)
    const off = vec2(pa - ba * h)
    const r = mix(0.5, 0.36, h)
    const d = length(off) - r
    if (d < best) {
      best = d
      bestR = r
      along = h * HANDLE_LEN
      across = (off.x * -ba.y + off.y * ba.x) / length(ba)
      kind = 1
    }
    const knob = length(pa) - 0.7
    if (knob < best) {
      best = knob
      bestR = 0.7
      along = 0
      across = (pa.x - pa.y) * 0.7
      kind = 2
    }
  }

  // ---- the lash: a cubic curve from the tip, thick to thin
  const k = lashKey(t, tip, time)
  const p1 = vec2(tip + vec2(k.x, k.y))
  const p2 = vec2(tip + vec2(k.z, k.w))
  const p3 = lashEnd(t, tip, time)
  let prevJ = tip
  let lastDir = vec2(1, 0)
  let dist = 0
  for (const i of range(1, SAMPLES + 1)) {
    const u = i / SAMPLES
    const jn = bezier(tip, p1, p2, p3, u)
    const ba = vec2(jn - prevJ)
    const bl = max(length(ba), 0.0001)
    const pa = vec2(q - prevJ)
    const h = clamp(dot(pa, ba) / (bl * bl), 0, 1)
    const off = vec2(pa - ba * h)
    const r = mix(0.36, 0.07, pow((i - 1 + h) / SAMPLES, 0.8))
    const d = length(off) - r
    if (d < best) {
      best = d
      bestR = r
      along = dist + h * bl
      across = (off.x * -ba.y + off.y * ba.x) / bl
      kind = 0
    }
    dist = dist + bl
    lastDir = vec2(ba / bl)
    prevJ = jn
  }
  // ---- the popper: a little tuft of three strands at the end
  {
    const side = vec2(-lastDir.y, lastDir.x)
    const a = sdSeg(q, prevJ, vec2(prevJ + lastDir * 1.0 + side * 0.35))
    const b = sdSeg(q, prevJ, vec2(prevJ + lastDir * 1.1))
    const c = sdSeg(q, prevJ, vec2(prevJ + lastDir * 1.0 - side * 0.35))
    const d = min(a, min(b, c)) - 0.07
    if (d < best) {
      best = d
      bestR = 0.07
      along = dist
      across = 0
      kind = 3
    }
  }

  let col = vec4(0, 0, 0, 0)
  const aa = 1.0 / UNIT
  if (best < aa) {
    // Shaded as a round tube lit from the upper left: wrapped diffuse, a
    // tight highlight, a rim of warm light on the far edge.
    const side = clamp(across / bestR, -1, 1)
    const n = vec3(normalize(vec3(side, 0.25 * side, max(1 - side * side, 0) ** 0.5)))
    const key = normalize(vec3(-0.5, 0.7, 0.55))
    const diff = clamp((dot(n, key) + 0.3) / 1.3, 0, 1)
    const spec = pow(clamp(dot(n, normalize(vec3(key + vec3(0, 0, 1)))), 0, 1), 30)
    const rim = pow(1 - n.z, 3)
    let base = LASH
    // The plait: strands crossing in diamonds, each a little raised.
    let relief = 0.75 + 0.25 * smoothstep(-0.35, 0.35, sin(along * 12 + side * 2.6) * sin(along * 12 - side * 2.6))
    if (kind == 1) {
      base = GRIP
      relief = 0.8 + 0.2 * smoothstep(-0.25, 0.25, sin(along * 7 + side * 1.3))
    }
    if (kind == 2) {
      base = GRIP
      relief = 1
    }
    if (kind == 3) {
      base = POPPER
      relief = 1
    }
    const c = vec3(
      base * relief * (0.22 + 1.05 * diff) + vec3(1, 0.88, 0.75) * spec * (kind == 3 ? 0.1 : 0.45) + vec3(1, 0.6, 0.35) * rim * 0.18,
    )
    col = vec4(c, smoothstep(aa, -aa, best))
  }

  // ---- the crack: a white-hot snap at the popper and one thin shock ring
  const fl = t - IMPACT
  if (fl > -0.01 && fl < 0.12) {
    const center = vec2(prevJ + lastDir * 0.9)
    const r = length(vec2(q - center))
    const k = clamp((fl + 0.01) / 0.13, 0, 1)
    const fade = 1 - k
    const flash = exp(-r * 3.2) * fade * 1.3
    const ring = smoothstep(0.12, 0, abs(r - 0.4 - 3 * k)) * fade * 0.5
    const g = min(flash + ring, 1)
    col = vec4(vec3(col.rgb) + vec3(1, 0.93, 0.8) * g, min(col.a + g, 1))
    return vec4(vec3(col.rgb) * col.a, col.a)
  }

  return vec4(vec3(col.rgb) * col.a, col.a)
})

export default shader({
  fps: 60,
  passes: [
    state,
    petBuf,
    whipBuf,
    picture(p => {
      const left = composer.x * size.x
      const top = composer.w * size.y
      const pt = vec2(p.uv * size)
      const q = vec2((pt.x - left) / UNIT - ORIGIN_X, (pt.y - top) / UNIT)
      let out = vec4(0, 0, 0, 0)
      const pu = vec2((q - PET_MIN) / PET_SIZE)
      if (pu.x >= 0 && pu.x <= 1 && pu.y >= 0 && pu.y <= 1) out = petBuf.sample(pu)
      const wu = vec2((q - WHIP_MIN) / WHIP_SIZE)
      if (wu.x >= 0 && wu.x <= 1 && wu.y >= 0 && wu.y <= 1) {
        const w = whipBuf.sample(wu)
        out = vec4(w + out * (1 - w.a))
      }

      return out
    }),
  ],
})
