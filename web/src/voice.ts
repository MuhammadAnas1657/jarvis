// Mic recording with MediaRecorder. Fixes the old bug where recordings were empty
// (26-byte files): we record with a timeslice and wait for the final `stop` event.

export type Recorder = { stop: () => Promise<Blob>; cancel: () => void; level: () => number };

const TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

export async function startRecording(): Promise<Recorder> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('No microphone available on this device.');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const mimeType = TYPES.find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: BlobPart[] = [];
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

  // live input level for the mic ring
  const ctx = new AudioContext();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 256;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const buf = new Uint8Array(analyser.frequencyBinCount);

  const cleanup = () => { stream.getTracks().forEach((t) => t.stop()); ctx.close().catch(() => {}); };
  rec.start(250);

  return {
    level() {
      analyser.getByteTimeDomainData(buf);
      let peak = 0;
      for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
      return Math.min(1, peak / 64);
    },
    stop() {
      return new Promise<Blob>((resolve) => {
        rec.onstop = () => { cleanup(); resolve(new Blob(chunks, { type: rec.mimeType || 'audio/webm' })); };
        if (rec.state !== 'inactive') { rec.requestData(); rec.stop(); } else { cleanup(); resolve(new Blob(chunks)); }
      });
    },
    cancel() { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); cleanup(); },
  };
}
