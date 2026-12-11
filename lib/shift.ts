export const cities = ["Dubai", "Sharjah", "Abu Dhabi"] as const;
export type City = typeof cities[number];
export type Issue = "address" | "window" | "availability" | "access" | "loading";
export type Handoff = "queued" | "sent" | "phone" | "acknowledged" | "follow-up";

export interface Delivery {
  id: string;
  city: City;
  area: string;
  driver: string;
  phone: string;
  customerPhone?: string;
  planned: number;
  promised: number;
  actBy: number;
  addressLine?: string;
  addressType?: "flat" | "house";
  availableFrom?: number;
  gateCodeRequired?: boolean;
  loadedOnVan?: string;
  assignedVan?: string;
  parcelNumber?: string;
  meetingPoint?: string;
}

export interface Update {
  deliveryId: string;
  issue: Issue;
  value: string;
  savedAt: number;
  sentAt?: number;
  status: Handoff;
  callOutcome?: "No answer" | "Call unavailable";
}

export interface Shift {
  revision: number;
  minute: number;
  simulatedOffline: boolean;
  updates: Record<string, Update>;
}

export const openingShift: Shift = { revision: 0, minute: 550, simulatedOffline: false, updates: {} };

const drivers = [
  { driver: "Maya Rao", phone: "+1 (202) 555-0147" },
  { driver: "Omar Ali", phone: "+1 (202) 555-0123" },
  { driver: "Lina Haddad", phone: "+1 (202) 555-0162" },
  { driver: "Samir Khan", phone: "+1 (202) 555-0174" },
];

const featured: Delivery[] = [
  { id: "SR-104", customerPhone: "+1 (202) 555-0101", city: "Dubai", area: "Business Bay", ...drivers[0], planned: 615, promised: 660, actBy: 558, addressType: "flat" },
  { id: "SR-217", customerPhone: "+1 (202) 555-0102", city: "Sharjah", area: "Al Majaz", ...drivers[1], planned: 680, promised: 660, actBy: 564, addressLine: "Suite 203" },
  { id: "SR-308", customerPhone: "+1 (202) 555-0103", city: "Abu Dhabi", area: "Al Reem Island", ...drivers[2], planned: 750, promised: 900, actBy: 572, addressLine: "Flat 16", availableFrom: 840 },
  { id: "SR-412", customerPhone: "+1 (202) 555-0104", city: "Dubai", area: "Al Quoz", ...drivers[3], planned: 720, promised: 780, actBy: 592, addressLine: "House 32", gateCodeRequired: true },
  { id: "SR-509", customerPhone: "+1 (202) 555-0105", city: "Sharjah", area: "Al Khan", ...drivers[1], planned: 725, promised: 790, actBy: 606, addressLine: "Flat 7", loadedOnVan: "Van 12", assignedVan: "Van 7", parcelNumber: "47", meetingPoint: "the corner of Fifth Avenue Road and Warehouse Lane" },
];

export const deliveries: Delivery[] = [
  ...featured,
  ...Array.from({ length: 495 }, (_, index) => ({
    id: `SR-${600 + index}`,
    city: cities[index % cities.length],
    area: ["Al Barsha", "Al Taawun", "Al Bateen"][index % cities.length],
    ...drivers[index % drivers.length],
    planned: 610 + index % 380,
    promised: 640 + index % 380,
    actBy: 570 + index % 380,
    addressLine: `Flat ${1 + index % 60}`,
  })),
];

export function addressNumberLabel(delivery: Delivery) {
  return delivery.addressType === "house" ? "House number" : "Flat number";
}

export function deliveryLabel(delivery: Delivery) {
  return `Delivery ${delivery.id.replace(/^SR-/, "")}`;
}

export function parcelLabel(delivery: Delivery) {
  return delivery.parcelNumber ? `Parcel ${delivery.parcelNumber}` : "The parcel";
}

export function issueLabel(delivery: Delivery, issue: Issue) {
  if (issue === "address") return `${addressNumberLabel(delivery)} missing`;
  if (issue === "window") return "Driver will arrive late";
  if (issue === "access") return "Gate code missing";
  if (issue === "loading") return "Parcel on the wrong van";
  return "Customer won’t be home";
}

export function addressNumber(value: string) {
  return value.trim().replace(/^(?:unit|flat|house)(?:\s+(?:number|no\.?))?\s+/i, "");
}

export function getIssue(delivery: Delivery): Issue | undefined {
  if (delivery.loadedOnVan && delivery.loadedOnVan !== delivery.assignedVan) return "loading";
  if (!delivery.addressLine) return "address";
  if (delivery.gateCodeRequired) return "access";
  if (delivery.availableFrom !== undefined && delivery.planned < delivery.availableFrom) {
    return "availability";
  }
  if (delivery.planned > delivery.promised) return "window";
}

export function timeLabel(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function validCorrection(delivery: Delivery, issue: Issue, value: string) {
  if (issue === "address") {
    const number = addressNumber(value);
    return number.length <= 20 && /\d/.test(number);
  }
  if (issue === "loading") return Boolean(delivery.assignedVan && value === delivery.assignedVan);
  if (issue === "access") return /^\d{4,8}$/.test(value);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return false;
  const [hours, minutes] = value.split(":").map(Number);
  const proposed = hours * 60 + minutes;
  if (issue === "availability") {
    return proposed >= (delivery.availableFrom ?? delivery.planned) && proposed <= delivery.promised;
  }
  return proposed >= delivery.planned;
}

export function followUpNeeded(delivery: Delivery, update: Update | undefined, minute: number) {
  if (update?.status === "phone" || update?.status === "acknowledged") return false;
  // For a van transfer, the cutoff applies to sending the request. Collection happens later.
  if (update?.issue === "loading" && update.status === "sent") return false;
  return update?.status === "follow-up" || minute >= delivery.actBy;
}

// A restored connection can release a queued change only while the driver can act.
export function advanceShift(shift: Shift, nextMinute: number, offline: boolean): Shift {
  const updates = { ...shift.updates };
  for (const delivery of featured) {
    const update = updates[delivery.id];
    if (!update || (update.status !== "queued" && update.status !== "sent")) continue;
    if (followUpNeeded(delivery, update, nextMinute)) {
      updates[delivery.id] = { ...update, status: "follow-up" };
    } else if (update.status === "queued" && !offline) {
      updates[delivery.id] = { ...update, status: "sent", sentAt: nextMinute };
    }
  }
  return { ...shift, minute: nextMinute, updates };
}

export function instruction(delivery: Delivery, update: Update) {
  if (update.issue === "address") {
    const place = delivery.addressType === "house" ? "house" : "flat";
    return `${deliveryLabel(delivery)} goes to ${place} ${addressNumber(update.value)}. The rest of the address stays the same.`;
  }
  if (update.issue === "access") return `Use gate code ${update.value} for ${deliveryLabel(delivery).toLowerCase()}.`;
  if (update.issue === "loading") {
    const parcel = parcelLabel(delivery);
    if (update.status === "acknowledged" || update.status === "phone") return `${parcel} is now on ${update.value}.`;
    return `Meet ${delivery.loadedOnVan} at ${delivery.meetingPoint ?? "the agreed meeting point"}. Collect ${parcel.toLowerCase()} and load it into ${update.value}.`;
  }
  return `Make ${deliveryLabel(delivery).toLowerCase()} at ${update.value}.`;
}
