"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Copy, Loader2, X } from "lucide-react";
import type { ActionState, FormAction } from "@/lib/types";

interface Props {
  title: string;
  description?: string;
  trigger: ReactNode;
  triggerClassName?: string;
  triggerLabel?: string;
  action: FormAction;
  submitLabel?: string;
  /** 校验失败后保留输入，成功关闭后再次打开会重新挂载。 */
  preserveDraft?: boolean;
  /** 表单内容；每次打开都会重新挂载以重置状态 */
  children: ReactNode;
  wide?: boolean;
  /** 弹窗宽度：md (512px) / lg (672px) / xl (896px) */
  size?: "md" | "lg" | "xl";
}

export function FormDialog({ title, description, trigger, triggerClassName = "btn-primary", triggerLabel, action, submitLabel = "保存", children, wide, size, preserveDraft }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [openCount, setOpenCount] = useState(0);
  const resolvedSize = size ?? (wide ? "lg" : "md");
  const widthClass = resolvedSize === "xl" ? "max-w-4xl" : resolvedSize === "lg" ? "max-w-2xl" : "max-w-lg";

  const open = () => {
    setOpenCount((n) => n + 1);
    dialogRef.current?.showModal();
  };
  const close = () => dialogRef.current?.close();

  return (
    <>
      <button type="button" onClick={open} className={triggerClassName} aria-label={triggerLabel} title={triggerLabel}>
        {trigger}
      </button>
      <dialog
        ref={dialogRef}
        className={`glass-strong m-auto w-[calc(100%-2rem)] p-0 text-zinc-900 ${widthClass}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        {openCount > 0 ? (
          <DialogBody key={openCount} title={title} description={description} action={action} submitLabel={submitLabel} tall={resolvedSize === "xl"} preserveDraft={preserveDraft} onClose={close}>
            {children}
          </DialogBody>
        ) : null}
      </dialog>
    </>
  );
}

function DialogBody({
  title,
  description,
  action,
  submitLabel,
  tall,
  preserveDraft,
  onClose,
  children,
}: {
  title: string;
  description?: string;
  action: FormAction;
  submitLabel: string;
  tall?: boolean;
  preserveDraft?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});

  // 成功且无需展示机密时自动关闭
  useEffect(() => {
    if (state.ok && !state.secret) onClose();
  }, [state, onClose]);

  if (state.ok && state.secret) {
    return (
      <div className="p-6">
        <h2 className="text-lg font-semibold">创建成功</h2>
        <p className="mt-1 text-sm text-amber-600">请复制保存，也可以稍后在 API Key 列表中复制。</p>
        <SecretBox value={state.secret} />
        <div className="mt-6 flex justify-end">
          <button type="button" className="btn-primary" onClick={onClose}>
            完成
          </button>
        </div>
      </div>
    );
  }

  return (
    <form action={formAction} onReset={preserveDraft ? (event) => event.preventDefault() : undefined} className={tall ? "flex max-h-[calc(100dvh-3rem)] flex-col" : undefined}>
      <div className="flex items-start justify-between gap-4 border-b border-zinc-900/10 px-6 py-4">
        <div>
          <h2 className="break-all text-base font-semibold">{title}</h2>
          {description ? <p className="mt-0.5 text-xs text-zinc-500">{description}</p> : null}
        </div>
        <button type="button" onClick={onClose} className="btn-icon -mr-2" aria-label="关闭">
          <X className="size-4" />
        </button>
      </div>
      <div className={`${tall ? "min-h-0 max-h-[78dvh] max-sm:px-3" : "max-h-[65vh]"} space-y-4 overflow-y-auto px-6 py-5`}>{children}</div>
      <div className="flex shrink-0 items-center justify-end gap-3 border-t border-zinc-900/10 px-6 py-4">
        {state.error ? <p className="mr-auto text-sm text-rose-600">{state.error}</p> : null}
        <button type="button" className="btn-ghost" onClick={onClose}>
          取消
        </button>
        <button type="submit" className="btn-primary" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : null}
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

function SecretBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-4 flex items-center gap-2 rounded-xl border border-violet-500/25 bg-violet-500/10 p-3">
      <code className="flex-1 font-mono text-sm break-all text-violet-900">{value}</code>
      <button
        type="button"
        className="btn-icon"
        aria-label="复制"
        onClick={async () => {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
      >
        {copied ? <Check className="size-4 text-emerald-400" /> : <Copy className="size-4" />}
      </button>
    </div>
  );
}
