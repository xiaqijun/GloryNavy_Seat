import { createContext, type ReactNode } from "react";
import type { GridProps } from "./record-grid";

export const GridControl = createContext<{
  Grid: <Row extends object>(props: GridProps<Row>) => ReactNode;
} | null>(null);
