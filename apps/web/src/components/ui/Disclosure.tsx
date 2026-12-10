"use client";

import { useId, useState, type ReactNode } from "react";
import { UIIcon } from "./UIIcon";
import styles from "./disclosure.module.css";

/** Abre e fecha um painel com o chevron do painel. O foco permanece no botão. */
export function Disclosure({
  label,
  children,
  onOpen,
  className,
}: {
  label: string;
  children: ReactNode;
  onOpen?: () => void;
  className?: string;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(false);
  function toggle() {
    setOpen(current => {
      const next = !current;
      if (next) onOpen?.();
      return next;
    });
  }
  return (
    <div className={className ? `${styles.disclosure} ${className}` : styles.disclosure}>
      <button type="button" className={styles.toggle} aria-expanded={open} aria-controls={panelId} onClick={toggle}>
        <span>{label}</span>
        <UIIcon name="chevron" size={16} />
      </button>
      <div id={panelId} className={styles.panel} hidden={!open}>{children}</div>
    </div>
  );
}
