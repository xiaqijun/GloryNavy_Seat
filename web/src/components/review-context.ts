import { createContext } from "react";

export type ReviewInfo = {
  kind: string;
  number: string;
  state: string;
  status: string;
  applicant?: string;
  position?: number;
  total?: number;
  step?: (offset: -1 | 1) => void;
};

export const ReviewContext = createContext<ReviewInfo | null>(null);
