import { useContext, useEffect, type ComponentProps } from "react";
import { createPortal } from "react-dom";
import { PageTitleOutlet } from "./page-title-context";

export function PageTitle(props: ComponentProps<"h1">) {
  const outlet = useContext(PageTitleOutlet);
  const title = typeof props.children === "string" ? props.children : undefined;
  useEffect(() => {
    if (!outlet || !title) return;
    const previous = document.title;
    const next = title + " · GloryNavy";
    document.title = next;
    return () => {
      if (document.title === next) document.title = previous;
    };
  }, [outlet, title]);
  const heading = <h1 {...props} />;
  return outlet ? createPortal(heading, outlet) : heading;
}
