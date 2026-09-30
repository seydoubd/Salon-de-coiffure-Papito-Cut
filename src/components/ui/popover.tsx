"use client";
import * as React from "react";
import { Popover as P } from "radix-ui";
import { cn } from "@/lib/utils";

const Popover = P.Root;
const PopoverTrigger = P.Trigger;
const PopoverAnchor = P.Anchor;
function PopoverContent({
  className,
  align = "start",
  sideOffset = 6,
  ...props
}: React.ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content
        align={align}
        sideOffset={sideOffset}
        className={cn(
          "border-border bg-popover animate-fade-in z-50 w-72 rounded-xl border p-3 shadow-xl outline-none",
          className,
        )}
        {...props}
      />
    </P.Portal>
  );
}

export { Popover, PopoverTrigger, PopoverContent, PopoverAnchor };
