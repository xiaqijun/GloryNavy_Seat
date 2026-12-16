export async function checkMemberOrganization(open, check, expect) {
  for (const [width, height] of [
    [1920, 1080],
    [390, 844],
  ]) {
    const p = await open(width, height, "admin");
    const main = p.locator("main").first();
    const action = (name) => main.getByRole("button", { name, exact: true });
    const link = (name) => main.getByRole("link", { name, exact: true });
    const viewer = main.getByRole("combobox", { name: "查看角色" });
    await check(p, "members", "Nova Lin");
    await main.getByRole("textbox", { name: "搜索成员" }).fill("203");
    await action("搜索成员").click();
    await expect(main).toContainText("本页 1 人");
    await action("查看 Nova Lin").click();
    await action("Nova Alt").click();
    await expect(action("Nova Alt")).toHaveAttribute("aria-pressed", "true");
    const skills = await link("技能管理").getAttribute("href");
    const fits = await link("舰船配置").getAttribute("href");
    expect(skills).toContain("character=203");
    expect(fits).toContain("character=203");
    await link("技能管理").click();
    await expect(viewer).toHaveValue("203");
    await expect(main).toContainText("生效受限");
    await action("军团要求").click();
    await expect(main).toContainText("编队基础");
    await expect(action("新建要求")).toHaveCount(0);
    await expect(action("编辑技能要求")).toHaveCount(0);
    await link("成员资料").click();
    await expect(action("Nova Alt")).toHaveAttribute("aria-pressed", "true");
    await link("舰船配置").click();
    await expect(viewer).toHaveValue("203");
    await expect(main).toContainText("个人方案 203");
    await expect(action("导入配置")).toHaveCount(0);
    await viewer.selectOption("202");
    await expect(main).toContainText("个人方案 202");
    await link("返回成员资料").click();
    await expect(
      main
        .getByRole("group", { name: "成员角色" })
        .getByRole("button", { name: /Nova Lin/ }),
    ).toHaveAttribute("aria-pressed", "true");
    for (const url of [skills, fits]) {
      await p.goto(
        new URL(url, p.url()).href.replace("character=203", "character=999"),
      );
      await expect(main).toContainText("该角色已不可用");
      await expect(main).not.toContainText("个人方案 202");
      await expect(main).not.toContainText("暂无配置方案");
      await action("重置筛选").click();
      await expect(viewer).toHaveValue(/20[23]/);
    }
    console.log("PASS member and character navigation", width);
    await check(p, "members", "Nova Lin");
    await action("清理规则").click();
    const dialog = p.getByRole("dialog");
    await dialog.getByRole("button", { name: "预览清理" }).click();
    await expect(dialog).toContainText("预计清理 0");
    await p.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await check(p, "structures", "北辰");
    await expect(main.locator("article")).toHaveCount(28);
    await main.getByRole("button", { name: /只看告警/ }).click();
    await expect(main.locator("article")).toHaveCount(1);
    await expect(main).toContainText("24 小时内");
    await main.getByLabel("搜索建筑、星系或类型").fill("无匹配建筑");
    await expect(main).toContainText("暂无符合条件的记录");
    await action("重置筛选").click();
    await expect(main.locator("article")).toHaveCount(28);
    await check(p, "structures?corporation_id=999", "当前筛选已不可用");
    await action("重置筛选").click();
    await expect(main.locator("article")).toHaveCount(28);
    if (width === 1920) {
      // Reopen the same authorized links in the original router as well.
      for (const path of [skills, fits]) {
        const url = new URL(path, p.url());
        await p.goto(url.origin + url.hash.slice(1));
        await expect(viewer).toHaveValue("203");
        if (path === skills) {
          await action("军团要求").click();
          await expect(main).toContainText("编队基础");
          await expect(action("新建要求")).toHaveCount(0);
        } else {
          await expect(main).toContainText("个人方案 203");
          await expect(action("导入配置")).toHaveCount(0);
        }
      }
    }
    console.log("PASS cleanup and structures", width);
    await p.close();
  }

  const admin = await open(1920, 1080, "admin");
  // The demo CSP blocks remote images. The icon must settle on a placeholder
  // so a failed render cannot keep interrupting navigation.
  const frame = admin.locator("main").first();
  const act = (name) => frame.getByRole("button", { name, exact: true });
  const modal = admin.getByRole("dialog");
  const confirm = (name) => modal.getByRole("button", { name, exact: true });
  await check(admin, "fittings", "巡航演示 01");
  await expect(frame.locator(".library-ship-image img")).toHaveCount(0);
  await expect(frame.locator(".library-ship-image svg")).toBeVisible();

  await act("保存到个人配置").click();
  await expect(confirm("保存到游戏")).toBeDisabled();
  await admin.keyboard.press("Escape");
  await expect(modal).toHaveCount(0);
  await act("导入配置").click();
  await modal
    .getByLabel("装配方案")
    .fill("[Rifter, 测试装配]\nDamage Control II");
  await confirm("导入军团库").click();
  await expect(modal).toHaveCount(0);
  await frame.getByRole("button", { name: /测试装配/ }).click();
  await act("替换配置").click();
  await modal
    .getByLabel("装配方案")
    .fill("[Rifter, 测试装配二]\nDamage Control II");
  await confirm("保存替换").click();
  await expect(modal).toHaveCount(0);
  await frame.getByRole("button", { name: /测试装配二/ }).click();
  await act("创建技能方案").click();
  await expect(modal.getByLabel("方案名称")).toHaveValue("测试装配二");
  await confirm("保存要求").click();
  await expect(modal).toHaveCount(0);
  await frame.getByRole("link", { name: "查看技能方案" }).click();
  await expect(frame).toContainText("达标检查");
  await expect(
    frame.getByRole("combobox", { name: "技能要求方案" }),
  ).toContainText("测试装配二");
  await frame.getByRole("combobox", { name: "检查范围" }).click();
  await admin.getByRole("option", { name: "军团成员" }).click();
  await expect(frame).toContainText("Nova Alt");
  await admin.close();
  console.log("PASS import, replace, skill plan, corporation check");
  const member = await open(390, 844, "member");
  const content = member.locator("main").first();
  await check(member, "members", "当前身份无权查看该页面");
  await check(member, "fittings", "巡航演示 01");
  await expect(content.getByRole("button", { name: "导入配置" })).toHaveCount(
    0,
  );
  await content.getByRole("button", { name: /巡航演示 01/ }).click();
  await expect(content.getByRole("button", { name: "复制 EFT" })).toBeVisible();
  await expect(content.getByRole("button", { name: "替换配置" })).toHaveCount(
    0,
  );
  await content.getByRole("button", { name: "返回方案列表" }).click();
  await check(member, "skills?character=203", "生效受限");
  await content.getByLabel("搜索技能").fill("Gunnery");
  await expect(content).toContainText("生效受限");
  await content.getByRole("button", { name: "训练队列", exact: true }).click();
  await expect(content).toContainText("训练中");
  await content.getByRole("button", { name: "军团要求", exact: true }).click();
  await expect(
    content.getByRole("combobox", { name: "技能要求方案" }),
  ).toContainText("测试装配二");
  await expect(content.getByRole("button", { name: "新建要求" })).toHaveCount(
    0,
  );
  await member.close();
  console.log("PASS member access, loadout and training");
}
