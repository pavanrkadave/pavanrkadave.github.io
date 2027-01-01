// Pure simulation of the hero's message network: no DOM, no canvas.
// Coordinates: u runs along the flow (source to storage), v runs across the lanes.
(() => {
  const LANES = 3;
  const RESTART_SECONDS = 5;
  const WORK_SECONDS = 0.28;
  const EMIT_SECONDS = 0.32;
  const QUEUE_LIMIT = 14;
  const SLOT = 20;

  const approach = (from, to, step) =>
    Math.abs(to - from) <= step ? to : from + Math.sign(to - from) * step;

  function createNetwork(size) {
    const services = Array.from({ length: LANES }, () => ({ down: 0, busy: 0 }));
    let layout = describe(size);
    let messages = [];
    let tiles = [];
    let stored = 0;
    let shift = 0;
    let sinceEmit = 0;
    let nextLane = 0;
    let nextService = 0;
    let sent = 0;
    let delivered = 0;

    function describe({ length, breadth }) {
      const tile = Math.max(18, Math.min(30, breadth / 13));
      const store = length * 0.8;
      return {
        length, breadth, tile, store,
        source: Math.min(64, length * 0.1),
        queue: length * 0.36,
        service: length * 0.6,
        lane: i => breadth * (i * 2 + 1) / (LANES * 2),
        rows: Math.floor((breadth - 8) / tile),
        columns: Math.ceil((length - store) / tile),
      };
    }

    function pickService() {
      for (let n = 0; n < LANES; n++) {
        const candidate = (nextService + n) % LANES;
        if (services[candidate].down) continue;
        nextService = (candidate + 1) % LANES;
        return candidate;
      }
      return -1;
    }

    function store(message) {
      message.column = Math.floor(stored / layout.rows);
      message.row = stored % layout.rows;
      message.state = 'settling';
      stored++;
      tiles.push(message);
    }

    function tilePosition(tile) {
      const used = layout.rows * layout.tile;
      return {
        u: layout.length - layout.tile * (tile.column - shift + 0.5) - 4,
        v: (layout.breadth - used) / 2 + layout.tile * (tile.row + 0.5),
      };
    }

    const advance = {
      arriving(m, step) {
        m.u = approach(m.u, layout.queue, step);
        if (m.u === layout.queue) m.state = 'queued';
      },
      queued(m, step, slot, waiting) {
        if (m.target < 0 || services[m.target].down) m.target = pickService();
        if (m.target < 0) {
          m.v = approach(m.v, layout.breadth / 2 + (slot - (waiting - 1) / 2) * SLOT, step);
          return;
        }
        m.v = approach(m.v, layout.lane(m.target), step);
        if (m.v === layout.lane(m.target)) m.state = 'dispatched';
      },
      dispatched(m, step) {
        if (services[m.target].down) { m.state = 'returning'; return; }
        m.u = approach(m.u, layout.service, step);
        if (m.u !== layout.service) return;
        m.state = 'working';
        m.work = WORK_SECONDS;
        services[m.target].busy = WORK_SECONDS;
      },
      returning(m, step) {
        m.u = approach(m.u, layout.queue, step * 1.6);
        if (m.u !== layout.queue) return;
        m.target = -1;
        m.state = 'queued';
      },
      working(m, step, slot, waiting, dt) {
        if (services[m.target].down) { m.state = 'returning'; return; }
        m.work -= dt;
        if (m.work <= 0) m.state = 'leaving';
      },
      leaving(m, step) {
        m.u = approach(m.u, layout.store, step);
        if (m.u !== layout.store) return;
        store(m);
        delivered++;
      },
    };

    function emit(dt) {
      sinceEmit += dt;
      const waiting = messages.filter(m => m.state === 'queued').length;
      if (sinceEmit < EMIT_SECONDS || waiting >= QUEUE_LIMIT) return;
      sinceEmit = 0;
      messages.push({
        kind: nextLane, u: layout.source, v: layout.lane(nextLane), target: -1, state: 'arriving',
      });
      nextLane = (nextLane + 1) % LANES;
      sent++;
    }

    function settle(dt) {
      const newest = Math.floor(Math.max(0, stored - 1) / layout.rows);
      shift = approach(shift, Math.max(0, newest - layout.columns + 3), dt * 1.5);
      const ease = 1 - Math.exp(-dt * 9);
      for (const t of tiles) {
        const home = tilePosition(t);
        t.u += (home.u - t.u) * ease;
        t.v += (home.v - t.v) * ease;
      }
      tiles = tiles.filter(t => t.column - shift > -2);
    }

    function step(dt) {
      for (const s of services) {
        s.down = Math.max(0, s.down - dt);
        s.busy = Math.max(0, s.busy - dt);
      }
      emit(dt);
      const waiting = messages.filter(m => m.state === 'queued').length;
      const distance = Math.max(110, layout.length * 0.17) * dt;
      let slot = 0;
      for (const m of messages) {
        const wasQueued = m.state === 'queued';
        advance[m.state](m, distance, slot, waiting, dt);
        if (wasQueued) slot++;
      }
      messages = messages.filter(m => m.state !== 'settling');
      settle(dt);
    }

    function resize(next) {
      const previous = layout;
      layout = describe(next);
      for (const m of messages) {
        m.u *= layout.length / previous.length;
        m.v *= layout.breadth / previous.breadth;
      }
      const kept = tiles.slice(-layout.rows * layout.columns);
      stored = 0;
      shift = 0;
      tiles = [];
      for (const t of kept) { store(t); Object.assign(t, tilePosition(t)); }
    }

    return {
      services,
      step,
      resize,
      toggle(i) { services[i].down = services[i].down ? 0 : RESTART_SECONDS; },
      get layout() { return layout; },
      get messages() { return messages; },
      get tiles() { return tiles; },
      get stats() {
        return { sent, delivered, inFlight: messages.length, lost: sent - delivered - messages.length };
      },
    };
  }

  globalThis.createNetwork = createNetwork;
})();
