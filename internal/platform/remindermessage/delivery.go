package remindermessage

import "strconv"

// DeliveryReceipt contains only the frozen fields needed to name a recipient.
// A nil receipt is a non-delivery event, an empty one is unverifiable evidence.
type DeliveryReceipt struct {
	ID, Assignee, Acceptor, Status string
}

func (r *DeliveryReceipt) Recipient(requested string) Field {
	const label = "领取角色"
	if r == nil {
		return Text(label, requested)
	}
	parseID := func(raw string) int64 {
		n, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || n <= 0 || strconv.FormatInt(n, 10) != raw {
			return 0
		}
		return n
	}
	id := parseID(r.Assignee)
	if r.Status != "finished" || parseID(r.ID) == 0 || id == 0 || r.Assignee != r.Acceptor {
		return Text(label, "")
	}
	return Character(label, id)
}
