// WebRTC receiver lifecycle for the web panel: opens the signaling WS, answers the
// Android peer's offer, forwards its media stream and text, and idempotently reports
// closure. DOM-only (WebSocket / RTCPeerConnection) — not in the test tsc list.
import { answerJson, byeJson, closeCodeMessage, iceJson, inboundCloseReason, wsUrl } from './signal';

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export class Receiver {
  private ws: WebSocket | null = null;
  private pc: RTCPeerConnection | null = null;
  private closed = false;
  private offerHandled = false;
  private remoteSet = false;
  private pendingCandidates: { candidate: string; sdpMid: string | null; sdpMLineIndex: number }[] = [];
  private onClosed: (reason: string) => void = () => {};

  /** Open the signaling WS and start negotiating once the Android peer's offer arrives. */
  start(
    signalWsUrl: string,
    token: string,
    onRemoteStream: (stream: MediaStream) => void,
    onText: (text: string) => void,
    onClosed: (reason: string) => void,
  ): void {
    this.closed = false;
    this.offerHandled = false;
    this.remoteSet = false;
    this.pendingCandidates = [];
    this.onClosed = onClosed;

    const ws = new WebSocket(wsUrl(signalWsUrl), [token]);
    this.ws = ws;

    ws.onopen = () => {
      if (this.closed) return;
      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          // TURN relay on the same host as the panel/backend — media keeps flowing when the
          // direct peer-to-peer path is blocked (VPN / NAT). The host is derived from the
          // page origin, so it adapts to however the panel is reached.
          { urls: `turn:${window.location.hostname}:3478`, username: 'hohlotrack', credential: 'turnpass' },
        ],
      });
      this.pc = pc;
      pc.ontrack = (ev) => {
        if (this.closed) return;
        onRemoteStream(ev.streams[0] ?? new MediaStream([ev.track]));
      };
      pc.onicecandidate = (ev) => {
        if (this.closed) return;
        if (ev.candidate !== null) {
          this.send(iceJson(ev.candidate.sdpMid, ev.candidate.sdpMLineIndex ?? 0, ev.candidate.candidate));
        }
      };
    };

    ws.onmessage = (ev) => {
      if (this.closed) return;
      let msg: unknown;
      try {
        msg = JSON.parse(String(ev.data));
      } catch {
        return;
      }
      if (!isObject(msg)) return;
      switch (msg.type) {
        case 'offer':
          void this.handleOffer(msg);
          break;
        case 'ice':
          void this.handleIce(msg);
          break;
        case 'text':
          if (typeof msg.data === 'string') onText(msg.data);
          break;
        case 'bye': {
          const reason = inboundCloseReason(String(msg.type));
          if (reason !== null) this.stop(reason);
          break;
        }
      }
    };

    ws.onclose = (ev) => {
      this.finish(closeCodeMessage(ev.code));
    };

    ws.onerror = () => {
      // The browser follows an error with onclose; nothing to do here.
    };
  }

  private async handleOffer(msg: Record<string, unknown>): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    const sdp = msg.sdp;
    if (!isObject(sdp) || typeof sdp.type !== 'string' || typeof sdp.sdp !== 'string') return;
    if (this.offerHandled) return;
    this.offerHandled = true;
    try {
      await pc.setRemoteDescription({ type: sdp.type as RTCSdpType, sdp: sdp.sdp });
      this.remoteSet = true;
      // Flush ICE candidates that arrived while the remote description was pending;
      // addIceCandidate() throws InvalidStateError before the remote description is
      // set, and the Android peer stops reoffering once it sees the answer, so a
      // dropped candidate here would be lost for good (intermittent no-media).
      const queued = this.pendingCandidates;
      this.pendingCandidates = [];
      for (const c of queued) {
        try {
          await pc.addIceCandidate({ candidate: c.candidate, sdpMid: c.sdpMid, sdpMLineIndex: c.sdpMLineIndex });
        } catch {
          // A malformed candidate is still invalid after the flush; ignore it.
        }
      }
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.send(answerJson(answer.type, answer.sdp ?? ''));
    } catch {
      this.finish('negotiation_failed');
    }
  }

  private async handleIce(msg: Record<string, unknown>): Promise<void> {
    const pc = this.pc;
    if (!pc || this.closed) return;
    const c = msg.candidate;
    if (!isObject(c)) return;
    if (typeof c.sdpMLineIndex !== 'number' || typeof c.candidate !== 'string') return;
    const sdpMid = typeof c.sdpMid === 'string' ? c.sdpMid : null;
    if (!this.remoteSet) {
      this.pendingCandidates.push({ candidate: c.candidate, sdpMid, sdpMLineIndex: c.sdpMLineIndex });
      return;
    }
    try {
      await pc.addIceCandidate({ candidate: c.candidate, sdpMid, sdpMLineIndex: c.sdpMLineIndex });
    } catch {
      // Ignore malformed/unsolicited ICE candidates.
    }
  }

  private send(json: string): void {
    if (this.closed || this.ws === null || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(json);
  }

  private finish(reason: string): void {
    if (this.closed) return;
    this.closed = true;
    const ws = this.ws;
    const pc = this.pc;
    this.ws = null;
    this.pc = null;
    try {
      pc?.close();
    } catch {
      // ignore
    }
    try {
      ws?.close();
    } catch {
      // ignore
    }
    this.onClosed(reason);
  }

  /** Close the WS and the RTCPeerConnection, reporting `reason` exactly once. */
  stop(reason: string): void {
    this.send(byeJson());
    this.finish(reason);
  }
}
