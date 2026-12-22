// A direct connection to another device, through WebRTC. On the same Wi-Fi it never leaves the
// local network, and it is encrypted either way.
//
// Messages are JSON with an optional file attached. They are compressed, and sent in small pieces,
// because Safari only takes small ones; the connection keeps them in order.
import { deflate, deflateSync, inflate, inflateSync } from 'fflate';

const PIECE = 16_000, ICE = [{ urls: 'stun:stun.l.google.com:19302' }];
/** Typed arrays as plain numbers, rounded to what a pen can tell apart. */
export const wire = (_: string, v: unknown) => ArrayBuffer.isView(v) ? Array.from(v as Float32Array, n => Math.round(n * 1000) / 1000) : v;

const squeeze = (data: Uint8Array) => data.length < 64_000 ? Promise.resolve(deflateSync(data, { level: 3 })) : new Promise<Uint8Array>((ok, fail) => deflate(data, { level: 3 }, (e, out) => e ? fail(e) : ok(out)));
const unsqueeze = (data: Uint8Array) => data.length < 32_000 ? Promise.resolve(inflateSync(data)) : new Promise<Uint8Array>((ok, fail) => inflate(data, (e, out) => e ? fail(e) : ok(out)));

/** Turns a message into bytes: a flag, the length of the JSON, the JSON (maybe compressed), then the file. */
export async function pack(msg: object, file?: ArrayBuffer): Promise<Uint8Array> {
  let json = new TextEncoder().encode(JSON.stringify(msg, wire)), flag = 0;
  if (json.length > 800) { json = await squeeze(json) as Uint8Array<ArrayBuffer>; flag = 1; }
  const out = new Uint8Array(5 + json.length + (file?.byteLength ?? 0));
  out[0] = flag; new DataView(out.buffer).setUint32(1, json.length); out.set(json, 5);
  if (file) out.set(new Uint8Array(file), 5 + json.length);
  return out;
}
export async function unpack(data: Uint8Array): Promise<{ msg: Record<string, unknown>; file?: ArrayBuffer }> {
  const length = new DataView(data.buffer, data.byteOffset).getUint32(1), body = data.subarray(5, 5 + length);
  const json = data[0] ? await unsqueeze(body) : body, rest = data.subarray(5 + length);
  return { msg: JSON.parse(new TextDecoder().decode(json)) as Record<string, unknown>, ...(rest.length && { file: rest.slice().buffer }) };
}

export class Link {
  readonly pc = new RTCPeerConnection({ iceServers: ICE });
  private dc: RTCDataChannel | null = null;
  private parts: Uint8Array[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private reading: Promise<unknown> = Promise.resolve();
  onOpen = () => {};
  onClose = () => {};
  onMessage: (msg: Record<string, unknown>, file?: ArrayBuffer) => void = () => {};
  private closed = false;
  private grace = 0;

  constructor() {
    // A connection that drops for a moment (the Wi-Fi, or the iPad busy) often comes back by itself: give it a few seconds.
    this.pc.onconnectionstatechange = () => {
      const state = this.pc.connectionState;
      clearTimeout(this.grace);
      if (state === 'failed' || state === 'closed') this.close();
      else if (state === 'disconnected') this.grace = window.setTimeout(() => { if (this.pc.connectionState !== 'connected') this.close(); }, 6000);
    };
    this.pc.ondatachannel = e => this.use(e.channel);
  }
  private use(dc: RTCDataChannel) {
    this.dc = dc;
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = 1 << 20;
    dc.onopen = () => this.onOpen();
    dc.onclose = () => this.close();
    dc.onmessage = e => {
      const piece = new Uint8Array(e.data as ArrayBuffer);
      this.parts.push(piece.subarray(1));
      if (!piece[0]) return;   // more to come
      const whole = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
      let at = 0; for (const p of this.parts) { whole.set(p, at); at += p.length; }
      this.parts = [];
      // One at a time, in the order they came.
      this.reading = this.reading.then(() => unpack(whole)).then(({ msg, file }) => this.onMessage(msg, file)).catch(console.error);
    };
  }
  get open() { return this.dc?.readyState === 'open'; }

  /** Gathers this device's addresses before handing the description over, so one message is enough. */
  private async gathered(): Promise<string> {
    if (this.pc.iceGatheringState !== 'complete') await new Promise<void>(done => {
      const t = setTimeout(done, 3000);
      this.pc.addEventListener('icegatheringstatechange', () => { if (this.pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
    });
    return this.pc.localDescription!.sdp;
  }
  async offer(): Promise<string> {
    this.use(this.pc.createDataChannel('inkove', { ordered: true }));
    await this.pc.setLocalDescription(await this.pc.createOffer());
    return this.gathered();
  }
  async answer(offer: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: 'offer', sdp: offer });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.gathered();
  }
  async accept(answer: string) { await this.pc.setRemoteDescription({ type: 'answer', sdp: answer }); }

  /** Sends a message once the ones before it are sent. */
  send(msg: object, file?: ArrayBuffer): Promise<void> {
    const next = this.queue.then(async () => {
      const dc = this.dc;
      if (!dc || dc.readyState !== 'open') throw new Error('Not connected');
      const data = await pack(msg, file);
      for (let at = 0; at < data.length || at === 0; at += PIECE) {
        if (dc.bufferedAmount > 4 << 20) await new Promise<void>(ok => { dc.addEventListener('bufferedamountlow', () => ok(), { once: true }); setTimeout(ok, 5000); });
        if (dc.readyState !== 'open') throw new Error('Not connected');
        const end = Math.min(data.length, at + PIECE), piece = new Uint8Array(1 + end - at);
        piece[0] = end >= data.length ? 1 : 0; piece.set(data.subarray(at, end), 1);
        dc.send(piece);
        if (end >= data.length) break;
      }
    });
    this.queue = next.catch(() => {});
    return next;
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.grace);
    try { this.dc?.close(); } catch { /* already */ }
    try { this.pc.close(); } catch { /* already */ }
    this.onClose();
  }
}
