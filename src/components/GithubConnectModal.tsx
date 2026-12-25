import React, { lazy, Suspense } from "react";
import { useWm } from "../wm/wm-store.ts";

const GithubDialog = lazy(() => import("./apps/forge/GithubDialog.tsx"));
const AgentDialog = lazy(() => import("./apps/forge/AgentDialog.tsx"));

export const GithubConnectModal: React.FC = () =>
  useWm().githubModalOpen ? <Suspense fallback={null}><GithubDialog /></Suspense> : null;

export const AgentAccountModal: React.FC = () =>
  useWm().agentModal ? <Suspense fallback={null}><AgentDialog /></Suspense> : null;
