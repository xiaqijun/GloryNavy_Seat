package reminder

import (
	"fmt"
	"html"
	"strings"

	"glorynavy.local/seat/internal/platform/remindermessage"
)

// Use a fluid table and inline styles so the layout also works without images,
// media queries or a client stylesheet. The inbox subject stays unchanged.
func writeEmailHeader(b *strings.Builder, title string, count int) {
	b.WriteString(`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;background:#f3f4f6;color:#1e2025;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI','Microsoft YaHei',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="max-width:600px;table-layout:fixed;border-radius:12px;text-align:left;word-wrap:break-word;overflow-wrap:anywhere">
<tr><td bgcolor="#24262b" style="padding:16px 20px;color:#ffffff;border-radius:12px 12px 0 0">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td style="font-size:13px;color:#ebc37e;font-weight:600">荣耀海军 SEAT</td>`)
	if count > 0 {
		fmt.Fprintf(b, `<td align="right" style="font-size:13px;color:#e3e5ea">共 %d 项</td>`, count)
	}
	b.WriteString(`</tr></table>`)
	fmt.Fprintf(b, `<h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;color:#ffffff">%s</h1></td></tr>`, mailText(title, 40))
}

const emailEnd = `</table></td></tr></table></body></html>`

func renderCodeEmail(code string) string {
	var b strings.Builder
	writeEmailHeader(&b, "邮箱验证码", 0)
	fmt.Fprintf(&b, `<tr><td align="center" style="padding:24px 12px">
<p style="margin:0;font:bold 30px/1.4 Consolas,monospace;letter-spacing:3px;color:#1e2025">%s</p>
<p style="margin:10px 0 0;color:#565c65;font-size:14px">10 分钟内有效，请勿转发。</p></td></tr>`, html.EscapeString(code))
	b.WriteString(emailEnd)
	return b.String()
}

// Attendance supplies a frozen plain-text announcement escaped with <br> line
// breaks. Keep those breaks and its original time zone, never arbitrary markup.
func renderFleetEmail(snapshot string) string {
	var b strings.Builder
	writeEmailHeader(&b, "舰队公告", 0)
	b.WriteString(`<tr><td style="padding:18px 20px;line-height:1.8">`)
	for i, line := range strings.Split(snapshot, "<br>") {
		text := html.EscapeString(html.UnescapeString(line))
		if i == 0 {
			fmt.Fprintf(&b, `<h2 style="margin:0 0 8px;font-size:17px">%s</h2>`, text)
			continue
		}
		if i > 1 {
			b.WriteString("<br>")
		}
		b.WriteString(text)
	}
	b.WriteString("</td></tr>")
	b.WriteString(emailEnd)
	return b.String()
}

func renderEmailMessage(title, link string, items []remindermessage.Item) (string, error) {
	if len(items) == 0 || len(items) > mailBatchSize {
		return "", ErrEvents
	}

	var body strings.Builder
	writeEmailHeader(&body, title, len(items))
	common := commonMailAction(items)
	for i, item := range items {
		if len(item.Fields) > 12 {
			return "", ErrEvents
		}
		body.WriteString(`<tr><td style="padding:16px 18px;border-bottom:1px solid #e4e6eb">`)
		if len(items) > 1 || item.Title != title {
			body.WriteString(`<h2 style="margin:0 0 8px;font-size:17px;line-height:1.4;color:#1e2025">`)
			if len(items) > 1 {
				fmt.Fprintf(&body, `<span style="font-size:14px;color:#835512">%02d</span> &nbsp;`, i+1)
			}
			body.WriteString(mailText(item.Title, 100))
			body.WriteString("</h2>")
		}
		for _, row := range mailRows(item.Fields) {
			// Keep the object and its amount together, even on a phone. Two
			// long values (e.g. instalment and due date) may flow onto two lines.
			sideBySide := false
			if row.style == mailHighlight && len(row.fields) == 2 {
				switch row.fields[0].Label {
				case "事项", "项目", "奖励", "借款人", "当前状态", "交付角色":
					sideBySide = true
				}
			}
			body.WriteString(`<div style="font-size:0;line-height:0;text-align:left;display:flex;flex-wrap:wrap">`)
			for j, f := range row.fields {
				width := ""
				if len(row.fields) == 2 {
					width = "display:inline-block;vertical-align:top;width:100%;max-width:282px;flex:1 1 245px;min-width:0;"
					if sideBySide {
						width = "display:inline-block;vertical-align:top;width:43%;"
						if j == 1 {
							width = "display:inline-block;vertical-align:top;width:57%;text-align:right;"
						}
					}
				} else {
					width = "width:100%;"
				}
				label, value := mailText(f.Label, 24), mailText(f.Value, 100)
				switch row.style {
				case mailHighlight:
					fmt.Fprintf(&body, `<div style="%s"><div style="padding:1px 0 7px;line-height:1.4"><span style="font-size:13px;color:#565c65">%s</span><br><strong style="font-size:15px;font-variant-numeric:tabular-nums;color:#1e2025">%s</strong></div></div>`, width, label, value)
				case mailNote:
					fmt.Fprintf(&body, `<div style="padding:5px 0;font-size:14px;line-height:1.5"><span style="color:#565c65">%s　</span>%s</div>`, label, value)
				default:
					style := "font-size:14px;color:#1e2025;"
					if row.style == mailReference {
						style = "font-size:13px;color:#565c65;"
					}
					fmt.Fprintf(&body, `<div style="%s%sline-height:1.5"><div style="display:table;table-layout:fixed;width:100%%;padding:2px 0"><span style="display:table-cell;width:68px;color:#565c65">%s</span><span style="display:table-cell;font-variant-numeric:tabular-nums">%s</span></div></div>`, width, style, label, value)
				}
			}
			body.WriteString("</div>")
		}
		if common == "" && strings.TrimSpace(item.Action) != "" {
			fmt.Fprintf(&body, `<p style="margin:10px 0 0;font-size:14px;color:#835512">%s</p>`, mailText(item.Action, 160))
		}
		body.WriteString("</td></tr>")
	}
	body.WriteString(`<tr><td style="padding:16px 18px 20px">`)
	if common != "" {
		fmt.Fprintf(&body, `<p style="margin:0 0 12px;font-size:14px;color:#565c65">%s</p>`, mailText(common, 160))
	}
	fmt.Fprintf(&body, `<a href="%s" style="display:inline-block;background:#353639;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:15px;line-height:44px;padding:0 24px">查看详情</a></td></tr>`, html.EscapeString(link))
	body.WriteString(emailEnd)
	return body.String(), nil
}
