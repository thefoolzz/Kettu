import AVFoundation
import Darwin
import Foundation
import Speech

private let sampleRate = 16_000
private let maxFrames = 60 * sampleRate
private let blockFrames = sampleRate / 10

private func send(_ message: [String: String]) {
  do {
    var line = try JSONSerialization.data(withJSONObject: message)
    line.append(0x0a)
    try FileHandle.standardOutput.write(contentsOf: line)
  } catch {
    _exit(1)
  }
}

private func fail(_ code: String) -> Never {
  send(["type": "error", "code": code])
  _exit(1)
}

private func recognitionError(_ error: NSError) -> String {
  switch (error.domain, error.code) {
  case ("kAFAssistantErrorDomain", 1110):
    return "noSpeech"
  case ("kLSRErrorDomain", 102), ("kLSRErrorDomain", 201), ("kAFAssistantErrorDomain", 1700):
    return "unavailable"
  default:
    return "failed"
  }
}

// A pipe read can split even one sample. Fill each 100 ms buffer before handing it to Speech.
private func readAudio(_ format: AVAudioFormat, into request: SFSpeechAudioBufferRecognitionRequest)
  -> String?
{
  let blockBytes = blockFrames * MemoryLayout<Int16>.size
  var frames = 0
  while true {
    guard
      let buffer = AVAudioPCMBuffer(
        pcmFormat: format, frameCapacity: AVAudioFrameCount(blockFrames)),
      let samples = buffer.int16ChannelData?[0]
    else { return "failed" }
    var bytes = 0
    while bytes < blockBytes {
      let next = UnsafeMutableRawPointer(samples).advanced(by: bytes)
      let count = Darwin.read(STDIN_FILENO, next, blockBytes - bytes)
      if count < 0 && errno == EINTR { continue }
      if count < 0 { return "failed" }
      if count == 0 { break }
      bytes += count
    }
    if bytes % 2 != 0 { return "failed" }
    if bytes > 0 {
      frames += bytes / 2
      guard frames <= maxFrames else { return "failed" }
      buffer.frameLength = AVAudioFrameCount(bytes / 2)
      DispatchQueue.main.sync { request.append(buffer) }
    }
    if bytes < blockBytes { return frames == 0 ? "noSpeech" : nil }
  }
}

guard CommandLine.arguments.count == 2,
  ["zh-CN", "en-US"].contains(CommandLine.arguments[1]),
  let recognizer = SFSpeechRecognizer(locale: Locale(identifier: CommandLine.arguments[1])),
  recognizer.isAvailable, recognizer.supportsOnDeviceRecognition,
  let format = AVAudioFormat(
    commonFormat: .pcmFormatInt16, sampleRate: Double(sampleRate), channels: 1, interleaved: false)
else { fail("unavailable") }

let request = SFSpeechAudioBufferRecognitionRequest()
request.requiresOnDeviceRecognition = true
request.shouldReportPartialResults = true
request.taskHint = .dictation

// A pause can start a new utterance before isFinal. Speech repeats the last timed utterance
// when the stream closes, so replace it by timestamp while keeping earlier phrases intact.
var phrases: [(start: TimeInterval, text: String)] = []
var previous = ""
let task = recognizer.recognitionTask(with: request) { result, error in
  if let error { fail(recognitionError(error as NSError)) }
  guard let result else { return }
  let phrase = result.bestTranscription.formattedString.trimmingCharacters(
    in: .whitespacesAndNewlines)
  let start = result.speechRecognitionMetadata?.speechStartTimestamp
  if let start { phrases.removeAll { $0.start >= start } }
  var parts = phrases.map { $0.text }
  if !phrase.isEmpty {
    parts.append(phrase)
    if let start { phrases.append((start, phrase)) }
  }
  let text = parts.joined(separator: " ")
  if result.isFinal {
    if text.isEmpty { fail("noSpeech") }
    send(["type": "final", "text": text])
    _exit(0)
  }
  if !text.isEmpty && text != previous {
    send(["type": "partial", "text": text])
    previous = text
  }
}

send(["type": "ready"])
DispatchQueue.global(qos: .userInitiated).async {
  let failure = readAudio(format, into: request)
  DispatchQueue.main.async {
    if let failure { fail(failure) }
    request.endAudio()
    DispatchQueue.main.asyncAfter(deadline: .now() + 8) { fail("failed") }
  }
}
RunLoop.main.run(until: Date(timeIntervalSinceNow: 70))
task.cancel()
fail("failed")
