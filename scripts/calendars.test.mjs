import test from "node:test";
import assert from "node:assert/strict";
import { parseLFCalendar, parseAIAICalendar } from "./calendars.mjs";
import { inWindow, windowFor } from "./tracker.mjs";

const lf = { name: "Linux Foundation AI calendar", url: "https://events.linuxfoundation.org/calendar/ai-conferences/" };
const aiai = { name: "AI Accelerator Institute", url: "https://world.aiacceleratorinstitute.com/" };
const event = {
  "@type": "Event", name: "Regional Agent Summit", startDate: "2027-02-24", endDate: "2027-02-24",
  url: "https://organizer.example/austin",
  description: "Production model serving, inference and Kubernetes.",
  location: [{ "@type": "Place", address: { addressLocality: "Austin", addressCountry: "United States" } }],
};
const ld = (events) => `<script type="application/ld+json">${JSON.stringify({
  "@type": "ItemList", itemListElement: events.map((item) => ({ "@type": "ListItem", item })),
})}</script>`;

const chapter = {
  city: "Austin", dateFrom: Date.UTC(2027, 1, 24, 6), dateTo: Date.UTC(2027, 1, 24, 6),
  title: { en: "Agentic AI Summit" }, timezone: "America/Chicago", slug: "agenticaiaustin",
  isHidden: false, isOnline: false,
};
const state = (events) => `<script type="text/javascript">window.eventData = ${JSON.stringify({
  template: { templateSchema: { calendars: [{ data: { events } }] } },
})};</script>`;

test("LF calendar supplies organizer links and topics but never claims official verification", () => {
  const events = parseLFCalendar(ld([event]), lf);
  assert.equal(events.length, 1);
  assert.equal(events[0].url, event.url);
  assert.equal(events[0].city, "Austin");
  assert.equal(events[0].evidence, "Feed only");
  assert.deepEqual(events[0].sources, [lf.url]);
  assert.deepEqual(events[0].topics, ["AI", "AI infrastructure", "Cloud / Kubernetes"]);
  assert.equal("description" in events[0], false);
  assert.equal(parseLFCalendar(ld([{ ...event, name: "Data &#038; AI Summit" }]), lf)[0].name, "Data & AI Summit");
});

test("LF calendar excludes non-US, virtual and cancelled/postponed events", () => {
  const records = [
    event,
    { ...event, location: [{ address: { addressCountry: "Canada", addressLocality: "Toronto" } }] },
    { ...event, eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode" },
    { ...event, eventStatus: "https://schema.org/EventCancelled" },
    { ...event, eventStatus: "https://schema.org/EventPostponed" },
    { ...event, location: { "@type": "VirtualLocation" } },
  ];
  assert.equal(parseLFCalendar(ld(records), lf).length, 1);
});

test("LF calendar schema changes and invalid US event dates fail explicitly", () => {
  for (const html of [
    "<p>No structured calendar</p>", ld([]), '<script type="application/ld+json">{broken</script>',
    ld([{ ...event, endDate: undefined }]), ld([{ ...event, startDate: "2027-02-30" }]),
    ld([{ ...event, url: "javascript:alert(1)" }]),
  ]) assert.throws(() => parseLFCalendar(html, lf));
});

test("AIAI calendar discovers US organizer events and omits hidden, online and overseas editions", () => {
  const events = parseAIAICalendar(state([
    chapter,
    { ...chapter, city: "Chicago", slug: "agenticaichicago" },
    { ...chapter, city: "Toronto" }, { ...chapter, city: "London" },
    { ...chapter, isHidden: true }, { ...chapter, isOnline: true },
    { ...chapter, title: { en: "CISO Summit" } },
  ]), aiai);
  assert.equal(events.length, 2);
  assert.equal(events[0].name, "Agentic AI Summit Austin");
  assert.equal(events[0].url, "https://world.aiacceleratorinstitute.com/location/agenticaiaustin");
  assert.equal(events[0].city, "Austin, TX");
  assert.equal(events[1].city, "Chicago, IL");
  assert.equal(events[0].evidence, "Official page evidence");
  assert.equal(events[0].start, "2027-02-24");
  assert.equal(events[0].end, "2027-02-24");
  assert.equal("timezone" in events[0], false);
});

test("organizer date-only timestamps match published dates despite inconsistent timezone labels", () => {
  const records = parseAIAICalendar(state([{
    ...chapter, dateFrom: Date.UTC(2027, 1, 24, 5), dateTo: Date.UTC(2027, 1, 25, 5),
    timezone: "Canada/Central",
  }]), aiai);
  assert.equal(records[0].start, "2027-02-24");
  assert.equal(records[0].end, "2027-02-25");
  assert.equal(inWindow(records[0], windowFor("2027-02-25")), true);
});

test("organizer JSON is parsed, never executed, and schema drift is not a silent empty list", () => {
  for (const html of [
    "<p>No data</p>", state([]), state([chapter]) + state([chapter]),
    '<script>window.eventData = {"template":{}};</script>',
    '<script>window.eventData = getEvents();</script>',
    state([chapter]).replace(";</script>", "; alert('execute');</script>"),
    state([{ ...chapter, dateFrom: "2027-02-24" }]),
    state([{ ...chapter, timezone: undefined }]),
    state([{ ...chapter, slug: "../../elsewhere" }]),
    state([{ ...chapter, dateTo: chapter.dateFrom - 86400000 }]),
  ]) assert.throws(() => parseAIAICalendar(html, aiai));
});
