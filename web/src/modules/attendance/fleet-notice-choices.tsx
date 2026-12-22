import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EditableChoice } from "@/components/ui/editable-choice";
import { getData } from "@/lib/http";
import { normalizeSearch } from "@/lib/use-search-draft";
import { list as fittingList } from "@/modules/fittings/library-api";
import { fittingDNA } from "./fitting-dna";

type ChoiceMeta = { id?: string; dna?: string };
type Character = { id: string; name: string };

type System = { id: string; name: string; name_zh: string; name_en: string };
const systems = (v: unknown): v is System[] =>
  Array.isArray(v) &&
  v.every(
    (item) =>
      item &&
      typeof item === "object" &&
      typeof item.id === "string" &&
      typeof item.name === "string" &&
      typeof item.name_zh === "string" &&
      typeof item.name_en === "string",
  );

type Suggestion = ChoiceMeta & {
  key: string;
  value: string;
  detail?: string;
  selected: boolean;
};

export function FleetChoice({
  label,
  kind,
  corporationID,
  user,
  value,
  onChange,
  maxLength,
  required,
  characters = [],
  linked,
}: {
  label: string;
  kind: "system" | "doctrine" | "character";
  corporationID: string;
  user: string;
  value: string;
  onChange: (value: string, meta?: ChoiceMeta) => void;
  maxLength: number;
  required?: boolean;
  characters?: Character[];
  linked?: string;
}) {
  const [expanded, setExpanded] = useState(false);
  const [filter, setFilter] = useState("");
  const [term, setTerm] = useState(value.trim());
  const waiting = term !== value.trim();
  useEffect(() => {
    if (kind !== "system" || !expanded || !waiting) return;
    const timer = window.setTimeout(() => setTerm(value.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [kind, expanded, waiting, value]);

  const systemQuery = useQuery({
    queryKey: ["eve", "solar-system-search", term],
    queryFn: ({ signal }) =>
      getData(
        `/api/v1/eve/solar-systems/search?q=${encodeURIComponent(term)}`,
        systems,
        signal,
      ),
    enabled: expanded && kind === "system" && !waiting,
    staleTime: 60_000,
  });
  const fitsQuery = useQuery({
    queryKey: ["fittings", "fleet-notice", user, corporationID],
    queryFn: ({ signal }) => fittingList(corporationID, signal),
    enabled: expanded && kind === "doctrine" && !!corporationID,
    staleTime: 60_000,
  });
  const error =
    kind === "system"
      ? systemQuery.isError
      : kind === "doctrine" && fitsQuery.isError;
  const searching =
    kind === "system"
      ? waiting || systemQuery.isFetching
      : kind === "doctrine" && fitsQuery.isFetching;

  let options: Suggestion[] = [];
  if (expanded && !error && !searching) {
    if (kind === "system") {
      // The server also matches translated names and aliases.
      options = (systemQuery.data ?? []).map((item) => ({
        key: item.id,
        value: item.name,
        detail:
          item.name_en && item.name_en !== item.name
            ? item.name_en
            : item.name_zh,
        selected: value === item.name,
      }));
    } else {
      options =
        kind === "doctrine"
          ? (fitsQuery.data ?? []).map((item) => {
              const dna = fittingDNA(item.fit);
              return {
                key: item.id,
                value: item.name,
                detail: item.ship_name,
                dna,
                selected: !!linked && linked === dna && value === item.name,
              };
            })
          : characters.map((item) => ({
              key: item.id,
              value: item.name,
              id: item.id,
              selected: linked === item.id,
            }));
      const query = normalizeSearch(filter).toLocaleLowerCase();
      if (query)
        options = options.filter((item) =>
          normalizeSearch(item.value + " " + (item.detail ?? ""))
            .toLocaleLowerCase()
            .includes(query),
        );
    }
  }
  return (
    <EditableChoice
      label={label}
      open={expanded}
      onOpenChange={(open) => {
        setExpanded(open);
        if (!open) setFilter("");
      }}
      busy={searching}
      error={error}
      required={required}
      maxLength={maxLength}
      value={value}
      options={options}
      onChange={(text, option) => {
        setFilter(option ? "" : text);
        onChange(text, option);
      }}
    />
  );
}
