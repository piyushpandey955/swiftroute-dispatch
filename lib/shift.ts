export const cities = ["Dubai", "Sharjah", "Abu Dhabi"] as const;
export type City = typeof cities[number];
export type Issue = "address" | "window" | "availability";
export type Handoff = "queued" | "sent" | "phone" | "acknowledged" | "follow-up";

export interface Delivery {
  id: string;
  city: City;
  area: string;
  driver: string;
  phone: string;
  planned: number;
  promised: number;
  actBy: number;
  unit?: string;
  availableFrom?: number;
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
  { id: "SR-104", city: "Dubai", area: "Business Bay", ...drivers[0], planned: 615, promised: 660, actBy: 558 },
  { id: "SR-217", city: "Sharjah", area: "Al Majaz", ...drivers[1], planned: 680, promised: 660, actBy: 564, unit: "Suite 203" },
  { id: "SR-308", city: "Abu Dhabi", area: "Al Reem Island", ...drivers[2], planned: 750, promised: 900, actBy: 572, unit: "Unit 16", availableFrom: 840 },
  { id: "SR-129", city: "Dubai", area: "Al Quoz", ...drivers[3], planned: 720, promised: 780, actBy: 592 },
  { id: "SR-225", city: "Sharjah", area: "Al Khan", ...drivers[1], planned: 725, promised: 710, actBy: 606, unit: "Unit 7" },
  { id: "SR-342", city: "Abu Dhabi", area: "Khalifa City", ...drivers[2], planned: 805, promised: 960, actBy: 630, unit: "Villa 32", availableFrom: 870 },
];

export const deliveries: Delivery[] = [
  ...featured,
  ...Array.from({ length: 494 }, (_, index) => ({
    id: `SR-${600 + index}`,
    city: cities[index % cities.length],
    area: ["Al Barsha", "Al Taawun", "Al Bateen"][index % cities.length],
    ...drivers[index % drivers.length],
    planned: 610 + index % 380,
    promised: 640 + index % 380,
    actBy: 570 + index % 380,
    unit: `Unit ${1 + index % 60}`,
  })),
];

export const issueLabels: Record<Issue, string> = {
  address: "Missing delivery details",
  window: "Promised window at risk",
  availability: "Customer unavailable",
};

export function getIssue(delivery: Delivery): Issue | undefined {
  if (!delivery.unit) return "address";
  if (delivery.availableFrom !== undefined && delivery.planned < delivery.availableFrom) {
    return "availability";
  }
  if (delivery.planned > delivery.promised) return "window";
}

export function timeLabel(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

export function validCorrection(delivery: Delivery, issue: Issue, value: string) {
  if (issue === "address") return value.trim().length >= 2 && value.trim().length <= 65;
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
  return update?.status === "follow-up" || minute >= delivery.actBy;
}

// A restored connection can release a queued change only while the driver can act.
export function advanceShift(shift: Shift, nextMinute: number, offline: boolean): Shift {
  const updates = { ...shift.updates };
  for (const delivery of featured) {
    const update = updates[delivery.id];
    if (!update || (update.status !== "queued" && update.status !== "sent")) continue;
    if (nextMinute >= delivery.actBy) {
      updates[delivery.id] = { ...update, status: "follow-up" };
    } else if (update.status === "queued" && !offline) {
      updates[delivery.id] = { ...update, status: "sent", sentAt: nextMinute };
    }
  }
  return { ...shift, minute: nextMinute, updates };
}

export function instruction(delivery: Delivery, update: Update) {
  if (update.issue === "address") return `For package ${delivery.id}, deliver to ${update.value}. The rest of the address is the same.`;
  return `For package ${delivery.id}, use the customer-confirmed time of ${update.value}.`;
}
