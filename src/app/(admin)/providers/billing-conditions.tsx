import { useId, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  CONDITION_OP_LABELS, CONDITION_OPS, FACT_FIELD_SUGGESTIONS,
  type BillingCondition, type ConditionOp, type ConditionValue, type FactPrimitive,
} from "@/lib/billing/rules";

type Atom = Extract<BillingCondition, { field: string }>;
const fields = [
  ...FACT_FIELD_SUGGESTIONS,
  { key: "priorityTier", label: "请求优先级", hint: "priority / batch / standard" },
  { key: "apiType", label: "请求协议", hint: "openai_chat / openai_images / gemini_generate_content / openai_responses / anthropic_messages" },
];
const numeric = new Set(["contextTokens", "durationSec", "inputImages", "outputImages"]);
const fieldInfo = (key: string) => fields.find((f) => f.key === key);
const fieldLabel = (key: string) => fieldInfo(key)?.label.split(" (")[0] ?? key;
const isBoolean = (key: string) => fieldInfo(key)?.hint === "true / false";
const multi = (op: ConditionOp) => op === "in" || op === "not_in";
const needsValue = (op: ConditionOp) => op !== "exists" && op !== "not_exists";
const comparison = (op: ConditionOp) => ["lt", "lte", "gt", "gte"].includes(op);
const display = (value?: ConditionValue) => Array.isArray(value) ? value.join(", ") : String(value ?? "");
const input = "input min-w-0 h-9 rounded-lg px-2 py-1 text-[13px] user-invalid:border-rose-400";

function parse(raw: string): FactPrimitive {
  const value = raw.trim();
  if (value === "true" || value === "false") return value === "true";
  return /^-?\d+(\.\d+)?$/.test(value) ? Number(value) : value;
}

function parseValue(raw: string, op: ConditionOp) {
  if (!needsValue(op)) return undefined;
  return multi(op) ? raw.split(/[,，]/).map((part) => part.trim()).filter(Boolean).map(parse) : parse(raw);
}

export function conditionSummary(when?: BillingCondition): string {
  if (!when) return "所有请求";
  if ("not" in when) return `非（${conditionSummary(when.not)}）`;
  if ("field" in when) {
    const value = typeof when.value === "boolean" ? (when.value ? "是" : "否") : display(when.value);
    const op = CONDITION_OP_LABELS[when.op].split(" ")[0];
    return `${fieldLabel(when.field)} ${op}${needsValue(when.op) ? ` ${value}` : ""}`;
  }
  const list = "all" in when ? when.all : when.any;
  return list.map(conditionSummary).join("all" in when ? " 且 " : " 或 ") || "所有请求";
}

function FieldPicker({ field, onChange, taken = [] }: { field: string; onChange: (field: string) => void; taken?: string[] }) {
  const known = fieldInfo(field);
  return (
    <div className="flex min-w-0 gap-1">
      <select className={`${input} ${known ? "" : "w-20 shrink-0"}`} aria-label="条件字段" value={known ? field : ""}
        ref={(node) => { node?.setCustomValidity(known && taken.includes(field) ? "该字段已有默认值" : ""); }}
        onChange={(e) => onChange(e.target.value)}>
        {fields.map(({ key }) => <option key={key} value={key} disabled={taken.includes(key)}>{fieldLabel(key)}</option>)}
        <option value="">自定义</option>
      </select>
      {!known && <input className={input} required maxLength={80} pattern=".*\S.*" placeholder="字段名" aria-label="自定义字段名" value={field}
        ref={(node) => { node?.setCustomValidity(taken.includes(field.trim()) ? "该字段已有默认值" : ""); }}
        onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

function ValueInput({ field, op, value, onChange }: Atom & { onChange: (value: ConditionValue | undefined) => void }) {
  const listId = useId();
  // 输入期间保留末尾的逗号、小数点和空格，同时把已解析的值交给表单。
  const [typing, setTyping] = useState<string | null>(null);
  if (!needsValue(op)) return <span className="self-center text-xs text-zinc-400">无需填写值</span>;
  if (isBoolean(field) && !multi(op) && !comparison(op)) {
    return (
      <select className={input} aria-label="条件值" required value={display(value)} onChange={(e) => onChange(e.target.value === "true")}>
        <option value="">请选择</option><option value="true">是</option><option value="false">否</option>
      </select>
    );
  }
  const hint = fieldInfo(field)?.hint.replace(/^如 /, "");
  const number = !multi(op) && (numeric.has(field) || comparison(op));
  return (
    <>
      <input className={input} list={hint && !multi(op) ? listId : undefined} aria-label="条件值" required
        inputMode={number ? "decimal" : undefined} pattern={number ? "-?[0-9]+([.][0-9]+)?" : multi(op) ? ".*[^,，\\s].*" : ".*\\S.*"}
        title={number ? "请输入数字" : multi(op) ? "多个值用逗号分隔" : hint}
        value={typing ?? display(value)} placeholder={multi(op) ? "多个值用逗号分隔" : hint ?? "填写条件值"}
        onBlur={() => setTyping(null)} onChange={(e) => { setTyping(e.target.value); onChange(parseValue(e.target.value, op)); }} />
      {hint && !multi(op) && <datalist id={listId}>{hint.split(" / ").map((v) => <option key={v} value={v} />)}</datalist>}
    </>
  );
}

export function Conditions({ when, onChange }: { when?: BillingCondition; onChange: (next?: BillingCondition) => void }) {
  const any = when && "any" in when;
  const list = !when ? [] : "all" in when ? when.all : "any" in when ? when.any : [when];
  if (!list.every((c): c is Atom => "field" in c)) {
    return <p className="text-xs text-violet-700">{conditionSummary(when)}（嵌套条件请在 JSON 中编辑）</p>;
  }
  function change(next: Atom[]) {
    onChange(next.length === 0 ? undefined : next.length === 1 ? next[0] : any ? { any: next } : { all: next });
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-600">
        <span className="font-medium text-zinc-800">匹配条件</span>
        {!list.length && <span>所有请求均适用</span>}
        {list.length > 1 && (
          <select className="rounded-md bg-violet-50 px-2 py-1 font-medium text-violet-700" aria-label="条件组合" value={any ? "any" : "all"}
            onChange={(e) => onChange(e.target.value === "all" ? { all: list } : { any: list })}>
            <option value="all">全部满足（且）</option><option value="any">任一满足（或）</option>
          </select>
        )}
        <button type="button" className="ml-auto inline-flex items-center gap-1 py-1 font-medium text-violet-700 hover:underline"
          onClick={() => change([...list, { field: list.some((c) => c.field === "resolution") ? "quality" : "resolution", op: "eq", value: "" }])}>
          <Plus className="size-3.5" />添加条件
        </button>
      </div>
      {list.map((c, i) => {
        const patch = (item: Atom) => change(list.map((prev, j) => i === j ? item : prev));
        return (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] gap-1.5 sm:grid-cols-[1fr_8rem_1.25fr_auto]">
            <div className="col-span-2 sm:col-span-1">
              <FieldPicker field={c.field} onChange={(field) => patch({ field, op: "eq", value: isBoolean(field) ? true : "" })} />
            </div>
            <select className={input} value={c.op} aria-label="比较方式" onChange={(e) => {
              const op = e.target.value as ConditionOp;
              const value = Array.isArray(c.value) && !multi(op) ? c.value[0] : c.value;
              patch({ ...c, op, value: parseValue(display(value), op) });
            }}>
              {CONDITION_OPS.map((op) => <option key={op} value={op}>{CONDITION_OP_LABELS[op]}</option>)}
            </select>
            <ValueInput {...c} onChange={(value) => patch({ ...c, value })} />
            <button type="button" className="btn-icon col-start-3 row-start-1 self-center hover:text-rose-600 sm:col-start-4" onClick={() => change(list.filter((_, j) => i !== j))} aria-label="删除条件"><Trash2 className="size-4" /></button>
          </div>
        );
      })}
    </div>
  );
}

export type FactEntry = [string, FactPrimitive];
export function DefaultFacts({ entries, onChange }: { entries: FactEntry[]; onChange: (entries: FactEntry[]) => void }) {
  return (
    <div className="space-y-2">
      {entries.map(([field, value], i) => {
        const other = entries.filter((_, j) => i !== j);
        const update = (entry: FactEntry) => onChange(entries.map((prev, j) => j === i ? entry : prev));
        return (
          <div key={i} className="grid grid-cols-[1fr_auto] gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <FieldPicker field={field} taken={other.map(([k]) => k.trim())} onChange={(k) => update([k, isBoolean(k) ? true : ""])} />
            <ValueInput field={field} op="eq" value={value} onChange={(v) => update([field, v as FactPrimitive])} />
            <button type="button" className="btn-icon col-start-2 row-start-1 hover:text-rose-600 sm:col-start-3" onClick={() => onChange(other)} aria-label="删除默认参数"><Trash2 className="size-4" /></button>
          </div>
        );
      })}
      <button type="button" className="btn-ghost h-8 px-2 text-xs" onClick={() => {
        const next = ["resolution", "quality", "durationSec", ...fields.map((f) => f.key)].find((k) => !entries.some(([field]) => field === k));
        onChange([...entries, [next ?? "", next && isBoolean(next) ? true : ""]]);
      }}><Plus className="size-4" />添加默认参数</button>
    </div>
  );
}
