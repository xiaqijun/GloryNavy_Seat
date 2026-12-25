import { afterEach, describe, expect, it, vi } from "vitest";
import type { Case, Policy } from "@/modules/welfare/api";
import {
  claimedActivity,
  hasImageSignature,
  loadPersonalCases,
  matchesApplication,
  occupiedGrowth,
  remainingCrew,
  startDraft,
  submitActivity,
  validImage,
} from "./welfare-data";

afterEach(() => vi.unstubAllGlobals());
const user = "member";
const corp = "10";
const project = "activity_7";
const image = new File(["example"], "example.png", { type: "image/png" });
const draft = {
  ...startDraft(
    user,
    "activity",
    new URLSearchParams({ corp, project, pilot: "1" }),
  ),
  images: [image],
  crew: ["1", "2", "3"],
  contract: "500",
  note: " evidence ",
};
function sample(pilot: string, batch = draft.key) {
  return {
    id: pilot,
    reference: "WF-20261225-00000" + pilot,
    version: "1",
    state: "submitted",
    account_id: user,
    corporation_id: corp,
    kind: project,
    award_minor: 0,
    created_at: "2026-12-25T09:00:00Z",
    updated_at: "2026-12-25T09:00:00Z",
    detail: {
      character_id: pilot,
      character_name: "Pilot " + pilot,
      activity_batch_key: batch,
      ship_type_id: "0",
      evidence: "",
      description: "evidence",
    },
  } as unknown as Case;
}

function response(data: unknown) {
  return Response.json({ data });
}

describe("application center welfare", () => {
  it("only restores drafts for the same type and account", () => {
    const params = new URLSearchParams({ corp: "99", project: "72" });
    expect(startDraft(user, "activity", params, draft)).toBe(draft);
    expect(startDraft("other", "activity", params, draft)).toMatchObject({
      corp: "99",
      project: "activity_72",
      images: [],
    });
    expect(startDraft(user, "growth", params, draft).images).toEqual([]);
  });
  it("blocks a pending cancellation for the same hull across projects", () => {
    const policy = {
      kind: "growth_fitting_3",
      config: { ship_type_id: "621" },
    } as Policy;
    const row = {
      ...sample("9"),
      kind: "growth_fitting_4",
      state: "cancel_requested",
    };
    row.detail.ship_type_id = "621";
    expect(occupiedGrowth([row], policy)?.id).toBe("9");
    expect(
      occupiedGrowth([{ ...row, state: "cancelled" }], policy),
    ).toBeUndefined();
    row.detail.ship_type_id = "620";
    expect(occupiedGrowth([row], policy)).toBeUndefined();
  });
  it("honors per-actor limits including repeated claims", () => {
    const policy = { kind: project, config: { claim_limit: 2 } } as Policy;
    const prior = sample("1", "previous");
    expect(
      claimedActivity([sample("1"), sample("2")], policy, "1"),
    ).toBeUndefined();
    expect(claimedActivity([sample("1"), prior], policy, "1")?.id).toBe("1");
    expect(
      claimedActivity(
        [sample("1"), { ...prior, state: "rejected" }],
        policy,
        "1",
      ),
    ).toBeUndefined();
  });
  it("checks all pages, excludes foreign actors and batches and only retries missing recipients", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        response({
          items: [
            sample("1"),
            sample("3", "other"),
            { ...sample("3"), account_id: "someone" },
            { ...sample("3"), corporation_id: "other" },
          ],
          next_cursor: "53",
        }),
      )
      .mockResolvedValueOnce(
        response({
          items: [sample("2"), { ...sample("3"), kind: "activity_70" }],
          next_cursor: "",
        }),
      )
      .mockResolvedValueOnce(response(sample("3")));
    vi.stubGlobal("fetch", fetcher);
    const found = await loadPersonalCases(user, corp, project);
    expect(fetcher.mock.calls[0][0]).toContain("scope=mine");
    expect(fetcher.mock.calls[1][0]).toContain("before=53");
    const left = remainingCrew(draft, found);
    expect(left).toEqual(["3"]);
    await expect(submitActivity(draft, "csrf", left)).resolves.toBe("3");
    const [url, init] = fetcher.mock.calls[2];
    expect(url).toBe("/api/v1/welfare/activity/applications");
    expect(init.headers.get("X-CSRF-Token")).toBe("csrf");
    expect(init.body.getAll("character_id")).toEqual(["3"]);
    expect(init.body.get("request_key")).toBe(draft.key);
    expect(init.body.get("project_id")).toBe("7");
    expect(init.body.get("description")).toBe("evidence");
    expect(init.body.get("contract_id")).toBe("500");
    expect(init.body.get("images").name).toBe("example.png");
  });
  it("refuses malformed responses and non-advancing cursors", async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(response({ cases: [sample("1"), sample("1")] }))
      .mockImplementation(async () =>
        response({ items: [], next_cursor: "5" }),
      );
    vi.stubGlobal("fetch", mock);
    await expect(submitActivity(draft, "csrf", ["1", "2"])).rejects.toThrow();
    await expect(loadPersonalCases(user, corp, project)).rejects.toThrow();
    expect(mock).toHaveBeenCalledTimes(3);
  });
  it("accepts supported nonempty images up to 2 MiB", () => {
    expect(validImage(image)).toBe(true);
    expect(validImage(new File([], "empty.png", { type: "image/png" }))).toBe(
      false,
    );
    expect(
      validImage(new File(["x"], "test.svg", { type: "image/svg+xml" })),
    ).toBe(false);
    expect(
      validImage(
        new File([new Uint8Array(2 * 1024 * 1024 + 1)], "test.png", {
          type: "image/png",
        }),
      ),
    ).toBe(false);
  });
});

it("counts an activity batch once per pilot, but counts unbatched cases separately", () => {
  const policy = { kind: project, config: { claim_limit: 2 } } as Policy;
  const first = sample("1");
  const duplicate = { ...first, id: "107" };
  expect(claimedActivity([first, duplicate], policy, "1")).toBeUndefined();
  const legacy = sample("1", "");
  expect(
    claimedActivity([legacy, { ...legacy, id: "108" }], policy, "1")?.id,
  ).toBe("1");
});

it("matches the saved role and source evidence for each non-activity command", () => {
  const own = sample("1");
  const params = new URLSearchParams({
    corp,
    pilot: "1",
    km: "71",
    contract: "505",
  });
  for (const kind of [
    "srp",
    "solo",
    "supercarrier",
    "titan",
    "growth",
  ] as const) {
    const project = kind === "growth" ? "growth_fitting_7" : kind;
    const form = { ...startDraft(user, kind, params), project };
    const row = {
      ...own,
      kind: project,
      detail: { ...own.detail, killmail_id: "71", contract_id: "505" },
    };
    expect(matchesApplication(row, form)).toBe(true);
    expect(matchesApplication({ ...row, account_id: "foreign" }, form)).toBe(
      false,
    );
    expect(
      matchesApplication(
        { ...row, detail: { ...row.detail, character_id: "2" } },
        form,
      ),
    ).toBe(false);
    if (kind === "growth") {
      expect(form.km).toBe("");
      expect(form.contract).toBe("");
    } else {
      expect(
        matchesApplication(
          {
            ...row,
            detail: { ...row.detail, killmail_id: "72", contract_id: "506" },
          },
          form,
        ),
      ).toBe(false);
    }
  }
});

it("recognizes the same screenshot prefixes as the Go multipart handler", async () => {
  const prefix = (...values: number[]) =>
    hasImageSignature(
      new File([new Uint8Array(values)], "QA.png", { type: "image/png" }),
    );
  await expect(prefix(0x89, 80, 78, 71, 13, 10, 26, 10)).resolves.toBe(true);
  await expect(prefix(0xff, 0xd8, 0xff)).resolves.toBe(true);
  await expect(
    hasImageSignature(new File(["RIFF1234WEBPVP8 "], "QA.webp")),
  ).resolves.toBe(true);
  await expect(
    hasImageSignature(new File(["RIFF1234WEBP"], "QA.webp")),
  ).resolves.toBe(false);
  await expect(hasImageSignature(image)).resolves.toBe(false);
});
