import { useId, useState } from "react";
import { FormChoice } from "@/components/ui/form-choice";
import { FormInput, FormTextArea } from "@/components/ui/form-fields";
import { getLocale } from "@/lib/i18n";
import { Button, Modal, Select } from "@/member-next/ui";
import { RepaymentFields } from "@/modules/loan/repayment";
import {
  initialRepayment,
  repaymentInput,
} from "@/modules/loan/repayment-model";
import { t } from "./copy";
import {
  kinds,
  pilots,
  phase,
  type Draft,
  type Kind,
  type Ticket,
} from "./model";
import {
  cashLimit,
  validCash,
  conflict,
  training,
  rewards,
  quote,
  type RequestData,
} from "./rules";
import { CashInput } from "./cash-input";
import "./compose.css";

export type FormDraft = {
  person: string;
  crew: string[];
  proof: string[];
  selection: string;
  note: string;
  proofText?: string;
  cash: string;
  copies: string;
  terms: typeof initialRepayment;
  source: string;
};
const requiredMark = (
  <span className="ac-required" aria-hidden="true">
    *
  </span>
);
type Props = {
  rows: Ticket[];
  original?: FormDraft;
  showExisting: (row: Ticket) => void;
  canFund: boolean;
  kind: Kind;
  onBack: (draft: FormDraft) => void;
  onClose: () => void;
  onSubmit: (rows: Draft[]) => void;
};

const credit = 800_000_000;
const isk = (n: number) => n.toLocaleString(getLocale()) + " ISK";

function samples(kind: Kind) {
  switch (kind) {
    case "srp":
      return [
        {
          pilot: pilots[0],
          item: t("缪宁级", "Muninn"),
          ref: "KM #139267143",
          place: "4-HWWF",
          amount: 135_000_000,
        },
        {
          pilot: pilots[1],
          item: t("曲剑级", "Scimitar"),
          ref: "KM #139267179",
          place: "Oijanen",
          amount: 112_000_000,
        },
      ];
    case "solo":
      return [
        {
          pilot: pilots[1],
          item: t("狞獾级", "Caracal"),
          ref: "KM #139267203",
          place: "J-GAMP",
          amount: 18_400_000,
        },
        {
          pilot: pilots[2],
          item: t("流浪级", "Vagabond"),
          ref: "KM #139267218",
          place: "H-PA29",
          amount: 96_000_000,
        },
      ];
    case "supercarrier":
      return [
        {
          pilot: pilots[1],
          item: t("万古级", "Aeon"),
          ref: "#235974272",
          price: 45_000_000_000,
          amount: 5_000_000_000,
        },
        {
          pilot: pilots[0],
          item: t("夜神级", "Nyx"),
          ref: "#235974275",
          price: 48_000_000_000,
          amount: 5_000_000_000,
        },
      ];
    case "titan":
      return [
        {
          pilot: pilots[0],
          item: t("神使级", "Avatar"),
          ref: "#235974301",
          price: 144_000_000_000,
          amount: 10_000_000_000,
        },
        {
          pilot: pilots[2],
          item: t("俄洛巴斯级", "Erebus"),
          ref: "#235974322",
          price: 149_000_000_000,
          amount: 10_000_000_000,
        },
      ];
    default:
      return [];
  }
}

function ChoiceList({
  label,
  options,
  selected,
  change,
}: {
  label: string;
  options: string[];
  selected: string[];
  change: (next: string[]) => void;
}) {
  return (
    <fieldset className="ac-compose-choices">
      <legend>
        {label}
        {requiredMark}
      </legend>
      <div>
        {options.map((text) => (
          <FormChoice
            key={text}
            type="checkbox"
            checked={selected.includes(text)}
            onChange={(checked) =>
              change(
                checked
                  ? [...selected, text]
                  : selected.filter((s) => s !== text),
              )
            }
          >
            {text}
          </FormChoice>
        ))}
      </div>
      {!selected.length && (
        <small role="alert">
          {t("请至少选择一项", "Select at least one option")}
        </small>
      )}
    </fieldset>
  );
}

export function Compose({
  kind,
  onBack,
  onClose,
  onSubmit,
  canFund,
  rows,
  showExisting,
  original,
}: Props) {
  const id = useId();
  const attachments = ["fleet-01.png", "fleet-02.jpg", "fleet-03.webp"];
  const [person, setPerson] = useState<string>(original?.person ?? pilots[0]);
  const [crew, setCrew] = useState<string[]>(original?.crew ?? [pilots[0]]);
  const [proof, setProof] = useState(original?.proof ?? [attachments[0]]);
  const [selection, setSelection] = useState(original?.selection ?? "0");
  const [note, setNote] = useState(original?.note ?? "");
  const [proofText, setProofText] = useState<string | undefined>(
    original?.proofText,
  );
  const [attempted, attempt] = useState(false);
  const loss = kind === "srp" || kind === "solo";
  const [cash, setCash] = useState(
    original?.cash ?? (kind === "loan" ? "1000000000" : "500000000"),
  );
  const [copies, setCopies] = useState(original?.copies ?? "1");
  const [terms, setTerms] = useState(original?.terms ?? initialRepayment);
  const [source, setSource] = useState(
    canFund ? (original?.source ?? "personal") : "personal",
  );
  const options = samples(kind);
  const match = options[Number(selection)];
  const loan = kind === "loan",
    lending = kind === "contribution";
  const redeem = kind === "exchange",
    activity = kind === "activity";
  const money = loan || lending;
  const number = Number(money ? cash : copies);
  const valid = money
    ? validCash(cash)
    : Number.isSafeInteger(number) &&
      number > 0 &&
      /^[0-9]+$/.test(money ? cash : copies);
  const gap = loan && valid ? Math.max(0, number - credit) : 0;
  const index = Number(selection);
  const projects =
    kind === "growth"
      ? training.map((v) => v.name)
      : activity
        ? [t("周末集结", "Weekend fleet"), t("新人训练舰队", "Training fleet")]
        : rewards.map((v) => v.name);
  const reward = rewards[index];
  const { balance, limit, stock } = quote(rows, reward);
  const facts: [string, string][] = [];
  const summary: [string, string][] = [];
  let item = match?.item ?? projects[index];
  let amount = match?.amount ?? 0;
  let error = "";
  const pilot = match?.pilot ?? person;
  const data: RequestData = {};
  if (match && "place" in match) data.killmail = match.ref.replace(/^KM #/, "");
  if (match && "price" in match) data.contract = match.ref;
  if (kind === "growth") data.hull = training[index].hull;
  if (activity) data.event = selection;
  if (lending) data.payer = source === "personal" ? person : "Glory Navy";
  if (redeem && valid)
    data.redemption = {
      id: reward.id,
      count: number,
      charge: reward.cost * number,
    };
  const existing = (activity ? crew : [pilot])
    .map((owner) => conflict(rows, { ...data, kind, pilot: owner }))
    .find(Boolean);
  const proofMissing =
    loss &&
    !(proofText ?? match.ref).trim() &&
    (attempted || proofText !== undefined);
  const noteMissing = attempted && loss && !note.trim();
  const pilotLabel = lending
    ? t("出借角色", "Funding character")
    : t("接收角色", "Recipient");
  const plan = repaymentInput(terms);
  if (match) {
    if ("place" in match) {
      facts.push(
        [t("击毁报告", "Killmail"), match.ref],
        [t("星系", "System"), match.place],
      );
      if (kind === "srp")
        facts.push([
          t("军团活动", "Fleet"),
          index === 0
            ? t("主权防御", "Sovereignty defence")
            : t("边境巡逻", "Border patrol"),
        ]);
      summary.push([t("核损金额", "Reimbursement"), isk(amount)]);
    } else {
      facts.push(
        [t("购舰合同", "Purchase contract"), match.ref],
        [t("实付金额", "Paid"), isk(match.price)],
      );
      summary.push([t("补贴金额", "Subsidy"), isk(amount)]);
    }
  } else if (activity) {
    if (!crew.length || !proof.length)
      error = t(
        "至少选择一个角色和一张凭证。",
        "Select at least one character and one screenshot.",
      );
    facts.push([t("活动凭证", "Screenshots"), proof.join(", ")]);
  } else if (kind === "growth") {
    facts.push(
      [t("技能要求", "Required skills"), t("已满足", "Met")],
      [t("奖励", "Reward"), t("舰船及配装 × 1", "Fitted ship × 1")],
    );
  } else if (money) {
    amount = number;
    if (!valid)
      error =
        number > cashLimit
          ? t("金额不能超过 ", "Maximum amount ") + isk(cashLimit)
          : t("请输入正整数 ISK。", "Enter a positive whole ISK amount.");
    if (loan) {
      item =
        terms.mode === "date"
          ? t("到期还款", "Due") + " · " + terms.date
          : terms.mode === "installments"
            ? terms.count +
              t(" 期，每期 ", " payments every ") +
              terms.interval +
              t(" 天", " days")
            : plan.interval_days +
              t(" 天到期一次还清", " days · Single payment");
      facts.push([t("可用额度", "Available credit"), isk(credit)]);
      if (gap) summary.push([t("需担保或抵押", "Security required"), isk(gap)]);
    } else {
      item =
        source === "personal"
          ? t("个人出借", "Personal funding")
          : t("军团出借", "Corporation funding") + " · Glory Navy";
      facts.push([
        t("资金池", "Pool"),
        t("军团共享池", "Shared corporation pool"),
      ]);
    }
  } else if (redeem) {
    item += " × " + copies;
    if (!stock) error = t("已兑完", "Out of stock");
    else if (!limit) error = t("果壳币余额不足", "Insufficient coins");
    else if (!valid || number > limit)
      error = t(
        "请输入 1 至 " + limit + " 的整数",
        "Enter a whole number from 1 to " + limit,
      );
    facts.push(
      [t("可用果壳币", "Available coins"), balance.toLocaleString(getLocale())],
      [
        t("扣除果壳币", "Coins charged"),
        error ? "—" : String(reward.cost * number),
      ],
    );
  }

  const field = (
    label: string,
    values: string[],
    value: string,
    update: (s: string) => void,
  ) => (
    <div className="ac-compose-field">
      <span>
        {label}
        {requiredMark}
      </span>
      <Select
        label={label}
        value={value}
        onValueChange={update}
        options={values.map((text, i) => ({ value: String(i), label: text }))}
      />
    </div>
  );
  const submit = redeem
    ? t("确认兑换", "Redeem")
    : lending
      ? t("提交出借", "Submit funding")
      : t("提交申请", "Submit");
  return (
    <Modal
      title={kinds[kind].label}
      className="ac-compose"
      close={onClose}
      size="form"
      footer={
        <>
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              onBack({
                person,
                crew,
                proof,
                selection,
                note,
                proofText,
                cash,
                copies,
                terms,
                source,
              })
            }
          >
            {t("上一步", "Back")}
          </Button>
          <Button type="submit" form={id} disabled={!!error || !!existing}>
            {submit}
          </Button>
        </>
      }
    >
      <form
        id={id}
        noValidate={loss}
        className="ac-compose-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (error || existing) return;
          if (loss && (!(proofText ?? match.ref).trim() || !note.trim())) {
            attempt(true);
            const invalid = !(proofText ?? match.ref).trim()
              ? "-proof"
              : "-note";
            document.getElementById(id + invalid)?.focus();
            return;
          }
          onSubmit(
            (activity ? crew : [pilot]).map((owner) => ({
              ...data,
              kind,
              pilot: owner,
              item,
              amount,
              note: note.trim(),
              facts: loss
                ? [
                    ...facts,
                    [
                      t("损失凭证", "Evidence"),
                      (proofText ?? match.ref).trim(),
                    ],
                  ]
                : redeem
                  ? []
                  : facts,
              ...(loan ? { gap } : {}),
            })),
          );
        }}
      >
        {match
          ? field(
              "place" in match
                ? t("选择损失", "Ship loss")
                : t("已完成的购舰合同", "Completed purchase contract"),
              options.map((o) => [o.item, o.pilot, o.ref].join(" · ")),
              selection,
              (value) => {
                setSelection(value);
                setProofText(undefined);
              },
            )
          : !money &&
            field(
              redeem ? t("兑换奖励", "Reward") : t("福利项目", "Benefit"),
              projects,
              selection,
              setSelection,
            )}
        {existing && (
          <div className="ac-conflict" role="status">
            <span>
              {existing.kind === "activity" ? existing.pilot + " · " : ""}
              {t("已有申请", "Existing request")} #{existing.id} ·{" "}
              {phase[existing.state][0]}
            </span>
            <Button
              type="button"
              variant="link"
              onClick={() => showExisting(existing)}
            >
              {t("查看原单", "View original")}
            </Button>
          </div>
        )}
        {activity && (
          <>
            <ChoiceList
              label={t("参与角色", "Participants")}
              options={pilots}
              selected={crew}
              change={setCrew}
            />
            <ChoiceList
              label={t("截图凭证（样例）", "Screenshots (samples)")}
              options={attachments}
              selected={proof}
              change={setProof}
            />
          </>
        )}
        {!match && !activity && (
          <div className="ac-compose-grid">
            <div className="ac-compose-field">
              <span>
                {pilotLabel}
                {requiredMark}
              </span>
              <Select
                label={pilotLabel}
                value={person}
                options={pilots.map((p) => ({ value: p, label: p }))}
                onValueChange={setPerson}
              />
            </div>
            {money && (
              <label className="ac-compose-field">
                <span>
                  {loan
                    ? t("借款金额（ISK）", "Principal (ISK)")
                    : t("出借金额（ISK）", "Amount (ISK)")}
                  {requiredMark}
                </span>
                <CashInput
                  value={cash}
                  onValue={setCash}
                  invalid={!!error}
                  describedBy={error ? id + "-error" : undefined}
                />
                {error && (
                  <small role="alert" id={id + "-error"}>
                    {error}
                  </small>
                )}
              </label>
            )}
            {redeem && (
              <label className="ac-compose-field">
                <span className="ac-field-title">
                  {t("兑换份数", "Quantity")}
                  {requiredMark}
                  <small aria-live="polite">
                    {t("可兑换 ", "Available ")}
                    {limit}
                  </small>
                </span>
                <FormInput
                  type="number"
                  min={1}
                  step={1}
                  max={limit}
                  disabled={!limit}
                  value={copies}
                  required
                  onChange={(e) => setCopies(e.target.value)}
                  aria-label={t("兑换份数", "Quantity")}
                  aria-invalid={!!error}
                  aria-describedby={error ? id + "-error" : undefined}
                />
                {error && (
                  <small role="alert" id={id + "-error"}>
                    {error}
                  </small>
                )}
              </label>
            )}
          </div>
        )}
        {loan && (
          <div className="ac-compose-grid">
            <RepaymentFields value={terms} onChange={setTerms} />
          </div>
        )}
        {lending && canFund && (
          <div className="ac-compose-field">
            <span>
              {t("资金来源", "Funding source")}
              {requiredMark}
            </span>
            <Select
              label={t("资金来源", "Funding source")}
              value={source}
              onValueChange={setSource}
              options={[
                { value: "personal", label: t("个人", "Personal") },
                {
                  value: "corporation",
                  label: t("军团", "Corporation") + " · Glory Navy",
                },
              ]}
            />
          </div>
        )}
        {!activity && (
          <dl className="ac-compose-facts" aria-live="polite">
            {[...facts, ...summary].map(([term, value]) => (
              <div key={term}>
                <dt>{term}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {loss && (
          <label className="ac-compose-field">
            <span>
              {t("损失凭证", "Evidence")}
              {requiredMark}
            </span>
            <FormInput
              required
              maxLength={250}
              id={id + "-proof"}
              aria-label={t("损失凭证", "Evidence")}
              aria-invalid={proofMissing}
              aria-describedby={proofMissing ? id + "-proof-error" : undefined}
              value={proofText ?? match.ref}
              onChange={(e) => setProofText(e.target.value)}
            />
            {proofMissing && (
              <small role="alert" id={id + "-proof-error"}>
                {t("请填写损失凭证", "Add evidence")}
              </small>
            )}
          </label>
        )}
        {!money && !redeem && (
          <label className="ac-compose-field">
            <span>
              {t("申请说明", "Notes")}
              {loss && requiredMark}
            </span>
            <FormTextArea
              required={loss}
              id={id + "-note"}
              aria-label={t("申请说明", "Notes")}
              aria-invalid={noteMissing}
              aria-describedby={noteMissing ? id + "-note-error" : undefined}
              value={note}
              rows={3}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                loss
                  ? t("简述本次损失", "Describe the loss")
                  : t("选填", "Optional")
              }
            />
            {noteMissing && (
              <small id={id + "-note-error"} role="alert">
                {t("请填写申请说明", "Enter a description")}
              </small>
            )}
          </label>
        )}
      </form>
    </Modal>
  );
}
