import {browserDrums} from './browser-drums.js';
// Transport has no knowledge of drawing, admission rules or sound design.
import {ActivityHistory} from './activity-history.js';
const cancelled = () => Object.assign(new Error("Operation cancelled."), {cancelled: true});
export function commandTimeout(command, values = {}) {
  if ((command === "start" && values.mode === "wifi") || (command === "wifi" && ["check", "pair", "local_upgrade", "enable_disconnect"].includes(values.action)))
    return 120000;
  if (command === "wifi" && values.action === "phone_disconnect") return 10000;
  return command === "wifi_model" ? 30000 : 5000;
}
export class AirfieldAPI {
  constructor(token) {
    this.token = token;
    this.queue = Promise.resolve();
    this.priority = Promise.resolve();
    this.commandEpoch = 0;
    this.activeCommand = null;
    this.stopped = false;
    this.activityHistory = new ActivityHistory();
    this.liveSettings = null;
  }
  async request(path, body, {timeoutMs = 5000, signal, headers} = {}) {
    if(path==='/api/drums')return browserDrums.request(body);
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, timeoutMs);
    signal?.addEventListener("abort", abort, {once: true});
    if (signal?.aborted) controller.abort();
    try {
      const response = await fetch(path, {
        method: body === undefined ? "GET" : "POST",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          "X-Airfield-Token": this.token,
          ...headers,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const data = await response.json();
      if (!response.ok)
        throw Object.assign(new Error(
          data.error || "The receiver could not complete that change.",
        ), {status: response.status});
      return data;
    } catch (error) {
      if (error.name === "AbortError") {
        if (signal?.aborted) throw cancelled();
        throw new Error("Receiver timed out. Check the local launcher.");
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener("abort", abort);
    }
  }
  command(command, values = {}) {
    if (command === "stop" || command === "panic") {
      // Off and silence must reach the runtime even during a slow router check.
      // Old queued starts cannot reactivate input after this operator decision.
      this.commandEpoch++;
      const operation = this.priority.catch(() => {})
        .then(() => this.request("/api/command", {command, ...values}));
      this.priority = operation;
      if (this.activeCommand?.interruptible) this.activeCommand.controller.abort();
      return operation;
    }
    const requestedEpoch = this.commandEpoch;
    const operation = this.queue
      .catch(() => {})
      .then(async () => {
        await this.priority.catch(() => {});
        if (["start", "resume"].includes(command) && requestedEpoch !== this.commandEpoch)
          throw cancelled();
        const epoch = this.commandEpoch;
        const controller = new AbortController();
        const active = {controller, interruptible: commandTimeout(command, values) === 120000};
        this.activeCommand = active;
        try {
          const response = await this.request("/api/command", {command, ...values},
            {timeoutMs: commandTimeout(command, values), signal: controller.signal});
          // A completed older mutation must not repaint a pre-stop snapshot.
          if (epoch !== this.commandEpoch) throw cancelled();
          return response;
        } finally {
          if (this.activeCommand === active) this.activeCommand = null;
        }
      });
    this.queue = operation;
    return operation;
  }
  setMusicalClock(enabled) {
    this.keepMusicalClock = enabled;
    if (enabled && !this.pollTicker && typeof Worker !== 'undefined') {
      this.pollTicker = new Worker(new URL('./piano-ticker.js', import.meta.url));
      this.pollTicker.onmessage = () => this.pollWake?.();
    } else if (!enabled && this.pollTicker) {
      this.pollTicker.terminate(); this.pollTicker = null; this.pollWake?.();
    }
  }
  waitForPoll(delay) {
    if (!this.pollTicker) return new Promise(resolve => setTimeout(resolve, delay));
    return new Promise(resolve => {
      this.pollWake = () => { this.pollWake = null; resolve(); };
      this.pollTicker.postMessage(delay);
    });
  }
  async readLiveState() {
    const cursor = encodeURIComponent(JSON.stringify(this.activityHistory.cursors()));
    const state = await this.request(`/api/state?history=${cursor}`, undefined, {
      headers: {'X-Airfield-Live-State': this.liveSettings?.revision ?? 'initial'},
    });
    if (state.live_state) {
      const graph = state.graph;
      if (graph.graph) {
        this.liveSettings = {revision: state.live_state, graph: graph.graph, catalog: graph.catalog,
          instruments: state.instrument_presets, piano: state.piano_presets};
      } else {
        const settings = this.liveSettings;
        if (settings?.revision !== state.live_state) {
          this.liveSettings = null;
          throw new Error('Refreshing exhibition settings.');
        }
        graph.graph = settings.graph;
        graph.catalog = settings.catalog;
        state.instrument_presets = settings.instruments;
        state.piano_presets = settings.piano;
      }
      const phones = new Map(state.wifi.phones.map(phone => [phone.id, phone]));
      for (const device of state.devices) {
        if (!device.wifi_ref) continue;
        const phone = phones.get(device.wifi_ref);
        delete device.wifi_ref;
        const {track, waiting_for_slot, phone_activity, ...wifi} = phone;
        const {bins, history, traffic_detail, traffic_annotations, ...activity} = phone_activity ?? {};
        device.wifi = {...wifi, phone_activity: activity};
      }
    }
    return this.activityHistory.merge(state);
  }
  async poll(onState, onError) {
    while (!this.stopped) {
      const start = performance.now();
      let wait = 50;
      try {
        const state = await this.readLiveState();
        onState(state, start);
        if (state.running === false && !this.keepMusicalClock) wait = 250;
        else if (state.devices?.length > 64) wait = 120;
      } catch (error) {
        onError(error);
        wait = 1200;
      }
      if (document.hidden && !this.keepMusicalClock) wait = Math.max(wait, 1000);
      await this.waitForPoll(Math.max(0, wait - (performance.now() - start)));
    }
  }
  stopPolling() {
    this.stopped = true;
    this.setMusicalClock(false);
  }
}
