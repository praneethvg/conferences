import { dateOnly, decodeEntities, httpUrl, normalizeEvent, parseOfficial, structuredEvents, topicsFor } from "./tracker.mjs";

export function parseLFCalendar(html, source) {
  const { events: records, warnings } = structuredEvents(html);
  if (warnings.length) throw new Error(`${source.name}: ${warnings.join("; ")}`);
  if (!records.length) throw new Error(`${source.name}: no structured Event records; calendar schema may have changed`);
  const events = [];
  for (const record of records) {
    const topics = topicsFor(`${record.name ?? ""} ${record.description ?? ""}`, undefined, ["AI"]);
    const event = parseOfficial({
      ...record, name: typeof record.name === "string" ? decodeEntities(record.name) : record.name,
    }, record.url, topics);
    if (event) events.push({ ...event, evidence: "Feed only", sources: [source.url] });
  }
  return events;
}

const US_CITIES = new Map([
  ["Austin", "TX"], ["Boston", "MA"], ["Chicago", "IL"], ["Los Angeles", "CA"],
  ["New York", "NY"], ["San Jose", "CA"], ["Washington", "DC"],
]);

function calendarDay(timestamp) {
  if (!Number.isSafeInteger(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) {
    throw new Error("AI Accelerator Institute: invalid event timestamp");
  }
  // The calendar displays these date fields by UTC day; its timezone labels can disagree.
  return dateOnly(new Date(timestamp).toISOString());
}

export function parseAIAICalendar(html, source) {
  const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((match) => match[1]).filter((script) => /^\s*window\.eventData\s*=/.test(script));
  if (scripts.length !== 1) throw new Error(`${source.name}: missing or ambiguous eventData assignment`);
  const assignment = scripts[0].match(/^\s*window\.eventData\s*=\s*(\{[\s\S]*\})\s*;?\s*$/);
  if (!assignment) throw new Error(`${source.name}: eventData must be a JSON object assignment`);
  const data = JSON.parse(assignment[1]);
  const calendars = data.template?.templateSchema?.calendars;
  if (!Array.isArray(calendars) || !calendars.length
    || calendars.some((calendar) => !Array.isArray(calendar.data?.events))) {
    throw new Error(`${source.name}: unsupported organizer calendar schema`);
  }
  const records = calendars.flatMap((calendar) => calendar.data.events);
  if (!records.length) throw new Error(`${source.name}: organizer calendar is empty`);
  const events = [];
  for (const record of records) {
    if (!record || typeof record.city !== "string") throw new Error(`${source.name}: invalid calendar event`);
    if (record.isHidden || record.isOnline || !US_CITIES.has(record.city)) continue;
    const name = record.title?.en;
    if (typeof name !== "string" || !name.trim() || typeof record.slug !== "string"
      || !/^[a-z0-9-]+$/.test(record.slug) || typeof record.timezone !== "string") {
      throw new Error(`${source.name}: invalid event title, slug or timezone`);
    }
    const topics = topicsFor(name);
    if (!topics.length) continue;
    const url = new URL(`/location/${record.slug}`, source.url).href;
    httpUrl(url);
    events.push(normalizeEvent({
      name: `${name} ${record.city}`,
      start: calendarDay(record.dateFrom),
      end: calendarDay(record.dateTo),
      city: `${record.city}, ${US_CITIES.get(record.city)}`,
      country: "US", url, topics, evidence: "Official page evidence", sources: [source.url],
    }));
  }
  return events;
}
