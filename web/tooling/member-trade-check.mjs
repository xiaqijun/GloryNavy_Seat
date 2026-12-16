import { readFile } from "node:fs/promises";

// The stage serves real contracts and settings. Replay only external data,
// including a recoverable outage before and after a valid quote.
const name = "23级监察官的个人财产";
const goods = name + "*\t3\n" + name + "*\t2";
const observed_at = "2026-12-16T05:00:00Z";
const amount = (n) => ({
  buy: (124400000 * n).toFixed(2),
  mid: (129150000 * n).toFixed(2),
  sell: (133900000 * n).toFixed(2),
});
const quote = {
  lines: [3, 2].map((n) => ({
    input: name + "*\t" + n,
    name,
    quantity: String(n),
    type_id: "1337",
    status: "ready",
    ...amount(n),
    observed_at,
  })),
  totals: amount(5),
  adjusted: amount(5),
  ratio_bps: 10000,
  complete: true,
};
const route = {
  id: 1,
  start: "Jita IV - Moon 4 - Caldari Navy Assembly Plant",
  end: "4-HWWF - WinterCo. Central Station",
  cost_per_m3: 250,
  collateral_percentage: 0,
  minimum_cost: 1000000,
  transport_volume: 375000,
  transport_type: "JF",
  paused: 0,
  expiration: 7,
  completion: 3,
};
const catalog = {
  build: 123,
  corporations: [
    { id: 1000130, zh: "姐妹会", en: "Sisters of EVE", faction_id: 500016 },
  ],
  factions: [{ id: 500016, zh: "姐妹会", en: "Servant Sisters of EVE" }],
};
const offers = {
  corporation_id: 1000130,
  sde_build: 123,
  observed_at,
  offers: [10, 11].map((id) => ({
    offer_id: id,
    type_id: id,
    quantity: 2,
    lp_cost: 100,
    ak_cost: 0,
    isk_cost: 50,
    required_items: [{ type_id: 99, quantity: 3 }],
  })),
  names: {
    10: { zh: "姐妹会核心扫描探针", en: "Sisters Core Scanner Probe" },
    11: { zh: "兑换物品 11", en: "Item 11" },
    99: { zh: "三钛合金", en: "Tritanium" },
  },
};
const prices = {
  observed_at,
  items: {
    10: { buy: 100, sell: 200 },
    11: { buy: 100, sell: 200 },
    99: { buy: 5, sell: 10 },
  },
};

export async function checkMemberTrade(open, check, expect) {
  for (const [w, h] of [
    [1920, 1080],
    [390, 844],
  ]) {
    const p = await open(w, h, "member");
    const main = p.locator("main").first();
    for (const [path, data] of Object.entries({
      "lp/catalog": catalog,
      "lp/offers": offers,
      "lp/prices": prices,
      "market/estimate": quote,
    })) {
      await p.route(new RegExp("/api/v1/" + path + "(\\?.*)?$"), (request) =>
        request.fulfill({ json: { data } }),
      );
    }
    let unavailable = true;
    await p.route("**/api/v1/courier/routes", (request) =>
      unavailable
        ? request.fulfill({
            status: 503,
            json: {
              error: {
                code: "courier_unavailable",
                message: "路线读取失败，请刷新后重试",
              },
            },
          })
        : request.fulfill({
            json: {
              data: {
                routes: [route],
                location_categories: {},
                fetched_at: observed_at,
              },
            },
          }),
    );
    const action = (n) => main.getByRole("button", { name: n, exact: true });

    await check(p, "contracts", "月矿补给");
    const search = main.locator("input").first();
    await search.fill("没有这份合同");
    await search.press("Enter");
    await expect(main).toContainText("没有匹配的合同");
    await expect(action("导出合同（CSV）")).toBeDisabled();
    await search.fill("9001");
    await search.press("Enter");
    await expect(main).toContainText("月矿补给");
    const download = p.waitForEvent("download", { timeout: 6500 });
    await action("导出合同（CSV）").click();
    const file = await download;
    const content = await readFile(await file.path(), "utf8");
    expect(content).toContain("9001");
    await main.locator("select").first().selectOption("203");
    await expect(main).toContainText("没有匹配的合同");
    await expect(search).toHaveValue("9001");
    await main.locator("select").first().selectOption("202");
    await action("查看合同 9001").click();
    await expect(action("返回合同列表")).toBeVisible();
    console.log("PASS search csv switch detail", w);
    await action("返回合同列表").click();
    await check(p, "appraisal", "100%");
    await main.locator("textarea").fill(goods);
    await action("估价").click();
    await expect(action("带入快递")).toBeEnabled();
    await action("带入快递").click();
    await expect(main).toContainText("路线读取失败");
    await expect(main.locator("textarea")).toHaveValue(
      goods.replaceAll("*", ""),
    );
    console.log("PASS appraisal transfer", w);
    unavailable = false;
    await action("重试").click();
    const origin = main.getByLabel("起点", { exact: true });
    await origin.click();
    await p.getByRole("option", { name: /Jita/ }).click();
    await action("手动填写").click();
    await expect(origin).toContainText("Jita");
    const size = main.getByLabel("货物体积 / m³", { exact: true });
    await size.fill("375001");
    await expect(main).toContainText("体积超出路线运量");
    await size.fill("100");
    await expect(main.getByLabel("报酬 / ISK", { exact: true })).toHaveValue(
      "1000000",
    );
    await size.fill("10000");
    await main.getByLabel("押金 / ISK", { exact: true }).fill("100000000");
    await expect(main.getByLabel("报酬 / ISK", { exact: true })).toHaveValue(
      "2500000",
    );
    await expect(
      main.getByLabel("合同押金 / ISK", { exact: true }),
    ).toHaveValue("100000000");
    await size.fill("375000");
    await expect(main.getByLabel("报酬 / ISK", { exact: true })).toHaveValue(
      "93750000",
    );
    await size.fill("10000");
    await expect(action("复制合同信息")).toBeEnabled();
    unavailable = true;
    await action("刷新").click();
    await expect(main).toContainText("路线读取失败");
    await expect(action("复制合同信息")).toHaveCount(0);
    await expect(size).toHaveValue("10000");
    console.log("PASS courier error, retry, cap, stale quote", w);
    await check(p, "lp", "姐妹会核心扫描探针");
    await expect(main).toContainText("兑换物品 11");
    await main.getByPlaceholder("搜索兑换物品").fill("姐妹会核心扫描探针");
    await expect(main).not.toContainText("兑换物品 11");
    await expect(main).toContainText("姐妹会核心扫描探针");
    const tax = main.getByLabel("税费 / %", { exact: true });
    await tax.fill("101");
    await expect(main).toContainText("税费须为");
    await tax.fill("0");
    await expect(main).toContainText("320 ISK");
    console.log("PASS LP filters and tax", w);

    await p.close();
  }
}
