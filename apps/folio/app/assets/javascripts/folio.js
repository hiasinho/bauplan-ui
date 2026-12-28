// Keeps the open worksheet on the server while someone types, and shows the
// totals the server worked out. Every button in the editor also works without it.
//
// One rule: each write names the edition it was based on, so writes go out one
// at a time and the next one waits for the edition the last one returned.
let dirty = false   // typed text the server has not confirmed
let refused = false // the worksheet moved on elsewhere; only a button press can resolve it
let timer, sending, holding, page

const editor = () => document.getElementById("worksheet_form")
const say = text => {
  const status = document.getElementById("save_state")
  if (status) status.textContent = text
}

// Resolves to true once everything typed is on the server.
function keep(form) {
  clearTimeout(timer)
  return sending ||= send(form).finally(() => { sending = null })
}

async function send(form) {
  while (dirty && !refused) {
    dirty = false
    say("Keeping your changes…")
    try {
      const response = await fetch(form.action, {
        method: "POST", body: new FormData(form), redirect: "error", headers: { Accept: "application/json" }
      })
      if (response.status === 409 || response.status === 410) {
        dirty = refused = true
        say("Not kept: this worksheet changed in another tab. Your typing is still here. Press Save draft to sort it out.")
        return false
      }
      if (!response.ok) throw new Error(response.status)
      const { edition, texts } = await response.json()
      for (const field of document.querySelectorAll("[data-folio-edition]")) field.value = edition
      for (const [id, text] of Object.entries(texts)) {
        const target = document.getElementById(id)
        if (target && target.textContent !== text) target.textContent = text
      }
    } catch {
      dirty = true
      say("Not kept: the server did not answer. Your typing is still here. Press Save draft to try again.")
      return false
    }
  }
  if (!dirty) say("All changes kept in your worksheet.")
  return !dirty
}

// Before leaving the editor: keep what was typed, or ask.
async function leave(proceed) {
  if (holding) return
  holding = true
  const kept = await keep(editor())
  holding = false
  if (!kept && !confirm("Your latest changes were not kept. Leave and lose them?")) return
  dirty = refused = false
  proceed()
}

const busy = () => editor() && (dirty || sending)
const stop = event => { event.preventDefault(); event.stopImmediatePropagation() }

document.addEventListener("input", event => {
  if (event.target.form?.id !== "worksheet_form") return
  dirty = true
  clearTimeout(timer)
  if (refused) return
  timer = setTimeout(() => keep(editor()), 400)
})

document.addEventListener("submit", async event => {
  const { target, submitter } = event
  // Enter in a field lands on "Update totals". Totals are live, so just keep.
  if (target === editor() && submitter?.value === "totals" && !refused) {
    stop(event)
    keep(target)
    return
  }
  if (!busy()) return
  if (target !== editor()) {
    stop(event)
    return leave(() => target.requestSubmit(submitter))
  }
  // A button in the editor sends everything itself, but only after a background
  // save has answered: until then the form holds an edition that is used up.
  clearTimeout(timer)
  if (!sending) { dirty = false; return }
  stop(event)
  if (holding) return
  holding = true
  await sending
  holding = false
  target.requestSubmit(submitter)
}, true)

// The answer to a button press replaces the editor, so nothing can be typed into
// the old one meanwhile.
document.addEventListener("turbo:submit-start", event => {
  if (event.target === editor()) event.target.inert = true
})

// The press never reached the server, so the text is still only here.
document.addEventListener("turbo:submit-end", event => {
  if (event.target !== editor() || event.detail.fetchResponse) return
  event.target.inert = false
  dirty = true
  say("Not saved: the server did not answer. Your typing is still here. Try again.")
})

document.addEventListener("turbo:before-visit", event => {
  if (!busy()) return
  stop(event)
  leave(() => window.Turbo.visit(event.detail.url))
})

// Browser Back and Forward cannot be cancelled, so return to the editor's address
// first and go on once the text is kept.
addEventListener("popstate", event => {
  if (!busy() || !page) return
  event.stopImmediatePropagation()
  const destination = location.href
  history.pushState(page.state, "", page.url)
  leave(() => window.Turbo.visit(destination))
}, true)

// Reloading or closing the tab: the browser asks.
addEventListener("beforeunload", event => { if (busy()) event.preventDefault() })

const enhance = () => {
  const form = editor()
  if (form) form.inert = false
  page = form && { state: history.state, url: location.href }
  dirty = refused = Boolean(form?.dataset.folioUnsaved)
  const manual = document.getElementById("manual_totals")
  if (manual) manual.hidden = true
}
document.addEventListener("turbo:load", enhance)
document.addEventListener("turbo:render", enhance)
enhance()
