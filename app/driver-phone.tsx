import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Bell, Check, ChevronDown, Headphones, Phone, Truck, Wifi, WifiOff } from "lucide-react";
import { addressNumberLabel, deliveryLabel, instruction, timeLabel, type Delivery, type Update } from "../lib/shift";

const demoDispatchNumber = "+1 (202) 555-0100";

interface DriverPhoneProps {
  deliveries: Delivery[];
  selectedId: string;
  updates: Record<string, Update>;
  fullScreen: boolean;
  handoffBlocked: boolean;
  disabled: boolean;
  onChangeView: () => void;
  onSelectDelivery: (id: string) => void;
  onConfirm: (delivery: Delivery) => void;
  onOpenSavedChange: (delivery: Delivery) => void;
}

function originalDetails(delivery: Delivery) {
  const address = delivery.addressLine ?? `${addressNumberLabel(delivery)} not provided`;
  const access = delivery.gateCodeRequired ? " Gate code not provided." : "";
  const van = delivery.assignedVan ? ` Assigned to ${delivery.assignedVan}.` : "";
  return `Original details: ${address}. Planned for ${timeLabel(delivery.planned)}.${access}${van}`;
}

function callLink(number: string) {
  return `tel:${number.replace(/[^+\d]/g, "")}`;
}

export function DriverPhone({
  deliveries, selectedId, updates, fullScreen, handoffBlocked, disabled, onChangeView, onSelectDelivery,
  onConfirm, onOpenSavedChange,
}: DriverPhoneProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const [collapsedId, setCollapsedId] = useState<string>();
  const selectedStatus = updates[selectedId]?.status;
  useEffect(() => setCollapsedId(undefined), [selectedId, selectedStatus]);
  const Heading = fullScreen ? "h1" : "h2";
  const newUpdates = deliveries.filter(({ id }) => updates[id]?.status === "sent");

  useEffect(() => {
    if (fullScreen) return;
    const list = listRef.current;
    const current = list?.querySelector<HTMLElement>('[data-current="true"]');
    // Move only the embedded phone, leaving the dispatch workspace in place.
    if (list && current) list.scrollTop = current.offsetTop;
  }, [fullScreen, selectedId]);

  function showUpdate(id: string) {
    setCollapsedId(undefined);
    onSelectDelivery(id);
    if (fullScreen) {
      window.requestAnimationFrame(() => document.getElementById(`driver-stop-${id}`)?.scrollIntoView({ block: "nearest" }));
    }
  }

  return (
    <section className={fullScreen ? "driver-phone-wrap full-screen" : "driver-phone-wrap"} aria-labelledby="driver-title">
      <div className="driver-preview-bar">
        <Heading id="driver-title" tabIndex={-1}>{fullScreen ? "Driver phone view" : "Demo driver view"}</Heading>
        <button className="button secondary" onClick={onChangeView}>
          {fullScreen ? <><ArrowLeft size={15} /> Back to dispatch</> : <>Open phone view <ArrowUpRight size={15} /></>}
        </button>
      </div>
      <div className="driver-phone">
        <div className="driver-phone-header">
          <span className="driver-app-icon"><Truck size={21} /></span>
          <div><strong>SwiftRoute</strong><span>Driver app</span></div>
          <span className={handoffBlocked ? "driver-connection offline" : "driver-connection"}>{handoffBlocked ? <><WifiOff size={14} /> Offline</> : <><Wifi size={14} /> Online</>}</span>
        </div>
        <div className="driver-route-bar">
          <strong>Demo route <span>{deliveries.length} deliveries</span></strong>
          {newUpdates.length > 0 && <button className="driver-inbox" onClick={() => showUpdate(newUpdates[0].id)}>
            <Bell size={15} /> {newUpdates.length} new {newUpdates.length === 1 ? "update" : "updates"}
          </button>}
        </div>
        <ul className="driver-route-list" ref={listRef} aria-label="Driver deliveries">
          {deliveries.map((delivery) => {
            const update = updates[delivery.id];
            const received = update && (update.sentAt !== undefined || update.status === "phone");
            const confirmed = update?.status === "acknowledged" || update?.status === "phone";
            const vanTransfer = update?.issue === "loading";
            const waitingForDispatch = !fullScreen && update?.status === "queued";
            const current = delivery.id === selectedId && delivery.id !== collapsedId;
            const detailId = `driver-details-${delivery.id}`;

            return <li key={delivery.id} id={`driver-stop-${delivery.id}`} className="driver-route-card" data-current={current}>
              <button className="driver-stop-toggle" aria-expanded={current} aria-controls={detailId} onClick={() => {
                if (current) setCollapsedId(delivery.id);
                else showUpdate(delivery.id);
              }}>
                <span><strong>{deliveryLabel(delivery)}</strong><small>{delivery.area}, {delivery.city}</small></span>
                <span className="driver-stop-end">
                  {update?.status === "sent" && <span className="driver-new-badge">New</span>}
                  {confirmed && <Check size={15} aria-label="Confirmed" />}
                  <ChevronDown size={17} />
                </span>
              </button>
              <p className="driver-original">{originalDetails(delivery)}</p>
              <div id={detailId} hidden={!current}>
                <p className="driver-stop-name">{delivery.driver}</p>
                {received && <div className="driver-message received" aria-live="polite">
                  {update.status === "sent" && <p className="driver-alert"><Bell size={17} /> New dispatch update</p>}
                  {confirmed && <p className="driver-alert"><Check size={17} /> {vanTransfer ? "Parcel moved" : update.status === "phone" ? "Confirmed by phone" : "Confirmed by driver"}</p>}
                  <p>{instruction(delivery, update)}</p>
                </div>}
                {update?.status === "sent" && <button className="button primary driver-confirm" disabled={disabled || handoffBlocked} onClick={() => onConfirm(delivery)}>
                  <Check size={18} /> {vanTransfer ? "Confirm parcel collected" : "Confirm receipt"}
                </button>}
                {update?.status === "follow-up" && !fullScreen && <small>Check with driver</small>}
                {waitingForDispatch && <div className="driver-pending">
                  <p>Update saved, waiting to send. If it’s urgent, call {delivery.driver} at {delivery.phone}.</p>
                  <button className="button secondary" onClick={() => onOpenSavedChange(delivery)}>Open saved change</button>
                </div>}
              </div>
              <div className="driver-call-actions">
                <a className="button secondary driver-call-link" href={callLink(demoDispatchNumber)}><Headphones size={15} /> Call dispatch</a>
                {delivery.customerPhone && <a className="button secondary driver-call-link" href={callLink(delivery.customerPhone)}><Phone size={15} /> Call customer</a>}
              </div>
            </li>;
          })}
        </ul>
        <div className="driver-phone-footer">swiftroute-dispatch.vercel.app</div>
      </div>
    </section>
  );
}
