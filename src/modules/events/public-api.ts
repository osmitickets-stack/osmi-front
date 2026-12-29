import { readPublic } from "@/lib/api";
import { normalizeEvent, type RawEvent } from "./utils/normalizer";

export interface PublicTicketType {
  id: string;
  name: string;
  basePrice: number;
  availableQuantity: number;
  maxPerOrder: number;
}

function publicList(body: unknown, field: "events" | "ticketTypes"): unknown[] {
  if (field === "events" && Array.isArray(body)) return body;
  if (typeof body === "object" && body !== null) {
    const record = body as Record<string, unknown>;
    const items = record[field];
    if (Array.isArray(items)) return items;
    // gRPC-Gateway can omit empty repeated fields. Both RPCs set positive
    // page and pageSize even for an empty result.
    if (items === undefined && (record.totalCount === undefined || record.totalCount === 0) &&
        Number.isInteger(record.page) && Number(record.page) > 0 &&
        Number.isInteger(record.pageSize) && Number(record.pageSize) > 0) return [];
  }
  throw new Error("Invalid public list");
}

function publicEvent(body: unknown) {
  if (typeof body !== "object" || body === null) throw new Error("Invalid public event");
  const raw = body as RawEvent;
  const id = raw.publicId ?? raw.public_id ?? raw.id;
  if (typeof id !== "string" || !id || typeof raw.name !== "string" || !raw.name) {
    throw new Error("Invalid public event");
  }
  return { ...normalizeEvent(raw), soldOut: raw.status === "sold_out" };
}

export function readEventCatalog() {
  return readPublic("/v1/events", (body) => publicList(body, "events").map(publicEvent));
}

export function readEvent(publicId: string) {
  if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(publicId)) {
    return Promise.resolve({ ok: false, issue: "not-found" } as const);
  }
  return readPublic(`/v1/events/${encodeURIComponent(publicId)}`, (body) => {
    const event = publicEvent(body);
    if (event.public_id.toLowerCase() !== publicId.toLowerCase()) throw new Error("Event mismatch");
    return event;
  });
}

export function readEventTicketTypes(publicId: string) {
  return readPublic(`/v1/ticket-types?event_id=${encodeURIComponent(publicId)}`, (body) =>
    publicList(body, "ticketTypes").map((item): PublicTicketType => {
      if (typeof item !== "object" || item === null) throw new Error("Invalid ticket type");
      const ticket = item as Record<string, unknown>;
      const { id, name, basePrice = 0, availableQuantity, maxPerOrder } = ticket;
      if (typeof id !== "string" || !id || typeof name !== "string" || !name ||
          typeof basePrice !== "number" || !Number.isFinite(basePrice) || basePrice < 0 ||
          typeof availableQuantity !== "number" || !Number.isInteger(availableQuantity) || availableQuantity <= 0 ||
          typeof maxPerOrder !== "number" || !Number.isInteger(maxPerOrder) || maxPerOrder <= 0) {
        throw new Error("Invalid ticket type");
      }
      return { id, name, basePrice, availableQuantity, maxPerOrder };
    }),
  );
}
