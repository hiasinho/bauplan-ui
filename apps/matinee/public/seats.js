// Enhancement only: the server computes and confirms the price independently.
function refreshQuote() {
  const quote = document.querySelector("[data-seat-price]")
  if (!quote) return
  const codes = Array.from(document.querySelectorAll('input[name="booking[seats][]"]:checked'), box => box.value)
  const total = Number(quote.dataset.seatPrice) * codes.length
  quote.textContent = codes.length > 4 ? "Choose up to 4 seats." :
    codes.length ? codes.join(", ") + "  ·  $" + total + " total" : "No seats selected"
}
document.addEventListener("change", event => {
  if (event.target.name === "booking[seats][]") refreshQuote()
})
document.addEventListener("turbo:render", refreshQuote)
window.addEventListener("pageshow", refreshQuote)
