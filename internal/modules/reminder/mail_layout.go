package reminder

import (
	"strings"

	"glorynavy.local/seat/internal/platform/remindermessage"
)

type mailRowStyle int

const (
	mailDetail mailRowStyle = iota
	mailHighlight
	mailNote
	mailReference
)

type mailRow struct {
	style  mailRowStyle
	fields []remindermessage.Field
}

// The source has already resolved labels, amounts, recipients and dates.
// Only group fields for reading. Never recalculate or coalesce equal values.
func mailRows(fields []remindermessage.Field) []mailRow {
	rows := make([]mailRow, 0, len(fields))
	used := make([]bool, len(fields))
	find := func(label string) int {
		for i, f := range fields {
			if !used[i] && f.Label == label && strings.TrimSpace(f.Value) != "" {
				return i
			}
		}
		return -1
	}
	has := func(label string) bool { return find(label) >= 0 }
	add := func(style mailRowStyle, labels ...string) {
		var values []remindermessage.Field
		for _, label := range labels {
			if i := find(label); i >= 0 {
				values = append(values, fields[i])
				used[i] = true
			}
		}
		for len(values) > 0 {
			n := min(2, len(values))
			rows = append(rows, mailRow{style: style, fields: values[:n]})
			values = values[n:]
		}
	}
	// Labels come from the business projections, never from the free-form title.
	switch {
	case has("申请人") || has("事项"):
		add(mailHighlight, "事项", "金额", "果壳币")
		add(mailDetail, "申请人", "领取角色")
	case has("项目"):
		add(mailHighlight, "项目", "核准金额", "果壳币", "奖励 ISK")
	case has("奖励"):
		add(mailHighlight, "奖励", "兑换花费", "退回果壳币")
	case has("本期剩余应还"):
		add(mailHighlight, "本期剩余应还", "到期时间")
		add(mailDetail, "剩余本金", "剩余利息")
		add(mailDetail, "资金池", "期数")
	case has("本息合计"):
		add(mailHighlight, "本息合计", "首期还款日")
		add(mailDetail, "本金", "资金池")
	case has("担保金额") || has("贷款本金"):
		add(mailHighlight, "借款人", "担保金额", "贷款本金")
		add(mailDetail, "收款角色", "资金池")
	case has("抵押交付编号"):
		add(mailHighlight, "交付角色", "接收角色")
		add(mailDetail, "抵押交付编号", "物品种类")
	case has("到账金额"):
		add(mailHighlight, "到账金额", "到账时间")
		add(mailDetail, "出借角色", "资金池")
	case has("合同 ID"):
		if i := find("类型"); i >= 0 && fields[i].Value == "快递" {
			add(mailHighlight, "报酬", "到期时间")
		} else {
			add(mailHighlight, "价格", "到期时间")
		}
		add(mailDetail, "标题", "类型")
		add(mailDetail, "价格", "报酬", "抵押金")
		add(mailDetail, "合同 ID", "领取角色")
	case has("还差 PAP"):
		add(mailHighlight, "还差 PAP", "截止时间")
		add(mailDetail, "当前 PAP", "目标 PAP")
	case has("变动"):
		add(mailHighlight, "变动", "活动")
	case has("当前状态"):
		add(mailHighlight, "当前状态", "本次变更")
		add(mailDetail, "回复人", "提交人")
	case has("建筑"):
		add(mailHighlight, "建筑", "预计耗尽时间", "拆除时间")
		add(mailDetail, "星系", "军团")
	case has("同步项目"):
		add(mailHighlight, "角色", "同步项目")
		add(mailDetail, "连续失败次数", "上次成功")
	case has("密钥名称"):
		add(mailHighlight, "密钥名称", "异常开始时间")
	case has("角色"):
		add(mailHighlight, "角色")
	}
	// Keep supplemental notes full-width and identifiers beside their timestamps.
	// Unknown and repeated fields keep their source order within the section.
	var refs []string
	for i, f := range fields {
		if used[i] || strings.TrimSpace(f.Value) == "" {
			continue
		}
		switch f.Label {
		case "单号", "贷款编号", "建筑 ID", "出借记录", "合同 ID", "申请时间", "处理时间", "更新时间", "回复时间", "提交时间", "数据时间", "发生时间":
			refs = append(refs, f.Label)
		case "处理意见", "实物奖励", "内容", "回复", "备注", "原因", "状态":
			add(mailNote, f.Label)
		default:
			add(mailDetail, f.Label)
		}
	}
	add(mailReference, refs...)
	return rows
}
