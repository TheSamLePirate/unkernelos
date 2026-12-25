import React from "react";
import { AGENTS, isAgent } from "../../../core/forge/agents.ts";
import { useWm, wmStore } from "../../../wm/wm-store.ts";
import { AgentPanel } from "./Agents.tsx";
import { Sheet } from "./Sheet.tsx";
import "./forge.css";

/** One agent's account, options and version, over the whole desktop. */
export default function AgentDialog() {
  const id = useWm().agentModal;
  if (!isAgent(id)) return null;
  return (
    <div className="fg fg-over">
      <Sheet title={AGENTS[id].name} onClose={() => wmStore.setAgentModal(null)}>
        <AgentPanel key={id} id={id} />
      </Sheet>
    </div>
  );
}
