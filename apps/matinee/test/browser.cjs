const assert = require("node:assert/strict")
const { spawn } = require("node:child_process")
const { randomBytes } = require("node:crypto")
const { once } = require("node:events")
const { mkdirSync, rmSync } = require("node:fs")
const { createInterface } = require("node:readline")
const { chromium } = require("playwright-core")

const id = randomBytes(12).toString("hex")
const proof = "../../build/291-matinee/" + id
mkdirSync(proof, { recursive: true })
console.log("Evidence:", proof)

async function run() {
  const server = spawn("bundle", ["exec", "ruby", "test/browser_server.rb"], {
    stdio: ["pipe", "pipe", "inherit"],
    env: { ...process.env, RAILS_ENV: "test", MATINEE_BROWSER_RUN: id }
  })
  const closed = once(server, "close")
  let browser
  try {
    const lines = createInterface({ input: server.stdout })
    let baseURL
    for await (const line of lines) {
      if (line.startsWith("READY ")) {
        baseURL = line.slice(6)
        break
      }
    }
    assert.match(baseURL || "", /^http:\/\/127\.0\.0\.1:\d+$/)
    browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
    await journey(browser, baseURL)
  } finally {
    server.stdin.end()
    await browser?.close()
    const [exitCode] = await closed
    for (const suffix of ["", "-shm", "-wal", "-journal"]) {
      rmSync("storage/browser-" + id + ".sqlite3" + suffix, { force: true })
    }
    assert.equal(exitCode, 0, "Puma server failed")
  }
  console.log("Matinee browser checks passed")
}

async function shot(page, name) {
  await page.screenshot({path: proof + "/" + name + ".png", fullPage: true, animations: "disabled"})
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name + " overflows")
}

function link(page, name) {
  return page.getByRole("link", { name, exact: typeof name === "string" })
}
function button(page, name) {
  return page.getByRole("button", { name, exact: typeof name === "string" })
}
function seat(page, name) {
  return page.getByRole("checkbox", { name, exact:true })
}
async function tabTo(page, control) {
  await control.waitFor()
  for (let steps = 0; steps < 40; steps++) {
    await page.keyboard.press("Tab")
    const reached = await control.evaluate(el => document.activeElement === el)
    const exposed = await page.evaluate(() => {
      const field = document.activeElement
      const box = field.getBoundingClientRect()
      const top = document.elementFromPoint(box.x + box.width/2, box.y + box.height/2)
      return field.contains(top) || top?.contains(field)
    })
    assert(exposed, "keyboard focus covered")
    if (reached) return
  }
  assert.fail("Unreachable via Tab: " + control)
}
async function heading(page, text) {
  await page.getByRole("heading", { name: text, exact: true }).waitFor()
}
async function submitStatus(page, action, status) {
  const [reply] = await Promise.all([
    page.waitForResponse(response => response.request().method() !== "GET"),
    action()
  ])
  assert.equal(reply.status(), status, reply.url())
}

async function journey(browser, baseURL) {
  const errors = []
  async function open({ mobile = false, js = true } = {}) {
    const page = await browser.newPage({ baseURL, javaScriptEnabled: js,
      viewport: mobile ? { width:390, height:844 } : { width:1360, height:940 },
      isMobile: mobile, hasTouch: mobile, colorScheme: mobile ? "dark" : "light" })
    page.setDefaultTimeout(5000)
    page.on("pageerror", e => errors.push(e.message))
    page.on("response", r => {
      if (r.status() >= 500) errors.push(r.url() + " " + r.status())
    })
    await page.goto("/")
    if (js) {
      assert(await page.evaluate(() => !!window.Turbo))
      assert.equal(await page.evaluate(() => matchMedia("(pointer: coarse)").matches), mobile)
      await page.evaluate(dark => {
        document.body.dataset.theme = dark ? "dark" : "light"
        document.addEventListener("turbo:before-render", e => {
          e.detail.newBody.dataset.theme = dark ? "dark" : "light"
        })
      }, mobile)
    }
    return page
  }
  let desk, phone
  try {
    desk = await open()
    assert.equal(await desk.locator("img").count(), 3)
    assert(await desk.evaluate(() => Array.from(document.images).every(image => image.naturalWidth > 0)))
    await shot(desk, "program")
    await desk.evaluate(() => document.body.dataset.theme = "dark")
    await shot(desk, "desktop-dark")
    await desk.evaluate(() => document.body.dataset.theme = "light")
    await link(desk, "Tue 12").click()
    await desk.getByText(/Tuesday, March 12/).waitFor()
    await link(desk, "After 5").click()
    await desk.waitForURL(/period=late/)
    assert.equal(await link(desk, /PM · /).count(), 2)
    assert.equal(await link(desk, /AM · /).count(), 0)
    await desk.locator("summary").click()
    await desk.getByText(/Doors open/).waitFor()
    await shot(desk, "filtered-open")
    await desk.goto("/")
    await tabTo(desk, link(desk, /10:30 AM/))
    await desk.keyboard.press("Enter")
    await tabTo(desk, seat(desk, "A1"))
    await desk.keyboard.press("Space")
    await desk.keyboard.press("Tab")
    await desk.keyboard.press("Space")
    assert(await seat(desk, "A1").isChecked())
    assert(await seat(desk, "A2").isChecked())
    assert(await seat(desk, "B3").isDisabled())
    await desk.getByText(/\$16 total/).waitFor()
    await shot(desk, "seats-focus")

    const name = "Valentina " + "Longstreet".repeat(6)
    const address = "valentina." + "bell".repeat(13) + "@example.org"
    const nameBox = desk.getByLabel("Name", {exact:false}).first()
    const emailBox = desk.getByLabel("Email", {exact:false}).first()
    await tabTo(desk, nameBox)
    await desk.keyboard.type(name)
    await tabTo(desk, emailBox)
    await desk.keyboard.type("valentina@local")
    await submitStatus(desk, () => desk.keyboard.press("Enter"), 422)
    await desk.getByRole("alert").first().waitFor()
    await desk.waitForFunction(() => document.activeElement.getAttribute("role") === "alert")
    assert(await seat(desk, "A1").isChecked())
    assert.equal(await nameBox.inputValue(), name)
    await desk.getByText(/\$16 total/).waitFor()
    await shot(desk, "contact-error")
    await emailBox.fill(address)
    await submitStatus(desk, () => button(desk, "Review booking").click(), 303)
    await heading(desk, "Review booking")
    await shot(desk, "review-long")
    await desk.reload()
    await heading(desk, "Review booking")
    await desk.getByText(address, { exact:false }).waitFor()
    const reviewURL = desk.url()

    phone = await open({ mobile:true })
    await shot(phone, "phone-program")
    await phone.evaluate(() => document.body.dataset.theme = "light")
    await shot(phone, "phone-light")
    await phone.evaluate(() => document.body.dataset.theme = "dark")
    await link(phone, "My bookings").tap()
    await phone.getByText("No bookings yet").waitFor()
    await shot(phone, "phone-empty")
    await link(phone, "Choose a film").tap()
    await link(phone, /10:30 AM/).tap()
    await seat(phone, "A2").tap()
    const size = await seat(phone, "A2").boundingBox()
    assert(size.width >= 44 && size.height >= 44, JSON.stringify(size))
    await phone.getByLabel("Name").fill("123")
    await phone.getByLabel("Email").fill("nia@example.org")
    await submitStatus(phone, () => button(phone, "Review booking").tap(), 422)
    await phone.getByRole("alert").first().waitFor()
    await shot(phone, "phone-error")
    await phone.getByLabel("Name").fill("Nia North")
    assert.equal(await phone.getByLabel("Email").inputValue(), "nia@example.org")
    await button(phone, "Review booking").tap()
    await heading(phone, "Review booking")
    await link(phone, "Edit booking").tap()
    assert.equal(await phone.getByLabel("Name").inputValue(), "Nia North")
    assert(await seat(phone, "A2").isChecked())
    await phone.getByText(/\$8 total/).waitFor()
    await shot(phone, "phone-seat")
    await phone.getByLabel("Name").fill("Nia Downs")
    await button(phone, "Review booking").tap()
    await phone.getByText("Nia Downs", { exact:false }).waitFor()
    await button(phone, "Reserve for $8").tap()
    await heading(phone, "Booking confirmed")
    await shot(phone, "phone-confirmed")
    const winnerURL = phone.url()

    await submitStatus(desk, () => button(desk, "Reserve for $16").click(), 409)
    await desk.getByText(/Just taken: A2/).waitFor()
    assert(await seat(desk, "A2").isDisabled())
    assert(await seat(desk, "A1").isChecked())
    assert.equal(await nameBox.inputValue(), name)
    assert.equal(await emailBox.inputValue(), address)
    assert(!(await desk.locator("body").innerText()).includes("Nia Downs"))
    await desk.getByText(/\$8 total/).waitFor()
    await shot(desk, "seat-conflict")
    await seat(desk, "A3").check()
    await button(desk, "Review booking").click()
    await heading(desk, "Review booking")
    await button(desk, "Reserve for $16").click()
    await heading(desk, "Booking confirmed")
    await desk.reload()
    assert.equal(desk.url(), reviewURL)
    await desk.getByText("A1, A3").waitFor()
    await shot(desk, "confirmed")
    await link(desk, "My bookings").click()
    await link(desk, "View booking").waitFor()
    assert.equal(await link(desk, "View booking").count(), 1)
    await link(desk, "View booking").click()
    await link(desk, "Cancel booking").click()
    await heading(desk, "Cancel booking?")
    await link(desk, "Keep booking").click()
    await heading(desk, "Booking confirmed")
    await link(desk, "Cancel booking").click()
    await button(desk, "Yes, cancel booking").click()
    await desk.getByText("No bookings yet").waitFor()
    await desk.reload()
    await desk.getByText("No bookings yet").waitFor()
    await phone.reload()
    assert.equal(phone.url(), winnerURL)
    await heading(phone, "Booking confirmed")
    const foreign = await desk.goto(winnerURL)
    assert.equal(foreign.status(), 404)
    await desk.getByText("Page unavailable").waitFor()
    assert(!(await desk.locator("body").innerText()).includes("nia@example.org"))
    await phone.close()
    await desk.close()

    // Both clients have reviewed the same unclaimed seat. Submit in parallel.
    const race = [await open(), await open({ mobile: true })]
    for (const [i, client] of race.entries()) {
      await link(client, /6:30 PM/).click()
      await seat(client, "B1").check()
      await client.getByLabel("Name").fill(i ? name : "Lily Lee")
      await client.getByLabel("Email").fill(i ? address : "lily@example.org")
      await button(client, "Review booking").click()
      await heading(client, "Review booking")
      if (i) await shot(client, "phone-review-long")
    }
    const statuses = await Promise.all(race.map(async client => {
      const [response] = await Promise.all([
        client.waitForResponse(r => r.url().endsWith("/reserve")),
        button(client, "Reserve for $12").click()
      ])
      return response.status()
    }))
    assert.deepEqual([...statuses].sort(), [303, 409])
    await heading(race[statuses.indexOf(303)], "Booking confirmed")
    await race[statuses.indexOf(409)].getByText(/Just taken: B1/).waitFor()
    for (const client of race) await client.close()

    const plain = await open({ js:false })
    async function enter(control) {
      await tabTo(plain, control)
      await plain.keyboard.press("Enter")
    }
    await enter(link(plain, /10:30 AM/))
    await tabTo(plain, seat(plain, "A1"))
    assert(await seat(plain, "A1").isEnabled())
    assert(await seat(plain, "A2").isDisabled())
    await plain.keyboard.press("Space")
    await tabTo(plain, plain.getByLabel("Name"))
    await plain.keyboard.type("Mo Star")
    await tabTo(plain, plain.getByLabel("Email"))
    await plain.keyboard.type("mo@example.org")
    await enter(button(plain, "Review booking"))
    await heading(plain, "Review booking")
    await enter(button(plain, "Reserve for $8"))
    await heading(plain, "Booking confirmed")
    await plain.reload()
    await heading(plain, "Booking confirmed")
    await enter(link(plain, "Cancel booking"))
    await enter(button(plain, "Yes, cancel booking"))
    await plain.getByText("No bookings yet").waitFor()
    await plain.close()
    assert.deepEqual(errors, [])
  } catch (error) {
    for (const [index, page] of browser.contexts().flatMap(c => c.pages()).entries()) {
      await shot(page, "failure-" + index)
    }
    console.error(errors)
    throw error
  }
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
