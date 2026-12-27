// The link lives outside the routed sheet. A 422 replaces the dialog and
// a successful save replaces the link itself, so look it up after each close.
document.addEventListener("close", event => {
  if (event.target.closest("#reviewer_editor")) document.getElementById("edit-reviewer")?.focus();
  if (event.target.closest("#archive_editor")) document.getElementById("archive-drawing")?.focus();
}, true);

document.addEventListener("turbo:before-stream-render", event => {
  if (!event.target.matches('#reviewer_editor turbo-stream[target="drawing"]')) return;

  const render = event.detail.render;
  event.detail.render = async stream => {
    await render(stream);
    document.getElementById("edit-reviewer")?.focus();
  };
});

// A stale archive route must not confirm or submit against the next drawing.
document.addEventListener("turbo:before-fetch-response", event => {
  if (!event.target.matches("#archive_editor, #archive-drawing-form")) return;
  if (event.detail.fetchResponse.statusCode !== 404) return;

  const queue = event.target.dataset.archiveQueue;
  if (!queue) return;
  event.preventDefault();
  Turbo.visit(queue, {action: "replace"});
});

// The result is above the list and stays available even when no drawings remain.
document.addEventListener("turbo:load", () => {
  const feedback = document.getElementById("archive-feedback");
  if (!feedback) return;

  feedback.tabIndex = -1;
  feedback.focus();
});
