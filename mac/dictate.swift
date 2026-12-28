// The only part of Aether that listens. Speech becomes text on this Mac, the sound is not sent or kept.
//   dictate check LANG | listen LANG
// listen writes lines of JSON: {"ready":true}, {"text":"all words so far"}, {"error":"..."}. It stops when its input is closed.
import AVFoundation
import Foundation
import Speech

func say(_ x: [String: Any]) {
  guard let d = try? JSONSerialization.data(withJSONObject: x) else { return }
  FileHandle.standardOutput.write(d + Data("\n".utf8))
}
func fail(_ why: String) -> Never { say(["error": why]); exit(1) }

let args = CommandLine.arguments, lang = args.count > 2 ? args[2] : "en-US"
let same = SFSpeechRecognizer.supportedLocales().first { $0.identifier.replacingOccurrences(of: "_", with: "-") == lang }
  ?? SFSpeechRecognizer.supportedLocales().first { $0.identifier.prefix(2) == lang.prefix(2) }
guard let same, let ears = SFSpeechRecognizer(locale: same) else { fail("This Mac cannot write down that language.") }
if args.count > 1, args[1] == "check" {
  say(["language": same.identifier, "onDevice": ears.supportsOnDeviceRecognition, "speech": SFSpeechRecognizer.authorizationStatus().rawValue, "microphone": AVCaptureDevice.authorizationStatus(for: .audio).rawValue])
  exit(0)
}
guard ears.supportsOnDeviceRecognition else { fail("This Mac has not downloaded speech for your language yet. Turn on Dictation in System Settings, Keyboard, and try again in a few minutes.") }

let engine = AVAudioEngine(), request = SFSpeechAudioBufferRecognitionRequest()
request.requiresOnDeviceRecognition = true
request.shouldReportPartialResults = true
if #available(macOS 13, *) { request.addsPunctuation = true }
var before = "", now = "", task: SFSpeechRecognitionTask?, stopping = false
func all() -> String { [before, now].filter { !$0.isEmpty }.joined(separator: " ") }

func start() {
  let input = engine.inputNode, format = input.outputFormat(forBus: 0)
  guard format.sampleRate > 0, format.channelCount > 0 else { fail("No microphone was found.") }
  input.installTap(onBus: 0, bufferSize: 2048, format: format) { buffer, _ in request.append(buffer) }
  engine.prepare()
  do { try engine.start() } catch { fail("The microphone did not start.") }
  task = ears.recognitionTask(with: request) { result, error in
    if let result {
      let text = result.bestTranscription.formattedString
      // After a pause some versions of macOS begin again with an empty text. The words from before the pause stay.
      if text.count * 2 < now.count, !now.lowercased().hasPrefix(text.lowercased().prefix(4)) { before = all() }
      if !text.isEmpty { now = text }
      say(["text": all()])
      if result.isFinal { exit(0) }
    } else if error != nil {
      if stopping || !all().isEmpty { exit(0) }
      fail("Nothing was heard.")
    }
  }
  say(["ready": true])
}
SFSpeechRecognizer.requestAuthorization { status in
  guard status == .authorized else { fail("Aether may not write down speech yet. Allow it in System Settings, Privacy & Security, Speech Recognition.") }
  AVCaptureDevice.requestAccess(for: .audio) { yes in
    guard yes else { fail("Aether may not use the microphone yet. Allow it in System Settings, Privacy & Security, Microphone.") }
    DispatchQueue.main.async(execute: start)
  }
}
func stop() {
  if stopping { return }
  stopping = true
  engine.stop()
  request.endAudio()
  DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { exit(0) }
}
DispatchQueue.global().async { while !FileHandle.standardInput.availableData.isEmpty {}; DispatchQueue.main.async(execute: stop) }
DispatchQueue.main.asyncAfter(deadline: .now() + 600, execute: stop) // never forgotten
RunLoop.main.run()
