/** Builds a playable WAV data URL from base64 PCM16 mono chunks (device call audio). */

function decodeB64(chunk: string): Uint8Array {
  const bin = atob(chunk);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

function encodeB64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function writeAscii(view: DataView, bytes: Uint8Array, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
}

/** WAV (44-byte canonical header, little endian) over the concatenated PCM chunks. */
export function recordWavDataUrl(pcmBase64Chunks: string[], sampleRateHz: number): string {
  const chunks = pcmBase64Chunks.map(decodeB64);
  const pcmLength = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const dataLength = pcmLength % 2 === 0 ? pcmLength : pcmLength + 1; // pad to whole samples
  const bytes = new Uint8Array(44 + dataLength);
  const view = new DataView(bytes.buffer);
  writeAscii(view, bytes, 0, 'RIFF');
  view.setUint32(4, 36 + dataLength, true);
  writeAscii(view, bytes, 8, 'WAVE');
  writeAscii(view, bytes, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRateHz, true);
  view.setUint32(28, sampleRateHz * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(view, bytes, 36, 'data');
  view.setUint32(40, dataLength, true);
  let offset = 44;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return `data:audio/wav;base64,${encodeB64(bytes)}`;
}
