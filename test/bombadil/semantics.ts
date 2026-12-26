// Properties every BauplanUI page must keep, whatever the visitor does.
import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";
export {
  noConsoleErrors, noUncaughtExceptions, noUnhandledPromiseRejections,
} from "@antithesishq/bombadil/browser/defaults/properties";

const duplicateIds = extract((state) => {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { id } of state.document.querySelectorAll("[id]")) {
    if (seen.has(id)) duplicates.add(id);
    seen.add(id);
  }
  return [...duplicates];
});
export const idsAreUnique = always(() => duplicateIds.current.length === 0);

const REFERENCES = ["for", "aria-labelledby", "aria-describedby", "aria-errormessage", "popovertarget"];
const danglingReferences = extract((state) => REFERENCES.flatMap((name) =>
  [...state.document.querySelectorAll(`[${name}]`)].flatMap((element) =>
    element.getAttribute(name)!.split(/\s+/)
      .filter((id) => id && !state.document.getElementById(id))
      .map((id) => `${name}=${id}`))));
export const referencesResolve = always(() => danglingReferences.current.length === 0);

const unnamedControls = extract((state) =>
  [...state.document.querySelectorAll<HTMLElement>("button, input:not([type=hidden]), select, textarea")]
    .filter((element) => element.checkVisibility() && !element.closest("[aria-hidden=true], [inert]"))
    .filter((element) => {
      const labels = [...((element as HTMLInputElement).labels ?? [])];
      const referenced = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/)
        .map((id) => id && state.document.getElementById(id)?.textContent);
      const names = [element.getAttribute("aria-label"), element.title, ...referenced,
        ...labels.map((label) => label.textContent),
        element.matches("button") ? element.textContent : (element as HTMLInputElement).value];
      return !names.some((name) => name?.trim());
    })
    .map((element) => element.outerHTML.slice(0, 160)));
export const visibleControlsAreNamed = always(() => unnamedControls.current.length === 0);
