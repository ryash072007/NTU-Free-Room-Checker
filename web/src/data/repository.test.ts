import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDataCache } from "./cache";
import { getAreaBusyness, getRoomSchedule } from "./repository";

afterEach(() => { vi.unstubAllGlobals(); clearDataCache(); });

const locationsPayload = {
  schema_version: 1,
  locations: [
    { id: "the-arc", name: "The Arc", official_name: null, short_name: "Arc", aliases: [], room_count: 2, rooms: ["A1", "A2"] },
    { id: "north-spine", name: "North Spine", official_name: null, short_name: "North Spine", aliases: [], room_count: 1, rooms: ["N1"] },
  ],
};

function mockFetch(day: unknown) {
  return vi.fn((url: string) => Promise.resolve(new Response(JSON.stringify(
    url.endsWith("locations.json") ? locationsPayload : day,
  ), { status: 200 })));
}

describe("getAreaBusyness", () => {
  it("counts free/occupied/uncertain per location by reusing per-room evaluation", async () => {
    vi.stubGlobal("fetch", mockFetch({
      schema_version: 1, date: "2026-09-15", status: "ok", reason: "", reason_code: "", calendar: {},
      unparsed_rooms: ["A2"],
      rooms: {
        A1: { status: "ok", reason: "", schedule: [], occupied_blocks: [[540, 600, [1]]], uncertain_blocks: [] },
        N1: { status: "ok", reason: "", schedule: [], occupied_blocks: [], uncertain_blocks: [] },
      },
    }));

    const result = await getAreaBusyness({ date: "2026-09-15", time: "09:30" });

    expect(result).toEqual([
      { id: "the-arc", name: "The Arc", room_count: 2, free: 0, occupied: 1, uncertain: 1 },
      { id: "north-spine", name: "North Spine", room_count: 1, free: 1, occupied: 0, uncertain: 0 },
    ]);
  });

  it("never counts a room as free when the calendar day is not authoritative", async () => {
    vi.stubGlobal("fetch", mockFetch({
      schema_version: 1, date: "2026-09-29", status: "regular_timetable_not_applicable",
      reason: "The regular class timetable does not apply.", reason_code: "recess_week",
      calendar: {}, unparsed_rooms: [], rooms: {},
    }));

    const result = await getAreaBusyness({ date: "2026-09-29", time: "09:30" });

    expect(result.find((item) => item.id === "the-arc")).toEqual(
      { id: "the-arc", name: "The Arc", room_count: 2, free: 0, occupied: 0, uncertain: 2 },
    );
  });
});

describe("dates outside the exported semester", () => {
  const stub = (manifest: unknown) => vi.stubGlobal("fetch", vi.fn((url: string) => Promise.resolve(
    url.endsWith("manifest.json") ? new Response(JSON.stringify(manifest), { status: 200 })
      : url.endsWith("rooms.json") ? new Response(JSON.stringify({ rooms: [] }), { status: 200 })
        : new Response("", { status: 404 }),
  )));
  const manifest = { semester: "2", first_supported_date: "2027-01-11", last_supported_date: "2027-05-07" };

  it("says which dates are covered", async () => {
    stub(manifest);
    await expect(getRoomSchedule("A1", "2026-12-15")).rejects.toMatchObject({
      code: "date_out_of_range",
      message: "No timetable for this date. Semester 2 data covers 11 January 2027 to 7 May 2027.",
    });
  });

  it("keeps the generic failure when a covered date fails to load", async () => {
    stub(manifest);
    await expect(getRoomSchedule("A1", "2027-02-01")).rejects.toMatchObject({ code: "static_data_unavailable" });
  });
});
