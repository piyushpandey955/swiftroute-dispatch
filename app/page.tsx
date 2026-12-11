"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeftRight, ArrowRight, Check, ChevronRight, Clock3, Copy, MapPin,
  Package, Phone, RotateCcw, Truck, Wifi, WifiOff, X,
} from "lucide-react";
import {
  addressNumber, addressNumberLabel, advanceShift, cities, deliveries, deliveryLabel, followUpNeeded,
  getIssue, instruction, issueLabel, openingShift, parcelLabel, timeLabel, validCorrection,
  type Delivery, type Handoff, type Issue, type Shift, type Update,
} from "../lib/shift";
import { readShift, saveShift, ShiftChangedError } from "../lib/storage";
import { DriverPhone } from "./driver-phone";

const exceptions = deliveries
  .flatMap((delivery) => {
    const issue = getIssue(delivery);
    return issue ? [{ delivery, issue }] : [];
  })
  .sort((a, b) => a.delivery.actBy - b.delivery.actBy);

const example = exceptions[0];
const driverDeliveries = exceptions.map(({ delivery }) => delivery);

type QueueView = "active" | "waiting" | "closed";

function deliveryView(delivery: Delivery, shift: Shift): QueueView {
  const update = shift.updates[delivery.id];
  if (update?.status === "acknowledged" || update?.status === "phone" || followUpNeeded(delivery, update, shift.minute)) {
    return "closed";
  }
  return update ? "waiting" : "active";
}

function queueFor(shift: Shift, view: QueueView, city = "All cities") {
  return exceptions.filter(({ delivery }) =>
    (city === "All cities" || delivery.city === city) && deliveryView(delivery, shift) === view,
  );
}

type DeliveryNotice = {
  delivery: Delivery;
  view: "waiting" | "closed";
  status: "queued" | "sent" | "confirmed" | "late";
  otherChanges: number;
  sentAfterReconnect: boolean;
};

function describeMove(before: Shift, after: Shift, preferredId: string): DeliveryNotice | undefined {
  const changes = exceptions.flatMap<Omit<DeliveryNotice, "otherChanges" | "sentAfterReconnect">>(({ delivery }) => {
    const previous = deliveryView(delivery, before);
    const view = deliveryView(delivery, after);
    const status = after.updates[delivery.id]?.status;

    if (view === "closed" && previous !== "closed") {
      return [{ delivery, view, status: status === "phone" || status === "acknowledged" ? "confirmed" : "late" }];
    }
    if (view === "waiting" && (status === "queued" || status === "sent") &&
      (previous !== "waiting" || before.updates[delivery.id]?.status !== status)) {
      return [{ delivery, view, status }];
    }
    return [];
  });
  const move = changes.find(({ delivery }) => delivery.id === preferredId) ?? changes[0];
  return move && {
    ...move,
    otherChanges: changes.length - 1,
    sentAfterReconnect: move.status === "sent" && before.updates[move.delivery.id]?.status === "queued",
  };
}

const moveCopy: Record<DeliveryNotice["status"], { title: string; description: string }> = {
  queued: { title: "saved offline", description: "Find the saved change under Waiting for driver." },
  sent: { title: "sent to the demo driver", description: "Open the driver view to check what arrived and confirm receipt." },
  confirmed: { title: "confirmed by the driver", description: "Find this delivery under Done or needs a check." },
  late: { title: "needs a check", description: "The deadline passed. Open Done or needs a check to review it." },
};

function currentShift(saved: Shift): Shift {
  // Keep existing corrections for the deliveries still shown in the demo.
  return { ...saved, updates: Object.fromEntries(Object.entries(saved.updates)
    .filter(([id]) => exceptions.some(({ delivery }) => delivery.id === id))) };
}

const handoffLabels: Record<Handoff, string> = {
  queued: "Waiting to send",
  sent: "Waiting for driver confirmation",
  phone: "Confirmed by phone",
  acknowledged: "Confirmed by driver",
  "follow-up": "Check with driver",
};

function updateLabel(update: Update) {
  if (update.issue === "loading") {
    if (update.status === "phone" || update.status === "acknowledged") return "Parcel moved";
    if (update.status === "sent") return "Waiting for parcel collection";
  }
  return handoffLabels[update.status];
}

export default function DispatchPage() {
  const [shift, setShift] = useState(openingShift);
  const [ready, setReady] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(false);
  const [cacheReady, setCacheReady] = useState(false);
  const [networkCheck, setNetworkCheck] = useState<"checking" | "reached" | "blocked">("checking");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [deliveryNotice, setDeliveryNotice] = useState<DeliveryNotice>();
  const [reconnectPrompt, setReconnectPrompt] = useState(false);
  const [error, setError] = useState("");
  const [city, setCity] = useState("All cities");
  const [selectedId, setSelectedId] = useState(exceptions[0].delivery.id);
  const [detailOpen, setDetailOpen] = useState(false);
  const detailTrigger = useRef<HTMLElement | null>(null);
  const [driverId, setDriverId] = useState(example.delivery.id);
  const [driverMode, setDriverMode] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [queueView, setQueueView] = useState<QueueView>("active");
  const writeInProgress = useRef(false);
  const latestShift = useRef(openingShift);
  const shiftChannel = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    function readView() {
      setDriverMode(new URLSearchParams(window.location.search).get("view") === "driver");
    }
    readView();
    window.addEventListener("popstate", readView);
    return () => window.removeEventListener("popstate", readView);
  }, []);

  // Same-browser demo tabs share saved updates. Real driver devices need a server.
  useEffect(() => {
    if (!("BroadcastChannel" in window)) return;
    const channel = new BroadcastChannel("swiftroute-shift");
    shiftChannel.current = channel;
    let active = true;
    channel.onmessage = (event) => {
      if (!driverMode && event.data !== "driver-confirmed") return;
      void readShift().then((saved) => {
        if (!active || !saved || saved.revision <= latestShift.current.revision) return;
        const restored = currentShift(saved);
        const lastUpdate = Object.values(restored.updates).at(-1);
        if (!driverMode) {
          const movement = describeMove(latestShift.current, restored, lastUpdate?.deliveryId ?? example.delivery.id);
          if (movement) setDeliveryNotice(movement);
        }
        latestShift.current = restored;
        setShift(restored);
        if (driverMode) setDriverId(lastUpdate?.deliveryId ?? example.delivery.id);
      }).catch(() => {
        if (active) setError("Couldn’t load the latest delivery change.");
      });
    };
    return () => {
      active = false;
      shiftChannel.current = null;
      channel.close();
    };
  }, [driverMode]);

  useEffect(() => {
    let active = true;
    function checkConnection() {
      setBrowserOffline(!navigator.onLine);
    }

    checkConnection();
    try {
      const open = sessionStorage.getItem("swift-guide") === "open";
      setGuideOpen(open);
    } catch {
      // The guide still works in this view if browser storage is limited.
    }
    window.addEventListener("online", checkConnection);
    window.addEventListener("offline", checkConnection);

    readShift().then((saved) => {
      if (!active) return;
      if (saved && saved.revision >= latestShift.current.revision) {
        const restored = currentShift(saved);
        latestShift.current = restored;
        setShift(restored);
        const lastUpdate = Object.values(restored.updates).at(-1)?.deliveryId;
        setSelectedId(queueFor(restored, "active")[0]?.delivery.id ?? lastUpdate ?? example.delivery.id);
        if (lastUpdate) setDriverId(lastUpdate);
      }
      setReady(true);
    }).catch(() => {
      if (active) setError("Storage is unavailable. Reload the page to try again.");
    });

    const worker = "serviceWorker" in navigator ? navigator.serviceWorker : undefined;
    let channel: MessageChannel | undefined;

    function checkWorker() {
      channel?.port1.close();
      if (!active || !worker?.controller) return;
      // An older worker can still control this tab while a new version is waiting.
      channel = new MessageChannel();
      channel.port1.onmessage = (event) => {
        if (active && event.data === true) setCacheReady(true);
        channel?.port1.close();
      };
      worker.controller.postMessage("swift-network-test", [channel.port2]);
    }

    if (worker && process.env.NODE_ENV === "production") {
      worker.addEventListener("controllerchange", checkWorker);
      void worker.register("/sw.js").then(checkWorker).catch(() => {
        if (active) setNotice("Offline reload is unavailable. Keep this tab open during an outage.");
      });
    }

    return () => {
      active = false;
      channel?.port1.close();
      worker?.removeEventListener("controllerchange", checkWorker);
      window.removeEventListener("online", checkConnection);
      window.removeEventListener("offline", checkConnection);
    };
  }, []);

  useEffect(() => {
    if (!deliveryNotice?.sentAfterReconnect) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("guided-workspace")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start",
      });
      document.getElementById("notice-driver-action")?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [deliveryNotice]);

  const commit = useCallback(async (next: Shift, message?: string, preferredId = driverId) => {
    if (writeInProgress.current) return;
    writeInProgress.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = { ...next, revision: shift.revision + 1 };
      await saveShift(saved, shift.revision);
      latestShift.current = saved;
      setShift(saved);
      shiftChannel.current?.postMessage(driverMode ? "driver-confirmed" : "dispatch-changed");
      const movement = describeMove(shift, saved, preferredId);
      if (movement) setDeliveryNotice(movement);
      setNotice(movement ? "" : message ?? "");
      return true;
    } catch (saveError) {
      if (saveError instanceof ShiftChangedError) {
        const latest = await readShift().catch(() => undefined);
        if (latest) {
          const restored = currentShift(latest);
          latestShift.current = restored;
          setShift(restored);
        }
        setError("Another tab changed the shift. Review the latest record before trying again.");
      } else {
        setError("The change could not be saved. The previous record is still available.");
      }
      return false;
    } finally {
      writeInProgress.current = false;
      setBusy(false);
    }
  }, [driverId, driverMode, shift]);

  const networkCut = shift.simulatedOffline;
  const handoffBlocked = browserOffline || networkCut;
  const canEdit = ready && !busy;

  useEffect(() => {
    if (!cacheReady || !ready) return;
    const controller = new AbortController();
    setNetworkCheck("checking");
    fetch("/network-check.json", { cache: "no-store", signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) setNetworkCheck(response.ok ? "reached" : "blocked");
      })
      .catch(() => {
        if (!controller.signal.aborted) setNetworkCheck("blocked");
      });
    return () => controller.abort();
  }, [browserOffline, cacheReady, networkCut, ready]);

  useEffect(() => {
    // Recheck queued changes after a real browser reconnect, including after a reload.
    if (!canEdit || handoffBlocked || error || !Object.values(shift.updates).some((update) => update.status === "queued")) return;
    void commit(advanceShift(shift, shift.minute, false), "Connection restored. Check the driver handoff.");
  }, [canEdit, commit, error, handoffBlocked, shift]);

  const selected = exceptions.find(({ delivery }) => delivery.id === selectedId) ?? exceptions[0];
  const selectedUpdate = shift.updates[selected.delivery.id];
  const completedCount = Object.values(shift.updates).filter(({ status }) => status === "acknowledged" || status === "phone").length;
  const pendingCount = queueFor(shift, "waiting").length;
  const closedCount = queueFor(shift, "closed").length;
  const activeCount = queueFor(shift, "active").length;
  const visible = queueFor(shift, queueView, city);

  function openDelivery(delivery: Delivery) {
    detailTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedId(delivery.id);
    setDriverId(delivery.id);
    setDetailOpen(true);
  }

  function closeDelivery() {
    setDetailOpen(false);
    window.requestAnimationFrame(() => {
      const trigger = detailTrigger.current;
      const target = trigger?.isConnected ? trigger : document.getElementById("queue-title");
      target?.focus({ preventScroll: true });
    });
  }

  async function saveCorrection(value: string, { delivery, issue } = selected) {
    if (!canEdit || deliveryView(delivery, shift) !== "active") return;
    if (!validCorrection(delivery, issue, value)) return;
    const update: Update = {
      deliveryId: delivery.id, issue, value: issue === "address" ? addressNumber(value) : value, savedAt: shift.minute,
      status: handoffBlocked ? "queued" : "sent",
      sentAt: handoffBlocked ? undefined : shift.minute,
    };
    const nextShift = { ...shift, updates: { ...shift.updates, [delivery.id]: update } };
    const saved = await commit(nextShift,
      handoffBlocked ? "Saved on this device. The driver still needs the change." : "Saved. The change is ready in the driver view.", delivery.id);
    if (!saved) return;
    closeDelivery();
    setDriverId(delivery.id);
    const nextDelivery = queueFor(nextShift, "active", city)[0]?.delivery;
    if (nextDelivery) setSelectedId((id) => id === delivery.id ? nextDelivery.id : id);
  }

  async function recordHandoff(status: Handoff, callOutcome?: Update["callOutcome"], delivery = selected.delivery) {
    const previousUpdate = shift.updates[delivery.id];
    if (!canEdit || !previousUpdate || !["queued", "sent"].includes(previousUpdate.status)) return;
    if (followUpNeeded(delivery, previousUpdate, shift.minute)) return;
    if (status === "acknowledged" && (handoffBlocked || previousUpdate.status !== "sent")) return;
    const update = { ...previousUpdate, status, callOutcome };
    const saved = await commit({ ...shift, updates: { ...shift.updates, [delivery.id]: update } },
      callOutcome ? "Call outcome saved. The driver still needs the change." : "Driver confirmation saved.", delivery.id);
    if (saved && status === "phone" && detailOpen) closeDelivery();
  }

  function showReconnectPrompt(delivery: Delivery) {
    if (delivery.id !== example.delivery.id || shift.updates[delivery.id]?.status !== "queued" || !handoffBlocked) return;
    setDeliveryNotice(undefined);
    setReconnectPrompt(true);
  }

  function showQueue(view: QueueView, filter = city) {
    setQueueView(view);
    setCity(filter);
    const first = queueFor(shift, view, filter)[0];
    if (first) {
      setSelectedId(first.delivery.id);
      if (view === "waiting") showReconnectPrompt(first.delivery);
    }
  }

  function changeDriverView() {
    const url = new URL(window.location.href);
    if (driverMode) url.searchParams.delete("view");
    else url.searchParams.set("view", "driver");
    url.hash = "";
    window.history.pushState(null, "", url);
    setDriverMode(!driverMode);
    window.requestAnimationFrame(() => {
      if (driverMode) document.getElementById("driver-title")?.scrollIntoView({ block: "start" });
      else window.scrollTo(0, 0);
    });
  }

  function showDriverChange(driverDelivery: Delivery) {
    setCity("All cities");
    setQueueView(deliveryView(driverDelivery, shift));
    openDelivery(driverDelivery);
    showReconnectPrompt(driverDelivery);
  }

  function openNoticeDestination(destination: "queue" | "driver") {
    if (!deliveryNotice) return;
    const { delivery, view } = deliveryNotice;
    setDriverId(delivery.id);
    if (destination === "queue") {
      setCity("All cities");
      setQueueView(view);
      setSelectedId(delivery.id);
      if (view === "waiting") showReconnectPrompt(delivery);
    }
    setDeliveryNotice(undefined);
    window.requestAnimationFrame(() => {
      const heading = document.getElementById(destination === "queue" ? "queue-title" : "driver-title");
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: window.matchMedia("(min-width: 1024px)").matches ? "nearest" : "start",
      });
    });
  }

  function setDemoNetwork(cut: boolean) {
    if (!canEdit || !cacheReady) return;
    void commit({ ...advanceShift(shift, shift.minute, browserOffline || cut), simulatedOffline: cut },
      cut ? "Network cut for this demo." : "Demo network restored.");
  }

  function resetDemo() {
    void commit(openingShift, "Demo reset.");
    setDeliveryNotice(undefined);
    setReconnectPrompt(false);
    setDetailOpen(false);
    setSelectedId(example.delivery.id);
    setCity("All cities");
    setQueueView("active");
    setDriverId(example.delivery.id);
  }

  function startGuide() {
    setGuideOpen(true);
    try {
      sessionStorage.setItem("swift-guide", "open");
    } catch {
      // A refresh may return to the welcome screen, but saved updates are kept separately.
    }
    setSelectedId(queueFor(shift, "active")[0]?.delivery.id ?? example.delivery.id);
    setCity("All cities");
    setQueueView("active");
    window.requestAnimationFrame(() => {
      document.getElementById("guided-workspace")?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        block: "start",
      });
    });
    if (!handoffBlocked && !shift.updates[example.delivery.id] && shift.minute < example.delivery.actBy) {
      setDemoNetwork(true);
    }
  }

  const exampleUpdate = shift.updates[example.delivery.id];
  const showReconnect = reconnectPrompt && handoffBlocked && exampleUpdate?.status === "queued";
  const exampleDone = exampleUpdate?.status === "acknowledged" || exampleUpdate?.status === "phone";
  const noticeIsTransfer = deliveryNotice && shift.updates[deliveryNotice.delivery.id]?.issue === "loading";
  const exampleLate = followUpNeeded(example.delivery, exampleUpdate, shift.minute);
  const networkStatus = networkCheck === "checking"
    ? "Checking the network"
    : networkCheck === "reached"
      ? "Network check passed"
      : "Network check failed. Using saved data.";

  return (
    <>
      {!driverMode && <header className="topbar">
        <div className="brand"><span className="brand-icon"><ArrowLeftRight size={21} /></span><span>SwiftRoute<small>Logistics</small></span></div>
        <span className="shift-clock"><Clock3 size={16} /> <span>Shift time</span> <time>{timeLabel(shift.minute)}</time></span>
        <span className={handoffBlocked ? "connection offline" : "connection"}>{handoffBlocked ? <WifiOff size={16} /> : <Wifi size={16} />} {browserOffline ? "Browser offline" : networkCut ? "App offline" : "Online"}</span>
      </header>}
      <main className={driverMode ? "driver-mode" : guideOpen ? "guided-active" : undefined}>
        {!driverMode && <>
        <div className="intro">
          <div className="problem-copy">
            <h1>The problem with SwiftRoute</h1>
            <p>A team of 15 handles <strong>500 deliveries a day</strong>. One missing flat number can mean a wasted stop and a second trip.</p>
            <p>When the internet goes down, even a quick fix can reach the driver too late.</p>
          </div>
        </div>

        <section id="guided-workspace" className="walkthrough" aria-label="Guided demo">
          {!guideOpen ? <>
            <div className="walkthrough-copy">
              <h2>Solution: Dispatch Desk</h2>
              <p>Fix urgent delivery problems, save changes offline, and confirm the driver got them.</p>
              <p className="solution-impact">Avoid repeat trips and preventable delays, give customers fewer reasons to call, and keep working when the internet goes down.</p>
            </div>
            <div className="walkthrough-actions welcome-actions">
              <button className="button primary start-demo" onClick={startGuide}>Start guided demo <ArrowRight size={22} /></button>
              <a href="#queue-title">Browse deliveries</a>
            </div>
          </> : <>
            <div className="walkthrough-copy" aria-live="polite">
              <p className="walkthrough-step">{exampleDone ? "Demo complete" : `${deliveryLabel(example.delivery)} · Tell the driver by ${timeLabel(example.delivery.actBy)}`}</p>
              {exampleDone ? <>
                <h2>The driver has the right address</h2>
                <p>The driver confirmed flat {exampleUpdate.value} before leaving.</p>
              </> : exampleLate ? <>
                <h2>The driver may have left</h2>
                <p>Check with the driver before sending a change that may be too late.</p>
              </> : !exampleUpdate && !handoffBlocked ? <>
                <h2>Fix the missing flat number</h2>
                <p>Customer service confirmed flat 4B. Enter it in the delivery card and save the address.</p>
              </> : !exampleUpdate ? <>
                <h2>Save the flat number offline</h2>
                <p>Customer service confirmed flat 4B. Enter it in the delivery card. You can save it while offline.</p>
              </> : handoffBlocked ? <>
                <h2>Get the change to the driver</h2>
                <p>Flat {exampleUpdate.value} is saved. The driver still has the old address until the connection returns.</p>
              </> : <>
                <h2>Check what the driver received</h2>
                <p>The demo driver now sees flat {exampleUpdate.value}. Confirm it as the driver to finish.</p>
              </>}
            </div>
            <div className="walkthrough-actions">
              {exampleDone || exampleLate
                ? <button className="button secondary" disabled={!canEdit} onClick={resetDemo}><RotateCcw size={16} /> Restart demo shift</button>
                : !exampleUpdate
                  ? <button className="button primary" disabled={!canEdit} onClick={() => openDelivery(example.delivery)}>Enter flat number <ArrowRight size={17} /></button>
                  : handoffBlocked
                    ? <button className="button primary" disabled={!canEdit || !cacheReady || !networkCut} onClick={() => {
                      setDriverId(example.delivery.id);
                      setDemoNetwork(false);
                    }}>Restore connection <Wifi size={16} /></button>
                    : <button className="button primary" disabled={!canEdit || exampleUpdate.status !== "sent"} onClick={() => recordHandoff("acknowledged", undefined, example.delivery)}>Confirm as driver <Check size={16} /></button>}
              {!exampleUpdate && !exampleLate && !handoffBlocked && cacheReady &&
                <button className="button secondary" disabled={!canEdit} onClick={() => setDemoNetwork(true)}>Cut network first <WifiOff size={16} /></button>}
              {browserOffline && exampleUpdate?.status === "queued" && !networkCut && <small>Reconnect your browser to continue.</small>}
              {exampleDone && <a href="#queue-title">Browse deliveries</a>}
            </div>
          </>}
        </section>

        <section className="overview" aria-label="Shift overview">
          <div className="stat"><Package size={19} /><div><strong>{deliveries.length}</strong><span>Scheduled deliveries</span></div></div>
          <div className="stat"><Clock3 size={19} /><div><strong>{activeCount}</strong><span>Need your help</span></div></div>
          <div className="stat"><Truck size={19} /><div><strong>{pendingCount}</strong><span>Waiting for driver</span></div></div>
          <div className="stat"><Check size={19} /><div><strong>{completedCount}</strong><span>Driver confirmed</span></div></div>
        </section>

        <section className="demo-tools" aria-labelledby="demo-tools-title">
          <h2 id="demo-tools-title">Demo tools</h2>
          <div className="demo-buttons">
            <button className="button secondary" disabled={!canEdit || !cacheReady} onClick={() => setDemoNetwork(!networkCut)}>
              {networkCut ? <Wifi size={16} /> : <WifiOff size={16} />}{networkCut ? "Restore network" : "Cut network"}
            </button>
            <button className="button secondary" disabled={!canEdit || shift.minute >= 1439} onClick={() => {
              void commit(advanceShift(shift, Math.min(shift.minute + 10, 1439), handoffBlocked), "Shift time moved forward 10 minutes.");
            }}>Skip 10 minutes</button>
            <button className="button secondary" disabled={!canEdit} onClick={resetDemo}><RotateCcw size={16} /> Reset demo shift</button>
          </div>
        </section>
        <div className={handoffBlocked || networkCheck === "blocked" ? "network-status is-offline" : "network-status"} role="status">
          {handoffBlocked && <strong>{browserOffline ? "Your browser is offline" : "Network cut for this demo"}</strong>}
          <span>{cacheReady ? networkStatus : handoffBlocked ? "Using saved data." : "Getting the network test ready"}</span>
        </div>

        {error && !detailOpen && <p className="error-banner" role="alert">{error}</p>}
        {notice && <p className="screen-reader" role="status">{notice}</p>}
        {showReconnect && <section className="delivery-notice" aria-label={`Reconnect to send ${deliveryLabel(example.delivery)}`}>
          <div role="status">
            <strong>Reconnect to send the saved update</strong>
            <p>Reconnect before {timeLabel(example.delivery.actBy)} and SwiftRoute will send the saved flat number to the driver automatically.</p>
            <p>While offline, the driver’s contact details stay on the delivery card. For an urgent change, call {example.delivery.driver} at {example.delivery.phone} and tell her the flat number.</p>
            {browserOffline && <p>Reconnect your device to continue.</p>}
          </div>
          {networkCut && !browserOffline && <div className="delivery-notice-actions">
            <button className="button primary" disabled={!canEdit || !cacheReady} onClick={() => {
              setDriverId(example.delivery.id);
              setDemoNetwork(false);
            }}>Reconnect demo network <Wifi size={16} /></button>
          </div>}
          <button className="dismiss-notice" aria-label="Dismiss reconnect prompt" onClick={() => setReconnectPrompt(false)}><X size={19} /></button>
        </section>}
        {!showReconnect && deliveryNotice && <section className="delivery-notice" aria-label="Delivery update">
          <div role="status">
            <strong>{deliveryNotice.status === "confirmed" && noticeIsTransfer
              ? `Parcel moved for ${deliveryLabel(deliveryNotice.delivery).toLowerCase()}`
              : `${deliveryLabel(deliveryNotice.delivery)} ${moveCopy[deliveryNotice.status].title}`}</strong>
            <p>{noticeIsTransfer && deliveryNotice.status === "sent"
              ? "The driver can confirm once they have collected the parcel."
              : moveCopy[deliveryNotice.status].description}</p>
            {deliveryNotice.otherChanges > 0 && <p>{deliveryNotice.otherChanges} other {deliveryNotice.otherChanges === 1 ? "delivery changed" : "deliveries changed"}.</p>}
          </div>
          <div className="delivery-notice-actions">
            {deliveryNotice.status === "sent" && <button id="notice-driver-action" className="button primary" onClick={() => openNoticeDestination("driver")}>Open driver view <ArrowRight size={16} /></button>}
            <button className={deliveryNotice.status === "sent" ? "button secondary" : "button primary"} onClick={() => openNoticeDestination("queue")}>
              {deliveryNotice.view === "waiting" ? "Open Waiting for driver" : "Open Done or needs a check"}
            </button>
          </div>
          <button className="dismiss-notice" aria-label="Dismiss delivery update" onClick={() => setDeliveryNotice(undefined)}><X size={19} /></button>
        </section>}

        </>}
        {driverMode && error && <p className="error-banner" role="alert">{error}</p>}

        <div className={driverMode ? "driver-only-layout" : "workspace"}>
          {!driverMode && <section className="panel queue" aria-labelledby="queue-title">
            <div className="panel-heading"><div><h2 id="queue-title" tabIndex={-1}>Deliveries to fix</h2><p>Soonest deadlines first.</p></div>
              <label className="city-select"><MapPin size={16} /><span className="screen-reader">Filter by city</span><select value={city} onChange={(event) => showQueue(queueView, event.target.value)}><option>All cities</option>{cities.map((name) => <option key={name}>{name}</option>)}</select></label>
            </div>
            <div className="view-options" aria-label="Queue view">
              <button aria-pressed={queueView === "active"} onClick={() => showQueue("active")}>Active</button>
              <button aria-pressed={queueView === "waiting"} data-new-update={deliveryNotice?.view === "waiting"} onClick={() => showQueue("waiting")}>Waiting for driver <span aria-hidden="true">{pendingCount}</span></button>
              <button aria-pressed={queueView === "closed"} data-new-update={deliveryNotice?.view === "closed"} onClick={() => showQueue("closed")}>Done or needs a check <span aria-hidden="true">{closedCount}</span></button>
            </div>
            <div className="queue-labels"><span>Delivery issue</span><span>Tell driver by</span></div>
            {visible.length ? <ul className="queue-list">
              {visible.map(({ delivery, issue }, index) => {
                const update = shift.updates[delivery.id];
                const remaining = delivery.actBy - shift.minute;
                return <li key={delivery.id}>
                  <button className="queue-item" aria-haspopup="dialog" data-selected={selectedId === delivery.id} onClick={() => openDelivery(delivery)}>
                    <span className="item-main"><span className="item-id">{deliveryLabel(delivery)} <span>{delivery.city}</span></span><strong>{issueLabel(delivery, issue)}</strong>{update && <small>{updateLabel(update)}</small>}</span>
                    <span className="deadline"><strong>{timeLabel(delivery.actBy)}</strong><small className={remaining > 0 && (remaining <= 10 || (queueView === "active" && index === 0)) ? "urgent-text" : ""}>{remaining > 0 ? `${remaining} min left` : "Time passed"}</small></span>
                    <span className="queue-item-action" aria-hidden="true"><span>Open</span><ChevronRight size={15} /></span>
                  </button>
                </li>;
              })}
            </ul> : <p className="empty">No deliveries in this view.</p>}
          </section>}

          <DriverPhone deliveries={driverDeliveries} selectedId={driverId} updates={shift.updates} fullScreen={driverMode}
            handoffBlocked={handoffBlocked} disabled={!canEdit} onChangeView={changeDriverView} onSelectDelivery={setDriverId}
            onConfirm={(delivery) => recordHandoff("acknowledged", undefined, delivery)} onOpenSavedChange={showDriverChange} />
        </div>
        {!driverMode && detailOpen && <DeliveryDialog key={selected.delivery.id} onClose={closeDelivery}>
          <DeliveryDetail {...selected} update={selectedUpdate} minute={shift.minute}
            handoffBlocked={handoffBlocked} disabled={!canEdit} onSave={saveCorrection} onHandoff={recordHandoff} error={error} />
        </DeliveryDialog>}
        <footer><span>Fictional deliveries</span>{cacheReady && <span>Ready for offline reload</span>}</footer>
      </main>
    </>
  );
}

function DeliveryDialog({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("#correction, .detail-close")?.focus({ preventScroll: true });
    return () => dialog.close();
  }, []);

  return <dialog ref={ref} className="delivery-dialog" aria-labelledby="delivery-title" onCancel={(event) => {
    event.preventDefault();
    onClose();
  }} onClick={(event) => {
    if (event.target === event.currentTarget) onClose();
  }}>
    {children}
    <button className="detail-close" aria-label="Close delivery details" onClick={onClose}><X size={20} /></button>
  </dialog>;
}

function DeliveryDetail({ delivery, issue, update, minute, handoffBlocked, disabled, onSave, onHandoff, error }: {
  delivery: Delivery;
  issue: Issue;
  update?: Update;
  minute: number;
  handoffBlocked: boolean;
  disabled: boolean;
  onSave: (value: string) => void;
  onHandoff: (status: Handoff, outcome?: Update["callOutcome"]) => void;
  error: string;
}) {
  const [value, setValue] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const expired = followUpNeeded(delivery, update, minute);
  const timeChange = issue === "window" || issue === "availability";
  const label = issue === "address" ? addressNumberLabel(delivery) : issue === "access" ? "Gate code" : "New delivery time";
  const submitLabel = issue === "address" ? "Save address" : issue === "access" ? "Save gate code" : issue === "loading" ? "Send move request to driver" : "Save new time";
  const correction = issue === "loading" ? delivery.assignedVan ?? "" : value;
  const availableFrom = delivery.availableFrom ?? delivery.planned;
  const earliestTime = timeLabel(issue === "availability" ? availableFrom : delivery.planned);
  const latestTime = timeLabel(delivery.promised);
  const exampleNumber = issue === "access" ? "2048" : "4B";
  const suggestions = issue === "availability"
    ? Array.from(new Set([availableFrom, Math.min(availableFrom + 30, delivery.promised), delivery.promised]))
    : [delivery.planned, Math.ceil((delivery.planned + 1) / 30) * 30].filter((time) => time < 1440);
  const canCall = update && !expired && (update.status === "queued" || update.status === "sent");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(correction);
  }

  return <section className="panel detail" aria-labelledby="delivery-title">
    <div className="detail-heading"><span><Package size={16} /> {deliveryLabel(delivery)}</span><span><MapPin size={16} /> {delivery.area}, {delivery.city}</span></div>
    <h2 id="delivery-title">{issueLabel(delivery, issue)}</h2>
    {error && <p className="error-banner" role="alert">{error}</p>}
    {issue === "address" && !update && <div className="issue-summary">
      <span>Customer service confirmed the flat number</span><strong className="confirmed-value">{exampleNumber}</strong>
      <p>Enter this number, then save the address for the driver.</p>
    </div>}
    {issue === "access" && !update && <div className="issue-summary">
      <span>Building reception confirmed the gate code</span><strong className="confirmed-value">{exampleNumber}</strong>
      <p>Save the code so the driver can get through the gate.</p>
    </div>}
    {issue === "loading" && !update && <div className="issue-summary">
      <dl className="timing">
        <div><dt>Parcel is on</dt><dd>{delivery.loadedOnVan}</dd></div>
        <div><dt>Parcel belongs on</dt><dd>{delivery.assignedVan}</dd></div>
      </dl>
      <p>Ask the {delivery.assignedVan} driver to meet {delivery.loadedOnVan} at <strong>{delivery.meetingPoint ?? "the agreed meeting point"}</strong> and collect {parcelLabel(delivery).toLowerCase()}.</p>
    </div>}
    {timeChange && (
      <div className="issue-summary">
        <dl className="timing">
          <div><dt>{issue === "availability" ? "Planned delivery" : "Customer expects delivery by"}</dt><dd>{timeLabel(issue === "availability" ? delivery.planned : delivery.promised)}</dd></div>
          <div><dt>{issue === "availability" ? "Customer can receive it from" : "Driver expects to arrive"}</dt><dd>{timeLabel(issue === "availability" ? availableFrom : delivery.planned)}</dd></div>
        </dl>
        <p>{issue === "availability"
          ? <>The customer said this on the phone. <strong>Pick a time from {earliestTime} to {latestTime}.</strong> The update tells the driver when to arrive.</>
          : <>Call the customer to agree on a new time. <strong>Choose {earliestTime} or later.</strong></>}</p>
      </div>
    )}
    <div className="detail-facts">
      <div><span>{issue === "loading" ? `${delivery.assignedVan} driver` : "Assigned driver"}</span><strong>{delivery.driver}</strong></div>
      <div><span>{issue === "loading" ? "Send request by" : "Tell driver by"}</span><strong><Clock3 size={15} /> {timeLabel(delivery.actBy)}</strong></div>
    </div>

    {update && <div className="saved-info">
      <p><strong>{updateLabel(update)}</strong><small>Saved at {timeLabel(update.savedAt)}</small></p>
      <p>{instruction(delivery, update)}</p>
      {update.callOutcome && <small>Last call · {update.callOutcome}</small>}
    </div>}
    {expired && <p className="follow-up">It’s past {timeLabel(delivery.actBy)}. {issue === "loading" ? "Check whether the vans can still meet." : "Check whether the driver already tried to deliver this package."}</p>}
    {!update && !expired && <form onSubmit={submit} className="edit-form">
      {issue !== "loading" && <>
        <label htmlFor="correction">{label}</label>
        <input id="correction" value={value} onChange={(event) => setValue(event.target.value)} type="text"
          inputMode={issue === "access" ? "numeric" : undefined}
          placeholder={`e.g. ${timeChange ? earliestTime : exampleNumber}`} maxLength={timeChange ? 5 : issue === "access" ? 8 : 20}
          autoComplete="off" aria-describedby="save-help" required />
      </>}
      {timeChange && (
        <div className="time-options" aria-label="Suggested times">
          {suggestions.map((time) => {
            const option = timeLabel(time);
            return <button className="button secondary" type="button" key={time} aria-pressed={value === option}
              onClick={() => setValue(option)}>{option}</button>;
          })}
        </div>
      )}
      <button className="button primary" type="submit" disabled={disabled || !validCorrection(delivery, issue, correction)}>
        {submitLabel} <ArrowRight size={17} />
      </button>
      <small id="save-help">{issue === "loading"
        ? handoffBlocked ? "Saves the request offline. The driver will get it if the network returns before the cutoff." : "The driver confirms after collecting the parcel."
        : handoffBlocked ? "Saves in this browser. The driver still needs the update." : "Saves in this browser and updates the demo driver screen."}</small>
    </form>}
    {canCall && <div className={handoffBlocked ? "phone-card urgent-call" : "phone-card"}>
      <div><Phone size={18} /><div><strong>{issue === "loading" && update.status === "sent" ? "Call the driver to check collection"
        : handoffBlocked ? `Call the driver before ${timeLabel(delivery.actBy)}` : "Phone fallback"}</strong><span>{delivery.driver} · {delivery.phone}</span></div></div>
      <button type="button" className="button secondary copy-update" onClick={async () => {
        try {
          await navigator.clipboard.writeText(instruction(delivery, update));
          setCopyStatus("Update copied.");
        } catch {
          setCopyStatus("Copy the update from the saved instructions above.");
        }
      }}><Copy size={15} /> Copy driver update</button>
      {copyStatus && <p className="copy-status" role="status">{copyStatus}</p>}
      <label htmlFor="call-outcome" className="screen-reader">Record call outcome</label>
      <select id="call-outcome" value={update.callOutcome ?? ""} disabled={disabled} onChange={(event) => {
        const outcome = event.target.value;
        if (outcome === "Confirmed") onHandoff("phone");
        if (outcome === "No answer" || outcome === "Call unavailable") onHandoff(update.status, outcome);
      }}>
        <option value="">Record call outcome</option><option value="Confirmed">{issue === "loading" ? "Driver confirmed collection by phone" : "Driver confirmed by phone"}</option><option>No answer</option><option value="Call unavailable">Couldn’t call</option>
      </select>
    </div>}
  </section>;
}
