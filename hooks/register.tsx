import type { Register } from 'claude-code'

// The scene is a backdrop: a shader the desktop app plays on the GPU behind
// the conversation. It draws Claude and the whip at the prompt's top-left
// corner and hears presses itself, so a crack needs no round trip.

const SCENE = 'crack-the-whip'

// What shows where shaders do not play (Reduce Motion, no GPU, a refused
// file): the app's own background, so the window looks as it did.
const STILL_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">' +
  '<style>rect{fill:#faf9f5}@media (prefers-color-scheme: dark){rect{fill:#181818}}</style>' +
  '<rect width="100" height="100"/></svg>'

let isWorking = false

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.theme.set({ backdrop: { scene: SCENE, glass: false } })

    return next(e)
  })

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if (e.surface !== 'desktop' && e.surface !== 'mobile') return next(e)
    if (e.props.plugin !== 'crack-the-whip' || e.props.scene !== SCENE) return next(e)
    const { Shader, Svg } = $.ui.resolve(e)

    return (
      <Shader module="./scene.ts" values={{ working: isWorking ? 1 : 0 }}>
        <Svg source={STILL_SVG} alt="The app's plain background" />
      </Shader>
    )
  })

  // While Claude works, the critter scuttles.
  on('turn.start', async ($, e, next) => {
    isWorking = true
    $.ui.invalidate('ui.render')

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    isWorking = false
    $.ui.invalidate('ui.render')

    return next(e)
  })

  // The shader cannot reach the mod; a click on the bare backdrop can, so
  // the crack is heard there. Not awaited: clips are not queued, so a crack
  // a moment after another plays over it, as a real one would.
  on('ui.pointer', ($, e, next) => {
    if (e.scene === SCENE) void $.audio.play({ asset: 'sounds/crack.wav' }).catch(() => undefined)

    return next(e)
  })
}
