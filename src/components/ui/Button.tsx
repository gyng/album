import { forwardRef } from "react";
import { AppLink } from "../platform";
import type { AppLinkProps } from "../platform";
import styles from "./Button.module.css";

export { default as buttonStyles } from "./Button.module.css";

type ButtonVariant = "surface" | "accent" | "primary" | "quiet";
type ButtonSize = "standard" | "compact" | "large" | "icon";

const getClassName = (
  variant: ButtonVariant | undefined,
  size: ButtonSize | undefined,
  active: boolean | undefined,
  className: string | undefined,
) =>
  [
    styles.base,
    variant === "accent" ? styles.accent : "",
    variant === "primary" ? styles.primary : "",
    variant === "quiet" ? styles.quiet : "",
    size === "compact" ? styles.compact : "",
    size === "large" ? styles.large : "",
    size === "icon" ? styles.icon : "",
    active ? styles.active : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

type SharedProps = {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean | undefined;
};

export const Button = forwardRef<
  HTMLButtonElement,
  SharedProps & React.ButtonHTMLAttributes<HTMLButtonElement>
>(({ variant, size, active, className, type = "button", ...rest }, ref) => (
  <button
    ref={ref}
    type={type}
    className={getClassName(variant, size, active, className)}
    {...rest}
  />
));

Button.displayName = "Button";

/** A link that looks like a `Button`. Internal addresses navigate in the app. */
export const ButtonLink = ({
  variant,
  size,
  active,
  className,
  children,
  ...rest
}: SharedProps & AppLinkProps) => (
  <AppLink className={getClassName(variant, size, active, className)} {...rest}>
    {children}
  </AppLink>
);
