import { ArrowLeft, ArrowUpRight, Bell, Check, MapPin, Truck, WifiOff } from "lucide-react";
import { addressNumberLabel, deliveryLabel, instruction, timeLabel, type Delivery, type Update } from "../lib/shift";

interface DriverPhoneProps {
  delivery: Delivery;
  update?: Update;
  fullScreen: boolean;
  handoffBlocked: boolean;
  disabled: boolean;
  onChangeView: () => void;
  onConfirm: () => void;
  onOpenSavedChange: () => void;
}

export function DriverPhone({
  delivery, update, fullScreen, handoffBlocked, disabled, onChangeView, onConfirm, onOpenSavedChange,
}: DriverPhoneProps) {
  const received = update && (update.sentAt !== undefined || update.status === "phone");
  const confirmed = update?.status === "acknowledged" || update?.status === "phone";
  const Heading = fullScreen ? "h1" : "h2";
  const waitingForDispatch = !fullScreen && update?.status === "queued";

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
          {handoffBlocked && <span className="driver-offline"><WifiOff size={14} /> Offline</span>}
        </div>
        <div className="driver-phone-body">
          <div className="driver-stop">
            <p>{deliveryLabel(delivery)}</p>
            <strong>{delivery.driver}</strong>
            <span><MapPin size={15} /> {delivery.area}, {delivery.city}</span>
          </div>
          <div className={received ? "driver-message received" : "driver-message"} aria-live="polite">
            {update?.status === "sent" && <p className="driver-alert"><Bell size={17} /> New dispatch update</p>}
            {confirmed && <p className="driver-alert"><Check size={17} /> {update.status === "phone" ? "Confirmed by phone" : "Confirmed by driver"}</p>}
            {received ? <p>{instruction(delivery, update)}</p> :
              <p>Original details: {delivery.addressLine ?? `${addressNumberLabel(delivery)} not provided`}. Planned for {timeLabel(delivery.planned)}.</p>}
            {update?.status === "follow-up" && !fullScreen && <small>Check with driver</small>}
          </div>
          {update?.status === "sent" && <button className="button primary driver-confirm" disabled={disabled || handoffBlocked} onClick={onConfirm}>
            <Check size={18} /> Confirm receipt
          </button>}
          {waitingForDispatch && <div className="driver-pending">
            <p>Update saved, waiting to send. If it’s urgent, call {delivery.driver} at {delivery.phone}.</p>
            <button className="button secondary" onClick={onOpenSavedChange}>Open saved change</button>
          </div>}
        </div>
        <div className="driver-phone-footer">swiftroute-dispatch.vercel.app</div>
      </div>
    </section>
  );
}
