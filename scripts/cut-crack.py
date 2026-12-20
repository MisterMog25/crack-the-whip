# Cuts one crack out of a longer recording into sounds/crack.wav: mono, the
# crack's peak at 0.11 s (the lash lands 0.15 s after the click; the rest is the
# sound's trip to the speakers), 0.71 s long.
#
# Usage: python3 scripts/cut-crack.py <recording.wav> sounds/crack.wav <seconds>
# The shipped clip: modusmogulus, "Whip breaking sound barrier (recording)",
# https://freesound.org/people/modusmogulus/sounds/817032/ (CC0), crack at 73.74 s.

import sys, wave, array, math
src, dst, at = sys.argv[1], sys.argv[2], float(sys.argv[3])
PRE, POST = 0.11, 0.6
w = wave.open(src); rate = w.getframerate(); ch = w.getnchannels()
# Find the exact sample of the crack's peak within 60 ms of the hint.
w.setpos(int((at - 0.03) * rate)); a = array.array('h', w.readframes(int(0.06 * rate)))
mono = [(a[i] + a[i+1]) / 2 for i in range(0, len(a) - 1, 2)]
peak = int((at - 0.03) * rate) + max(range(len(mono)), key=lambda i: abs(mono[i]))
start = peak - int(PRE * rate)
w.setpos(start); a = array.array('h', w.readframes(int((PRE + POST) * rate)))
m = [(a[i] + a[i+1]) / 2 for i in range(0, len(a) - 1, 2)]
n = len(m); fi = int(0.02 * rate); fo = int(0.15 * rate)
for i in range(fi): m[i] *= i / fi
for i in range(fo): m[n - fo + i] *= 1 - i / fo
g = 0.89 * 32767 / max(abs(x) for x in m)  # peak at -1 dBFS
o = wave.open(dst, 'wb'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(rate)
o.writeframes(array.array('h', [int(max(-32767, min(32767, x * g))) for x in m]).tobytes()); o.close()
print('peak at', round(peak / rate, 3), 's; clip', round(n / rate, 2), 's')
