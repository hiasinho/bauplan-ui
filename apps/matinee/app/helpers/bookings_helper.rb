module BookingsHelper
  def purchase_form
    show = @screening
    taken = show.occupied
    seats = Auditorium::SEATS.map do |code|
      { code: code, taken: taken.include?(code), selected: @booking.seats.include?(code) }
    end
    map = { ui: :card, title: "Choose your seats",
            description: "1–4 seats · $#{show.price} each. Aisle between 3 and 4. Crossed-out seats are taken.",
            children: [
              { ui: :seat_map, seats: seats },
              { ui: :text, role: :heading, text: "Total shown at review",
                data: { "seat-price" => show.price.to_s }, aria: { live: "polite" } }
            ] }
    contact = { ui: :card, title: "Your details", children: [
      { ui: :input, attribute: :name, label: "Name", autocomplete: "name", maxlength: 80, required: true },
      { ui: :input, attribute: :email, label: "Email", type: :email, autocomplete: "email", maxlength: 254,
        required: true, hint: "For the box office only. We won’t send email." },
      { ui: :button, label: "Review booking", type: :submit, full: true, variant: :primary },
      { ui: :text, role: :muted, text: "No payment here. Seats are not held until you reserve." }
    ] }

    children = [{ ui: :error_summary, focus: true }]
    children << { ui: :hidden_field, attribute: :lock_version } if @booking.persisted?
    children << { ui: :columns, ratio: "1:1", gap: :lg, first: [map], second: [contact] }
    { ui: :stack, children: children }
  end

  def booking_details
    { ui: :card, media: poster(@screening), title: @screening.title, description: @screening.schedule,
      children: [{ ui: :description_list, layout: :rows, dividers: true, items: [
        { term: "Seats", value: @booking.seats.join(", ") },
        { term: "Name", value: @booking.name, detail: @booking.email },
        { term: "Total at the door", value: [{ strong: "$#{@booking.total}" }, "  (#{@booking.seats.size} × $#{@screening.price})"] }
      ] }] }
  end

  def reserve_actions
    { ui: :form, url: reserve_booking_path(@booking), method: :post, children: [
      { ui: :hidden_field, name: "lock_version", value: @booking.lock_version.to_s },
      { ui: :cluster, children: [
        { ui: :button, type: :submit, label: "Reserve for $#{@booking.total}", variant: :primary },
        { ui: :button, label: "Edit booking", href: edit_booking_path(@booking), variant: :outline }
      ] }
    ] }
  end

  def booking_link(booking)
    show = booking.screening
    { ui: :card, title: show.title, description: show.schedule, href: booking_path(booking),
      children: [{ ui: :text, text: "Seats #{booking.seats.join(', ')} · $#{booking.total}" }],
      footer: [{ ui: :link, label: "View booking", href: booking_path(booking) }] }
  end
end
