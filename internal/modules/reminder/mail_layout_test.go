package reminder

import (
	"html"
	"strings"
	"testing"
	"unicode/utf8"

	"glorynavy.local/seat/internal/platform/remindermessage"
)

func TestMailLayoutSingleAndBatchedActions(t *testing.T) {
	const link = "https://example.com/loans?a=1&b=2"
	const title = "贷款即将到期"
	const action = "请核对本期还款计划。"
	item := remindermessage.Item{
		Title: title, Action: action,
		Fields: []remindermessage.Field{
			remindermessage.Text("贷款编号", "LN-20261201-000001"),
			remindermessage.Text("本期剩余应还", "1,020,000,000.00 ISK"),
			remindermessage.Text("到期时间", "2026-12-26 00:00 UTC"),
			remindermessage.Text("未填", "   "),
		},
	}
	for _, channel := range []string{"EVE", "SMTP"} {
		t.Run(channel, func(t *testing.T) {
			render := renderMessage
			if channel == "SMTP" {
				render = renderEmailMessage
			}
			send := func(items ...remindermessage.Item) string {
				t.Helper()
				body, err := render(title, link, items)
				if err != nil {
					t.Fatal(err)
				}
				if strings.Count(body, "<a ") != 1 || !strings.Contains(body, html.EscapeString(link)) ||
					strings.Contains(body, "未填") || !strings.Contains(body, "1,020,000,000.00 ISK") ||
					!strings.Contains(body, "2026-12-26 00:00 UTC") {
					t.Fatal("unexpected fields or link")
				}
				return body
			}
			one := send(item)
			if strings.Count(one, title) != 1 || strings.Count(one, action) != 1 || strings.Contains(one, "1. "+title) {
				t.Fatal("single item should not repeat its heading")
			}

			next := remindermessage.Item{Title: "第二笔 <备注>", Action: action, Fields: []remindermessage.Field{remindermessage.Text("贷款编号", "LN-20261201-000002")}}
			batch := send(item, next)
			if strings.Count(batch, action) != 1 || !strings.Contains(batch, "第二笔 &lt;备注&gt;") ||
				!strings.Contains(batch, "LN-20261201-000002") || strings.Index(batch, action) < strings.Index(batch, "LN-20261201-000002") {
				t.Fatal("common action must follow both items")
			}
			for _, other := range []string{"", "请联系经办人。"} {
				next.Action = other
				body := send(item, next)
				if strings.Count(body, action) != 1 || strings.Index(body, action) > strings.Index(body, "第二笔") ||
					(other != "" && strings.Index(body, other) < strings.Index(body, "第二笔")) {
					t.Fatal("each action must remain with its item")
				}
			}
			for _, invalid := range [][]remindermessage.Item{nil, make([]remindermessage.Item, mailBatchSize+1), {{Title: title, Fields: make([]remindermessage.Field, 13)}}} {
				if body, err := render(title, link, invalid); err != ErrEvents || body != "" {
					t.Fatal("invalid batch rendered")
				}
			}
		})
	}
}

func TestMailLayoutKeepsFullBatchWithinLimits(t *testing.T) {
	items := make([]remindermessage.Item, mailBatchSize)
	for i := range items {
		items[i].Title = strings.Repeat("题", 100)
		items[i].Action = strings.Repeat("文", 158) + string(rune('A'+i))
		for j := 0; j < 12; j++ {
			items[i].Fields = append(items[i].Fields, remindermessage.Text(strings.Repeat("列", 24), strings.Repeat("值", 100)))
		}
	}
	const link = "https://example.com/approvals"
	eve, err := renderMessage("待审批提醒", link, items)
	if err != nil || utf8.RuneCountInString(eve) > 9500 || strings.Count(eve, "值…") != 60 {
		t.Fatalf("full EVE mail: %d characters, %v", utf8.RuneCountInString(eve), err)
	}
	email, err := renderEmailMessage("待审批提醒", link, items)
	if err != nil || len(email) > 90000 || strings.Count(email, "值…") != 60 {
		t.Fatalf("full HTML mail: %d bytes, %v", len(email), err)
	}
}

func TestCodeAndFleetEmailLayout(t *testing.T) {
	code := renderCodeEmail("00124567")
	if strings.Count(code, "00124567") != 1 || !strings.Contains(code, "10 分钟") || strings.Contains(code, "<a ") {
		t.Fatal("verification code must be contiguous, with expiry and no link")
	}
	fleet := renderFleetEmail("标题 &amp; 训练<br>时间：20:00（北京时间）<br>&lt;标签&gt;<br><a href='bad'>测试</a>")
	for _, value := range []string{"标题 &amp; 训练", "时间：20:00（北京时间）", "&lt;标签&gt;", "测试"} {
		if strings.Count(fleet, value) != 1 {
			t.Fatal("fleet snapshot missing or double escaped", value)
		}
	}
	if strings.Contains(fleet, "<a ") || strings.Contains(fleet, "<标签>") {
		t.Fatal("fleet body must not inject markup")
	}
}

func TestMailBusinessDataPriority(t *testing.T) {
	text := remindermessage.Text
	for _, tc := range []struct {
		name   string
		fields []remindermessage.Field
		order  []string
	}{
		{"审批", []remindermessage.Field{text("单号", "WF-12"), text("申请人", "Alpha"), text("事项", "巡逻补损"), text("领取角色", "Bravo"), text("申请时间", "2026-12-21 11:35 UTC"), text("金额", "85,000.15 ISK")}, []string{"巡逻补损", "85,000.15 ISK", "Alpha", "Bravo", "WF-12", "2026-12-21 11:35 UTC"}},
		{"贷款", []remindermessage.Field{text("贷款编号", "LN-13"), text("剩余本金", "302.00 ISK"), text("剩余利息", "65.01 ISK"), text("本期剩余应还", "367.01 ISK"), text("到期时间", "2026-12-24 11:30 UTC")}, []string{"367.01 ISK", "2026-12-24 11:30 UTC", "302.00 ISK", "65.01 ISK", "LN-13"}},
		{"快递", []remindermessage.Field{text("合同 ID", "942002"), text("类型", "快递"), text("价格", "0.00 ISK"), text("报酬", "120.45 ISK"), text("抵押金", "5,500.90 ISK")}, []string{"120.45 ISK", "0.00 ISK", "5,500.90 ISK", "942002"}},
		{"物品交换", []remindermessage.Field{text("合同 ID", "942003"), text("类型", "物品交换"), text("报酬", "0.00 ISK"), text("价格", "176.25 ISK")}, []string{"176.25 ISK", "0.00 ISK", "942003"}},
		{"建筑", []remindermessage.Field{text("建筑", "测试中心"), text("数据时间", "2026-12-22 01:00 UTC"), text("预计耗尽时间", "2026-12-23 02:00 UTC")}, []string{"测试中心", "2026-12-23 02:00 UTC", "2026-12-22 01:00 UTC"}},
		{"福利", []remindermessage.Field{text("项目", "新人补助"), text("果壳币", "5.00 果壳币"), text("奖励 ISK", "12.34 ISK"), text("果壳币", "6.00 果壳币"), text("附加字段", "A & B")}, []string{"新人补助", "5.00 果壳币", "12.34 ISK", "6.00 果壳币", "A &amp; B"}},
		{"反馈", []remindermessage.Field{text("当前状态", "已完成"), text("回复", "已处理 <详情>"), text("回复时间", "2026-12-26 01:00 UTC"), text("本次变更", "已采纳")}, []string{"已完成", "已采纳", "已处理 &lt;详情&gt;", "2026-12-26 01:00 UTC"}},
	} {
		t.Run(tc.name, func(t *testing.T) {
			for _, channel := range []string{"SMTP", "EVE"} {
				render := renderEmailMessage
				if channel == "EVE" {
					render = renderMessage
				}
				body, err := render("测试", "https://example.com", []remindermessage.Item{{Title: "记录", Fields: tc.fields}})
				if err != nil {
					t.Fatal(err)
				}
				offset := 0
				for _, want := range tc.order {
					p := strings.Index(body[offset:], want)
					if p < 0 || strings.Count(body, want) != 1 {
						t.Fatalf("%s value missing, repeated or out of order: %q", channel, want)
					}
					offset += p + len(want)
				}
			}
		})
	}
}
