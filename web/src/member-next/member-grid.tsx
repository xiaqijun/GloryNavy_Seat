import {
  lazy,
  Suspense,
  useLayoutEffect,
  useState,
  type ReactNode,
} from "react";
import type { GridProps } from "@/components/ui/record-grid";
import { msg } from "@/lib/i18n";
import { usePhoneControls } from "./use-phone-controls";
import { gridKeyDown, useGridFocus } from "./grid-focus";
import "./member-grid.css";

// React.lazy erases the row type. Preserve the column/row relationship on both sides.
const Desktop = lazy(
  () => import("./desktop-table"),
) as typeof import("./desktop-table").default;
const Phone = lazy(
  () => import("./phone-list"),
) as typeof import("./phone-list").default;

// Keep the layout effect inside Suspense so it runs only after the table or
// list (including its target buttons) has actually mounted.
function GridBranch({
  attach,
  children,
}: {
  attach: () => () => void;
  children: ReactNode;
}) {
  useLayoutEffect(() => attach(), [attach]);
  return children;
}

export function MemberGrid<Row extends object>(props: GridProps<Row>) {
  const { host, attach } = useGridFocus();
  const phone = usePhoneControls();
  const threshold = props.mobileRow ? (props.minWidth ?? 760) : 0;
  const [narrow, setNarrow] = useState<boolean | null>(null);
  useLayoutEffect(() => {
    const node = host.current;
    if (!node || !threshold || phone) return;
    const measure = () => {
      // A hidden master pane has no layout width while details are open.
      if (node.clientWidth) setNarrow(node.clientWidth < threshold);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [host, phone, threshold]);
  // Decide from the actual column, including a split pane or a collapsed menu.
  // Rendering one branch avoids duplicate IDs, actions and image requests.
  const compact = !!props.mobileRow && (phone || narrow);
  const ready = phone || !threshold || narrow !== null;
  return (
    <div
      className="mn-grid"
      ref={host}
      data-view={compact ? "list" : "table"}
      onKeyDown={gridKeyDown}
    >
      <Suspense
        fallback={
          props.rows.length ? (
            <div className="mn-grid-loading" role="status">
              {msg("正在读取")}
            </div>
          ) : null
        }
      >
        {ready && (
          <GridBranch key={compact ? "list" : "table"} attach={attach}>
            {compact ? <Phone {...props} /> : <Desktop {...props} />}
          </GridBranch>
        )}
      </Suspense>
    </div>
  );
}
