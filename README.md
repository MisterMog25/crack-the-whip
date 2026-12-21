# crack-the-whip

A Claude Code mod for the desktop app. A little orange Claude in a crocheted kippah
stands on the top-left corner of your prompt box, with a leather whip beside
it. Click either one and the whip cracks: the lash lands on Claude's kippah, it
squeezes its eyes shut `> <`, flinches, flaps its arms, its kippah hops, and a
few sparks fly out. You hear a real whip break the sound barrier.

Purely for morale. Claude does not, in fact, work any faster.

## What it does

- **A real 3D Claude.** Ray-marched on the GPU every frame: a chunky body on
  eight legs, side arms, raised eyes, soft plastic lighting, ambient
  occlusion and a contact shadow on the prompt's edge. It breathes, sways and
  blinks.
- **It scuttles while Claude works.** While a turn runs, its legs step and it
  bobs; crack the whip a few times and it gets more frantic for a while.
- **The whip always lands.** The handle cocks back, the lash rolls over the top
  and comes down on the kippah 0.15 s after your click, with a white-hot snap and
  a thin shock ring at the popper.
- **Push it too far and it cries.** Ten cracks in a row, each within 0.3 s of
  the last, and Claude turns blue, squeezes its eyes shut and sobs: two
  streams of tears down its face and drops flung out to the sides. Keep the
  streak going and it keeps crying; stop, and it calms down and goes back to
  orange over about four seconds.
- **A real crack.** A recorded bullwhip, cut so the crack lines up with the
  hit. Crack it again before the last one ends and the two overlap.
- **Stays out of the way.** It draws only around the corner of the prompt, on
  a background that matches the app's own, and does nothing to the chat.

## Install

At the prompt of a Claude Code session:

```
/plugin install crack-the-whip --marketplace MisterMog25/crack-the-whip
```

Answer `y` to add the marketplace, then pick a scope. Open the desktop app's
Code tab and look just above the left end of the message box.

## Requirements

- The Claude desktop app (the Code tab). The scene is a backdrop shader, which
  the terminal and editors do not draw.
- A GPU the app considers fast; any recent Mac does. On a weak GPU, or with
  Reduce Motion on, the app shows the plain background instead.

## How it works

| Piece | File | What it does |
| --- | --- | --- |
| Hooks | [`hooks/register.tsx`](hooks/register.tsx) | Sets the backdrop, draws it as a `Shader` over a plain `Svg`, tells the shader when Claude is working, plays the crack. |
| Scene | [`hooks/scene.ts`](hooks/scene.ts) | The shader, in the mod API's checked TypeScript dialect. Four passes, below. |
| Sound | [`sounds/crack.wav`](sounds/crack.wav) | 0.41 s, mono, the crack's peak at 0.11 s. |
| Sound cutter | [`scripts/cut-crack.py`](scripts/cut-crack.py) | Cuts one crack out of a long recording and lines it up. |
| Player | [`scripts/player.js`](scripts/player.js) | A JXA script the mod starts once per session: it keeps the crack loaded in a pool of `AVAudioPlayer`s and plays the next one the instant the mod writes a newline to it. |

The shader runs four passes each frame:

1. **`state`**, two float texels: when the last crack was, how hyped Claude
   is, the phase of its sway, the current streak and when the crying last got
   a reason. It watches the pointers itself and starts a crack
   on the frame a press over Claude or the whip lifts, the same moment the
   engine's click plays the sound, so picture and sound start together.
2. **`petBuf`**, 400 × 356 texels around Claude only: ray-marches signed
   distance fields (rounded boxes, a domed kippah, eyes that morph from bars
   to `> <`), shades them, and draws the sparks.
3. **`whipBuf`**, 640 × 320 texels around the whip: the handle is posed by
   keyframes about its butt, and the lash is a cubic Bézier from its tip whose
   control points move through rest, cock, roll-over, strike and recoil. It is
   shaded as a plaited leather tube.
4. **`picture`**, the whole window: finds the prompt box (`composer`), and
   samples the two buffers at its top-left corner. Everywhere else it is
   transparent.

Drawing into fixed-size buffers keeps the expensive part to a few hundred
thousand texels, whatever the window's size: about 3.6 ms a frame on a fast
GPU at 60 fps.

### Limits

- The engine hands a mod only clicks on the bare backdrop. A click on Claude
  where chat text covers it still cracks the whip, but makes no sound.
- The crack plays from a player that is already running, so it starts within
  a few milliseconds of the click; the engine's own trip from the click to the
  mod is not measured, so it may still land a hair early or late. Off macOS the
  mod falls back to `$.audio.play`, which starts a new player each time and lags.

## Develop

```bash
claude plugin validate .
```

`validate` type-checks the module, compiles the shader and prints its cost per
pass. Run the mod from this folder with `claude --plugin-dir .`; while it is
loaded that way, it reloads on every save.

To swap the sound, download a recording and run:

```bash
python3 scripts/cut-crack.py <recording.wav> sounds/crack.wav <seconds of the crack>
```

## Credits

The whip crack is cut from
[Whip breaking sound barrier (recording)](https://freesound.org/people/modusmogulus/sounds/817032/)
by modusmogulus on Freesound, released under CC0.

## License

[MIT](LICENSE)
