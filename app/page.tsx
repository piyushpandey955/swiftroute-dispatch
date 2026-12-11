"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowLeftRight, ArrowRight, Check, ChevronRight, Clock3, Copy, MapPin,
  Package, Phone, RotateCcw, Truck, Wifi, WifiOff,
} from "lucide-react";
import {
  addressNumber, addressNumberLabel, advanceShift, cities, deliveries, followUpNeeded,
  getIssue, instruction, issueLabel, openingShift, timeLabel, validCorrection,
  type Delivery, type Handoff, type Issue, type Shift, type Update,
} from "../lib/shift";
import { readShift, saveShift, ShiftChangedError } from "../lib/storage";

const exceptions = deliveries
  .flatMap((delivery) => {
    const issue = getIssue(delivery);
    return issue ? [{ delivery, issue }] : [];
  })
  .sort((a, b) => a.delivery.actBy - b.delivery.actBy);

const example = exceptions[0];

const handoffLabels: Record<Handoff, string> = {
  queued: "Waiting to send",
  sent: "Waiting for driver confirmation",
  phone: "Confirmed by phone",
  acknowledged: "Confirmed by driver",
  "follow-up": "Check with driver",
};

export default function DispatchPage() {
  const [shift, setShift] = useState(openingShift);
  const [ready, setReady] = useState(false);
  const [browserOffline, setBrowserOffline] = useState(false);
  const [cacheReady, setCacheReady] = useState(false);
  const [networkCheck, setNetworkCheck] = useState<"checking" | "reached" | "blocked">("checking");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [city, setCity] = useState("All cities");
  const [selectedId, setSelectedId] = useState(exceptions[0].delivery.id);
  const [showDriver, setShowDriver] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [queueView, setQueueView] = useState<"active" | "closed">("active");
  const writeInProgress = useRef(false);

  useEffect(() => {
    let active = true;
    function checkConnection() {
      setBrowserOffline(!navigator.onLine);
    }

    checkConnection();
    try {
      setGuideOpen(sessionStorage.getItem("swift-guide") === "open");
    } catch {
      // The guide still works in this view if browser storage is limited.
    }
    window.addEventListener("online", checkConnection);
    window.addEventListener("offline", checkConnection);

    readShift().then((saved) => {
      if (!active) return;
      if (saved) setShift(saved);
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

  const commit = useCallback(async (next: Shift, message?: string) => {
    if (writeInProgress.current) return;
    writeInProgress.current = true;
    setBusy(true);
    setError("");
    try {
      const saved = { ...next, revision: shift.revision + 1 };
      await saveShift(saved, shift.revision);
      setShift(saved);
      setNotice(message ?? "");
    } catch (saveError) {
      if (saveError instanceof ShiftChangedError) {
        const latest = await readShift().catch(() => undefined);
        if (latest) setShift(latest);
        setError("Another tab changed the shift. Review the latest record before trying again.");
      } else {
        setError("The change could not be saved. The previous record is still available.");
      }
    } finally {
      writeInProgress.current = false;
      setBusy(false);
    }
  }, [shift.revision]);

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
  const pendingCount = Object.values(shift.updates).filter(({ status }) => status === "queued" || status === "sent").length;
  const activeCount = exceptions.filter(({ delivery }) => !shift.updates[delivery.id] && shift.minute < delivery.actBy).length;

  const visible = exceptions.filter(({ delivery }) => {
    if (city !== "All cities" && delivery.city !== city) return false;
    const update = shift.updates[delivery.id];
    const closed = update?.status === "acknowledged" || update?.status === "phone"
      || followUpNeeded(delivery, update, shift.minute);
    return queueView === "closed" ? closed : !closed;
  });

  function saveCorrection(value: string, { delivery, issue } = selected) {
    if (!canEdit || shift.updates[delivery.id] || followUpNeeded(delivery, undefined, shift.minute)) return;
    if (!validCorrection(delivery, issue, value)) return;
    const update: Update = {
      deliveryId: delivery.id, issue, value: issue === "address" ? addressNumber(value) : value, savedAt: shift.minute,
      status: handoffBlocked ? "queued" : "sent",
      sentAt: handoffBlocked ? undefined : shift.minute,
    };
    void commit({ ...shift, updates: { ...shift.updates, [delivery.id]: update } },
      handoffBlocked ? "Saved on this device. The driver still needs the change." : "Saved. The change is ready in the driver view.");
  }

  function recordHandoff(status: Handoff, callOutcome?: Update["callOutcome"], delivery = selected.delivery) {
    const previousUpdate = shift.updates[delivery.id];
    if (!canEdit || !previousUpdate || !["queued", "sent"].includes(previousUpdate.status)) return;
    if (shift.minute >= delivery.actBy) return;
    if (status === "acknowledged" && (handoffBlocked || previousUpdate.status !== "sent")) return;
    const update = { ...previousUpdate, status, callOutcome };
    void commit({ ...shift, updates: { ...shift.updates, [delivery.id]: update } },
      callOutcome ? "Call outcome saved. The driver still needs the change." : "Driver confirmation saved.");
  }

  function showQueue(view: typeof queueView, filter = city) {
    setQueueView(view);
    setCity(filter);
    const first = exceptions.find(({ delivery }) => {
      if (filter !== "All cities" && delivery.city !== filter) return false;
      const update = shift.updates[delivery.id];
      const closed = update?.status === "acknowledged" || update?.status === "phone"
        || followUpNeeded(delivery, update, shift.minute);
      return view === "closed" ? closed : !closed;
    });
    if (first) setSelectedId(first.delivery.id);
  }

  function setDemoNetwork(cut: boolean) {
    if (!canEdit || !cacheReady) return;
    void commit({ ...advanceShift(shift, shift.minute, browserOffline || cut), simulatedOffline: cut },
      cut ? "Network cut for this demo." : "Demo network restored.");
  }

  function resetDemo() {
    void commit(openingShift, "Demo reset.");
    setSelectedId(example.delivery.id);
    setCity("All cities");
    setQueueView("active");
    setShowDriver(false);
  }

  function startGuide() {
    setGuideOpen(true);
    try {
      sessionStorage.setItem("swift-guide", "open");
    } catch {
      // A refresh may return to the welcome screen, but saved updates are kept separately.
    }
    setSelectedId(example.delivery.id);
    setCity("All cities");
    setQueueView("active");
    if (!handoffBlocked && !shift.updates[example.delivery.id] && shift.minute < example.delivery.actBy) {
      setDemoNetwork(true);
    }
  }

  const exampleUpdate = shift.updates[example.delivery.id];
  const exampleDone = exampleUpdate?.status === "acknowledged" || exampleUpdate?.status === "phone";
  const exampleLate = followUpNeeded(example.delivery, exampleUpdate, shift.minute);
  const showNetworkCheck = cacheReady && (guideOpen || toolsOpen || handoffBlocked);
  const networkStatus = networkCheck === "checking"
    ? "Checking the network"
    : networkCheck === "reached"
      ? "Network check passed"
      : "Network check failed. Using saved data.";

  return (
    <>
      <header className="topbar">
        <div className="brand"><span className="brand-icon"><ArrowLeftRight size={21} /></span><span>SwiftRoute<small>Logistics</small></span></div>
        <span className="shift-clock"><Clock3 size={16} /> <span>Shift time</span> <time>{timeLabel(shift.minute)}</time></span>
        <span className={handoffBlocked ? "connection offline" : "connection"}>{handoffBlocked ? <WifiOff size={16} /> : <Wifi size={16} />} {browserOffline ? "Browser offline" : networkCut ? "App offline" : "Online"}</span>
      </header>
      <main>
        <div className="intro">
          <div className="problem-copy">
            <h1>The problem with SwiftRoute</h1>
            <p>A team of 15 handles <strong>500 deliveries a day</strong>. One missing flat number can mean a wasted stop and a second trip.</p>
            <p>When the internet goes down, even a quick fix can reach the driver too late.</p>
          </div>
          <div className="demo-label"><span className="demo-dot" /> Demo shift <span className="demo-divider" /> Synthetic data</div>
        </div>

        <section className="walkthrough" aria-label="Guided demo">
          {!guideOpen ? <>
            <div className="walkthrough-copy">
              <h2>Solution: Dispatch Desk</h2>
              <p>See which deliveries need help first, save fixes offline, and check when the driver gets them.</p>
              <p className="demo-invitation">Try it in one minute. Fix a missing flat number before the driver leaves.</p>
            </div>
            <div className="walkthrough-actions welcome-actions">
              <button className="button primary start-demo" disabled={!canEdit || !cacheReady} onClick={startGuide}>Start guided demo <ArrowRight size={22} /></button>
              <a href="#queue-title">Browse deliveries</a>
            </div>
          </> : <>
            <div className="walkthrough-copy" aria-live="polite">
              <p className="walkthrough-step">{exampleDone ? "Demo complete" : `${example.delivery.id} · Tell the driver by ${timeLabel(example.delivery.actBy)}`}</p>
              {exampleDone ? <>
                <h2>The driver has the right address</h2>
                <p>The driver confirmed flat {exampleUpdate.value} before leaving. Now she can go straight to the right flat.</p>
              </> : exampleLate ? <>
                <h2>The driver may have left</h2>
                <p>Check with the driver before sending a change that may be too late.</p>
              </> : !exampleUpdate && !handoffBlocked ? <>
                <h2>Cut the network</h2>
                <p>Start with a missing flat number. You’ll save it while the app is offline.</p>
              </> : !exampleUpdate ? <>
                <h2>Save the flat number offline</h2>
                <p>The customer says it’s flat 4B. Save it on this device while the app is offline.</p>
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
                : !exampleUpdate && !handoffBlocked
                  ? <button className="button primary" disabled={!canEdit || !cacheReady} onClick={() => setDemoNetwork(true)}>Cut network <WifiOff size={16} /></button>
                  : !exampleUpdate
                    ? <button className="button primary" disabled={!canEdit} onClick={() => saveCorrection("4B", example)}>Save flat 4B <ArrowRight size={17} /></button>
                    : handoffBlocked
                      ? <button className="button primary" disabled={!canEdit || !cacheReady || !networkCut} onClick={() => {
                        setSelectedId(example.delivery.id);
                        setShowDriver(true);
                        setDemoNetwork(false);
                      }}>Restore connection <Wifi size={16} /></button>
                      : <button className="button primary" disabled={!canEdit || exampleUpdate.status !== "sent"} onClick={() => recordHandoff("acknowledged", undefined, example.delivery)}>Confirm as driver <Check size={16} /></button>}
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

        <details className="demo-tools" onToggle={(event) => setToolsOpen(event.currentTarget.open)}>
          <summary>Demo tools</summary>
          <div className="demo-buttons">
            <button className="button secondary" disabled={!canEdit || !cacheReady} onClick={() => setDemoNetwork(!networkCut)}>
              {networkCut ? <Wifi size={16} /> : <WifiOff size={16} />}{networkCut ? "Restore network" : "Cut network"}
            </button>
            <button className="button secondary" disabled={!canEdit || shift.minute >= 1439} onClick={() => {
              void commit(advanceShift(shift, Math.min(shift.minute + 10, 1439), handoffBlocked), "Shift time moved forward 10 minutes.");
            }}>Skip 10 minutes</button>
            <button className="button secondary" disabled={!canEdit} onClick={resetDemo}><RotateCcw size={16} /> Reset demo shift</button>
          </div>
        </details>
        {(handoffBlocked || showNetworkCheck) && <div className={handoffBlocked ? "network-status is-offline" : "network-status"} role="status">
          {handoffBlocked && <strong>{browserOffline ? "Your browser is offline" : "Network cut for this demo"}</strong>}
          {showNetworkCheck && <span>{networkStatus}</span>}
        </div>}

        {error && <p className="error-banner" role="alert">{error}</p>}
        {notice && <p className="screen-reader" role="status">{notice}</p>}

        <div className="workspace">
          <section className="panel queue" aria-labelledby="queue-title">
            <div className="panel-heading"><div><h2 id="queue-title">Deliveries to fix</h2><p>The deliveries that need help soonest are at the top.</p></div>
              <label className="city-select"><MapPin size={16} /><span className="screen-reader">Filter by city</span><select value={city} onChange={(event) => showQueue(queueView, event.target.value)}><option>All cities</option>{cities.map((name) => <option key={name}>{name}</option>)}</select></label>
            </div>
            <div className="view-options" aria-label="Queue view">
              <button aria-pressed={queueView === "active"} onClick={() => showQueue("active")}>Active</button>
              <button aria-pressed={queueView === "closed"} onClick={() => showQueue("closed")}>Done or needs a check</button>
            </div>
            <div className="queue-labels"><span>Delivery issue</span><span>Tell driver by</span></div>
            {visible.length ? <ul className="queue-list">
              {visible.map(({ delivery, issue }) => {
                const update = shift.updates[delivery.id];
                const remaining = delivery.actBy - shift.minute;
                return <li key={delivery.id}>
                  <button className="queue-item" aria-pressed={selectedId === delivery.id} onClick={() => {
                    setSelectedId(delivery.id);
                    if (window.matchMedia("(max-width: 850px)").matches) {
                      document.getElementById("delivery-title")?.scrollIntoView({ block: "start" });
                    }
                  }}>
                    <span className="item-main"><span className="item-id">{delivery.id} <span>{delivery.city}</span></span><strong>{issueLabel(delivery, issue)}</strong>{update && <small>{handoffLabels[update.status]}</small>}</span>
                    <span className="deadline"><strong>{timeLabel(delivery.actBy)}</strong><small className={remaining > 0 && remaining <= 10 ? "urgent-text" : ""}>{remaining > 0 ? `${remaining} min left` : "Time passed"}</small></span>
                    <ChevronRight size={17} className="item-chevron" />
                  </button>
                </li>;
              })}
            </ul> : <p className="empty">No deliveries in this view.</p>}
          </section>

          <div className="detail-column">
            <DeliveryDetail key={selected.delivery.id} {...selected} update={selectedUpdate} minute={shift.minute}
              handoffBlocked={handoffBlocked} disabled={!canEdit} onSave={saveCorrection} onHandoff={recordHandoff} />
            <section className="panel driver" aria-labelledby="driver-title">
              <button className="driver-toggle" aria-expanded={showDriver} aria-controls="driver-content" onClick={() => setShowDriver(!showDriver)}>
                <span className="driver-icon"><Truck size={20} /></span><span><strong id="driver-title">Driver view</strong><small>Simulated driver screen</small></span><ChevronRight size={18} className={showDriver ? "rotated" : ""} />
              </button>
              {showDriver && <div id="driver-content" className="driver-content">
                <strong>{selected.delivery.id} · {selected.delivery.driver}</strong>
                <p>{selectedUpdate && (selectedUpdate.sentAt !== undefined || selectedUpdate.status === "phone")
                  ? instruction(selected.delivery, selectedUpdate)
                  : `Original details: ${selected.delivery.addressLine ?? `${addressNumberLabel(selected.delivery)} not provided`}. Planned for ${timeLabel(selected.delivery.planned)}.`}</p>
                {selectedUpdate?.status === "sent" && <button className="button primary" disabled={handoffBlocked || !canEdit} onClick={() => recordHandoff("acknowledged")}><Check size={16} /> Confirm receipt</button>}
                {selectedUpdate?.status === "queued" && <small>Dispatch has a change that hasn’t reached the driver.</small>}
                {selectedUpdate && ["phone", "acknowledged", "follow-up"].includes(selectedUpdate.status) && <small>{handoffLabels[selectedUpdate.status]}</small>}
              </div>}
            </section>
          </div>
        </div>
        <footer><span>SwiftRoute Dispatch</span><span>{cacheReady ? "Ready for offline reload" : "Demo uses synthetic data"}</span></footer>
      </main>
    </>
  );
}

function DeliveryDetail({ delivery, issue, update, minute, handoffBlocked, disabled, onSave, onHandoff }: {
  delivery: Delivery;
  issue: Issue;
  update?: Update;
  minute: number;
  handoffBlocked: boolean;
  disabled: boolean;
  onSave: (value: string) => void;
  onHandoff: (status: Handoff, outcome?: Update["callOutcome"]) => void;
}) {
  const [value, setValue] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const expired = followUpNeeded(delivery, update, minute);
  const label = issue === "address" ? addressNumberLabel(delivery) : "New delivery time";
  const availableFrom = delivery.availableFrom ?? delivery.planned;
  const earliestTime = timeLabel(issue === "availability" ? availableFrom : delivery.planned);
  const latestTime = timeLabel(delivery.promised);
  const exampleNumber = delivery.addressType === "house" ? "32" : "4B";
  const suggestions = issue === "availability"
    ? Array.from(new Set([availableFrom, Math.min(availableFrom + 30, delivery.promised), delivery.promised]))
    : [delivery.planned, Math.ceil((delivery.planned + 1) / 30) * 30].filter((time) => time < 1440);
  const canCall = update && !expired && (update.status === "queued" || update.status === "sent");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(value);
  }

  return <section className="panel detail" aria-labelledby="delivery-title">
    <div className="detail-heading"><span><Package size={16} /> {delivery.id}</span><span><MapPin size={16} /> {delivery.area}, {delivery.city}</span></div>
    <h2 id="delivery-title">{issueLabel(delivery, issue)}</h2>
    {issue === "address" ? (
      <p className="issue-summary">The address is missing the {label.toLowerCase()}.</p>
    ) : (
      <div className="issue-summary">
        <dl className="timing">
          <div><dt>{issue === "availability" ? "Planned delivery" : "Customer was told by"}</dt><dd>{timeLabel(issue === "availability" ? delivery.planned : delivery.promised)}</dd></div>
          <div><dt>{issue === "availability" ? "Customer can receive it from" : "Driver expects to arrive"}</dt><dd>{timeLabel(issue === "availability" ? availableFrom : delivery.planned)}</dd></div>
        </dl>
        <p>{issue === "availability"
          ? <>The customer said this on the phone. <strong>Pick a time from {earliestTime} to {latestTime}.</strong></>
          : <>Call the customer to agree on a new time. <strong>Choose {earliestTime} or later.</strong></>}</p>
      </div>
    )}
    <div className="detail-facts">
      <div><span>Assigned driver</span><strong>{delivery.driver}</strong></div>
      <div><span>Tell driver by</span><strong><Clock3 size={15} /> {timeLabel(delivery.actBy)}</strong></div>
    </div>

    {update && <div className="saved-info">
      <p><strong>{handoffLabels[update.status]}</strong><small>Saved at {timeLabel(update.savedAt)}</small></p>
      <p>{instruction(delivery, update)}</p>
      {update.callOutcome && <small>Last call · {update.callOutcome}</small>}
    </div>}
    {expired && <p className="follow-up">It’s past {timeLabel(delivery.actBy)}. Check whether the driver already tried to deliver this package.</p>}
    {!update && !expired && <form onSubmit={submit} className="edit-form">
      <label htmlFor="correction">{label}</label>
      <input id="correction" value={value} onChange={(event) => setValue(event.target.value)} type="text"
        placeholder={issue === "address" ? `e.g. ${exampleNumber}` : `e.g. ${earliestTime}`} maxLength={issue === "address" ? 20 : 5} autoComplete="off"
        aria-describedby="save-help" required />
      {issue === "address" ? (
        <button className="button secondary example-button" type="button" onClick={() => setValue(exampleNumber)}>Use example {exampleNumber}</button>
      ) : (
        <div className="time-options" aria-label="Suggested times">
          {suggestions.map((time) => {
            const option = timeLabel(time);
            return <button className="button secondary" type="button" key={time} aria-pressed={value === option}
              onClick={() => setValue(option)}>{option}</button>;
          })}
        </div>
      )}
      <button className="button primary" type="submit" disabled={disabled || !validCorrection(delivery, issue, value)}>
        {issue === "address" ? "Save address" : "Save new time"} <ArrowRight size={17} />
      </button>
      <small id="save-help">{handoffBlocked ? "Saves in this browser. The driver still needs the update." : "Saves in this browser and updates the demo driver screen."}</small>
    </form>}
    {canCall && <div className={handoffBlocked ? "phone-card urgent-call" : "phone-card"}>
      <div><Phone size={18} /><div><strong>{handoffBlocked ? `Call the driver before ${timeLabel(delivery.actBy)}` : "Phone fallback"}</strong><span>{delivery.driver} · {delivery.phone}</span></div></div>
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
        <option value="">Record call outcome</option><option value="Confirmed">Driver confirmed by phone</option><option>No answer</option><option value="Call unavailable">Couldn’t call</option>
      </select>
    </div>}
  </section>;
}
