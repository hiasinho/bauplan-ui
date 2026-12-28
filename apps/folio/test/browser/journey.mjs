// End-to-end check in real Chrome. Starts its own server on a free loopback port
// with a fresh seeded database under tmp/browser, and removes both afterwards.
import assert from "node:assert/strict"
import { spawn, spawnSync } from "node:child_process"
import { mkdirSync, rmSync } from "node:fs"
import { createServer } from "node:net"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "../../../../node_modules/playwright-core/index.mjs"
import { checkFocus } from "../../../../tools/focus.mjs"

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..")
const run = `run-${process.pid}-${Date.now()}`
const home = join(app, "tmp/browser", run)
const shots = resolve(process.argv[2] || join(app, "tmp/screenshots"))
mkdirSync(home, { recursive: true })
mkdirSync(shots, { recursive: true })

const port = await new Promise(done => {
  const probe = createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address(); probe.close(() => done(port)) })
})
const env = { ...process.env, RAILS_ENV: "development", FOLIO_RUN: run, PORT: String(port), DATABASE_URL: "sqlite3:/nonexistent/other.sqlite3" }
const prepared = spawnSync("bin/rails", ["db:prepare"], { cwd: app, env, encoding: "utf8" })
assert.equal(prepared.status, 0, prepared.stdout + prepared.stderr)

const server = spawn("bin/rails", ["server", "-P", join(home, "server.pid")], { cwd: app, env, stdio: ["ignore", "pipe", "pipe"] })
let log = ""
for (const stream of [server.stdout, server.stderr]) stream.on("data", chunk => { log += chunk })
let browser
// Never leave a server or browser behind if a step hangs.
const watchdog = setTimeout(() => { console.error("Timed out after 170 s"); server.kill("SIGKILL"); browser?.close(); rmSync(home, { recursive: true, force: true }); setTimeout(() => process.exit(1), 2000) }, 170_000)
const base = `http://127.0.0.1:${port}`
const errors = []

try {
  for (let i = 0; ; i++) {
    if (await fetch(`${base}/session/new`).then(r => r.ok, () => false)) break
    assert.ok(i < 100 && server.exitCode === null, `Server did not start:\n${log}`)
    await new Promise(r => setTimeout(r, 200))
  }
  browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", headless: true })

  const visit = async (person, options = {}) => {
    const { dark, ...rest } = options
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", ...rest })
    if (dark) await context.addCookies([{ name: "folio_theme", value: "dark", url: base }])
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on("pageerror", error => errors.push(error.message))
    page.on("request", request => { if (!request.url().startsWith(base) && !request.url().startsWith("data:")) errors.push(`External request ${request.url()}`) })
    await page.goto(base)
    if (person) {
      await page.getByRole("button", { name: `Continue as ${person}` }).click()
      await page.getByRole("heading", { name: "Estimates", level: 1 }).waitFor()
    }
    return page
  }
  const shot = async (page, name, fullPage = true, scripted = true) => {
    if (scripted) await page.evaluate(() => Promise.all([document.fonts.ready, new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))]))
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.ok(wide <= 0, `${name} scrolls sideways by ${wide}px`)
    await page.screenshot({ path: join(shots, `${name}.png`), fullPage })
  }
  const step = message => console.log(`ok  ${message}`)
  const kept = page => page.getByText("All changes kept in your worksheet.").waitFor()
  const item = (page, field, n) => page.getByRole("textbox", { name: `${field} ${n}`, exact: true })

  // 1. Clerk prepares a quote.
  const clerk = await visit(null)
  await shot(clerk, "01-choose-person")
  await clerk.getByRole("button", { name: "Continue as Ines Varga" }).click()
  await clerk.getByRole("heading", { name: "Estimates", level: 1 }).waitFor()
  await shot(clerk, "02-estimates-light")
  await clerk.getByLabel("Status").selectOption("sent")
  await clerk.getByLabel("Client").selectOption({ label: "Longshore Brewing" })
  await clerk.getByRole("button", { name: "Show" }).click()
  await clerk.waitForURL(/status=sent/)
  assert.equal(await clerk.getByRole("table").getByRole("link").count(), 1)
  await clerk.getByLabel("Search").fill("nothing like this")
  await clerk.keyboard.press("Enter")
  await clerk.getByText("No estimates match").waitFor()
  await shot(clerk, "03-no-match")
  step("filter by status, client and text")

  await clerk.getByRole("button", { name: "New estimate" }).click()
  await clerk.getByRole("heading", { name: "New estimate", level: 1 }).waitFor()
  await clerk.getByRole("button", { name: "Review estimate" }).click()
  await clerk.getByText(/Not saved yet/).waitFor()
  assert.ok((await checkFocus(clerk)).ok, "error summary has visible focus")
  await shot(clerk, "04-editor-errors")
  await clerk.getByRole("link", { name: "Choose a client" }).click()
  assert.equal(await clerk.evaluate(() => document.activeElement.id), "estimate_client_id")
  step("errors are focused and linked to their fields")

  await clerk.getByRole("combobox", { name: "Client" }).selectOption({ label: "Oat & Ember Bakery" })
  await clerk.getByLabel("Job title").fill("Spring menu boards")
  await clerk.getByLabel("Valid until").fill("2027-03-12")
  await item(clerk, "Item", 1).fill("A3 menu board, 2 mm greyboard")
  await item(clerk, "Quantity", 1).fill("1,250")
  await item(clerk, "Unit price", 1).fill("0.085")
  await clerk.locator("#estimate_total").getByText("$115.02").waitFor()
  await kept(clerk)
  await clerk.keyboard.press("Enter")
  assert.equal(await clerk.evaluate(() => document.activeElement.id), "estimate_lines_attributes_0_unit_price")
  assert.equal(await item(clerk, "Item", 1).inputValue(), "A3 menu board, 2 mm greyboard")
  await item(clerk, "Item", 2).fill("Delivery")
  await clerk.getByRole("button", { name: "Add item" }).click()
  await item(clerk, "Item", 3).waitFor()
  await clerk.waitForFunction(() => document.activeElement.id === "estimate_lines_attributes_2_description")
  assert.ok((await checkFocus(clerk)).ok, "new line has visible focus")
  await shot(clerk, "05-editor-line-added-focus", false)
  assert.equal(await item(clerk, "Item", 2).inputValue(), "Delivery")
  await item(clerk, "Item", 3).fill("Matt laminate")
  await item(clerk, "Quantity", 3).fill("12.5")
  await item(clerk, "Unit price", 3).fill("3.333")
  await clerk.getByRole("button", { name: "Remove item 2" }).click()
  await item(clerk, "Item", 3).waitFor({ state: "detached" })
  assert.equal(await item(clerk, "Item", 2).inputValue(), "Matt laminate")
  assert.equal(await clerk.locator("#line_1_amount").textContent(), "$41.66")
  assert.equal(await clerk.locator("#estimate_total").textContent(), "$160.11")
  step("server totals while typing, lines added and removed in place")

  // 2. Review, back, edit, reload, leave and return.
  await clerk.getByRole("button", { name: "Review estimate" }).click()
  await clerk.getByRole("heading", { name: "Review new estimate" }).waitFor()
  await shot(clerk, "06-review")
  await clerk.getByRole("link", { name: "Back to edit" }).click()
  await clerk.getByLabel("Notes for the client").fill("Collect from the side door.")
  await clerk.getByRole("link", { name: "Awaiting decision" }).first().click() // straight away, before the save delay
  await clerk.getByText("Unsaved new estimate").waitFor()
  await shot(clerk, "07-unsaved-work")
  await clerk.getByRole("link", { name: /^Continue/ }).click()
  assert.equal(await clerk.getByLabel("Notes for the client").inputValue(), "Collect from the side door.")
  await clerk.reload()
  assert.equal(await clerk.getByLabel("Notes for the client").inputValue(), "Collect from the side door.")
  await shot(clerk, "08-editor-light")
  await clerk.getByRole("button", { name: "Review estimate" }).click()
  await clerk.getByRole("button", { name: "Send for approval" }).click()
  await clerk.getByText("Waiting for a decision").waitFor()
  const estimateURL = clerk.url()
  await clerk.reload()
  await clerk.getByText("$160.11").first().waitFor()
  await shot(clerk, "09-sent")
  step("back, leaving and reload keep unsaved changes; the estimate is sent")

  // 3. Two manager sessions disagree.
  const [first, second] = [await visit("Odile Brandt"), await visit("Odile Brandt", { dark: true })]
  await first.goto(estimateURL)
  await second.goto(estimateURL)
  await first.getByRole("button", { name: "Decline" }).click()
  await first.getByText("Not declined yet").waitFor()
  assert.ok((await checkFocus(first)).ok, "decline error has visible focus")
  await shot(first, "10-decision-needs-note")
  await first.getByRole("button", { name: "Approve $160.11" }).click()
  await first.getByText("Approved and locked").waitFor()
  await second.getByLabel("Note to Ines Varga").fill("Too cheap for this stock")
  await second.getByRole("button", { name: "Decline" }).click()
  await second.getByText("Your decline was not recorded").waitFor()
  await shot(second, "11-stale-decision-dark")
  await second.reload()
  await second.getByText("Approved and locked").waitFor()
  assert.equal(await second.getByRole("button", { name: /Decline|Approve/ }).count(), 0)
  await clerk.reload()
  await clerk.getByText("Approved and locked").waitFor()
  assert.equal(await clerk.getByRole("button", { name: /Edit|Bring back/ }).count(), 0)
  await shot(clerk, "12-approved")
  step("a stale decision from another session is refused visibly")

  // 4. The clerk pulls back and reprices while the manager is still reading.
  const labels = "Can labels, three designs"
  await first.goto(`${base}/estimates?status=sent`)
  await first.getByRole("link", { name: labels, exact: true }).click()
  await first.getByLabel("Note to Ines Varga").fill("Fine by me")
  await clerk.goto(`${base}/estimates`)
  await clerk.getByRole("link", { name: labels, exact: true }).click()
  await clerk.getByRole("button", { name: "Bring back to draft" }).click()
  await clerk.getByRole("button", { name: "Edit estimate" }).click()
  await item(clerk, "Unit price", 1).fill("0.0815")
  await clerk.getByRole("button", { name: "Review estimate" }).click()
  await clerk.getByRole("button", { name: "Send for approval" }).click()
  await clerk.getByText("Waiting for a decision").waitFor()
  await first.getByRole("button", { name: /^Approve/ }).click()
  await first.getByText("Your approval was not recorded").waitFor()
  assert.equal(await first.getByLabel("Note to Ines Varga").inputValue(), "Fine by me")
  await shot(first, "13-stale-total")
  step("approving an amount that has since changed is refused, note kept")
  for (const page of [first, second]) await page.context().close()

  // 5. Phone, touch, dark, long text.
  const phone = await visit("Tomas Reyes", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, dark: true })
  assert.ok(await phone.evaluate(() => matchMedia("(pointer: coarse)").matches))
  await shot(phone, "14-phone-estimates-dark")
  await phone.getByRole("link", { name: /^Festival wayfinding/ }).first().tap()
  await phone.getByRole("button", { name: "Bring back to draft" }).waitFor()
  await shot(phone, "15-phone-estimate-dark")
  await phone.getByRole("button", { name: "Bring back to draft" }).tap()
  await phone.getByRole("button", { name: "Edit estimate" }).tap()
  await item(phone, "Item", 1).waitFor()
  await shot(phone, "16-phone-editor-dark")
  const small = await phone.locator("main").locator("button:visible, input:visible, select:visible, textarea:visible").evaluateAll(nodes =>
    nodes.map(n => [n.getAttribute("aria-label") || n.textContent.trim() || n.id, Math.round(n.getBoundingClientRect().height)]).filter(([, h]) => h < 44))
  assert.deepEqual(small, [], "touch targets under 44px")
  for (const field of await phone.locator("#worksheet_form").locator("input:visible, textarea:visible, select:visible").all()) {
    await field.focus()
    const seen = await checkFocus(phone)
    assert.ok(seen.ok, JSON.stringify(seen))
  }
  await item(phone, "Quantity", 2).fill("0,085")
  await phone.getByRole("button", { name: "Review estimate" }).tap()
  await phone.getByText(/Not saved yet/).waitFor()
  await shot(phone, "17-phone-error-dark")
  await phone.context().close()
  step("phone with touch, dark colors and long text")

  // 6. Keyboard only.
  const keys = await visit("Tomas Reyes", { dark: true })
  const tabTo = async name => {
    for (let i = 0; i < 80; i++) {
      await keys.keyboard.press("Tab")
      const label = await keys.evaluate(() => { const a = document.activeElement; return a.getAttribute("aria-label") || a.labels?.[0]?.textContent.trim() || a.textContent.trim() })
      const seen = await checkFocus(keys)
      assert.ok(seen.ok, `${label}: ${JSON.stringify(seen)}`)
      if (label === name) return
    }
    assert.fail(`Tab never reached ${name}`)
  }
  await shot(keys, "18-estimates-dark")
  await tabTo("Object labels, foam-backed")
  await keys.keyboard.press("Enter")
  await keys.getByRole("button", { name: "Edit estimate" }).waitFor()
  await tabTo("Edit estimate")
  await shot(keys, "19-draft-focus-dark", false)
  await keys.keyboard.press("Enter")
  await item(keys, "Quantity", 1).waitFor()
  await tabTo("Quantity 1")
  await keys.keyboard.type("90")
  await kept(keys)
  await tabTo("Review estimate")
  await shot(keys, "20-editor-dark")
  await keys.keyboard.press("Enter")
  await keys.getByRole("button", { name: "Send for approval" }).waitFor()
  await tabTo("Send for approval")
  await keys.keyboard.press("Enter")
  await keys.getByText("$175.50").first().waitFor()
  await keys.context().close()
  step("edit and send with the keyboard only")

  // 7. Without JavaScript.
  const plain = await visit("Ines Varga", { javaScriptEnabled: false })
  await plain.getByRole("button", { name: "New estimate" }).click()
  await plain.getByRole("combobox", { name: "Client" }).selectOption({ label: "Longshore Brewing" })
  await plain.getByLabel("Job title").fill("Beer mats")
  await plain.getByLabel("Valid until").fill("2027-03-19")
  await item(plain, "Item", 1).fill("Beer mat, 1.4 mm board")
  await item(plain, "Quantity", 1).fill("4000")
  await item(plain, "Unit price", 1).fill("0.0525")
  await plain.getByRole("button", { name: "Update totals" }).click()
  assert.equal(await plain.locator("#estimate_total").textContent(), "$227.33")
  await plain.getByRole("button", { name: "Add item" }).click()
  await item(plain, "Item", 3).fill("Typing that must survive")
  await plain.getByRole("button", { name: "Review estimate" }).click()
  await plain.getByText(/Item 3: quantity/).waitFor()
  assert.equal(await item(plain, "Item", 3).inputValue(), "Typing that must survive")
  await plain.getByRole("button", { name: "Remove item 3" }).click()
  await shot(plain, "21-editor-without-javascript", true, false)
  await plain.getByRole("button", { name: "Review estimate" }).click()
  await plain.getByRole("button", { name: "Save as draft" }).click()
  await plain.getByRole("heading", { name: /^E-20/, level: 1 }).waitFor()
  step("prepare, review and save without JavaScript")

  await plain.context().close()

  // 8. One worksheet in several tabs of the same browser.
  const tab = await visit("Ines Varga")
  const context = tab.context()
  const title = page => page.getByRole("textbox", { name: "Job title" })
  const notes = page => page.getByLabel("Notes for the client")
  const blocked = page => page.getByText(/^Not kept: this worksheet changed/).waitFor()
  const answer = async (page, accept, action) => {
    const asked = page.waitForEvent("dialog")
    const acting = action() // cannot finish while the dialog is open
    const dialog = await asked
    const seen = `${dialog.type()} ${dialog.message()}`
    await (accept ? dialog.accept() : dialog.dismiss())
    await acting
    return seen
  }
  await tab.getByRole("button", { name: "New estimate" }).click()
  await tab.getByRole("heading", { name: "New estimate", level: 1 }).waitFor()
  await tab.getByRole("combobox", { name: "Client" }).selectOption({ label: "Oat & Ember Bakery" })
  await title(tab).fill("Window stickers")
  await tab.getByLabel("Valid until").fill("2027-04-02")
  await item(tab, "Item", 1).fill("Sticker, 100 mm")
  await item(tab, "Quantity", 1).fill("100")
  await item(tab, "Unit price", 1).fill("2")
  await kept(tab)
  const editorURL = tab.url()
  await tab.getByRole("button", { name: "Review estimate" }).click()
  await tab.getByRole("button", { name: "Send for approval" }).waitFor()

  const other = await context.newPage()
  other.setDefaultTimeout(8000)
  await other.goto(editorURL)
  await item(other, "Unit price", 1).fill("1")
  await kept(other)
  await tab.getByRole("button", { name: "Send for approval" }).click()
  await tab.getByText("Nothing was saved or sent").waitFor()
  await tab.getByText("$108.25").waitFor()
  await shot(tab, "22-stale-review")
  const list = await context.newPage()
  await list.goto(`${base}/estimates?q=Window+stickers`)
  await list.getByText("No estimates match").waitFor()
  step("sending an outdated review files nothing and shows the newer price")

  await tab.goto(editorURL)
  await other.goto(`${base}/estimates`)
  await other.getByRole("link", { name: "Continue Window stickers" }).click() // so Back stays inside Turbo
  await title(other).waitFor()
  await title(tab).fill("Window stickers, round")
  await kept(tab)
  await notes(other).fill("Typed in the other tab")
  await blocked(other)
  const leaveLink = other.getByRole("link", { name: "Awaiting decision" }).first()
  assert.match(await answer(other, false, () => leaveLink.click()), /^confirm Your latest changes were not kept/)
  assert.match(await answer(other, false, () => other.evaluate(() => { history.back() })), /^confirm/)
  assert.match(await answer(other, false, () => other.evaluate(() => { location.reload() })), /^beforeunload/)
  await other.evaluate(() => new Promise(done => setTimeout(done, 500))) // a late render would show by now
  assert.equal(other.url(), editorURL)
  assert.equal(await notes(other).inputValue(), "Typed in the other tab")
  step("after a refused background save, links, Back and reload ask before leaving")

  await other.getByRole("button", { name: "Save draft" }).click()
  await other.getByText("Not saved: this worksheet changed in another tab").waitFor()
  assert.equal(await notes(other).inputValue(), "Typed in the other tab")
  assert.match(await answer(other, false, () => leaveLink.click()), /^confirm/)
  await shot(other, "23-two-tabs-conflict")
  await list.goto(editorURL)
  assert.equal(await title(list).inputValue(), "Window stickers, round")
  assert.equal(await notes(list).inputValue(), "")
  await list.close()
  await other.getByRole("button", { name: "Replace it with what I typed" }).click()
  await other.getByText("Not saved: this worksheet changed in another tab").waitFor({ state: "detached" })
  await other.reload()
  assert.equal(await notes(other).inputValue(), "Typed in the other tab")
  step("Save draft cannot overwrite the other tab; replacing it is a separate choice")

  await notes(tab).fill("Abandoned on purpose")
  await blocked(tab)
  await answer(tab, true, () => tab.getByRole("link", { name: "Awaiting decision" }).first().click())
  await tab.getByRole("heading", { name: "Estimates", level: 1 }).waitFor()
  await tab.goto(editorURL)
  assert.equal(await notes(tab).inputValue(), "Typed in the other tab")
  step("confirming leaves and drops only the refused text")

  // Hold a background save on the wire while Save draft is pressed.
  await other.close()
  const writes = []
  let release, arrived
  const held = new Promise(done => { release = done })
  const reached = new Promise(done => { arrived = done })
  await tab.route(editorURL.replace("/edit", ""), async route => {
    const request = route.request()
    if (request.method() !== "POST") return route.continue()
    const background = request.headers().accept === "application/json"
    writes.push(background ? "background" : "button")
    if (background && writes.length === 1) {
      const response = await route.fetch() // the server has written, the tab does not know yet
      arrived()
      await held
      return route.fulfill({ response })
    }
    return route.continue()
  })
  await title(tab).fill("Window stickers, first")
  await reached
  await title(tab).fill("Window stickers, final")
  await tab.getByRole("button", { name: "Save draft" }).click()
  await tab.evaluate(() => new Promise(done => setTimeout(done, 600)))
  assert.deepEqual(writes, ["background"])
  release()
  await tab.getByText("Finish this draft").waitFor()
  await tab.getByText("Window stickers, final").first().waitFor()
  assert.deepEqual(writes, ["background", "background", "button"])
  await tab.unrouteAll()
  step("Save draft waits for a background save in flight and files the final text")

  // Hold a button press on the wire: the editor waits instead of taking text it would lose.
  await tab.getByRole("button", { name: "Edit estimate" }).click()
  await title(tab).waitFor()
  let answerPress
  const pressHeld = new Promise(done => { answerPress = done })
  await tab.route(tab.url().replace("/edit", ""), async route => {
    if (route.request().method() === "POST") await pressHeld
    return route.continue()
  })
  await title(tab).fill("Window stickers, final")
  await tab.getByRole("button", { name: "Add item" }).click()
  await tab.waitForFunction(() => document.getElementById("worksheet_form").inert)
  await tab.keyboard.type("lost?")
  assert.equal(await tab.locator("#estimate_title").inputValue(), "Window stickers, final")
  answerPress()
  await item(tab, "Item", 2).fill("Typed straight after")
  await kept(tab)
  await tab.unrouteAll()
  await tab.getByRole("button", { name: "Remove item 2" }).click()
  await item(tab, "Item", 2).waitFor({ state: "detached" })
  step("the editor waits for a button press to be answered")

  // Filed in one tab while the other still types.
  const late = await context.newPage()
  late.setDefaultTimeout(8000)
  await late.goto(tab.url())
  await tab.getByRole("button", { name: "Save draft" }).click()
  await tab.getByText("Finish this draft").waitFor()
  await title(late).fill("Too late")
  await blocked(late)
  await late.getByRole("button", { name: "Save draft" }).click()
  await late.getByText("Not saved: this worksheet is finished").waitFor()
  assert.equal(await title(late).inputValue(), "Too late")
  await shot(late, "24-finished-elsewhere")
  await tab.reload()
  await tab.getByText("Window stickers, final").first().waitFor()
  step("typing into a finished worksheet is refused and stays on screen")

  assert.deepEqual(errors, [])
  console.log(`Screenshots: ${shots}`)
} catch (error) {
  console.error(log.split("\n").filter(line => /Error|error/.test(line)).slice(-15).join("\n"))
  const page = browser?.contexts().at(-1)?.pages().at(-1)
  if (page) { await page.screenshot({ path: join(shots, "failure.png"), fullPage: true }).catch(() => {}); console.error("At", page.url()) }
  throw error
} finally {
  clearTimeout(watchdog)
  await browser?.close()
  if (server.exitCode === null) { server.kill("SIGINT"); await new Promise(done => server.once("exit", done)) }
  rmSync(home, { recursive: true, force: true })
}
