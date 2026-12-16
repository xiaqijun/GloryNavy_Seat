import { useState } from "react";
import { useSearchParams } from "react-router-dom";

// An administrator viewing a member must stay on the requested character.
// Ordinary personal views keep their existing component-local selection.
export function useMemberCharacter(member: string) {
  const [params, setParams] = useSearchParams();
  const [personal, setPersonal] = useState("");
  const change = (id: string) => {
    if (!member) return setPersonal(id);
    const next = new URLSearchParams(params);
    if (id) next.set("character", id);
    else next.delete("character");
    setParams(next, { replace: true });
  };
  return [member ? params.get("character") || "" : personal, change] as const;
}

export function memberDetailsPath(member: string, character?: string) {
  const query = new URLSearchParams({ member });
  if (character) query.set("character", character);
  return "/members?" + query;
}
