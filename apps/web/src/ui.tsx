import * as Dialog from "@radix-ui/react-dialog";
import { cva, type VariantProps } from "class-variance-authority";
import { clsx, type ClassValue } from "clsx";
import {
  ArrowUpRight,
  Check,
  CircleAlert,
  CirclePause,
  CircleStop,
  Clock3,
  LoaderCircle,
  X,
} from "lucide-react";
import { useRef, type ComponentProps, type ReactNode } from "react";
import { twMerge } from "tailwind-merge";
import type { RunState } from "./api";

export const cn = (...input: ClassValue[]) => twMerge(clsx(input));
const button = cva("button", {
  variants: {
    variant: {
      default: "button-primary",
      outline: "button-outline",
      ghost: "button-ghost",
      danger: "button-danger",
    },
  },
});
export function Button({
  className,
  variant,
  type = "button",
  ...props
}: ComponentProps<"button"> & VariantProps<typeof button>) {
  return (
    <button
      type={type}
      className={cn(button({ variant }), className)}
      {...props}
    />
  );
}
export function Card({ className, ...props }: ComponentProps<"section">) {
  return <section className={cn("panel", className)} {...props} />;
}
export function CardHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="card-header">
      <div>
        <h2>{title}</h2>
        {description && <p>{description}</p>}
      </div>
      {action}
    </div>
  );
}
export function Field({
  label,
  id,
  children,
  hint,
}: {
  label: string;
  id: string;
  children: ReactNode;
  hint?: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <span className="hint" id={`${id}-hint`}>
          {hint}
        </span>
      )}
    </div>
  );
}
const stateLabel: Record<RunState, string> = {
  queued: "Queued",
  running: "Running",
  verifying: "Verifying",
  succeeded: "Verified",
  failed: "Failed",
  blocked: "Blocked",
  canceled: "Canceled",
  timed_out: "Timed out",
  paused: "Paused",
};
const stateIcons = {
  queued: Clock3,
  running: LoaderCircle,
  verifying: LoaderCircle,
  succeeded: Check,
  failed: X,
  blocked: CircleAlert,
  canceled: CircleStop,
  timed_out: Clock3,
  paused: CirclePause,
};
export function StatusBadge({ state }: { state: RunState }) {
  const Icon = stateIcons[state];
  return (
    <span className={cn("badge", `status-${state}`)}>
      <Icon aria-hidden="true" />
      {stateLabel[state]}
    </span>
  );
}
export function Callout({
  children,
  kind = "info",
}: {
  children: ReactNode;
  kind?: "info" | "danger";
}) {
  return (
    <div
      className={cn("callout", kind === "danger" && "callout-danger")}
      role={kind === "danger" ? "alert" : "status"}
    >
      <CircleAlert aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}
export function Empty({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <ArrowUpRight aria-hidden="true" />
      </div>
      <strong>{title}</strong>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading-state" role="status">
      <LoaderCircle aria-hidden="true" /> Loading local data…
    </div>
  );
}
export function Modal({
  open,
  onChange,
  title,
  description,
  children,
}: {
  open: boolean;
  onChange: (open: boolean) => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  const invoker = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog"
          onOpenAutoFocus={(event) => {
            const focused = document.activeElement;
            invoker.current = focused instanceof HTMLElement ? focused : null;
            if (event.currentTarget instanceof HTMLElement) {
              const first = event.currentTarget.querySelector<HTMLElement>(
                "[data-initial-focus]",
              );
              if (first) {
                event.preventDefault();
                first.focus();
              }
            }
          }}
          onCloseAutoFocus={(event) => {
            if (invoker.current?.isConnected) {
              event.preventDefault();
              invoker.current.focus();
            }
          }}
        >
          <div className="dialog-top">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                className="icon-button"
                aria-label="Close dialog"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          <Dialog.Description>{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
