// One message per 100 ms. The audio thread can receive a different block size on each call.
const frameLength = sampleRate / 10

class DictationProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.frame = new Float32Array(frameLength)
    this.used = 0
    this.stopped = false
    this.port.onmessage = ({ data }) => {
      if (data !== 'stop' || this.stopped) return
      this.stopped = true
      if (this.used) this.send(this.frame.slice(0, this.used))
      this.port.postMessage(null)
    }
  }

  send(samples) {
    this.port.postMessage(samples, [samples.buffer])
  }

  process(inputs) {
    if (this.stopped) return false
    const samples = inputs[0][0]
    if (!samples) return true
    for (let i = 0; i < samples.length; i++) {
      this.frame[this.used++] = samples[i]
      if (this.used === frameLength) {
        this.send(this.frame)
        this.frame = new Float32Array(frameLength)
        this.used = 0
      }
    }
    return true
  }
}

registerProcessor('kettu-dictation', DictationProcessor)
