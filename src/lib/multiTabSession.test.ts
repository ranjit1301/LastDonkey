import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeSessionFingerprint,
  MultiTabSessionCoordinator,
  type TabSyncMessage,
  type TabSyncTransport,
} from './multiTabSession';
import {
  DEFAULT_ANDROID_SESSION_TTL_MS,
  DEFAULT_CONNECT_TIMEOUT_MS,
  DEFAULT_KEEPALIVE_INTERVAL_MS,
  DEFAULT_PONG_TIMEOUT_MS,
  DEFAULT_RECONNECT_ACK_TIMEOUT_MS,
  DEFAULT_RESUME_PONG_TIMEOUT_MS,
  getReconnectDelayMs,
  MultiplayerClient,
  type ConnectionStatus,
  type ConnectionStatusInfo,
} from './multiplayerClient';

/**
 * Deterministic in-memory cross-tab message bus simulating BroadcastChannel across browser tabs.
 */
function createVirtualTabBus() {
  const subscribers = new Set<(msg: TabSyncMessage) => void>();
  const sentMessages: TabSyncMessage[] = [];

  const createTransport = (): TabSyncTransport => {
    let localHandlers = new Set<(msg: TabSyncMessage) => void>();
    return {
      postMessage(msg) {
        sentMessages.push(msg);
        // Deliver asynchronously on next microtask, mirroring real BroadcastChannel delivery
        queueMicrotask(() => {
          for (const sub of subscribers) {
            sub(msg);
          }
        });
      },
      subscribe(handler) {
        subscribers.add(handler);
        localHandlers.add(handler);
        return () => {
          subscribers.delete(handler);
          localHandlers.delete(handler);
        };
      },
      close() {
        for (const h of localHandlers) {
          subscribers.delete(h);
        }
        localHandlers.clear();
      },
    };
  };

  return { createTransport, sentMessages };
}

describe('Phase 3 Batch 3 — Multi-Tab Session Coordinator', () => {
  it('derives deterministic, non-reversible fingerprints that never leak raw session tokens', () => {
    const tokenA = 'secret_session_token_alpha_9f81c2b4';
    const tokenB = 'secret_session_token_beta_7a13e9d0';

    const fpA1 = computeSessionFingerprint(tokenA);
    const fpA2 = computeSessionFingerprint(tokenA);
    const fpB = computeSessionFingerprint(tokenB);

    assert.equal(fpA1, fpA2);
    assert.notEqual(fpA1, fpB);
    assert.ok(fpA1.startsWith('fp_'));
    assert.equal(fpA1.includes('secret'), false);
    assert.equal(fpA1.includes(tokenA), false);
    assert.equal(fpA1.includes('9f81c2b4'), false);
  });

  it('detects when a duplicated tab opens the same active session without silently overwriting the original tab', async () => {
    const bus = createVirtualTabBus();
    const token = 'tok_room_alpha_player1';
    const fp = computeSessionFingerprint(token);

    let tabASuperseded = false;
    const tabA = new MultiTabSessionCoordinator({
      tabId: 'tab_A',
      transport: bus.createTransport(),
      onSuperseded: () => {
        tabASuperseded = true;
      },
    });
    const tabB = new MultiTabSessionCoordinator({
      tabId: 'tab_B',
      transport: bus.createTransport(),
    });

    try {
      tabA.claimOwnership(fp);
      const probe = await tabB.probeSession(fp, 50);

      assert.equal(probe.activeElsewhere, true);
      assert.equal(probe.ownerTabId, 'tab_A');
      assert.equal(tabASuperseded, false);
      assert.equal(tabA.getOwnedFingerprint(), fp);

      // Verify raw session token was NEVER transmitted over the cross-tab channel
      const serialized = JSON.stringify(bus.sentMessages);
      assert.equal(serialized.includes(token), false);
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });

  it('notifies the original tab cleanly when the user explicitly takes over in a second tab', async () => {
    const bus = createVirtualTabBus();
    const fp = computeSessionFingerprint('tok_shared_seat');

    const supersededEvents: Array<{ fingerprint: string; newOwnerTabId: string }> = [];
    const tabA = new MultiTabSessionCoordinator({
      tabId: 'tab_A',
      transport: bus.createTransport(),
      onSuperseded: (info) => supersededEvents.push(info),
    });
    const tabB = new MultiTabSessionCoordinator({
      tabId: 'tab_B',
      transport: bus.createTransport(),
    });

    try {
      tabA.claimOwnership(fp);
      await new Promise((r) => setTimeout(r, 5));

      tabB.claimOwnership(fp);
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(supersededEvents.length, 1);
      assert.equal(supersededEvents[0].fingerprint, fp);
      assert.equal(supersededEvents[0].newOwnerTabId, 'tab_B');
      assert.equal(tabA.getOwnedFingerprint(), null);
      assert.equal(tabB.getOwnedFingerprint(), fp);
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });

  it('keeps unrelated rooms and separate player sessions completely isolated', async () => {
    const bus = createVirtualTabBus();
    const fpRoom1 = computeSessionFingerprint('tok_room1_alice');
    const fpRoom2 = computeSessionFingerprint('tok_room2_bob');

    let tabASuperseded = false;
    let tabBSuperseded = false;

    const tabA = new MultiTabSessionCoordinator({
      tabId: 'tab_A',
      transport: bus.createTransport(),
      onSuperseded: () => {
        tabASuperseded = true;
      },
    });
    const tabB = new MultiTabSessionCoordinator({
      tabId: 'tab_B',
      transport: bus.createTransport(),
      onSuperseded: () => {
        tabBSuperseded = true;
      },
    });

    try {
      tabA.claimOwnership(fpRoom1);
      const probeB = await tabB.probeSession(fpRoom2, 30);
      assert.equal(probeB.activeElsewhere, false);

      tabB.claimOwnership(fpRoom2);
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(tabASuperseded, false);
      assert.equal(tabBSuperseded, false);
      assert.equal(tabA.getOwnedFingerprint(), fpRoom1);
      assert.equal(tabB.getOwnedFingerprint(), fpRoom2);
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });

  it('closing one tab never revokes or supersedes another tab holding a valid session', async () => {
    const bus = createVirtualTabBus();
    const fp = computeSessionFingerprint('tok_active_seat');

    let tabBSuperseded = false;
    const tabA = new MultiTabSessionCoordinator({
      tabId: 'tab_A',
      transport: bus.createTransport(),
    });
    const tabB = new MultiTabSessionCoordinator({
      tabId: 'tab_B',
      transport: bus.createTransport(),
      onSuperseded: () => {
        tabBSuperseded = true;
      },
    });

    try {
      tabB.claimOwnership(fp);
      // Tab A was a duplicate or unrelated tab that closes
      tabA.releaseOwnership();
      tabA.dispose();
      await new Promise((r) => setTimeout(r, 15));

      assert.equal(tabBSuperseded, false);
      assert.equal(tabB.getOwnedFingerprint(), fp);
    } finally {
      tabB.dispose();
    }
  });

  it('resolves simultaneous duplicate-tab initialization races deterministically so only one tab proceeds', async () => {
    const bus = createVirtualTabBus();
    const fp = computeSessionFingerprint('tok_simultaneous_race');

    const tabA = new MultiTabSessionCoordinator({
      tabId: 'tab_001',
      transport: bus.createTransport(),
    });
    const tabB = new MultiTabSessionCoordinator({
      tabId: 'tab_002',
      transport: bus.createTransport(),
    });

    try {
      const [resA, resB] = await Promise.all([
        tabA.probeSession(fp, 45),
        tabB.probeSession(fp, 45),
      ]);

      // Exactly one tab proceeds (activeElsewhere: false) and the other defers (activeElsewhere: true)
      assert.equal(resA.activeElsewhere, false);
      assert.equal(resB.activeElsewhere, true);
      assert.equal(resB.ownerTabId, 'tab_001');
    } finally {
      tabA.dispose();
      tabB.dispose();
    }
  });
});

describe('Phase 3 Batch 3 — MultiplayerClient Reconnect UX & Multi-Tab Recovery', () => {
  function setupFakeBrowserEnv() {
    const storageMap = new Map<string, string>();
    const sentFrames: string[] = [];

    class FakeWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWS.CONNECTING;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        FakeWS.instances.push(this);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close(code = 1000) {
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code });
      }
      emitMessage(payload: unknown) {
        this.onmessage?.({ data: JSON.stringify(payload) });
      }
      emitDrop(code = 1006) {
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code });
      }
      static instances: FakeWS[] = [];
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevWS = (globalThis as Record<string, unknown>).WebSocket;
    (globalThis as Record<string, unknown>).WebSocket = FakeWS;
    (globalThis as Record<string, unknown>).window = {
      location: { protocol: 'http:', host: 'localhost:3000' },
      sessionStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
        removeItem: (k: string) => storageMap.delete(k),
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };

    return {
      FakeWS,
      storageMap,
      sentFrames,
      restore() {
        (globalThis as Record<string, unknown>).window = prevWindow;
        (globalThis as Record<string, unknown>).WebSocket = prevWS;
      },
    };
  }

  it('handles SESSION_ACTIVE_ELSEWHERE without clearing sessionStorage or sending leave_room', () => {
    const env = setupFakeBrowserEnv();
    env.storageMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'DUPL01', sessionToken: 'tok_secret_123' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const conflicts: Array<{ roomCode: string; message: string }> = [];
      const statuses: ConnectionStatus[] = [];

      client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: () => {},
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: (s) => statuses.push(s),
        onSessionActiveElsewhere: (info) => conflicts.push(info),
      });

      const meta = client.getStoredSessionMeta();
      assert.ok(meta);
      assert.equal(meta!.roomCode, 'DUPL01');
      assert.equal(meta!.fingerprint.includes('tok_secret_123'), false);

      assert.equal(client.restoreSession({ rejectIfActive: true }), true);
      const ws = env.FakeWS.instances[0];
      ws.readyState = env.FakeWS.OPEN;
      ws.onopen?.();

      const firstSent = JSON.parse(env.sentFrames[0]) as {
        type: string;
        rejectIfActive?: boolean;
      };
      assert.equal(firstSent.type, 'reconnect');
      assert.equal(firstSent.rejectIfActive, true);

      ws.emitMessage({
        type: 'error',
        code: 'SESSION_ACTIVE_ELSEWHERE',
        message: 'This seat is already active in another tab or window.',
      });

      assert.equal(conflicts.length, 1);
      assert.equal(conflicts[0].roomCode, 'DUPL01');
      assert.equal(statuses[statuses.length - 1], 'superseded');
      // sessionStorage MUST remain intact until user chooses Switch or Keep Other Tab
      assert.equal(client.hasStoredSession(), true);
      // Must NEVER send leave_room when stepping aside or encountering conflict
      assert.equal(
        env.sentFrames.some((f) => JSON.parse(f).type === 'leave_room'),
        false
      );

      // Choosing "Keep Active in Other Tab" clears ONLY local storage without sending leave_room
      client.clearStoredSessionLocally();
      assert.equal(client.hasStoredSession(), false);
      assert.equal(
        env.sentFrames.some((f) => JSON.parse(f).type === 'leave_room'),
        false
      );
    } finally {
      client?.disconnect();
      env.restore();
    }
  });

  it('transitions through connecting -> reconnecting -> failed backoff, recovers on retryReconnectNow, and emits onReconnected once', () => {
    const env = setupFakeBrowserEnv();
    env.storageMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'RECON1', sessionToken: 'tok_recon_abc' })
    );

    // Backoff schedule should increase monotonically and cap cleanly
    assert.ok(getReconnectDelayMs(1) < getReconnectDelayMs(2));
    assert.ok(getReconnectDelayMs(2) < getReconnectDelayMs(3));
    assert.equal(getReconnectDelayMs(4), getReconnectDelayMs(10));

    let client: MultiplayerClient | null = null;
    try {
      const history: ConnectionStatusInfo[] = [];
      const reconnectedCodes: string[] = [];
      const errors: string[] = [];

      client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: (m) => errors.push(m),
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: (_s, info) => {
          if (info) history.push(info);
        },
        onReconnected: (code) => reconnectedCodes.push(code),
      });

      client.restoreSession();
      // Simulate 4 consecutive drops before server becomes reachable
      for (let i = 0; i < 4; i++) {
        const ws = env.FakeWS.instances[env.FakeWS.instances.length - 1];
        ws.emitDrop(1006);
        if (i < 3) {
          // Force immediate reconnect attempt via retryReconnectNow to avoid real wall-clock waits
          client.retryReconnectNow();
        }
      }

      // 4th drop must enter 'failed' state with attempt >= 4
      const last = history[history.length - 1];
      assert.equal(last.status, 'failed');
      assert.ok(last.attempt >= 4);

      // Attempting play_card while disconnected MUST NOT queue play_card
      client.send({ type: 'play_card', cardId: 'spades-14' });
      assert.ok(errors.length >= 1);

      // Manual Retry Now -> socket opens -> server sends authoritative room_state
      client.retryReconnectNow();
      const recoveredWs = env.FakeWS.instances[env.FakeWS.instances.length - 1];
      recoveredWs.readyState = env.FakeWS.OPEN;
      recoveredWs.onopen?.();
      recoveredWs.emitMessage({
        type: 'room_state',
        room: { roomCode: 'RECON1' },
      });
      // Subsequent room_state updates MUST NOT re-fire onReconnected
      recoveredWs.emitMessage({
        type: 'room_state',
        room: { roomCode: 'RECON1' },
      });

      assert.deepEqual(reconnectedCodes, ['RECON1']);
      assert.equal(
        env.sentFrames.some((f) => JSON.parse(f).type === 'play_card'),
        false
      );
    } finally {
      client?.disconnect();
      env.restore();
    }
  });

  it('handles session_superseded cleanly without auto-reconnecting and provides friendly messages on expired/missing room', () => {
    const env = setupFakeBrowserEnv();
    env.storageMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'SUP001', sessionToken: 'tok_super_secret' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const superseded: string[] = [];
      const expiredReasons: string[] = [];
      const errors: string[] = [];

      client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: (m) => errors.push(m),
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: (r) => expiredReasons.push(r),
        onConnectionChange: () => {},
        onSessionSuperseded: (info) => superseded.push(info.message),
      });

      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.readyState = env.FakeWS.OPEN;
      ws1.onopen?.();
      ws1.emitMessage({
        type: 'session_superseded',
        roomCode: 'SUP001',
        message: 'This game session was opened in another tab or window.',
      });

      assert.equal(superseded.length, 1);
      // Blocked from sending actions while superseded
      client.send({ type: 'play_card', cardId: 'hearts-10' });
      assert.match(errors[0], /another tab/i);

      // Now simulate taking back control -> server replies ROOM_NOT_FOUND -> friendly non-technical message & cleared session
      client.restoreSession({ rejectIfActive: false });
      const ws2 = env.FakeWS.instances[env.FakeWS.instances.length - 1];
      ws2.readyState = env.FakeWS.OPEN;
      ws2.onopen?.();
      ws2.emitMessage({
        type: 'error',
        code: 'ROOM_NOT_FOUND',
        message: 'Room no longer exists.',
      });

      assert.equal(expiredReasons.length, 1);
      assert.match(expiredReasons[0], /no longer available/i);
      assert.equal(expiredReasons[0].includes('tok_super_secret'), false);
      assert.equal(client.hasStoredSession(), false);
    } finally {
      client?.disconnect();
      env.restore();
    }
  });

  it('canceling an in-flight restore before create_room never emits stale reconnect or leave_room', () => {
    const env = setupFakeBrowserEnv();
    env.storageMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'OLD999', sessionToken: 'tok_old_room' })
    );

    let client: MultiplayerClient | null = null;
    try {
      client = new MultiplayerClient({
        onRoomState: () => {},
        onNotification: () => {},
        onError: () => {},
        onLeftRoom: () => {},
        onRoomClosed: () => {},
        onSessionExpired: () => {},
        onConnectionChange: () => {},
      });

      // Background auto-restore starts while user is on WelcomeScreen
      assert.equal(client.restoreSession({ rejectIfActive: true }), true);
      assert.equal(env.FakeWS.instances.length, 1);

      // User decides to create a brand-new room instead -> cancelPendingRestore clears local session first
      client.clearStoredSessionLocally();
      assert.equal(client.hasStoredSession(), false);

      client.send({
        type: 'create_room',
        playerName: 'FreshHost',
        capacity: 4,
        visibility: 'private',
      });

      const freshWs = env.FakeWS.instances[env.FakeWS.instances.length - 1];
      freshWs.readyState = env.FakeWS.OPEN;
      freshWs.onopen?.();

      const sentTypes = env.sentFrames.map((f) => (JSON.parse(f) as { type: string }).type);
      assert.deepEqual(sentTypes, ['create_room']);
    } finally {
      client?.disconnect();
      env.restore();
    }
  });
});

describe('Android Multiplayer Reconnection — Timeout, Watchdog, Resume & Token Persistence', () => {
  function setupRichFakeMobileEnv(opts: { androidWebView?: boolean } = {}) {
    const sessionMap = new Map<string, string>();
    const localMap = new Map<string, string>();
    const sentFrames: string[] = [];
    const windowListeners = new Map<string, Set<() => void>>();
    const docListeners = new Map<string, Set<() => void>>();

    class FakeWS {
      static CONNECTING = 0;
      static OPEN = 1;
      static CLOSING = 2;
      static CLOSED = 3;
      readyState = FakeWS.CONNECTING;
      closedCount = 0;
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onclose: ((ev: { code: number }) => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(_url: string) {
        FakeWS.instances.push(this);
      }
      send(data: string) {
        sentFrames.push(data);
      }
      close(code = 1000) {
        this.closedCount += 1;
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code });
      }
      openSocket() {
        this.readyState = FakeWS.OPEN;
        this.onopen?.();
      }
      emitMessage(payload: unknown) {
        this.onmessage?.({ data: JSON.stringify(payload) });
      }
      emitDrop(code = 1006) {
        this.readyState = FakeWS.CLOSED;
        this.onclose?.({ code });
      }
      static instances: FakeWS[] = [];
    }

    const prevWindow = (globalThis as Record<string, unknown>).window;
    const prevDocument = (globalThis as Record<string, unknown>).document;
    const prevWS = (globalThis as Record<string, unknown>).WebSocket;

    const fakeDoc = {
      visibilityState: 'visible' as 'visible' | 'hidden',
      addEventListener: (event: string, fn: () => void) => {
        if (!docListeners.has(event)) docListeners.set(event, new Set());
        docListeners.get(event)!.add(fn);
      },
      removeEventListener: (event: string, fn: () => void) => {
        docListeners.get(event)?.delete(fn);
      },
    };

    const fakeWindow: Record<string, unknown> = {
      location: { protocol: 'https:', host: 'lastdonkey.onrender.com' },
      sessionStorage: {
        getItem: (k: string) => sessionMap.get(k) ?? null,
        setItem: (k: string, v: string) => sessionMap.set(k, v),
        removeItem: (k: string) => sessionMap.delete(k),
      },
      localStorage: {
        getItem: (k: string) => localMap.get(k) ?? null,
        setItem: (k: string, v: string) => localMap.set(k, v),
        removeItem: (k: string) => localMap.delete(k),
      },
      addEventListener: (event: string, fn: () => void) => {
        if (!windowListeners.has(event)) windowListeners.set(event, new Set());
        windowListeners.get(event)!.add(fn);
      },
      removeEventListener: (event: string, fn: () => void) => {
        windowListeners.get(event)?.delete(fn);
      },
      setTimeout,
      clearTimeout,
      setInterval,
      clearInterval,
    };

    if (opts.androidWebView) {
      fakeWindow.Capacitor = {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
      };
    }

    (globalThis as Record<string, unknown>).WebSocket = FakeWS;
    (globalThis as Record<string, unknown>).window = fakeWindow;
    (globalThis as Record<string, unknown>).document = fakeDoc;

    return {
      FakeWS,
      sessionMap,
      localMap,
      sentFrames,
      fakeDoc,
      dispatchWindowEvent(event: string) {
        for (const fn of windowListeners.get(event) ?? []) fn();
      },
      dispatchDocumentEvent(event: string) {
        for (const fn of docListeners.get(event) ?? []) fn();
      },
      restore() {
        (globalThis as Record<string, unknown>).window = prevWindow;
        (globalThis as Record<string, unknown>).document = prevDocument;
        (globalThis as Record<string, unknown>).WebSocket = prevWS;
      },
    };
  }

  it('exports the expected 8-second handshake timeout and mobile watchdog defaults', () => {
    assert.equal(DEFAULT_CONNECT_TIMEOUT_MS, 8_000);
    assert.equal(DEFAULT_RECONNECT_ACK_TIMEOUT_MS, 8_000);
    assert.equal(DEFAULT_KEEPALIVE_INTERVAL_MS, 20_000);
    assert.equal(DEFAULT_PONG_TIMEOUT_MS, 6_000);
    assert.equal(DEFAULT_RESUME_PONG_TIMEOUT_MS, 4_000);
    assert.equal(DEFAULT_ANDROID_SESSION_TTL_MS, 45 * 60 * 1000);
  });

  it('aborts a stalled WebSocket CONNECTING socket after connectTimeoutMs and allows retryReconnectNow to recover immediately', async () => {
    const env = setupRichFakeMobileEnv();
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'STALL1', sessionToken: 'tok_stall_host' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const statuses: ConnectionStatus[] = [];
      const reconnected: string[] = [];

      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: (s) => statuses.push(s),
          onReconnected: (code) => reconnected.push(code),
        },
        { connectTimeoutMs: 45, reconnectAckTimeoutMs: 45, keepaliveIntervalMs: 0 }
      );

      assert.equal(client.restoreSession(), true);
      assert.equal(env.FakeWS.instances.length, 1);
      const stalledWs1 = env.FakeWS.instances[0];
      assert.equal(stalledWs1.readyState, env.FakeWS.CONNECTING);

      // 1) Tapping Retry Now while ws1 is stuck in CONNECTING must abort ws1 and open ws2 immediately
      client.retryReconnectNow();
      assert.equal(stalledWs1.closedCount, 1);
      assert.equal(env.FakeWS.instances.length, 2);
      const stalledWs2 = env.FakeWS.instances[1];
      assert.equal(stalledWs2.readyState, env.FakeWS.CONNECTING);

      // 2) If ws2 also stalls in CONNECTING, the connect timeout must automatically abort ws2
      await new Promise((r) => setTimeout(r, 75));
      assert.equal(stalledWs2.closedCount, 1);
      assert.ok(statuses.includes('reconnecting'));

      // 3) Next Retry Now opens ws3 -> server opens & sends room_state -> cleanly connected & onReconnected fires
      client.retryReconnectNow();
      assert.equal(env.FakeWS.instances.length, 3);
      const healthyWs = env.FakeWS.instances[2];
      healthyWs.openSocket();
      healthyWs.emitMessage({ type: 'room_state', room: { roomCode: 'STALL1' } });

      assert.equal(statuses[statuses.length - 1], 'connected');
      assert.deepEqual(reconnected, ['STALL1']);
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('aborts an OPEN socket whose reconnect handshake receives no server room_state within reconnectAckTimeoutMs', async () => {
    const env = setupRichFakeMobileEnv();
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'NOACK1', sessionToken: 'tok_no_ack' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const statuses: ConnectionStatus[] = [];

      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: (s) => statuses.push(s),
        },
        { connectTimeoutMs: 500, reconnectAckTimeoutMs: 45, keepaliveIntervalMs: 0 }
      );

      client.restoreSession();
      const silentWs = env.FakeWS.instances[0];
      silentWs.openSocket();

      // Sent reconnect frame, but must NOT emit 'connected' before server room_state arrives
      assert.equal(JSON.parse(env.sentFrames[0]).type, 'reconnect');
      assert.equal(statuses.includes('connected'), false);

      // Wait past reconnectAckTimeoutMs -> silent socket must be aborted and reconnecting scheduled
      await new Promise((r) => setTimeout(r, 75));
      assert.equal(silentWs.closedCount, 1);
      assert.equal(statuses[statuses.length - 1], 'reconnecting');
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('detects half-open silent sockets via the pong watchdog and resets cleanly when pong arrives', async () => {
    const env = setupRichFakeMobileEnv();
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'PONG01', sessionToken: 'tok_pong_watch' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const statuses: ConnectionStatus[] = [];

      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: (s) => statuses.push(s),
        },
        {
          connectTimeoutMs: 500,
          reconnectAckTimeoutMs: 500,
          keepaliveIntervalMs: 35,
          pongTimeoutMs: 35,
        }
      );

      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({ type: 'room_state', room: { roomCode: 'PONG01' } });
      assert.equal(statuses[statuses.length - 1], 'connected');

      // Wait for first keepalive ping and reply with pong -> socket stays healthy
      await new Promise((r) => setTimeout(r, 50));
      assert.ok(env.sentFrames.some((f) => JSON.parse(f).type === 'ping'));
      ws1.emitMessage({ type: 'pong', ts: Date.now() });
      assert.equal(ws1.closedCount, 0);

      // Stop replying to subsequent pings -> watchdog must abort half-open ws1 and trigger immediate reconnect
      await new Promise((r) => setTimeout(r, 110));
      assert.equal(ws1.closedCount, 1);
      assert.ok(env.FakeWS.instances.length >= 2, 'Watchdog timeout must immediately open a replacement socket');
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('recovers stalled/closed sockets and probes open sockets on Android foreground resume and network online events', async () => {
    const env = setupRichFakeMobileEnv({ androidWebView: true });
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'RESUME', sessionToken: 'tok_resume_host' })
    );

    let client: MultiplayerClient | null = null;
    try {
      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        {
          connectTimeoutMs: 5000,
          reconnectAckTimeoutMs: 5000,
          keepaliveIntervalMs: 0,
          resumePongTimeoutMs: 40,
        }
      );

      // Case A: Socket is OPEN when Android resumes from background -> immediate ping probe -> if silent, auto-reconnect
      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({ type: 'room_state', room: { roomCode: 'RESUME' } });

      const pingsBefore = env.sentFrames.filter((f) => JSON.parse(f).type === 'ping').length;
      env.dispatchDocumentEvent('resume');
      const pingsAfter = env.sentFrames.filter((f) => JSON.parse(f).type === 'ping').length;
      assert.equal(pingsAfter, pingsBefore + 1, 'Foreground resume must immediately send a liveness ping');

      // Server does not reply to probe (dead NAT socket after backgrounding) -> auto-aborts and opens ws2
      await new Promise((r) => setTimeout(r, 70));
      assert.equal(ws1.closedCount, 1);
      assert.equal(env.FakeWS.instances.length, 2);

      // Case B: ws2 was started before backgrounding and is still stuck in CONNECTING when returning -> visibilitychange resets immediately
      const ws2 = env.FakeWS.instances[1];
      assert.equal(ws2.readyState, env.FakeWS.CONNECTING);
      env.fakeDoc.visibilityState = 'hidden';
      env.dispatchDocumentEvent('visibilitychange');
      env.fakeDoc.visibilityState = 'visible';
      env.dispatchDocumentEvent('visibilitychange');
      assert.equal(ws2.closedCount, 1);
      assert.equal(env.FakeWS.instances.length, 3);

      // Case C: ws3 drops into backoff -> 'online' event reconnects immediately without waiting for backoff timer
      const ws3 = env.FakeWS.instances[2];
      ws3.emitDrop(1006);
      assert.equal(env.FakeWS.instances.length, 3);
      env.dispatchWindowEvent('online');
      assert.equal(env.FakeWS.instances.length, 4);
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('persists reconnect tokens in localStorage across Android WebView Activity recreation while keeping desktop browsers sessionStorage-only', () => {
    // 1) Android WebView runtime: mirrors session token to localStorage and recovers after sessionStorage wipe
    const androidEnv = setupRichFakeMobileEnv({ androidWebView: true });
    let client1: MultiplayerClient | null = null;
    let client2: MultiplayerClient | null = null;
    try {
      client1 = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        { keepaliveIntervalMs: 0 }
      );

      client1.send({
        type: 'create_room',
        playerName: 'AndroidHost',
        capacity: 2,
        visibility: 'private',
      });
      const ws1 = androidEnv.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({
        type: 'session_established',
        roomCode: 'ANDR01',
        playerId: 'u_host',
        sessionToken: 'tok_android_persist_123',
      });

      assert.ok(androidEnv.sessionMap.has('last_donkey_online_session_v1'));
      assert.ok(androidEnv.localMap.has('last_donkey_android_session_v1'));

      // Simulate Android OS killing & recreating the WebView Activity (wiping sessionStorage, keeping localStorage)
      client1.dispose({ preserveStoredSession: true });
      client1 = null;
      androidEnv.sessionMap.clear();

      client2 = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        { keepaliveIntervalMs: 0 }
      );

      assert.equal(client2.hasStoredSession(), true);
      assert.equal(client2.getStoredSessionMeta()?.roomCode, 'ANDR01');
      // Restored back into sessionStorage as well
      assert.ok(androidEnv.sessionMap.has('last_donkey_online_session_v1'));

      // Explicit clear removes BOTH sessionStorage and localStorage backup
      client2.clearStoredSessionLocally();
      assert.equal(androidEnv.sessionMap.has('last_donkey_online_session_v1'), false);
      assert.equal(androidEnv.localMap.has('last_donkey_android_session_v1'), false);
    } finally {
      client1?.dispose();
      client2?.dispose();
      androidEnv.restore();
    }

    // 2) Standard desktop browser runtime: NEVER writes localStorage backup (preserves multi-tab isolation)
    const browserEnv = setupRichFakeMobileEnv({ androidWebView: false });
    let browserClient: MultiplayerClient | null = null;
    try {
      browserClient = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        { keepaliveIntervalMs: 0 }
      );

      browserClient.send({
        type: 'create_room',
        playerName: 'BrowserHost',
        capacity: 2,
        visibility: 'private',
      });
      const ws = browserEnv.FakeWS.instances[0];
      ws.openSocket();
      ws.emitMessage({
        type: 'session_established',
        roomCode: 'WEB001',
        playerId: 'u_web',
        sessionToken: 'tok_web_tab_only',
      });

      assert.ok(browserEnv.sessionMap.has('last_donkey_online_session_v1'));
      assert.equal(browserEnv.localMap.has('last_donkey_android_session_v1'), false);
    } finally {
      browserClient?.dispose();
      browserEnv.restore();
    }
  });

  it('never hijacks another browser tab session on pageshow, visibilitychange, or online before restoreSession is claimed', () => {
    const env = setupRichFakeMobileEnv({ androidWebView: false });
    // Simulate a duplicated browser tab that inherited sessionStorage but has NOT called restoreSession()
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'TAB001', sessionToken: 'tok_tab_owned_elsewhere' })
    );

    let duplicateTabClient: MultiplayerClient | null = null;
    try {
      duplicateTabClient = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        { keepaliveIntervalMs: 0 }
      );

      env.fakeDoc.visibilityState = 'visible';
      env.dispatchDocumentEvent('visibilitychange');
      env.dispatchWindowEvent('pageshow');
      env.dispatchWindowEvent('online');

      assert.equal(
        env.FakeWS.instances.length,
        0,
        'Unclaimed duplicate browser tab must never open a socket or hijack another tab session'
      );
      assert.equal(env.sentFrames.length, 0);
    } finally {
      duplicateTabClient?.dispose();
      env.restore();
    }
  });

  it('coalesces rapid WhatsApp return foreground event bursts without killing a fresh foreground reconnect socket', () => {
    const env = setupRichFakeMobileEnv({ androidWebView: true });
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'WHATS1', sessionToken: 'tok_whatsapp_host' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const statuses: ConnectionStatus[] = [];
      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: (s) => statuses.push(s),
        },
        { connectTimeoutMs: 5000, reconnectAckTimeoutMs: 5000, keepaliveIntervalMs: 0 }
      );

      // Connected before switching to WhatsApp
      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({ type: 'room_state', room: { roomCode: 'WHATS1' } });
      assert.equal(statuses[statuses.length - 1], 'connected');

      // Switch to WhatsApp -> OS backgrounds WebView and drops socket into backoff
      env.dispatchDocumentEvent('pause');
      env.fakeDoc.visibilityState = 'hidden';
      env.dispatchDocumentEvent('visibilitychange');
      ws1.emitDrop(1006);
      assert.equal(env.FakeWS.instances.length, 1);

      // Return from WhatsApp -> Android fires resume, visibilitychange, focus, and native app-resume back-to-back
      env.dispatchDocumentEvent('resume');
      assert.equal(env.FakeWS.instances.length, 2, 'First foreground event opens fresh socket ws2');
      const ws2 = env.FakeWS.instances[1];
      assert.equal(ws2.readyState, env.FakeWS.CONNECTING);

      env.fakeDoc.visibilityState = 'visible';
      env.dispatchDocumentEvent('visibilitychange');
      env.dispatchWindowEvent('focus');
      env.dispatchWindowEvent('lastdonkey:app-resume');

      // Coalescing must preserve ws2 instead of aborting and churning sockets
      assert.equal(ws2.closedCount, 0, 'Rapid foreground burst must not abort a fresh foreground CONNECTING socket');
      assert.equal(env.FakeWS.instances.length, 2);

      // ws2 opens and awaits room_state -> another focus event during handshake grace must also preserve ws2
      ws2.openSocket();
      env.dispatchWindowEvent('focus');
      assert.equal(ws2.closedCount, 0);
      assert.equal(env.FakeWS.instances.length, 2);

      // Server completes reconnect -> cleanly connected
      ws2.emitMessage({ type: 'room_state', room: { roomCode: 'WHATS1' } });
      assert.equal(statuses[statuses.length - 1], 'connected');
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('aborts and immediately reconnects when ws.send() throws synchronously on a zombie Android socket', () => {
    const env = setupRichFakeMobileEnv({ androidWebView: true });
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'ZOMBIE', sessionToken: 'tok_zombie_host' })
    );

    let client: MultiplayerClient | null = null;
    try {
      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: () => {},
        },
        { connectTimeoutMs: 5000, reconnectAckTimeoutMs: 5000, keepaliveIntervalMs: 0 }
      );

      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({ type: 'room_state', room: { roomCode: 'ZOMBIE' } });

      // Simulate OEM OS reclaiming the socket FD while JS readyState still reports OPEN
      ws1.send = () => {
        throw new Error('Failed to execute send on WebSocket: socket broken');
      };

      // Foreground resume ping probe throws -> must abort ws1 and open ws2 immediately
      env.dispatchDocumentEvent('pause');
      env.dispatchDocumentEvent('resume');
      assert.equal(ws1.closedCount, 1);
      assert.equal(env.FakeWS.instances.length, 2);

      // Also verify direct client.send() throw on a zombie OPEN socket triggers immediate reconnect
      const ws2 = env.FakeWS.instances[1];
      ws2.openSocket();
      ws2.emitMessage({ type: 'room_state', room: { roomCode: 'ZOMBIE' } });
      ws2.send = () => {
        throw new Error('Broken pipe');
      };

      client.send({ type: 'start_game' });
      assert.equal(ws2.closedCount, 1);
      assert.equal(env.FakeWS.instances.length, 3);
    } finally {
      client?.dispose();
      env.restore();
    }
  });

  it('recovers automatically on foreground resume after prepareForUnload() if WebView stays alive (WhatsApp/SMS intent handoff)', () => {
    const env = setupRichFakeMobileEnv({ androidWebView: true });
    env.sessionMap.set(
      'last_donkey_online_session_v1',
      JSON.stringify({ roomCode: 'INTENT', sessionToken: 'tok_intent_host' })
    );

    let client: MultiplayerClient | null = null;
    try {
      const statuses: ConnectionStatus[] = [];
      client = new MultiplayerClient(
        {
          onRoomState: () => {},
          onNotification: () => {},
          onError: () => {},
          onLeftRoom: () => {},
          onRoomClosed: () => {},
          onSessionExpired: () => {},
          onConnectionChange: (s) => statuses.push(s),
        },
        { connectTimeoutMs: 5000, reconnectAckTimeoutMs: 5000, keepaliveIntervalMs: 0 }
      );

      client.restoreSession();
      const ws1 = env.FakeWS.instances[0];
      ws1.openSocket();
      ws1.emitMessage({ type: 'room_state', room: { roomCode: 'INTENT' } });
      assert.equal(statuses[statuses.length - 1], 'connected');

      // beforeunload fires when Android WebView hands off wa.me / sms: intent, without unloading the page
      client.prepareForUnload();
      assert.equal(ws1.closedCount, 1);
      assert.equal(client.hasStoredSession(), true);

      // Returning from WhatsApp triggers resume -> must clear pausedForUnload and reconnect cleanly
      env.dispatchDocumentEvent('resume');
      assert.equal(env.FakeWS.instances.length, 2, 'prepareForUnload must allow foreground resume recovery');
      const ws2 = env.FakeWS.instances[1];
      ws2.openSocket();
      ws2.emitMessage({ type: 'room_state', room: { roomCode: 'INTENT' } });
      assert.equal(statuses[statuses.length - 1], 'connected');

      // By contrast, explicit disconnect() must stay permanently closed across resume events
      client.disconnect({ preserveStoredSession: true });
      env.dispatchDocumentEvent('resume');
      assert.equal(env.FakeWS.instances.length, 2, 'Explicit disconnect must not auto-reconnect on resume');
    } finally {
      client?.dispose();
      env.restore();
    }
  });
});



