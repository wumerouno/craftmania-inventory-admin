import * as React from "react";
import { cn } from "@/lib/utils";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "default" | "outline" | "ghost" | "link" | "text-action";
  size?: "default" | "sm" | "lg" | "icon";
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", asChild = false, ...props }, ref) => {
    const Comp = asChild ? "span" : "button";
    return (
      <Comp
        className={cn(
          "inline-flex items-center justify-center whitespace-nowrap rounded-none font-sans font-semibold ring-offset-background transition-colors duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-fuchsia focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50",
          {
            "bg-brand-fuchsia text-white hover:bg-brand-fuchsia/90 min-h-[48px] px-8 py-3": variant === "default",
            "bg-transparent border border-brand-fuchsia text-brand-fuchsia hover:bg-brand-fuchsia/5 min-h-[48px] px-8 py-3": variant === "outline",
            "hover:bg-brand-plum/5 hover:text-brand-plum min-h-[48px] px-8 py-3 text-brand-plum": variant === "ghost",
            "text-brand-fuchsia underline-offset-4 hover:underline !h-auto !px-0 !py-0 !min-h-0": variant === "link",
            "text-brand-fuchsia bg-transparent hover:bg-transparent !h-auto !px-0 !py-0 !min-h-0 group": variant === "text-action",
            "h-12 w-12": size === "icon",
          },
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button };
