// The generated documentation in build/site, served from loopback.
import { always } from "@antithesishq/bombadil";
import { extract } from "@antithesishq/bombadil/browser";
export { defaultActions } from "@antithesishq/bombadil/browser/defaults";
export { noHttpErrorCodes } from "@antithesishq/bombadil/browser/defaults/properties";
export * from "./semantics.ts";

const page = extract((state) => ({
  html: state.document.contentType === "text/html",
  title: state.document.title.trim(),
  headings: state.document.querySelectorAll("h1").length,
}));
export const pagesAreTitled = always(() =>
  !page.current.html || (page.current.title !== "" && page.current.headings > 0));
