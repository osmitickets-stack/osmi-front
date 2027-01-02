// src/modules/events/utils/normalizer.ts

export interface RawEvent {
  id?: string;
  status?: string;
  publicId?: string;
  public_id?: string;
  name?: string;
  description?: string;
  shortDescription?: string;
  short_description?: string;
  venueDetails?: string;
  venue_details?: string;
  location?: string;
  venueName?: string;
  venue_name?: string;
  city?: string;
  state?: string;
  startDate?: string;
  start_date?: string;
  imageUrl?: string;
  image_url?: string;
  coverImageUrl?: string;
  cover_image_url?: string;
  minPrice?: number;
  min_price?: number;
  latitude?: number;
  longitude?: number;
  category?: string;
  tags?: string[];
}

export interface NormalizedEvent {
  public_id: string;
  name: string;
  description: string;
  shortDescription: string;
  venueAddress: string;
  location: string;
  start_date: string;
  image_url: string;
  min_price: number;
  latitude?: number;
  longitude?: number;
  // ==================== NUEVO ====================
  category: string;         // ← AGREGAR
  tags: string[];           // ← AGREGAR
  // ================================================
}

export function normalizeEvent(event: RawEvent): NormalizedEvent {
  let location = "Próximamente";
  const venue = event.venueName || event.venue_name || "";
  const city = event.city || "";
  const state = event.state || "";

  if (venue) {
    location = [venue, city, state].filter(Boolean).join(", ");
  } else if (event.location) {
    location = event.location;
  }

  const shortDescription = event.shortDescription ?? event.short_description;
  const venueAddress = event.venueDetails ?? event.venue_details;

  return {
    public_id: event.public_id || event.publicId || event.id || "",
    name: event.name || "Evento sin nombre",
    description: event.description || "",
    shortDescription: typeof shortDescription === "string" ? shortDescription.trim() : "",
    venueAddress: typeof venueAddress === "string" ? venueAddress.trim() : "",
    location: location,
    start_date: event.start_date || event.startDate || "",
    image_url: event.imageUrl || event.image_url || event.coverImageUrl || event.cover_image_url || "",
    min_price: event.min_price || event.minPrice || 0,
    latitude: event.latitude,
    longitude: event.longitude,
    // ==================== NUEVO ====================
    category: event.category || "",
    tags: event.tags || [],
    // ================================================
  };
}