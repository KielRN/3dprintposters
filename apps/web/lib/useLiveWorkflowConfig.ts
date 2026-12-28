"use client";

import { httpsCallable } from "firebase/functions";
import { useEffect, useMemo, useState } from "react";
import { getFirebaseClients } from "./firebase";
import {
  defaultFigurineWorkflowConfig,
  normalizeFigurineWorkflowConfigResponse,
  type FigurineWorkflowConfig,
} from "./figurineWorkflowConfig";
import {
  cacheStoryfrontWorkflowConfig,
  readCachedStoryfrontWorkflowConfig,
} from "./storyfrontWorkflowConfigCache";

const workflowConfigRetryLimit = 12;
const workflowConfigRetryDelayMs = 2000;

// The live figurine workflow config for this deployment's Firebase project.
// Starts from the bundled defaults, then the cached config, then the live
// getFigurineWorkflowConfig result, so Firebase startup never blocks a page.
// Which styles are on comes from Firestore, so dev and production can differ.
export function useLiveWorkflowConfig(): FigurineWorkflowConfig {
  const firebaseClients = useMemo(() => getFirebaseClients(), []);
  const [workflowConfig, setWorkflowConfig] = useState(
    defaultFigurineWorkflowConfig,
  );

  useEffect(() => {
    if (!firebaseClients) {
      return;
    }

    const cachedConfig = readCachedStoryfrontWorkflowConfig();
    if (cachedConfig) {
      setWorkflowConfig(cachedConfig);
    }

    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    const getWorkflowConfig = httpsCallable<Record<string, never>, unknown>(
      firebaseClients.functions,
      "getFigurineWorkflowConfig",
    );

    function loadWorkflowConfig(attempt: number) {
      void getWorkflowConfig({})
        .then((result) => {
          if (cancelled) {
            return;
          }

          setWorkflowConfig(normalizeFigurineWorkflowConfigResponse(result.data));
          cacheStoryfrontWorkflowConfig(result.data);
        })
        .catch(() => {
          if (cancelled) {
            return;
          }

          if (attempt < workflowConfigRetryLimit) {
            retryTimer = setTimeout(
              () => loadWorkflowConfig(attempt + 1),
              workflowConfigRetryDelayMs,
            );
          }
        });
    }

    loadWorkflowConfig(1);

    return () => {
      cancelled = true;
      if (retryTimer) {
        clearTimeout(retryTimer);
      }
    };
  }, [firebaseClients]);

  return workflowConfig;
}
