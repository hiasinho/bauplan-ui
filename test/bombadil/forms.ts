// The disposable Rails fixture, test/rails/server.rb.
import { always, eventually, now } from "@antithesishq/bombadil";
import { actions, extract, registerCustomAction, weighted } from "@antithesishq/bombadil/browser";
import { clicks, hovers, inputs, navigation, scroll, viewports } from "@antithesishq/bombadil/browser/defaults/actions";
export * from "./semantics.ts";

type Values = { name: string; description: string; public: boolean; status: string; tags: string[] };
type Submission = { at: number; sent: Values; shown: Values; status: number; summary: boolean; reloaded: boolean };
type Observed = Window & { bauplanUiProbe?: { submissions: Submission[] } };

// `initial` reads what the server rendered, which later typing does not change.
function values(form: HTMLFormElement, initial: boolean): Values {
  const checked = (box: HTMLInputElement) => initial ? box.defaultChecked : box.checked;
  const text = (name: string) => {
    const field = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement;
    return (initial ? field.defaultValue : field.value).replace(/\r\n?/g, "\n");
  };
  const status = form.querySelector<HTMLSelectElement>('[name="project[status]"]')!;
  return {
    name: text("project[name]"),
    description: text("project[description]"),
    public: checked(form.querySelector<HTMLInputElement>('[name="project[public]"][type=checkbox]')!),
    status: (initial ? [...status.options].find((option) => option.defaultSelected)?.value : status.value) ?? "",
    tags: [...form.querySelectorAll<HTMLInputElement>('[name="project[tag_ids][]"][type=checkbox]')]
      .filter(checked).map((box) => box.value),
  };
}

// Record what each Turbo submission sent next to what the server kept: the redisplayed
// form after a rejection, the persisted record after a save.
function observe(document: Document, window: Observed) {
  if (window.bauplanUiProbe) return;
  const { submissions } = window.bauplanUiProbe = { submissions: [] as Submission[] };
  type Pending = { sent: Values; tags: string[]; removes: boolean };
  let current: Pending | null = null;
  // A fast second save can start before the first response renders, so tie each response to its own.
  const answered = new WeakMap<object, Pending>();
  const record = (sent: Values, shown: Values, status: number, reloaded = false) => submissions.push({
    at: Date.now(), sent, shown, status, reloaded, summary: !!document.querySelector(".bpu-error-summary") });

  // A reload must render the last save. Going back may show an older cached page instead.
  const saved = window.sessionStorage.getItem("bauplanUiSaved");
  const [entry] = window.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const loaded = document.querySelector<HTMLFormElement>("#editor form");
  if (saved && loaded && entry?.type === "reload" && window.location.pathname.endsWith("/edit")) {
    record(JSON.parse(saved), values(loaded, true), 200, true);
  }

  document.addEventListener("turbo:submit-start", (event) => {
    window.sessionStorage.removeItem("bauplanUiSaved");
    const form: HTMLFormElement = (event as CustomEvent).detail.formSubmission.formElement;
    current = {
      sent: values(form, false),
      tags: [...form.querySelectorAll<HTMLInputElement>("[data-bpu-label]:checked")].map((box) => box.dataset.bpuLabel!),
      removes: !!form.querySelector('[name$="[_destroy]"]:checked'),
    };
  });
  document.addEventListener("turbo:before-fetch-response", (event) => {
    const { fetchResponse } = (event as CustomEvent).detail;
    if (current && (event.target as Element).matches("#editor form")) answered.set(fetchResponse, current);
  });
  document.addEventListener("turbo:frame-render", (event) => {
    const { fetchResponse } = (event as CustomEvent).detail;
    const submission = answered.get(fetchResponse);
    const form = document.querySelector<HTMLFormElement>("#editor form");
    if (submission && form) record(submission.sent, values(form, true), fetchResponse.statusCode);
  });
  document.addEventListener("turbo:submit-end", async (event) => {
    const { success, fetchResponse } = (event as CustomEvent).detail;
    const submission = current;
    if (!submission || !success) return;
    const { sent, tags, removes } = submission;
    // The fixture answers with a stream and keeps the old form. Drop it once its rows are gone,
    // as an app would, or the next save names a deleted track and Rails rightly returns 404.
    if (removes) document.querySelector("#editor")!.replaceChildren();
    const saved = await (await window.fetch("/projects/1")).json();
    if (current !== submission) return; // A later submission has already changed the record.
    const sameTags = JSON.stringify(saved.tags) === JSON.stringify(tags);
    record(sent, { name: saved.name, description: saved.description.replace(/\r\n?/g, "\n"), public: saved.public,
      status: saved.status, tags: sameTags ? sent.tags : saved.tags }, fetchResponse.statusCode);
    window.sessionStorage.setItem("bauplanUiSaved", JSON.stringify(sent));
    if (removes) window.location.reload();
  });
}
// This runs with every captured state, so ordinary clicks and Enter are observed too.
extract((state) => { observe(state.document, state.window as Observed); return null; }).setStateKeyBehavior("excluded");

const fill = registerCustomAction("fill", async (document, _window, selector: string, value: string) => {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (!field) return;
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const save = registerCustomAction("save", async (document) => {
  document.querySelector<HTMLButtonElement>("#editor button[type=submit]")?.click();
});

const ready = extract((state) => !!state.document.querySelector("#editor form") && "Turbo" in state.window);
const TITLE = 'input[name$="[title]"]';
const edits = actions(() => ready.current ? [
  // Two characters pass the browser's required check and fail the model's minimum.
  fill("#project_name", "ab"), fill("#project_name", 'Blue & <b>"Meridian"</b>'), fill("#project_name", "Ünïcødé 🌹"),
  fill(TITLE, "x"), fill(TITLE, "Prelude"),
  fill("#project_description", ""), fill("#project_description", "\nLeading newline"),
  fill("#project_description", "\n\n  <\/textarea> & trailing\n"),
] : []);
const saves = actions(() => ready.current ? [save()] : []);

export const exploration = weighted([
  [100, clicks], [60, inputs], [40, edits], [40, saves], [30, scroll], [10, hovers], [5, navigation], [5, viewports],
]);

const submissions = extract((state) => (state.window as Observed).bauplanUiProbe?.submissions ?? [])
  .named("submissions").setStateKeyBehavior("excluded");

/** Rejections, saves and reloads all keep the values that were sent. */
export const submittedValuesSurvive = always(() =>
  submissions.current.every(({ sent, shown }) => JSON.stringify(sent) === JSON.stringify(shown)));

/** The only error a submission may return is a 422, and only with its error summary. */
export const submissionsSucceedOrExplain = always(() => submissions.current.every(({ status, summary }) =>
  status === 422 ? summary : status >= 200 && status < 300));

// Turbo loads as a module, so an early click can still submit natively. A 422 page is then the document.
const navigated = extract((state) => {
  const [entry] = state.window.performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  return { status: entry?.responseStatus ?? 0, path: state.window.location.pathname,
    summary: !!state.document.querySelector(".bpu-error-summary") };
});
export const pagesLoadOrExplain = always(() => {
  const { status, path, summary } = navigated.current;
  return status < 400 || (status === 422 && path === "/projects/1" && summary);
});

// Turbo 8.0.23 loses its renderer when two frame responses render at once. Only that error is excused.
const rejections = extract((state) => state.errors.uncaughtExceptions
  .map(({ text, remote_object }) => `${text} ${remote_object?.description ?? ""}`)
  .filter((message) => message.startsWith("Uncaught (in promise)") &&
    !(message.includes("(reading 'renderMethod')") && message.includes("/turbo.min.js"))));
export const noUnhandledPromiseRejections = always(() => rejections.current.length === 0);

const failedRequests = extract((state) =>
  (state.window.performance.getEntriesByType("resource") as PerformanceResourceTiming[])
    .filter(({ responseStatus, name }) => responseStatus >= 400 &&
      !(responseStatus === 422 && new URL(name).pathname === "/projects/1"))
    .map(({ responseStatus, name }) => `${responseStatus} ${name}`));
export const requestsSucceed = always(() => failedRequests.current.length === 0);

const unexplainedErrors = extract((state) => {
  const invalid = [...state.document.querySelectorAll("#editor [aria-invalid=true]")].filter((control) =>
    !(control.getAttribute("aria-describedby") ?? "").split(/\s+/).some((id) => {
      const message = id && state.document.getElementById(id);
      return message && message.matches("[data-error]") && message.textContent!.trim();
    })).map((control) => control.id);
  const links = [...state.document.querySelectorAll(".bpu-error-summary a")].filter((link) =>
    !state.document.getElementById(link.getAttribute("href")!.slice(1))?.matches("[aria-invalid=true]"))
    .map((link) => link.getAttribute("href")!);
  return [...invalid, ...links];
});
/** Invalid controls carry their message, and summary links lead to invalid controls. */
export const errorsAreExplained = always(() => unexplainedErrors.current.length === 0);

const brokenForm = extract((state) => {
  const form = state.document.querySelector<HTMLFormElement>("#editor form");
  if (!form) return [];
  const names = [...form.querySelectorAll<HTMLInputElement>("[name]")].map(({ name }) => name);
  const problems = names.filter((name) => name.endsWith("[title]") && !names.includes(name.replace(/title\]$/, "id]")))
    .map((name) => `${name} has no record id`);
  if (form.enctype !== "multipart/form-data") problems.push("not multipart");
  if (!names.includes("authenticity_token")) problems.push("no CSRF token");
  if (!names.includes("_method")) problems.push("no method override");
  return problems;
});
export const formKeepsItsRailsContract = always(() => brokenForm.current.length === 0);

const miscounted = extract((state) =>
  [...state.document.querySelectorAll("[data-bpu-multi-select]")].filter((select) => {
    const count = select.querySelectorAll("input[type=checkbox]:checked").length;
    return [...select.querySelectorAll("[data-bpu-selected]")].some((label) => label.textContent !== String(count));
  }).length);
// bauplan-ui.js updates the count after the change event, so allow it a moment.
export const selectionCountIsTrue = always(() =>
  miscounted.current === 0 || eventually(() => miscounted.current === 0).within(1, "seconds"));

const busy = extract((state) => !!state.document.querySelector("#editor[busy], #editor form[aria-busy=true]"));
export const submissionsFinish = always(
  now(() => busy.current).implies(eventually(() => !busy.current).within(5, "seconds")));
