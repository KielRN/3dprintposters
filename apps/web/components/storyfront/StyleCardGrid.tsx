"use client";

import { visibleWorkflowStyles } from "@/lib/figurineWorkflowConfig";
import { useLiveWorkflowConfig } from "@/lib/useLiveWorkflowConfig";
import { useMemo } from "react";
import { StyleCard } from "./StyleCard";

// Render bundled public styles immediately, then replace them with the cached
// and live config so Firebase startup never blocks the gallery.
export function StyleCardGrid() {
  const workflowConfig = useLiveWorkflowConfig();

  const styles = useMemo(
    () => visibleWorkflowStyles(workflowConfig),
    [workflowConfig],
  );
  return (
    <section id="style-grid" className="scroll-mt-6 py-10 sm:py-14">
      <h2 className="display text-2xl sm:text-3xl">Choose their hero form</h2>

      <div
        className={
          styles.length <= 4
            ? "mt-6 grid gap-5 sm:grid-cols-2"
            : "mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3"
        }
      >
        {styles.map((style) => <StyleCard style={style} key={style.id} />)}
      </div>
    </section>
  );
}

