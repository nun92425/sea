// 音源が届いたら audio/ に置くか、?audio=... で読み込む。
// 音源が無い間は内部クロックでプレビューする。
// 録画時の音声は Web Audio の MediaStreamDestination 経由で取り出す（Chrome は media 要素の captureStream 非対応のため）。
export class AudioEngine {
  constructor() {
    this.el = null;
    this.hasAudio = false;
    this.ready = false;
    this.playing = false;
    this.offset = 0; // タイムライン t=0 に対応する音源内の秒数
    this._fallbackStart = 0;
    this._fallbackTime = 0;
    this._audioCtx = null;
    this._mediaSource = null;
    this._streamDest = null;
  }

  load(url) {
    return new Promise((resolve, reject) => {
      const el = new Audio();
      el.preload = 'auto';
      el.src = url;
      const cleanup = () => {
        el.removeEventListener('canplay', onReady);
        el.removeEventListener('error', onError);
      };
      const onReady = () => {
        cleanup();
        this.el = el;
        this.hasAudio = true;
        this.ready = true;
        this.playing = false;
        resolve(el);
      };
      const onError = () => {
        cleanup();
        reject(new Error(`audio load failed: ${url}`));
      };
      el.addEventListener('canplay', onReady, { once: true });
      el.addEventListener('error', onError, { once: true });
      el.load();
    });
  }

  play() {
    this.playing = true;
    if (this.hasAudio) {
      if (this._audioCtx && this._audioCtx.state === 'suspended') {
        this._audioCtx.resume().catch(() => {});
      }
      const p = this.el.play();
      if (p && typeof p.catch === 'function') {
        return p.catch((err) => {
          this.playing = false;
          throw err;
        });
      }
      return Promise.resolve();
    }
    this._fallbackStart = performance.now() - this._fallbackTime * 1000;
    return Promise.resolve();
  }

  pause() {
    this.playing = false;
    if (this.hasAudio) {
      this.el.pause();
    } else {
      this._fallbackTime = this.getTime();
    }
  }

  seek(t) {
    this._fallbackTime = t;
    this._fallbackStart = performance.now() - t * 1000;
    if (this.hasAudio) {
      try {
        const raw = Math.max(0, t + this.offset);
        if (Number.isFinite(this.el.duration)) this.el.currentTime = Math.min(raw, Math.max(0, this.el.duration - 0.01));
        else this.el.currentTime = raw;
      } catch {}
    }
  }

  getTime() {
    if (this.hasAudio && this.el) return Math.max(0, (this.el.currentTime || 0) - this.offset);
    if (!this.playing) return this._fallbackTime;
    return Math.max(0, (performance.now() - this._fallbackStart) / 1000);
  }

  get rawDuration() {
    if (this.hasAudio && this.el && Number.isFinite(this.el.duration)) return this.el.duration;
    return null;
  }

  get duration() {
    const raw = this.rawDuration;
    if (raw == null) return null;
    return Math.max(0, raw - this.offset);
  }

  captureStream() {
    if (!this.hasAudio || !this.el) return null;
    try {
      if (!this._audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this._audioCtx = new AC();
        this._mediaSource = this._audioCtx.createMediaElementSource(this.el);
        this._streamDest = this._audioCtx.createMediaStreamDestination();
        this._mediaSource.connect(this._streamDest);
        this._mediaSource.connect(this._audioCtx.destination);
      }
      if (this._audioCtx.state === 'suspended') this._audioCtx.resume().catch(() => {});
      return this._streamDest.stream;
    } catch (e) {
      console.warn('audio capture setup failed', e);
      try {
        return typeof this.el.captureStream === 'function' ? this.el.captureStream() : null;
      } catch {
        return null;
      }
    }
  }
}
