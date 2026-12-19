import {
  formatPhotonAddress,
  reverseGeocodePhoton,
  roundedGeocoderPoint,
} from "./reverse_geocode.ts";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

Deno.test("Photon receives a rounded valid coordinate and formats an estimated address", async () => {
  let requestUrl = "";
  const result = await reverseGeocodePhoton(14.60123456, 120.97145678, async (input) => {
    requestUrl = String(input);
    return new Response(JSON.stringify({ features: [{ properties: {
      street: "Juan Luna Street", suburb: "Tondo", city: "Manila", state: "Metro Manila",
    } }] }), { status: 200 });
  });
  const url = new URL(requestUrl);
  assert(url.searchParams.get("lat") === "14.6012", "latitude is rounded before external lookup");
  assert(url.searchParams.get("lon") === "120.9715", "longitude is rounded before external lookup");
  assert(!requestUrl.includes("14.60123456") && !requestUrl.includes("120.97145678"),
    "the full precision GPS point is not sent to Photon");
  assert(result === "Juan Luna Street, Tondo, Manila, Metro Manila", "address components are formatted without a landmark");
});

Deno.test("invalid coordinates and unavailable or malformed Photon responses return no address", async () => {
  assert(roundedGeocoderPoint(91, 120) === null, "invalid latitude is rejected");
  assert(roundedGeocoderPoint(14.6, -181) === null, "invalid longitude is rejected");
  assert(formatPhotonAddress({ features: [] }) === null, "empty responses have no estimate");
  assert(await reverseGeocodePhoton(14.6, 120.97, async () => new Response("offline", { status: 503 })) === null,
    "provider failures do not block the request flow");
  assert(await reverseGeocodePhoton(14.6, 120.97, async () => { throw new Error("network failure"); }) === null,
    "network failures produce the coordinate fallback");
});

Deno.test("Philippine street, barangay, district, and city components are preserved without fabricating missing fields", () => {
  assert(
    formatPhotonAddress({ features: [{ properties: {
      housenumber: "123", street: "Juan Luna Street", locality: "Barangay 206", suburb: "Tondo", city: "Manila",
    } }] }) === "123 Juan Luna Street, Barangay 206, Tondo, Manila",
    "house number precedes street and both barangay and district are retained",
  );
  assert(
    formatPhotonAddress({ features: [{ properties: {
      locality: "Barangay 206", district: "Tondo", city: "Manila",
    } }] }) === "Barangay 206, Tondo, Manila",
    "missing street is omitted without fabrication while preserving barangay, district, and city",
  );
  assert(
    formatPhotonAddress({ features: [{ properties: {
      locality: "Tondo", suburb: "Tondo", city: "Manila",
    } }] }) === "Tondo, Manila",
    "duplicate locality and suburb values are deduplicated",
  );
});
