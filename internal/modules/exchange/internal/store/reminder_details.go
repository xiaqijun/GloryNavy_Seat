package store

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5/pgxpool"
	"glorynavy.local/seat/internal/platform/remindermessage"
	"strconv"
	"time"
)

type reminderDetail struct {
	Receipt                             *remindermessage.DeliveryReceipt
	Ref, State, Name, Recipient, Reason string
	Amount                              int64
	Units                               int32
	Time                                time.Time
}

// ReminderDetails accepts only references authorized by this module's service.
// The host rechecks live source eligibility after reading these projections.
func ReminderDetails(ctx context.Context, db *pgxpool.Pool, account, kind string, keys []string) ([]remindermessage.Item, error) {
	if len(keys) == 0 {
		return []remindermessage.Item{}, nil
	}
	var query string
	switch kind {
	case "exchange_result":
		query = `SELECT r.id::text||':'||r.state key,jsonb_build_object(
 'ref',r.settlement_reference,'state',r.state,'name',r.reward_name,'units',r.units,'recipient',r.recipient_name,
 'receipt',CASE WHEN r.state='fulfilled' THEN
   CASE WHEN d.status='fulfilled' AND jsonb_array_length(CASE WHEN jsonb_typeof(d.evidence)='array' THEN d.evidence ELSE '[]'::jsonb END)=1
   THEN jsonb_build_object('id',d.evidence#>>'{0,id}', 'assignee',d.evidence#>>'{0,assignee_id}',
                           'acceptor',d.evidence#>>'{0,acceptor_id}', 'status',d.evidence#>>'{0,status}')
   ELSE '{}'::jsonb END END,
 'amount',r.coins_minor,'reason',r.note,'time',r.decided_at) data
 FROM exchange_redemptions r LEFT JOIN exchange_deliveries d ON d.order_id=r.id
 WHERE r.account_id=$2::uuid`
	case "coin_change":
		query = `SELECT id::text key,jsonb_build_object('ref',reference,'state',kind,'amount',delta,'reason',reason,'time',created_at) data FROM exchange_coin_ledger WHERE account_id=$2::uuid`
	default:
		return nil, errors.New("unsupported reminder detail")
	}
	rows, err := db.Query(ctx, "SELECT key, data FROM ("+query+") x WHERE key=ANY($1::text[]) ORDER BY key", keys, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []remindermessage.Item{}
	for rows.Next() {
		var key string
		var data []byte
		var r reminderDetail
		if err = rows.Scan(&key, &data); err != nil {
			return nil, err
		}
		if err = json.Unmarshal(data, &r); err != nil {
			return nil, err
		}
		item := reminderDetailMessage(kind, key, r)
		out = append(out, item)
	}
	return out, rows.Err()
}
func reminderDetailMessage(kind, key string, r reminderDetail) remindermessage.Item {

	if kind == "coin_change" {
		return remindermessage.Item{Key: key, Title: "果壳币变动", Fields: []remindermessage.Field{remindermessage.Text("变动", remindermessage.Signed(r.Amount, "果壳币")), remindermessage.Text("原因", r.Reason), remindermessage.Text("发生时间", remindermessage.Date(r.Time))}, Action: "请查看果壳币流水。"}
	}
	if r.Units > 1 {
		r.Name += " × " + strconv.FormatInt(int64(r.Units), 10) + " 份"
	}
	state := remindermessage.Label(r.State, map[string]string{"fulfilled": "已完成", "cancelled": "已取消"})
	amountLabel := "兑换花费"
	action := "请查看兑换与交付记录。"
	if r.State == "cancelled" {
		amountLabel = "退回果壳币"
		action = "订单已取消，请查看退款流水。"
	}
	return remindermessage.Item{Key: key, Title: "兑换" + state, Fields: []remindermessage.Field{remindermessage.Text("单号", r.Ref), remindermessage.Text("奖励", r.Name), r.Receipt.Recipient(r.Recipient), remindermessage.Text(amountLabel, remindermessage.Money(r.Amount, "果壳币")), remindermessage.Text("处理意见", r.Reason), remindermessage.Text("处理时间", remindermessage.Date(r.Time))}, Action: action}

}
