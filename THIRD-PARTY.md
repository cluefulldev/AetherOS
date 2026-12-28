# Code and pictures by others

Aether OS is under the [MIT license](LICENSE). These parts keep their own.

| Part | License | Where |
| --- | --- | --- |
| [xterm.js](https://github.com/xtermjs/xterm.js) and its fit addon | MIT | installed by npm |
| [node-pty](https://github.com/microsoft/node-pty) and node-addon-api | MIT | installed by npm |
| [ws](https://github.com/websockets/ws) | MIT | installed by npm |
| [ical.js](https://github.com/kewisch/ical.js) | MPL-2.0, unchanged. Its source is at that link | installed by npm |
| [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) | MIT, one small change | `lib/kokoro`, see its [LICENSES.txt](lib/kokoro/LICENSES.txt) |
| [HeadTTS](https://github.com/met4citizen/HeadTTS) | MIT | `lib/kokoro`, see its [LICENSES.txt](lib/kokoro/LICENSES.txt) |
| [Electron](https://github.com/electron/electron) with Chromium and Node.js | MIT and others | only in the Mac app, see its `licenses` folder |

The full text of each npm package's license is in its folder in `node_modules`, also inside the Mac app.

Downloaded only when you choose the Kokoro voice: [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache-2.0) and the CMU
Pronouncing Dictionary as converted by HeadTTS (BSD style).

The paintings are in the public domain, from The Metropolitan Museum of Art: Poussin, *The Abduction of the Sabine Women*; Constable,
*Salisbury Cathedral from the Bishop's Grounds*; Cole, *The Titan's Goblet*.
