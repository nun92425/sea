// canvas.captureStream + 音源(Web Audio) を MediaRecorder で WebM に保存する。
// Chromebook の画面録画で起きる音ズレを避けるためのページ内録画。
export class MvRecorder {
  constructor(canvas, { fps = 30, audioEngine = null, videoBitsPerSecond = 11_000_000 } = {}) {
    this.canvas = canvas;
    this.fps = fps;
    this.audioEngine = audioEngine;
    this.videoBitsPerSecond = videoBitsPerSecond;
    this.recorder = null;
    this.chunks = [];
    this.stream = null;
    this.mimeType = '';
    this.hasAudioTrack = false;
    this.error = null;
  }

  _pickMimeType(withAudio = true) {
    const candidates = withAudio
      ? [
          'video/webm;codecs=vp9,opus',
          'video/webm;codecs=vp8,opus',
          'video/webm;codecs=vp9',
          'video/webm;codecs=vp8',
          'video/webm',
        ]
      : ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    if (typeof MediaRecorder === 'undefined') return '';
    return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }

  get supported() {
    return typeof MediaRecorder !== 'undefined' && typeof this.canvas.captureStream === 'function';
  }

  get recording() {
    return !!this.recorder && this.recorder.state === 'recording';
  }

  start() {
    if (!this.supported) throw new Error('MediaRecorder / captureStream is not supported in this browser');
    const videoStream = this.canvas.captureStream(this.fps);
    const tracks = [...videoStream.getVideoTracks()];

    this.hasAudioTrack = false;
    if (this.audioEngine) {
      const audioStream = this.audioEngine.captureStream();
      if (audioStream) {
        const audioTracks = audioStream.getAudioTracks();
        if (audioTracks.length) {
          tracks.push(...audioTracks);
          this.hasAudioTrack = true;
        }
      }
    }

    this.mimeType = this._pickMimeType(this.hasAudioTrack);
    this.stream = new MediaStream(tracks);
    this.chunks = [];
    this.error = null;
    const options = {
      videoBitsPerSecond: this.videoBitsPerSecond,
      audioBitsPerSecond: 192_000,
    };
    if (this.mimeType) options.mimeType = this.mimeType;
    this.recorder = new MediaRecorder(this.stream, options);
    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onerror = (e) => {
      this.error = e?.error || e;
      console.error('MediaRecorder error', this.error);
    };
    this.recorder.start(500);
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.recorder) {
        resolve(null);
        return;
      }
      const finish = () => {
        const blob = new Blob(this.chunks, { type: this.mimeType || 'video/webm' });
        for (const track of this.stream?.getTracks() || []) track.stop();
        this.recorder = null;
        this.stream = null;
        resolve(blob);
      };
      this.recorder.onstop = finish;
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      else finish();
    });
  }
}

export function downloadBlob(blob, filename = 'mv.webm') {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
