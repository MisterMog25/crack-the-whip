// A low-latency player for the crack, run once per session by the mod:
//   osascript -l JavaScript scripts/player.js sounds/crack.wav
// It loads the clip into a pool of AVAudioPlayers up front, then plays the
// next one for every newline it reads on stdin, so a crack starts within a
// few milliseconds of the click instead of waiting for a new `afplay` to
// start. The pool lets cracks overlap. It exits when stdin closes.
ObjC.import('Foundation')
ObjC.import('AVFoundation')

const VOICES = 6

function run(argv) {
  const url = $.NSURL.fileURLWithPath(argv[0])
  const players = []
  for (let i = 0; i < VOICES; i++) {
    const player = $.AVAudioPlayer.alloc.initWithContentsOfURLError(url, null)
    player.prepareToPlay
    players.push(player)
  }
  const stdin = $.NSFileHandle.fileHandleWithStandardInput
  let next = 0
  for (;;) {
    const data = stdin.availableData
    if (Number(data.length) === 0) return // stdin closed: the mod went away
    const text = $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js
    for (const ch of text) {
      if (ch !== '\n') continue
      const player = players[next]
      next = (next + 1) % VOICES
      player.stop
      player.currentTime = 0
      player.play
    }
  }
}
