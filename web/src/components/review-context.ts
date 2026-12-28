import { createContext, type ReactNode } from "react";

export type ReviewInfo = {
  kind: string;
  number: string;
  state: string;
  status: string;
  applicant?: string;
  recipient?: string;
  submittedAt?: string;
  position?: number;
  total?: number;
  step?: (offset: -1 | 1) => void;
  verifyHandoff?: () => Promise<boolean>;
};

export const ReviewContext = createContext<ReviewInfo | null>(null);
export const ReviewAside = createContext<ReactNode>(null);
