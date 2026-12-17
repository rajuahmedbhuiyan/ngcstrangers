/** Direction hints for page transitions (see PageTransition). */
export const FORWARD = ["nav-forward"];
export const BACK = ["nav-back"];

/** Home is the top of the app, so going there is always "back". */
export const navOptions = (href: string) => ({ transitionTypes: href === "/" ? BACK : FORWARD });
