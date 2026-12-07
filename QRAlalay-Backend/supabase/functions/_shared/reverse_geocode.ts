const PHOTON_REVERSE_URL = "https://photon.komoot.io/reverse";
const LOOKUP_TIMEOUT_MS = 4_000;

export function roundedGeocoderPoint(latitude: number, longitude: number) {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
    !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return null;
  }
  // Four decimal places are approximately 11 m at the equator. QR tokens,
  // names, request IDs and exact coordinates never leave this server function.
  return { latitude: Number(latitude.toFixed(4)), longitude: Number(longitude.toFixed(4)) };
}

export function formatPhotonAddress(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const features = (payload as { features?: unknown }).features;
  if (!Array.isArray(features)) return null;
  const feature = features.find((item) => item && typeof item === "object" &&
    (item as { properties?: unknown }).properties && typeof (item as { properties: unknown }).properties === "object");
  if (!feature) return null;
  const properties = (feature as { properties: Record<string, unknown> }).properties;
  const text = (value: unknown) => typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  const street = text(properties.street);
  const house = text(properties.housenumber);
  const streetLine = [house, street].filter(Boolean).join(" ");
  const barangay = text(properties.locality) || text(properties.quarter) || text(properties.neighbourhood);
  const district = text(properties.suburb) || text(properties.district);
  const city = text(properties.city) || text(properties.county);
  const state = text(properties.state);
  const locality = [barangay, district, city, state];
  const parts = [streetLine || text(properties.name), ...locality].filter(Boolean);
  const unique = parts.filter((part, index) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index);
  const address = unique.join(", ");
  return address ? address.slice(0, 500) : null;
}

export async function reverseGeocodePhoton(latitude: number, longitude: number, fetcher: typeof fetch = fetch): Promise<string | null> {
  const point = roundedGeocoderPoint(latitude, longitude);
  if (!point) return null;
  const url = new URL(PHOTON_REVERSE_URL);
  url.searchParams.set("lat", point.latitude.toFixed(4));
  url.searchParams.set("lon", point.longitude.toFixed(4));
  url.searchParams.set("lang", "en");
  try {
    const response = await fetcher(url, {
      method: "GET",
      headers: { accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return formatPhotonAddress(await response.json());
  } catch {
    return null;
  }
}
