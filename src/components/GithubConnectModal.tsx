import React, { lazy, Suspense } from "react";
import { useWm } from "../wm/wm-store.ts";

const GithubDialog = lazy(() => import("./apps/forge/GithubDialog.tsx"));

export const GithubConnectModal: React.FC = () =>
  useWm().githubModalOpen ? <Suspense fallback={null}><GithubDialog /></Suspense> : null;
